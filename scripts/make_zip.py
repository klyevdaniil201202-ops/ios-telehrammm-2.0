"""Create clean downloadable zip archive telefree_ready.zip without .venv/cache/db."""

from __future__ import annotations

import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT_ZIP = ROOT.parent / "telefree_ready.zip"
EXCLUDE_DIRS = {".venv", "__pycache__", ".pytest_cache", "data", "node_modules", "www", "android", "ios"}


def main() -> None:
    if OUT_ZIP.exists():
        OUT_ZIP.unlink()

    count = 0
    with zipfile.ZipFile(OUT_ZIP, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        for path in sorted(ROOT.rglob("*")):
            if not path.is_file():
                continue
            rel = path.relative_to(ROOT)
            if any(part in EXCLUDE_DIRS for part in rel.parts):
                continue
            if path.suffix in {".pyc", ".db"} or path.name == ".env":
                continue
            zf.write(path, arcname=str(Path("telefree") / rel))
            count += 1

    print(f"Created {OUT_ZIP} with {count} files ({OUT_ZIP.stat().st_size} bytes)")


if __name__ == "__main__":
    main()
