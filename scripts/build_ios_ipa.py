"""Cloud macOS builder for TeleFree-iOS-unsigned.ipa via GitHub Actions.

Since Apple xcodebuild requires macOS, this script:
  1. Stages mobile/www locally via scripts/prepare_mobile.py
  2. Pushes the latest TeleFree source + .github/workflows/build-apps.yml to GitHub
  3. Dispatches build-apps.yml on macos-latest with optional server_url
  4. Waits for the build-ios job and downloads TeleFree-iOS-unsigned.ipa
"""

from __future__ import annotations

import argparse
import io
import os
import re
import subprocess
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
import webbrowser
import zipfile
from pathlib import Path

SCRIPTS_DIR = Path(__file__).resolve().parent
if str(SCRIPTS_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPTS_DIR))

import deploy_cloud_24_7 as gh  # noqa: E402

ROOT = gh.ROOT
IPA_OUT = ROOT / "TeleFree-iOS-unsigned.ipa"
WORKFLOW_FILE = "build-apps.yml"


def _configure_console() -> None:
    if sys.platform == "win32":
        for stream in (sys.stdout, sys.stderr):
            if hasattr(stream, "reconfigure"):
                try:
                    stream.reconfigure(encoding="utf-8", errors="replace")
                except Exception:
                    pass


def detect_saved_server_url() -> str:
    if not gh.LINK_FILE.exists():
        return ""
    text = gh.LINK_FILE.read_text(encoding="utf-8", errors="ignore")
    for match in re.findall(r"https://[^\s\"'<>]+", text):
        low = match.lower()
        if "github.com" in low or "dashboard.render.com" in low:
            continue
        return match.rstrip("/")
    return ""


def prepare_local_mobile_bundle(server_url: str) -> Path:
    env = os.environ.copy()
    if server_url:
        env["TELEFREE_SERVER_URL"] = server_url
    subprocess.run(
        [sys.executable, str(SCRIPTS_DIR / "prepare_mobile.py")],
        cwd=str(ROOT),
        env=env,
        check=True,
    )
    return ROOT / "mobile" / "www"


class _StripAuthOnRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        new_req = super().redirect_request(req, fp, code, msg, headers, newurl)
        if new_req is not None:
            orig_host = urllib.parse.urlparse(req.full_url).netloc
            next_host = urllib.parse.urlparse(newurl).netloc
            if orig_host != next_host:
                new_req.remove_header("Authorization")
        return new_req


def _download_zip_bytes(url: str, token: str) -> bytes:
    opener = urllib.request.build_opener(_StripAuthOnRedirect)
    req = urllib.request.Request(
        url,
        headers={
            "Accept": "application/vnd.github+json",
            "Authorization": f"Bearer {token}",
            "User-Agent": "TeleFree-iOS-Builder",
            "X-GitHub-Api-Version": "2022-11-28",
        },
    )
    with opener.open(req, timeout=180) as resp:
        return resp.read()


def _dispatch_workflow(owner: str, repo: str, branch: str, server_url: str, token: str) -> None:
    payload = {"ref": branch, "inputs": {"server_url": server_url}}
    for attempt in range(4):
        try:
            gh.gh_api(
                "POST",
                f"/repos/{owner}/{repo}/actions/workflows/{WORKFLOW_FILE}/dispatches",
                token,
                payload,
            )
            return
        except RuntimeError as exc:
            if "404" in str(exc) and attempt < 3:
                time.sleep(3)
                continue
            raise


def _wait_and_download_ipa(owner: str, repo: str, commit_sha: str, branch: str, token: str) -> Path | None:
    actions_url = f"https://github.com/{owner}/{repo}/actions/workflows/{WORKFLOW_FILE}"
    print(f"[TeleFree iOS] Сборка запущена в GitHub Actions (macos-latest): {actions_url}")

    run_id: int | None = None
    for _ in range(18):
        runs_data = gh.gh_api(
            "GET",
            f"/repos/{owner}/{repo}/actions/workflows/{WORKFLOW_FILE}/runs?branch={urllib.parse.quote(branch)}&per_page=10",
            token,
        )
        for run in runs_data.get("workflow_runs") or []:
            if run.get("head_sha") == commit_sha or run.get("event") == "workflow_dispatch":
                run_id = int(run["id"])
                break
        if run_id:
            break
        time.sleep(5)

    if not run_id:
        print(f"[TeleFree iOS] Не дождался появления ID запуска, откройте Actions вручную: {actions_url}")
        return None

    run_url = f"https://github.com/{owner}/{repo}/actions/runs/{run_id}"
    print(f"[TeleFree iOS] Run ID: {run_id} -> {run_url}")
    print("[TeleFree iOS] Ожидаю сборку Xcode на macOS (обычно 4-8 минут)...")

    deadline = time.monotonic() + 25 * 60
    ios_job_ok = False
    last_state = ""
    while time.monotonic() < deadline:
        run_info = gh.gh_api("GET", f"/repos/{owner}/{repo}/actions/runs/{run_id}", token)
        status = str(run_info.get("status") or "")
        conclusion = str(run_info.get("conclusion") or "")

        jobs_info = gh.gh_api("GET", f"/repos/{owner}/{repo}/actions/runs/{run_id}/jobs", token)
        ios_state = ""
        for job in jobs_info.get("jobs") or []:
            if job.get("name") == "build-ios":
                ios_state = f"{job.get('status')}/{job.get('conclusion') or '...'}"
                if job.get("status") == "completed" and job.get("conclusion") == "success":
                    ios_job_ok = True
                elif job.get("status") == "completed" and job.get("conclusion") not in ("", "success"):
                    raise RuntimeError(
                        f"Сборка build-ios завершилась со статусом {job.get('conclusion')}. Подробности: {run_url}"
                    )
                break

        state_line = f"workflow={status}/{conclusion or '...'}  build-ios={ios_state or '...'}"
        if state_line != last_state:
            print(f"  -> {state_line}")
            last_state = state_line

        if ios_job_ok or status == "completed":
            if not ios_job_ok and conclusion != "success":
                raise RuntimeError(f"Workflow завершился со статусом {conclusion}: {run_url}")
            break
        time.sleep(15)

    artifacts_data = gh.gh_api("GET", f"/repos/{owner}/{repo}/actions/runs/{run_id}/artifacts", token)
    ipa_artifact = None
    for art in artifacts_data.get("artifacts") or []:
        if art.get("name") == "TeleFree-iOS-IPA":
            ipa_artifact = art
            break

    if not ipa_artifact:
        raise RuntimeError(f"Артефакт TeleFree-iOS-IPA пока не появился. Скачайте вручную: {run_url}")

    dl_url = str(ipa_artifact["archive_download_url"])
    print("[TeleFree iOS] Скачиваю TeleFree-iOS-IPA ...")
    zip_bytes = _download_zip_bytes(dl_url, token)
    with zipfile.ZipFile(io.BytesIO(zip_bytes)) as zf:
        target_name = next((n for n in zf.namelist() if n.endswith(".ipa")), "")
        if not target_name:
            raise RuntimeError("Внутри артефакта не найден .ipa файл.")
        IPA_OUT.write_bytes(zf.read(target_name))

    return IPA_OUT


def run_dry_check(server_url: str) -> int:
    www_dir = prepare_local_mobile_bundle(server_url)
    required_www = (
        "index.html",
        "manifest.webmanifest",
        "sw.js",
        "static/app.js",
        "static/ios-emoji.js",
        "static/styles.css",
    )
    missing_www = [name for name in required_www if not (www_dir / name).is_file()]
    if missing_www:
        print(f"ERROR: missing mobile/www assets: {missing_www}", file=sys.stderr)
        return 1

    files = {path for path, _ in gh.collect_deploy_files()}
    required_repo = (
        ".github/workflows/build-apps.yml",
        "mobile/capacitor.config.json",
        "mobile/package.json",
        "scripts/prepare_mobile.py",
        "scripts/patch_native_permissions.py",
        "web/ios-emoji.js",
    )
    missing_repo = [path for path in required_repo if path not in files]
    if missing_repo:
        print(f"ERROR: missing repo upload paths: {missing_repo}", file=sys.stderr)
        return 1

    print(
        f"[TeleFree iOS] Dry-run OK: mobile/www ready ({len(list(www_dir.rglob('*')))} entries), "
        f"GitHub bundle includes {len(files)} files (workflow + Capacitor iOS + Apple emojis)."
    )
    return 0


def main() -> int:
    _configure_console()
    parser = argparse.ArgumentParser(description="Build TeleFree-iOS-unsigned.ipa via GitHub Actions macOS")
    parser.add_argument("--dry-run", action="store_true", help="Verify mobile bundle & upload manifest without pushing")
    parser.add_argument("--server-url", default="", help="Optional default backend HTTPS URL embedded into the app")
    args = parser.parse_args()

    default_url = args.server_url.strip() or detect_saved_server_url()
    if args.dry_run:
        return run_dry_check(default_url)

    print("====================================================================")
    print("  TeleFree — Сборка iOS .ipa (Apple iOS Emojis + Telegram iOS UI)")
    print("  Компиляция xcodebuild идёт бесплатно в облаке GitHub Actions (macOS)")
    print("====================================================================")
    print()

    hint = f" (Enter = {default_url})" if default_url else " (можно оставить пустым и ввести в приложении)"
    entered = input(f"URL вашего 24/7 сервера Render/Railway{hint}: ").strip().rstrip("/")
    server_url = entered or default_url

    print("[TeleFree iOS] Готовлю mobile/www (Capacitor + Apple Emoji Pack)...")
    prepare_local_mobile_bundle(server_url)

    info = gh.push_repo_to_github(
        commit_message="Update TeleFree iOS IPA (Apple iOS emojis everywhere + iOS permissions)",
        ask_visibility=False,
        reuse_saved_repo=True,
    )
    owner = info["owner"]
    repo = info["repo"]
    branch = info["branch"]
    token = info["token"]

    _dispatch_workflow(owner, repo, branch, server_url, token)
    ipa_path = _wait_and_download_ipa(owner, repo, info["commit_sha"], branch, token)
    if ipa_path and ipa_path.exists():
        size_mb = ipa_path.stat().st_size / (1024 * 1024)
        print()
        print("====================================================================")
        print(f"  ГОТОВО! iOS файл сохранён: {ipa_path} ({size_mb:.1f} MB)")
        print("  Как установить на iPhone (без платного Apple Developer аккаунта):")
        print("  1) Откройте Sideloadly (sideloadly.io) или AltStore на ПК")
        print("  2) Подключите iPhone по кабелю, перетащите TeleFree-iOS-unsigned.ipa")
        print("  3) На iPhone: Настройки -> Основные -> VPN и управление устройством -> Доверять")
        print("====================================================================")
        try:
            webbrowser.open(str(ROOT))
        except Exception:
            pass
        return 0

    try:
        webbrowser.open(f"https://github.com/{owner}/{repo}/actions/workflows/{WORKFLOW_FILE}")
    except Exception:
        pass
    return 1


if __name__ == "__main__":
    raise SystemExit(main())
