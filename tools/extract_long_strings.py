"""Split oversized strings out of an HTML file, including inline JS and CSS.

The script reads the source itself and only reports counts/paths on stdout; it
never prints payload text.  Every long literal (JS string/template literal,
HTML attribute value, or bare base64-looking run) is written verbatim to
``draft/long_<n>.txt``-style files, numbered in document order.  The source is
left untouched: a sanitized copy with Chinese path hints in place of the
payloads is written next to it.  Use ``--in-place`` to overwrite the source.

Payload files keep the exact original characters (including the surrounding
quote/backtick when the payload was a string literal), so no decoding or other
conversion is performed and the operation is reversible.

Usage:
    python tools/extract_long_strings.py
    python tools/extract_long_strings.py draft/newversion/新版.html --min-length 800
    python tools/extract_long_strings.py --in-place
"""

from __future__ import annotations

import argparse
import re
from dataclasses import dataclass
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DEFAULT_SOURCE = ROOT / "draft" / "newversion" / "新版.html"
DEFAULT_MIN_LENGTH = 1000

QUOTES = frozenset("\"'`")
TAG_NAME = re.compile(r"[A-Za-z][A-Za-z0-9:._-]*")
RAW_END = re.compile(r"</(?:script|style)\s*>", re.IGNORECASE)
REGEX_PREFIX = frozenset("(,=:[!&|?{};+-*%~<>\n")


@dataclass(frozen=True)
class Token:
    start: int
    end: int
    quote: str | None
    raw: str


def scan_quoted(text: str, start: int, limit: int, quote: str,
                min_length: int, out: list[Token]) -> int:
    """Consume one quoted/template literal and return the index after it."""
    i = start + 1
    while i < limit:
        ch = text[i]
        if ch == "\\":
            i += 2
            continue
        if ch == quote:
            end = i + 1
            if end - start - 2 >= min_length:
                out.append(Token(start, end, quote, text[start:end]))
            return end
        i += 1
    return limit  # unterminated literal: leave it alone


def scan_script(text: str, start: int, limit: int,
                min_length: int, out: list[Token]) -> None:
    """Scan inline JS/CSS, skipping comments and regex literals."""
    i = start
    previous = ""
    while i < limit:
        ch = text[i]
        if ch.isspace():
            i += 1
            continue
        if text.startswith("//", i):
            newline = text.find("\n", i + 2, limit)
            i = limit if newline < 0 else newline + 1
            continue
        if text.startswith("/*", i):
            close = text.find("*/", i + 2, limit)
            i = limit if close < 0 else close + 2
            continue
        if ch in QUOTES:
            i = scan_quoted(text, i, limit, ch, min_length, out)
            previous = "x"
            continue
        if ch == "/" and previous in REGEX_PREFIX:
            j = i + 1
            in_class = False
            while j < limit:
                current = text[j]
                if current == "\\":
                    j += 2
                    continue
                if current == "[":
                    in_class = True
                elif current == "]":
                    in_class = False
                elif current == "/" and not in_class:
                    j += 1
                    while j < limit and text[j].isalpha():
                        j += 1
                    break
                elif current == "\n":
                    break
                j += 1
            i = j
            previous = "/"
            continue
        previous = ch
        i += 1


def scan_tag(text: str, start: int, limit: int,
             min_length: int, out: list[Token]) -> None:
    """Scan a single <tag ...> header for quoted attribute values."""
    i = start
    while i < limit:
        if text[i] in QUOTES:
            i = scan_quoted(text, i, limit, text[i], min_length, out)
        else:
            i += 1


def scan_document(text: str, min_length: int, out: list[Token],
                  comments: list[tuple[int, int]]) -> None:
    """Walk the HTML, dispatching script/style bodies to the JS scanner."""
    n = len(text)
    i = 0
    raw_tag: str | None = None
    while i < n:
        if raw_tag:
            match = RAW_END.search(text, i)
            stop = match.start() if match else n
            scan_script(text, i, stop, min_length, out)
            i = stop
            raw_tag = None
            continue
        if text.startswith("<!--", i):
            close = text.find("-->", i + 4)
            stop = n if close < 0 else close + 3
            comments.append((i, stop))
            i = stop
            continue
        if text[i] != "<":
            i += 1
            continue

        j = i + 1
        closing = j < n and text[j] == "/"
        if closing:
            j += 1
        match = TAG_NAME.match(text, j)
        tag = match.group(0).lower() if match else ""

        k = j
        quote = None
        while k < n:
            ch = text[k]
            if quote:
                if ch == quote:
                    quote = None
            elif ch in ("\"", "'"):
                quote = ch
            elif ch == ">":
                break
            k += 1
        tag_end = min(k + 1, n)
        scan_tag(text, i, tag_end, min_length, out)
        self_closing = tag_end >= 2 and text[tag_end - 2] == "/"
        i = tag_end
        if tag in ("script", "style") and not closing and not self_closing:
            raw_tag = tag


def scan_bare(text: str, min_length: int, out: list[Token],
              skip: list[tuple[int, int]]) -> None:
    """Catch unquoted payloads (e.g. url(data:...;base64,AAA...))."""
    pattern = re.compile(r"[A-Za-z0-9+/=_%\-]{" + str(min_length) + r",}")
    for match in pattern.finditer(text):
        start, end = match.span()
        if any(s < end and e > start for s, e in skip):
            continue
        out.append(Token(start, end, None, text[start:end]))


def read_text(path: Path) -> tuple[str, str]:
    data = path.read_bytes()
    for encoding in ("utf-8", "gb18030"):
        try:
            return data.decode(encoding), encoding
        except UnicodeDecodeError:
            continue
    return data.decode("utf-8", errors="replace"), "utf-8"


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("source", nargs="?", type=Path, default=DEFAULT_SOURCE,
                        help="HTML file to split (default: draft/新版.html)")
    parser.add_argument("--min-length", type=int, default=DEFAULT_MIN_LENGTH,
                        help="minimum payload length in characters (default: 1000)")
    parser.add_argument("--output", type=Path, default=None,
                        help="sanitized HTML path (default: <name>_已提取.html)")
    parser.add_argument("--in-place", action="store_true",
                        help="overwrite the source instead of writing a copy")
    args = parser.parse_args()

    if args.min_length < 1:
        parser.error("--min-length must be positive")

    source = args.source.resolve()
    text, encoding = read_text(source)

    tokens: list[Token] = []
    comments: list[tuple[int, int]] = []
    scan_document(text, args.min_length, tokens, comments)
    skip = comments[:] + [(token.start, token.end) for token in tokens]
    scan_bare(text, args.min_length, tokens, skip)
    tokens.sort(key=lambda token: token.start)

    payload_dir = source.parent
    # Remove only the numbered files produced by earlier runs so that a smaller
    # extraction does not leave stale payloads behind.
    for stale in payload_dir.glob("长字符串_*.txt"):
        stale.unlink()
    pieces: list[str] = []
    cursor = 0
    for number, token in enumerate(tokens, 1):
        filename = f"长字符串_{number:03d}.txt"
        target = payload_dir / filename
        with target.open("w", encoding="utf-8", newline="") as handle:
            handle.write(token.raw)

        relative_dir = payload_dir.relative_to(ROOT).as_posix()
        hint = f"【长字符串已提取：{relative_dir}/{filename}，长度 {len(token.raw)} 字符】"
        replacement = token.quote + hint + token.quote if token.quote else hint
        pieces.append(text[cursor:token.start])
        pieces.append(replacement)
        cursor = token.end
        print(f"{filename}  {len(token.raw):>9} 字符  偏移 {token.start}")
    pieces.append(text[cursor:])

    if args.in_place:
        destination = source
    else:
        destination = args.output or source.with_name(
            source.stem + "_已提取" + source.suffix
        )
    with destination.open("w", encoding=encoding, newline="") as handle:
        handle.write("".join(pieces))

    total = sum(len(token.raw) for token in tokens)
    print(f"提取 {len(tokens)} 段，共 {total} 字符 -> {payload_dir.name}/长字符串_*.txt")
    print(f"已生成 {destination.relative_to(ROOT)}（原文件未改动）"
          if not args.in_place else f"已原位替换 {destination.relative_to(ROOT)}")


if __name__ == "__main__":
    main()
