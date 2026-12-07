import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

const PROJECT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DIST_HTML = path.join(PROJECT_ROOT, "dist", "解放湖大（第一人称版·使命召唤风）.html");

test("standalone offline HTML bundle exists, has zero external asset links, valid JSON blocks, and valid JS syntax", () => {
  assert.equal(fs.existsSync(DIST_HTML), true, `Expected bundled HTML at ${DIST_HTML}`);
  const stat = fs.statSync(DIST_HTML);
  assert.ok(
    stat.size > 10 * 1024 * 1024,
    `Expected standalone HTML > 10 MB with embedded media + Three.js, got ${stat.size} bytes`
  );

  const html = fs.readFileSync(DIST_HTML, "utf8");

  // 1. No unreplaced template placeholders
  assert.equal(html.includes("<!--__INLINE_STYLES__-->"), false);
  assert.equal(html.includes("<!--__ASSETS_PAYLOAD__-->"), false);
  assert.equal(html.includes("<!--__INLINE_SCRIPT__-->"), false);

  // 2. Zero external network resource attributes (src="http...", href="http...", url(http...))
  const externalAttrMatches = html.match(/\b(?:src|href)\s*=\s*["']\s*(?:https?:)?\/\//gi) ?? [];
  assert.deepEqual(externalAttrMatches, [], "Standalone HTML must not load external HTTP/HTTPS src or href");
  const externalCssUrlMatches = html.match(/url\(\s*["']?\s*(?:https?:)?\/\//gi) ?? [];
  assert.deepEqual(externalCssUrlMatches, [], "Standalone HTML CSS must not reference external URLs");

  // 3. All 6 embedded JSON media payload blocks exist and parse cleanly
  const requiredJsonIds = [
    "campus-emblems",
    "chip-soundtrack",
    "story-voices",
    "cinematic-films",
    "cinematic-plates",
    "story-finale-plate"
  ];
  for (const id of requiredJsonIds) {
    const idAttr = `id="${id}"`;
    const attrIdx = html.indexOf(idAttr);
    assert.ok(attrIdx !== -1, `Missing JSON block #${id}`);
    const openEnd = html.indexOf(">", attrIdx);
    assert.ok(openEnd !== -1, `Malformed opening tag for #${id}`);
    const contentStart = openEnd + 1;
    const endIdx = html.indexOf("</script>", contentStart);
    assert.ok(endIdx > contentStart, `Unclosed JSON block #${id}`);
    const rawJson = html.slice(contentStart, endIdx);
    const parsed = JSON.parse(rawJson);
    assert.ok(parsed !== null && parsed !== undefined, `Empty parsed JSON for #${id}`);
  }

  // 4. Main inline application script at end of body is substantial and syntactically valid JS
  const lastScriptOpen = html.lastIndexOf("<script>");
  assert.ok(lastScriptOpen !== -1, "Missing main inline <script> tag");
  const jsStart = lastScriptOpen + "<script>".length;
  const lastScriptClose = html.indexOf("</script>", jsStart);
  assert.ok(lastScriptClose > jsStart, "Unclosed main inline <script> tag");

  // Ensure there isn't a second stray </script> after lastScriptClose (which would mean unescaped </script> truncated the bundle!)
  const trailingScriptClose = html.indexOf("</script>", lastScriptClose + "</script>".length);
  assert.equal(trailingScriptClose, -1, "Detected premature </script> truncation inside inline bundle");

  const inlineJs = html.slice(jsStart, lastScriptClose);
  assert.ok(inlineJs.length > 350_000, `Expected bundled JS > 350 KB, got ${inlineJs.length} chars`);

  // Syntax check via V8 vm.Script compilation (does not execute DOM code, strictly validates full JS AST)
  assert.doesNotThrow(() => {
    new vm.Script(inlineJs, { filename: "standalone-bundle.js" });
  });
});
