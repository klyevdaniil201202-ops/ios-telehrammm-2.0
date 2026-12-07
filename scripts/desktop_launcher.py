"""Standalone Windows Desktop App window launcher for TeleFree (tdesktop style).

Launches TeleFree without browser tabs/address bar using an isolated Edge/Chrome
app-mode profile window, and generates a native Windows .ico from icon-192.png.
"""

from __future__ import annotations

import argparse
import os
import shutil
import struct
import subprocess
import sys
import time
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PNG_ICON = ROOT / "web" / "icons" / "icon-192.png"
ICO_ICON = ROOT / "web" / "icons" / "telefree.ico"
CLOUD_LINK_FILE = ROOT / "CLOUD_24_7_LINK.txt"


def ensure_windows_ico() -> Path | None:
    """Wrap the 192x192 PNG icon into a Vista+ Windows .ico container."""
    if ICO_ICON.exists() and ICO_ICON.stat().st_size > 100:
        return ICO_ICON
    if not PNG_ICON.exists():
        return None
    png_bytes = PNG_ICON.read_bytes()
    # ICONDIR (6 bytes) + ICONDIRENTRY (16 bytes) + raw PNG bytes
    # Width/height=0 means 256px or PNG-defined dimensions in Windows .ico
    header = struct.pack("<HHH", 0, 1, 1)
    entry = struct.pack(
        "<BBBBHHII",
        192,  # width
        192,  # height
        0,    # color palette
        0,    # reserved
        1,    # planes
        32,   # bpp
        len(png_bytes),
        6 + 16,  # offset
    )
    ICO_ICON.write_bytes(header + entry + png_bytes)
    return ICO_ICON


def find_app_browser() -> Path | None:
    candidates = [
        Path(os.environ.get("ProgramFiles(x86)", "")) / "Microsoft/Edge/Application/msedge.exe",
        Path(os.environ.get("ProgramFiles", "")) / "Microsoft/Edge/Application/msedge.exe",
        Path(os.environ.get("ProgramFiles", "")) / "Google/Chrome/Application/chrome.exe",
        Path(os.environ.get("ProgramFiles(x86)", "")) / "Google/Chrome/Application/chrome.exe",
    ]
    for c in candidates:
        if c.is_file():
            return c
    for name in ("msedge", "chrome"):
        found = shutil.which(name)
        if found:
            return Path(found)
    return None


def local_server_ready(base_url: str = "http://127.0.0.1:8000") -> bool:
    try:
        req = urllib.request.Request(f"{base_url.rstrip('/')}/api/health")
        with urllib.request.urlopen(req, timeout=1.5) as resp:
            return resp.status == 200
    except Exception:
        return False


def ensure_local_server() -> subprocess.Popen | None:
    if local_server_ready():
        return None
    py = ROOT / ".venv" / "Scripts" / "python.exe"
    if not py.exists():
        py = Path(sys.executable)
    env = os.environ.copy()
    env["TELEFREE_NO_BROWSER"] = "1"
    creationflags = getattr(subprocess, "CREATE_NO_WINDOW", 0)
    proc = subprocess.Popen(
        [str(py), str(ROOT / "run.py")],
        cwd=str(ROOT),
        env=env,
        creationflags=creationflags,
    )
    for _ in range(30):
        if local_server_ready():
            break
        time.sleep(0.5)
    return proc


def create_desktop_shortcut(target_url: str = "") -> Path:
    ico = ensure_windows_ico()
    desktop = Path(os.environ.get("USERPROFILE", str(Path.home()))) / "Desktop"
    lnk_path = desktop / "TeleFree Desktop.lnk"
    bat_target = ROOT / "TeleFree Desktop.bat"
    args_str = f'--url "{target_url}"' if target_url else ""
    ico_str = str(ico or "")
    ps_cmd = (
        "$ws = New-Object -ComObject WScript.Shell; "
        f"$sc = $ws.CreateShortcut('{str(lnk_path).replace(chr(39), chr(39)*2)}'); "
        f"$sc.TargetPath = '{str(bat_target).replace(chr(39), chr(39)*2)}'; "
        f"$sc.Arguments = '{args_str.replace(chr(39), chr(39)*2)}'; "
        f"$sc.WorkingDirectory = '{str(ROOT).replace(chr(39), chr(39)*2)}'; "
        + (f"$sc.IconLocation = '{ico_str.replace(chr(39), chr(39)*2)},0'; " if ico_str else "")
        + "$sc.Description = 'TeleFree Messenger Desktop'; "
        + "$sc.Save()"
    )
    subprocess.check_call(["powershell", "-NoProfile", "-Command", ps_cmd])
    return lnk_path


def main() -> int:
    parser = argparse.ArgumentParser(description="Launch TeleFree in standalone Windows app window")
    parser.add_argument("--url", default="", help="Optional remote TeleFree URL (e.g. Render/Railway 24/7 URL)")
    parser.add_argument("--shortcut", action="store_true", help="Create Windows Desktop shortcut .lnk")
    parser.add_argument("--dry-run", action="store_true", help="Verify .ico, browser path, and exit cleanly")
    args = parser.parse_args()

    ico = ensure_windows_ico()
    browser = find_app_browser()

    if args.shortcut:
        lnk = create_desktop_shortcut(args.url.strip())
        print(f"[TeleFree Desktop] Ярлык создан на рабочем столе: {lnk}")
        return 0

    if args.dry_run:
        print(f"[TeleFree Desktop DRY-RUN] ico={ico} ({ico.stat().st_size if ico else 0} bytes), browser={browser}")
        if not browser:
            return 1
        return 0

    target_url = args.url.strip()
    server_proc = None
    if not target_url:
        server_proc = ensure_local_server()
        target_url = "http://127.0.0.1:8000"

    if not browser:
        import webbrowser
        print("[TeleFree Desktop] Edge/Chrome не найден, открываю в стандартном браузере...")
        webbrowser.open(target_url)
        return 0

    profile_dir = Path(os.environ.get("LOCALAPPDATA", str(ROOT / "data"))) / "TeleFreeDesktopProfile"
    profile_dir.mkdir(parents=True, exist_ok=True)

    cmd = [
        str(browser),
        f"--app={target_url}",
        f"--user-data-dir={profile_dir}",
        "--window-size=1180,780",
        "--no-first-run",
        "--no-default-browser-check",
    ]
    print(f"[TeleFree Desktop] Открываю отдельное окно приложения ({target_url})...")
    subprocess.Popen(cmd, cwd=str(ROOT))

    # If we started the local server ourselves, keep running cleanly or detach cleanly
    if server_proc is not None:
        print("[TeleFree Desktop] Локальный сервер TeleFree запущен в фоне.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
