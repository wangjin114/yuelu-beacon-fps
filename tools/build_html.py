"""Produce the root index.html from the new draft's markup and styles.

The draft keeps its media as base64 payloads and its data as JSON script tags.
Both are already available as files under `assets/` and as typed tables under
`src/app/`, so this tool strips them, rewrites the three inlined images to asset
URLs and appends the compiled module entry point.
"""

from __future__ import annotations

import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DRAFT = ROOT / "draft" / "newversion" / "new.html"
TARGET = ROOT / "index.html"

IMAGE = re.compile(r"【长字符串已提取：draft/newversion/长字符串_(\d+)\.txt，长度 \d+ 字符】")

# Payload number -> asset URL, for the three images referenced by the markup.
IMAGES = {
    "001": "assets/images/school-emblem.jpg",
    "005": "assets/images/csu-wordmark.png",
    "006": "assets/images/csu-wordmark.png",
    "036": "assets/images/csu-wordmark.png",
    "037": "assets/images/school-emblem.jpg",
}


def main() -> None:
    html = DRAFT.read_text(encoding="utf-8")

    def swap(match: re.Match[str]) -> str:
        number = match.group(1)
        if number not in IMAGES:
            raise SystemExit(f"unmapped payload in markup: {number}")
        return IMAGES[number]

    # Data blocks and the inline game script are replaced by the TS modules.
    html, json_count = re.subn(
        r'\s*<script type="application/json"[^>]*>[\s\S]*?</script>', "", html)
    html, script_count = re.subn(r'\s*<script>[\s\S]*?</script>', "", html)
    if json_count != 5 or script_count != 3:
        raise SystemExit(f"unexpected script counts: json={json_count}, inline={script_count}")

    # The three markup images are decoded files now.
    html, replaced = IMAGE.subn(swap, html)

    # Jump moved from the space bar to W.
    html = html.replace('A / D 移动，空格跳跃，按住 S 趴下。', 'A / D 移动，W 跳跃，按住 S 趴下。')
    html = html.replace('<kbd>Space</kbd> 跳跃', '<kbd>W</kbd> 跳跃')

    # Monochrome page shell: the lobby is black and white, so is the backdrop.
    html = html.replace(
        "</head>",
        '  <style id="mono-theme">\n'
        '    html, body { background: #000; }\n'
        '    .screen { background: #000; }\n'
        '    .overlay { background: #000000b8; }\n'
        '  </style>\n</head>')

    html = html.replace(
        "</body>",
        '  <script defer src="./vendor/peerjs.min.js"></script>\n'
        '  <script defer src="./output/game.js"></script>\n</body>')
    TARGET.write_text(html, encoding="utf-8")
    print(f"wrote index.html ({len(html)} chars); {replaced} image urls; "
          f"removed {json_count} data blocks and {script_count} inline scripts")


if __name__ == "__main__":
    main()
