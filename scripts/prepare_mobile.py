"""Prepare mobile/www bundle from web/ for Capacitor Android & iOS builds."""

from __future__ import annotations

import json
import os
import shutil
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
WEB_DIR = ROOT / "web"
WWW_DIR = ROOT / "mobile" / "www"


def main() -> None:
    if WWW_DIR.exists():
        shutil.rmtree(WWW_DIR)
    WWW_DIR.mkdir(parents=True, exist_ok=True)

    static_dst = WWW_DIR / "static"
    shutil.copytree(WEB_DIR, static_dst)

    for top_file in ("index.html", "manifest.webmanifest", "sw.js"):
        src = WEB_DIR / top_file
        if src.exists():
            shutil.copy2(src, WWW_DIR / top_file)

    default_server = os.getenv("TELEFREE_SERVER_URL", "").strip().rstrip("/")
    if default_server:
        index_path = WWW_DIR / "index.html"
        html = index_path.read_text(encoding="utf-8")
        injection = f"<script>window.__TELEFREE_DEFAULT_SERVER__ = {json.dumps(default_server)};</script>\n</head>"
        html = html.replace("</head>", injection, 1)
        index_path.write_text(html, encoding="utf-8")

    print("Prepared mobile/www from web/ (default server:", default_server or "user-configured", ")")


if __name__ == "__main__":
    main()
