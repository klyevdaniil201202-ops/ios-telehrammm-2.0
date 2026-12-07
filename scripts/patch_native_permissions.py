"""Patch AndroidManifest.xml and iOS Info.plist with mic/camera permissions."""

from __future__ import annotations

import plistlib
import sys
import xml.etree.ElementTree as ET
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
ANDROID_MANIFEST = ROOT / "mobile" / "android" / "app" / "src" / "main" / "AndroidManifest.xml"
IOS_PLIST = ROOT / "mobile" / "ios" / "App" / "App" / "Info.plist"
ANDROID_NS = "http://schemas.android.com/apk/res/android"


def patch_android() -> None:
    if not ANDROID_MANIFEST.exists():
        raise FileNotFoundError(f"Missing {ANDROID_MANIFEST}")
    ET.register_namespace("android", ANDROID_NS)
    tree = ET.parse(ANDROID_MANIFEST)
    root = tree.getroot()

    needed = [
        "android.permission.INTERNET",
        "android.permission.RECORD_AUDIO",
        "android.permission.CAMERA",
        "android.permission.MODIFY_AUDIO_SETTINGS",
    ]
    existing = {
        elem.attrib.get(f"{{{ANDROID_NS}}}name")
        for elem in root.findall("uses-permission")
    }
    for perm in needed:
        if perm not in existing:
            el = ET.Element("uses-permission")
            el.set(f"{{{ANDROID_NS}}}name", perm)
            root.append(el)

    app_el = root.find("application")
    if app_el is not None:
        app_el.set(f"{{{ANDROID_NS}}}usesCleartextTraffic", "true")

    tree.write(ANDROID_MANIFEST, encoding="utf-8", xml_declaration=True)
    print("Patched AndroidManifest.xml permissions.")


def _resize_png(src: Path, dst: Path, size: int) -> None:
    import shutil
    import subprocess
    import sys

    if sys.platform == "darwin" and shutil.which("sips"):
        subprocess.run(
            ["sips", "-z", str(size), str(size), str(src), "--out", str(dst)],
            check=True,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )
        return
    try:
        from PIL import Image

        with Image.open(src) as img:
            img.convert("RGBA").resize((size, size), Image.Resampling.LANCZOS).save(dst, "PNG")
        return
    except Exception:
        pass
    shutil.copy2(src, dst)


def _patch_ios_app_icon(ios_plist_path: Path) -> None:
    import json

    icon_src = ROOT / "web" / "icons" / "icon-512.png"
    appicon_dir = ios_plist_path.parent / "Assets.xcassets" / "AppIcon.appiconset"
    if not icon_src.exists() or not appicon_dir.exists():
        return

    contents_file = appicon_dir / "Contents.json"
    if not contents_file.exists():
        _resize_png(icon_src, appicon_dir / "AppIcon-512@2x.png", 1024)
        return

    try:
        contents = json.loads(contents_file.read_text(encoding="utf-8"))
    except Exception:
        _resize_png(icon_src, appicon_dir / "AppIcon-512@2x.png", 1024)
        return

    images = contents.get("images") or []
    patched_any = False
    for idx, entry in enumerate(images):
        if not isinstance(entry, dict):
            continue
        size_str = str(entry.get("size") or "512x512")
        scale_str = str(entry.get("scale") or "2x").rstrip("x")
        try:
            base_px = float(size_str.split("x")[0])
            scale_px = float(scale_str or "1")
            target_px = max(16, int(round(base_px * scale_px)))
        except Exception:
            target_px = 1024
        filename = entry.get("filename") or f"AppIcon-{idx}-{target_px}.png"
        entry["filename"] = filename
        _resize_png(icon_src, appicon_dir / filename, target_px)
        patched_any = True

    if patched_any:
        contents_file.write_text(json.dumps(contents, indent=2), encoding="utf-8")


def patch_ios(ios_plist: Path | None = None) -> None:
    plist_path = ios_plist or IOS_PLIST
    if not plist_path.exists():
        raise FileNotFoundError(f"Missing {plist_path}")
    with plist_path.open("rb") as f:
        data = plistlib.load(f)

    data["NSCameraUsageDescription"] = "TeleFree uses the camera for video messages, round video notes, and calls."
    data["NSMicrophoneUsageDescription"] = "TeleFree uses the microphone for voice messages, video notes, and calls."
    data["NSPhotoLibraryUsageDescription"] = "TeleFree needs photo library access to send photos and videos."
    data["NSPhotoLibraryAddUsageDescription"] = "TeleFree needs permission to save photos and videos."
    data["NSAppTransportSecurity"] = {"NSAllowsArbitraryLoads": True}
    bg_modes = list(data.get("UIBackgroundModes") or [])
    for mode in ("audio", "voip"):
        if mode not in bg_modes:
            bg_modes.append(mode)
    data["UIBackgroundModes"] = bg_modes
    data["ITSAppUsesNonExemptEncryption"] = False
    data["UIViewControllerBasedStatusBarAppearance"] = True

    with plist_path.open("wb") as f:
        plistlib.dump(data, f)
    _patch_ios_app_icon(plist_path)
    print("Patched iOS Info.plist permissions and AppIcon.")


if __name__ == "__main__":
    target = sys.argv[1] if len(sys.argv) > 1 else ""
    if target == "android":
        patch_android()
    elif target == "ios":
        patch_ios()
    else:
        raise SystemExit("Usage: patch_native_permissions.py [android|ios]")
