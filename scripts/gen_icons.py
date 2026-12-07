"""Generate crisp PNG Telegram-style icons using pure Python (no external deps)."""

from __future__ import annotations

import struct
import zlib
from pathlib import Path


def _write_png(path: Path, width: int, height: int, rgba: bytes) -> None:
    def chunk(tag: bytes, data: bytes) -> bytes:
        return (
            struct.pack(">I", len(data))
            + tag
            + data
            + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)
        )

    raw_rows = bytearray()
    stride = width * 4
    for y in range(height):
        raw_rows.append(0)
        raw_rows.extend(rgba[y * stride : (y + 1) * stride])

    ihdr = struct.pack(">IIBBBBB", width, height, 8, 6, 0, 0, 0)
    idat = zlib.compress(bytes(raw_rows), 9)
    png_bytes = (
        b"\x89PNG\r\n\x1a\n"
        + chunk(b"IHDR", ihdr)
        + chunk(b"IDAT", idat)
        + chunk(b"IEND", b"")
    )
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(png_bytes)


def _point_in_triangle(px: float, py: float, a: tuple[float, float], b: tuple[float, float], c: tuple[float, float]) -> bool:
    def sign(p1, p2, p3):
        return (p1[0] - p3[0]) * (p2[1] - p3[1]) - (p2[0] - p3[0]) * (p1[1] - p3[1])

    d1 = sign((px, py), a, b)
    d2 = sign((px, py), b, c)
    d3 = sign((px, py), c, a)
    has_neg = (d1 < 0) or (d2 < 0) or (d3 < 0)
    has_pos = (d1 > 0) or (d2 > 0) or (d3 > 0)
    return not (has_neg and has_pos)


def render_icon(size: int, out_path: Path) -> None:
    buf = bytearray(size * size * 4)
    # Normalized paper plane vertices (0..1)
    p_tip = (0.78, 0.25)
    p_left = (0.18, 0.49)
    p_bottom = (0.64, 0.78)
    p_tail = (0.43, 0.61)
    p_wing_mid = (0.40, 0.56)

    for y in range(size):
        ny = (y + 0.5) / size
        r_bg = int(55 + (30 - 55) * ny)
        g_bg = int(174 + (150 - 174) * ny)
        b_bg = int(226 + (200 - 226) * ny)
        for x in range(size):
            nx = (x + 0.5) / size
            in_plane = (
                _point_in_triangle(nx, ny, p_left, p_tip, p_wing_mid)
                or _point_in_triangle(nx, ny, p_wing_mid, p_tip, p_bottom)
                or _point_in_triangle(nx, ny, p_wing_mid, p_bottom, p_tail)
            )
            idx = (y * size + x) * 4
            if in_plane:
                # Subtle shadow crease on inner fold
                if _point_in_triangle(nx, ny, p_wing_mid, p_tip, p_tail):
                    buf[idx : idx + 4] = bytes((216, 236, 248, 255))
                else:
                    buf[idx : idx + 4] = bytes((255, 255, 255, 255))
            else:
                buf[idx : idx + 4] = bytes((r_bg, g_bg, b_bg, 255))

    _write_png(out_path, size, size, bytes(buf))


if __name__ == "__main__":
    icons_dir = Path(__file__).resolve().parent.parent / "web" / "icons"
    render_icon(192, icons_dir / "icon-192.png")
    render_icon(512, icons_dir / "icon-512.png")
    print("Generated icons in", icons_dir)
