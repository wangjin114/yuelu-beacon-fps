"""Decode the base64 payloads shipped with the new draft into `assets/`.

`draft/newversion/new.html` keeps its media as base64 in numbered text files.
This tool maps every payload to a tidy destination, verifies the real file type
from its magic bytes and skips byte-identical duplicates.

Run with `npm run assets`.
"""

from __future__ import annotations

import base64
import hashlib
import pathlib
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
SOURCE = ROOT / "draft" / "newversion"
TARGET = ROOT / "assets"

SIGNATURES: list[tuple[bytes, str]] = [
    (b"\xff\xd8\xff", ".jpg"),
    (b"\x89PNG\r\n\x1a\n", ".png"),
    (b"RIFF", ".webp"),
    (b"ID3", ".mp3"),
    (b"\xff\xfb", ".mp3"),
    (b"\xff\xf3", ".mp3"),
]

# Payload number -> destination relative to assets/.
LAYOUT: dict[str, str] = {
    "001": "images/school-emblem.jpg",
    "002": "audio/chip-opening.mp3",
    "003": "audio/chip-battle.mp3",
    "004": "audio/chip-victory.mp3",
    "005": "images/csu-wordmark.png",
    "006": "images/csu-badge.png",
    "007": "video/story-1.mp4",
    "008": "video/story-2.mp4",
    "009": "video/story-3.mp4",
    "010": "video/story-4.mp4",
    "011": "video/story-5.mp4",
    "012": "images/plate-1.webp",
    "013": "images/plate-2.webp",
    "014": "images/plate-3.webp",
    "015": "images/plate-4.webp",
    "035": "images/plate-finale.webp",
    # 005 / 006 / 036 and 001 / 037 are the same artwork.
    "036": "images/csu-badge.png",
    "037": "images/school-emblem.jpg",
}

VOICE_KEYS = [
    "0-1", "0-2", "0-3",
    "1-0", "1-1", "1-2", "1-3",
    "2-0", "2-1", "2-2", "2-3",
    "3-0", "3-1", "3-2", "3-3",
    "4-0", "4-1", "4-2", "4-3",
]
for offset, key in enumerate(VOICE_KEYS):
    LAYOUT[f"{16 + offset:03d}"] = f"audio/voice/{key}.mp3"


def payload(path: pathlib.Path) -> bytes:
    """Return the decoded bytes of one payload file."""
    text = path.read_text(encoding="utf-8", errors="ignore").strip()
    if len(text) >= 2 and text[0] == text[-1] and text[0] in "\"'":
        text = text[1:-1]
    if text.startswith("data:"):
        text = text.split(",", 1)[1]
    text = text.replace("\n", "").replace("\r", "")
    return base64.b64decode(text + "=" * (-len(text) % 4))


def sniff(blob: bytes) -> str:
    for magic, suffix in SIGNATURES:
        if blob.startswith(magic):
            return suffix
    if blob[4:8] == b"ftyp":
        return ".mp4"
    return ".bin"


def main() -> None:
    written: dict[str, str] = {}
    skipped = 0
    for number, relative in sorted(LAYOUT.items()):
        source = SOURCE / f"长字符串_{number}.txt"
        if not source.exists():
            raise SystemExit(f"missing payload: {source.name}")

        blob = payload(source)
        digest = hashlib.md5(blob).hexdigest()
        if digest in written:
            skipped += 1
            print(f"  = {source.name} -> same as {written[digest]}")
            continue

        destination = TARGET / relative
        destination.parent.mkdir(parents=True, exist_ok=True)
        destination.write_bytes(blob)
        written[digest] = relative

        guessed = sniff(blob)
        if destination.suffix and guessed != destination.suffix and guessed != ".bin":
            print(f"  ! {relative} looks like {guessed}", file=sys.stderr)

    print(f"decoded {len(written)} files, skipped {skipped} duplicates -> {TARGET}")


if __name__ == "__main__":
    main()
