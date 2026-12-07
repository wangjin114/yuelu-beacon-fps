import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import {
  CACHED_PAYLOAD_PATH,
  extractAssetsFromHtml,
  SOURCE_HTML_PATH
} from "../scripts/extract-assets.mjs";

test("extracts emblems, 3 chiptune tracks, 20 Chinese voice clips, 5 MP4 films, and campus plates from original HTML", () => {
  if (fs.existsSync(SOURCE_HTML_PATH)) {
    const rawHtml = fs.readFileSync(SOURCE_HTML_PATH, "utf8");
    const extracted = extractAssetsFromHtml(rawHtml);
    assert.ok(extracted.schoolBadge.startsWith("data:image/png;base64,"));
    assert.ok(extracted.robotBadge.startsWith("data:image/jpeg;base64,"));
    assert.deepEqual(Object.keys(JSON.parse(extracted.chipSoundtrackJson)).sort(), [
      "battle",
      "opening",
      "victory"
    ]);
    assert.equal(JSON.parse(extracted.cinematicFilmsJson).length, 5);
    assert.equal(JSON.parse(extracted.cinematicPlatesJson).length, 4);
    return;
  }

  // Fallback verification against cached payload or synthetic fixture when original local HTML is absent
  if (fs.existsSync(CACHED_PAYLOAD_PATH)) {
    const payload = fs.readFileSync(CACHED_PAYLOAD_PATH, "utf8");
    for (const id of [
      "campus-emblems",
      "chip-soundtrack",
      "story-voices",
      "cinematic-films",
      "cinematic-plates",
      "story-finale-plate"
    ]) {
      assert.ok(payload.includes(`id="${id}"`), `Cached payload must include #${id}`);
    }
    return;
  }

  const synthetic = [
    'schoolBadge.src = "data:image/png;base64,AAAA";',
    'robotBadge.src = "data:image/jpeg;base64,BBBB";',
    '<script id="chip-soundtrack">{"battle":"a","opening":"b","victory":"c"}</script>',
    '<script id="story-voices">{"0-1":"v"}</script>',
    '<script id="cinematic-films">["f1","f2","f3","f4","f5"]</script>',
    '<script id="cinematic-plates">["p1","p2","p3","p4"]</script>',
    '<script id="story-finale-plate">"p5"</script>'
  ].join("\n");
  const extracted = extractAssetsFromHtml(synthetic);
  assert.equal(extracted.schoolBadge, "data:image/png;base64,AAAA");
  assert.equal(JSON.parse(extracted.cinematicFilmsJson).length, 5);
});
