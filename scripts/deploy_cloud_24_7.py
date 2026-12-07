"""One-click 24/7 FREE (no credit card) cloud deploy for TeleFree.

Supports:
  1) Render.com Free Web Service (750h/month permanently free, zero card)
     via pure-Python GitHub upload + Render Blueprint (render.yaml).
  2) Railway.com CLI direct deploy from local folder (no GitHub needed).
"""

from __future__ import annotations

import argparse
import base64
import io
import json
import os
import re
import shutil
import subprocess
import sys
import urllib.error
import urllib.request
import webbrowser
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA_DIR = ROOT / "data"
GH_TOKEN_FILE = DATA_DIR / ".gh_token"
GH_META_FILE = DATA_DIR / ".gh_repo"
BIN_DIR = DATA_DIR / "bin"
LINK_FILE = ROOT / "CLOUD_24_7_LINK.txt"

INCLUDE_ROOT_FILES = (
    "render.yaml",
    "Dockerfile",
    "railway.json",
    "Procfile",
    "requirements.txt",
    "run.py",
    "README.md",
)
INCLUDE_DIRS = ("server", "web", ".github", "mobile", "scripts")
EXCLUDE_PREFIXES = (
    "mobile/www/",
    "mobile/node_modules/",
    "mobile/android/",
    "mobile/ios/",
    "data/",
    ".venv/",
)


def collect_deploy_files() -> list[tuple[str, bytes]]:
    files: list[tuple[str, bytes]] = []
    for rel in INCLUDE_ROOT_FILES:
        p = ROOT / rel
        if p.is_file():
            files.append((rel, p.read_bytes()))
    for d in INCLUDE_DIRS:
        base = ROOT / d
        if not base.exists():
            continue
        for p in sorted(base.rglob("*")):
            if not p.is_file():
                continue
            rel_posix = p.relative_to(ROOT).as_posix()
            if "__pycache__" in p.parts or p.suffix in {".pyc", ".pyo"}:
                continue
            if any(rel_posix.startswith(prefix) for prefix in EXCLUDE_PREFIXES):
                continue
            files.append((rel_posix, p.read_bytes()))
    return files


def gh_api(method: str, path: str, token: str, payload: dict | None = None) -> dict:
    url = f"https://api.github.com{path}"
    data = json.dumps(payload).encode("utf-8") if payload is not None else None
    headers = {
        "Accept": "application/vnd.github+json",
        "Authorization": f"Bearer {token}",
        "User-Agent": "TeleFree-Deployer",
        "X-GitHub-Api-Version": "2022-11-28",
    }
    if data is not None:
        headers["Content-Type"] = "application/json"
    req = urllib.request.Request(url, data=data, headers=headers, method=method)
    try:
        with urllib.request.urlopen(req, timeout=30) as resp:
            raw = resp.read().decode("utf-8")
            return json.loads(raw) if raw else {}
    except urllib.error.HTTPError as e:
        err_body = e.read().decode("utf-8", errors="ignore")
        raise RuntimeError(f"GitHub API {e.code} {path}: {err_body}") from e


def get_github_token() -> str:
    if shutil.which("gh"):
        try:
            tok = subprocess.check_output(["gh", "auth", "token"], text=True, stderr=subprocess.DEVNULL).strip()
            if tok:
                return tok
        except Exception:
            pass

    if GH_TOKEN_FILE.exists():
        saved = GH_TOKEN_FILE.read_text(encoding="utf-8").strip()
        if saved:
            ans = input("Использовать сохранённый токен GitHub? (Enter = Да / n = ввести новый): ").strip().lower()
            if ans != "n":
                return saved

    print()
    print("Для облачного 24/7 деплоя и облачной сборки iOS .ipa нужен одноразовый пуш в ваш GitHub-репозиторий.")
    print("1) Сейчас откроется страница создания токена GitHub (права 'repo' и 'workflow' уже отмечены).")
    print("2) Прокрутите вниз -> Generate token -> скопируйте ghp_... (или github_pat_...).")
    token_url = "https://github.com/settings/tokens/new?scopes=repo,workflow&description=TeleFree%20Deploy%20and%20iOS%20Build"
    if input("Открыть страницу токена GitHub в браузере? (Enter = Да / n = Нет): ").strip().lower() != "n":
        try:
            webbrowser.open(token_url)
        except Exception:
            pass
    tok = input("Вставьте токен GitHub: ").strip()
    if not tok:
        raise RuntimeError("Токен GitHub не введён.")
    return tok


def push_repo_to_github(
    commit_message: str = "Deploy TeleFree Messenger (1:1 Telegram iOS + Apple Emojis + IPA Builder)",
    default_repo: str = "telefree-messenger",
    ask_visibility: bool = True,
    reuse_saved_repo: bool = False,
) -> dict[str, str]:
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    tok = get_github_token()
    me = gh_api("GET", "/user", tok)
    owner = me.get("login") or ""
    if not owner:
        raise RuntimeError("Не удалось получить логин GitHub.")
    GH_TOKEN_FILE.write_text(tok, encoding="utf-8")
    print(f"[TeleFree Cloud] Вход в GitHub выполнен: {owner}")

    saved_meta: dict[str, str] = {}
    if GH_META_FILE.exists():
        try:
            saved_meta = json.loads(GH_META_FILE.read_text(encoding="utf-8"))
        except Exception:
            saved_meta = {}

    repo = ""
    if reuse_saved_repo and saved_meta.get("repo"):
        saved_repo = str(saved_meta["repo"])
        ans = input(f"Использовать сохранённый репозиторий {owner}/{saved_repo}? (Enter = Да / n = другой): ").strip().lower()
        if ans != "n":
            repo = saved_repo

    if not repo:
        repo = input(f"Название GitHub-репозитория (Enter = {default_repo}): ").strip() or default_repo
        repo = re.sub(r"[^a-zA-Z0-9._-]+", "-", repo).strip("-") or default_repo

    is_private = False
    if ask_visibility:
        priv_ans = input("Сделать репозиторий публичным? Render Blueprint с public работает проще всего (Enter = Да / n = Приватный): ").strip().lower()
        is_private = priv_ans == "n"

    try:
        repo_info = gh_api("GET", f"/repos/{owner}/{repo}", tok)
        print(f"[TeleFree Cloud] Использую существующий репозиторий {owner}/{repo}")
    except RuntimeError as exc:
        if "404" not in str(exc):
            raise
        print(f"[TeleFree Cloud] Создаю репозиторий {owner}/{repo} ...")
        repo_info = gh_api(
            "POST",
            "/user/repos",
            tok,
            {
                "name": repo,
                "private": is_private,
                "auto_init": True,
                "description": "TeleFree Messenger",
            },
        )

    branch = repo_info.get("default_branch") or "main"
    ref = gh_api("GET", f"/repos/{owner}/{repo}/git/ref/heads/{branch}", tok)
    base_commit_sha = ref["object"]["sha"]
    base_commit = gh_api("GET", f"/repos/{owner}/{repo}/git/commits/{base_commit_sha}", tok)
    base_tree_sha = base_commit["tree"]["sha"]

    files = collect_deploy_files()
    print(f"[TeleFree Cloud] Загружаю {len(files)} файлов в GitHub ({owner}/{repo})...")
    tree_entries = []
    for idx, (rel_path, raw) in enumerate(files, 1):
        blob = gh_api(
            "POST",
            f"/repos/{owner}/{repo}/git/blobs",
            tok,
            {"content": base64.b64encode(raw).decode("ascii"), "encoding": "base64"},
        )
        tree_entries.append({
            "path": rel_path,
            "mode": "100644",
            "type": "blob",
            "sha": blob["sha"],
        })
        if idx % 10 == 0 or idx == len(files):
            print(f"  [{idx}/{len(files)}] {rel_path}")

    new_tree = gh_api(
        "POST",
        f"/repos/{owner}/{repo}/git/trees",
        tok,
        {"base_tree": base_tree_sha, "tree": tree_entries},
    )
    new_commit = gh_api(
        "POST",
        f"/repos/{owner}/{repo}/git/commits",
        tok,
        {
            "message": commit_message,
            "tree": new_tree["sha"],
            "parents": [base_commit_sha],
        },
    )
    gh_api(
        "PATCH",
        f"/repos/{owner}/{repo}/git/refs/heads/{branch}",
        tok,
        {"sha": new_commit["sha"], "force": True},
    )

    repo_url = f"https://github.com/{owner}/{repo}"
    GH_META_FILE.write_text(
        json.dumps({"owner": owner, "repo": repo, "branch": branch}, indent=2),
        encoding="utf-8",
    )
    return {
        "owner": owner,
        "repo": repo,
        "branch": branch,
        "commit_sha": new_commit["sha"],
        "repo_url": repo_url,
        "token": tok,
    }


def deploy_render_via_github() -> int:
    info = push_repo_to_github()
    repo_url = info["repo_url"]
    blueprint_url = f"https://dashboard.render.com/blueprint/new?repo={repo_url}"
    LINK_FILE.write_text(f"GitHub: {repo_url}\nRender Blueprint: {blueprint_url}\n", encoding="utf-8")

    print()
    print("====================================================================")
    print("  ГОТОВО! Файлы загружены в GitHub!")
    print(f"  Репозиторий: {repo_url}")
    print(f"  Последний шаг (1 клик на Render.com, БЕЗ банковской карты):")
    print(f"  {blueprint_url}")
    print("  1) Войдите на Render через тот же GitHub")
    print("  2) Нажмите 'Deploy Blueprint' (или 'Apply')")
    print("  3) Через ~2-3 мин получите вечную ссылку https://telefree-messenger-....onrender.com")
    print("  Она работает 24/7 при выключенном ПК и никогда не меняется!")
    print("====================================================================")
    try:
        webbrowser.open(blueprint_url)
    except Exception:
        pass
    return 0


def ensure_railway_cli() -> Path:
    found = shutil.which("railway")
    if found:
        return Path(found)
    BIN_DIR.mkdir(parents=True, exist_ok=True)
    exe_path = BIN_DIR / "railway.exe"
    if exe_path.exists():
        return exe_path

    print("[Railway] Скачиваю официальный Railway CLI для Windows...")
    req = urllib.request.Request(
        "https://api.github.com/repos/railwayapp/cli/releases/latest",
        headers={"User-Agent": "TeleFree-Deployer"},
    )
    with urllib.request.urlopen(req, timeout=20) as resp:
        rel = json.loads(resp.read().decode("utf-8"))
    asset = next(
        (a for a in rel.get("assets", []) if "x86_64-pc-windows-msvc.zip" in a.get("name", "")),
        None,
    )
    if not asset:
        raise RuntimeError("Не найден бинарник railway-x86_64-pc-windows-msvc.zip в GitHub Releases.")
    dl_url = asset["browser_download_url"]
    with urllib.request.urlopen(urllib.request.Request(dl_url, headers={"User-Agent": "TeleFree-Deployer"}), timeout=60) as resp:
        zdata = resp.read()
    with zipfile.ZipFile(io.BytesIO(zdata)) as zf:
        for name in zf.namelist():
            if name.lower().endswith("railway.exe"):
                exe_path.write_bytes(zf.read(name))
                break
    if not exe_path.exists():
        raise RuntimeError("Не удалось извлечь railway.exe из архива.")
    return exe_path


def deploy_railway_direct() -> int:
    exe = ensure_railway_cli()
    os.chdir(ROOT)

    who = subprocess.run([str(exe), "whoami"], capture_output=True, text=True)
    if who.returncode != 0:
        print("[Railway] Выполните бесплатный вход на Railway.com (через браузер, без карты)...")
        subprocess.check_call([str(exe), "login"])

    st = subprocess.run([str(exe), "status"], capture_output=True, text=True)
    if st.returncode != 0:
        print("[Railway] Создаю новый проект на Railway...")
        subprocess.check_call([str(exe), "init", "-n", "telefree"])

    print("[Railway] Загружаю TeleFree прямо с вашего ПК (без GitHub)...")
    subprocess.check_call([str(exe), "up", "--detach"])

    dom = subprocess.run([str(exe), "domain"], capture_output=True, text=True)
    out_txt = (dom.stdout or "") + "\n" + (dom.stderr or "")
    print(out_txt)
    m = re.search(r"https://[a-zA-Z0-9.-]+\.up\.railway\.app", out_txt)
    if m:
        url = m.group(0)
        LINK_FILE.write_text(url + "\n", encoding="utf-8")
        print(f"ГОТОВО! Постоянная ссылка 24/7: {url}")
    return 0


def main() -> int:
    parser = argparse.ArgumentParser(description="Free 24/7 Cloud Deploy for TeleFree")
    parser.add_argument("--dry-run", action="store_true")
    args = parser.parse_args()

    DATA_DIR.mkdir(parents=True, exist_ok=True)
    if args.dry_run:
        files = collect_deploy_files()
        print(f"[TeleFree Cloud DRY-RUN] Collected {len(files)} files cleanly (render.yaml/Dockerfile ready).")
        return 0

    print("====================================================================")
    print("  TeleFree - БЕСПЛАТНЫЙ 24/7 облачный запуск (БЕЗ карты, ПК не нужен)")
    print("====================================================================")
    print("  [1] Render.com  - 750 ч/мес бесплатно НАВСЕГДА (пуш через Python -> 1 клик)")
    print("  [2] Railway.com - прямой деплой прямо из папки (без GitHub; 30д $5 триал + Free)")
    print("====================================================================")
    ch = input("Выберите вариант (1 или 2, Enter = 1): ").strip() or "1"
    if ch == "2":
        return deploy_railway_direct()
    return deploy_render_via_github()


if __name__ == "__main__":
    raise SystemExit(main())
