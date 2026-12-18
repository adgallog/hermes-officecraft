#!/usr/bin/env python3
"""Write a starting point for a custom sprite pack (docs/SPRITES.md): a manifest.json and a guide strip per action and direction.

    python tools/sprite_template.py <folder> [--w 32 --h 48] [--force]

Each strip is transparent, with a faint frame around every cell, a cross on the anchor (the seat or the feet of the bot) and the
number of the frame. Paint over it, delete the guides, keep the file names. Python standard library only; nothing outside <folder>
is written, and an existing file is kept unless --force is given.
"""

import argparse
import json
import struct
import sys
import zlib
from pathlib import Path

# action -> (frames recommended, directions, standing). The frames are the cycle of the procedural bot (one image = 260 ms).
ACTIONS: dict[str, tuple[int, tuple[str, ...], bool]] = {
    "working": (4, ("front", "back"), False), "waiting": (4, ("front", "back"), False), "active": (14, ("front", "back"), False),
    "stale": (1, ("front", "back"), False), "unknown": (1, ("front", "back"), False), "idle": (1, ("front", "back"), False),
    "sleep": (1, ("front", "back"), False), "new": (1, ("front", "back"), False),
    "queued": (1, ("front", "back"), True), "walk": (4, ("front", "back"), True),
    "foosball": (4, ("front", "back"), True), "coffee": (12, ("front", "back"), True),
    "sofa": (1, ("front",), False), "sit": (1, ("front", "back"), False),
    "nap": (1, ("front", "back"), False), "doze": (1, ("front", "back"), False),
    "eat": (12, ("front", "back"), False), "read": (12, ("front", "back"), False),
    "board": (12, ("front", "back"), False), "console": (12, ("front", "back"), False),
    "portrait": (1, ("front",), False),
}

# every guide has an alpha under 128: the engine treats it as empty, so a guide left in a strip never shows in the office
GRID = (110, 110, 120, 110)
CROSS = (255, 70, 70, 120)
WINDOW = (80, 200, 120, 120)
INK = (230, 230, 230, 120)

DIGITS = {
    "0": ("111", "101", "101", "101", "111"), "1": ("010", "110", "010", "010", "111"), "2": ("111", "001", "111", "100", "111"),
    "3": ("111", "001", "111", "001", "111"), "4": ("101", "101", "111", "001", "001"), "5": ("111", "100", "111", "001", "111"),
    "6": ("111", "100", "111", "101", "111"), "7": ("111", "001", "001", "001", "001"), "8": ("111", "101", "111", "101", "111"),
    "9": ("111", "101", "111", "001", "111"),
}


def write_png(path: Path, w: int, h: int, rgba: bytearray) -> None:
    def chunk(kind: bytes, data: bytes) -> bytes:
        return struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data) & 0xFFFFFFFF)
    rows = b"".join(b"\x00" + bytes(rgba[y * w * 4:(y + 1) * w * 4]) for y in range(h))
    data = b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 6, 0, 0, 0)) + chunk(b"IDAT", zlib.compress(rows, 9)) + chunk(b"IEND", b"")
    path.write_bytes(data)


def guide(frames: int, fw: int, fh: int, anchor: tuple[int, int], window: bool = False) -> tuple[int, bytearray]:
    w = fw * frames
    px = bytearray(w * fh * 4)

    def put(x: int, y: int, c: tuple[int, int, int, int]) -> None:
        if 0 <= x < w and 0 <= y < fh:
            px[(y * w + x) * 4:(y * w + x) * 4 + 4] = bytes(c)

    for f in range(frames):
        x0 = f * fw
        for x in range(fw):
            put(x0 + x, 0, GRID)
            put(x0 + x, fh - 1, GRID)
        for y in range(fh):
            put(x0, y, GRID)
            put(x0 + fw - 1, y, GRID)
        ax, ay = x0 + anchor[0], anchor[1]
        for d in range(-2, 3):
            put(ax + d, ay, CROSS)
            put(ax, ay + d, CROSS)
        if window:   # the part of the frame the inspector shows: 28 x 30, its bottom centre on the anchor
            wx0, wy0 = ax - 14, ay - 29
            for x in range(28):
                put(wx0 + x, wy0, WINDOW)
                put(wx0 + x, wy0 + 29, WINDOW)
            for y in range(30):
                put(wx0, wy0 + y, WINDOW)
                put(wx0 + 27, wy0 + y, WINDOW)
        for i, ch in enumerate(str(f + 1)):   # the number of the frame, 1-based, in the top left corner
            for gy, row in enumerate(DIGITS[ch]):
                for gx, bit in enumerate(row):
                    if bit == "1":
                        put(x0 + 2 + i * 4 + gx, 2 + gy, INK)
    return w, px


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description="Write a manifest.json and a guide strip per action for a custom sprite pack.")
    ap.add_argument("folder", type=Path, help="the folder of the pack: <Hermes root>/officecraft-sprites/<profile>")
    ap.add_argument("--w", type=int, default=32, help="frame width in pixels (default 32)")
    ap.add_argument("--h", type=int, default=48, help="frame height in pixels (default 48)")
    ap.add_argument("--force", action="store_true", help="overwrite files that already exist")
    args = ap.parse_args(argv)
    if not (1 <= args.w <= 128 and 1 <= args.h <= 128):
        print("--w and --h must be between 1 and 128", file=sys.stderr)
        return 2
    fw, fh = args.w, args.h
    feet = (fw // 2, fh - 2)             # standing: the floor under the bot
    seat = (fw // 2, max(fh - 8, 1))     # sitting: the seat point, with room under it for what the desk or the sofa hides
    args.folder.mkdir(parents=True, exist_ok=True)
    written: list[str] = []
    kept: list[str] = []

    def out(name: str, data: bytes | None = None, strip: tuple[int, bytearray] | None = None) -> None:
        path = args.folder / name
        if path.exists() and not args.force:
            kept.append(name)
            return
        if strip is not None:
            write_png(path, strip[0], fh, strip[1])
        else:
            path.write_bytes(data or b"")
        written.append(name)

    animations = {}
    for action, (frames, dirs, standing) in ACTIONS.items():
        anchor = feet if standing else seat
        for d in dirs:
            w, px = guide(frames, fw, fh, anchor, window=action == "portrait")
            out(f"{action}_{d}.png", strip=(w, px))
        if anchor != (fw // 2, fh - 1):
            animations[action] = {"anchor": list(anchor), "ticks": 1}
    manifest = {
        "version": 1,
        "frame": {"w": fw, "h": fh},
        "anchor": [fw // 2, fh - 1],
        "emissive": False,
        "bubble_y": -44,
        "animations": animations,
    }
    out("manifest.json", data=(json.dumps(manifest, indent=2) + "\n").encode())
    print(f"{args.folder}: {len(written)} written, {len(kept)} kept (use --force to overwrite)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
