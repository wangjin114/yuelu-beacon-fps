import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as esbuild from "esbuild";
import { SOURCE_HTML_PATH, extractAssetsFromHtml } from "./extract-assets.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const ASSETS_PAYLOAD_PATH = path.join(ROOT, "build", "assets-payload.html");
const TEMPLATE_PATH = path.join(ROOT, "src", "index.template.html");
const STYLES_PATH = path.join(ROOT, "src", "styles.css");
const DIST_DIR = path.join(ROOT, "dist");
const DIST_HTML_PATH = path.join(DIST_DIR, "解放湖大（第一人称版·使命召唤风）.html");

/**
 * Deterministic indexOf + slice token injector.
 * NEVER use String.prototype.replace / replaceAll with replacement strings on
 * multi-megabyte bundles because `$&` / `$'` patterns corrupt JS and base64!
 */
function injectPlaceholder(source, token, value) {
  const idx = source.indexOf(token);
  if (idx === -1) {
    throw new Error(`Missing template placeholder: ${token}`);
  }
  return source.slice(0, idx) + value + source.slice(idx + token.length);
}

async function buildStandaloneHtml() {
  // 1. Ensure embedded media assets payload exists
  let assetsPayloadHtml;
  if (fs.existsSync(ASSETS_PAYLOAD_PATH)) {
    assetsPayloadHtml = fs.readFileSync(ASSETS_PAYLOAD_PATH, "utf8");
  } else {
    const rawSource = fs.readFileSync(SOURCE_HTML_PATH, "utf8");
    const extracted = extractAssetsFromHtml(rawSource);
    fs.mkdirSync(path.dirname(ASSETS_PAYLOAD_PATH), { recursive: true });
    fs.writeFileSync(ASSETS_PAYLOAD_PATH, extracted.payloadHtml, "utf8");
    assetsPayloadHtml = extracted.payloadHtml;
  }

  // 2. Bundle TypeScript + Three.js into self-contained browser IIFE
  const result = await esbuild.build({
    entryPoints: [path.join(ROOT, "src", "main.ts")],
    bundle: true,
    loader: { ".webp": "dataurl" },
    format: "iife",
    platform: "browser",
    target: ["es2022"],
    minify: true,
    write: false,
    legalComments: "none"
  });

  const rawBundleJs = result.outputFiles[0].text;
  // Escape any literal </script> via split+join (100% immune to $-pattern expansion)
  const safeBundleJs = rawBundleJs.split("</script>").join("<\\/script>");

  // 3. Read CSS & HTML template and assemble via slice concatenation
  const stylesCss = fs.readFileSync(STYLES_PATH, "utf8");
  const templateHtml = fs.readFileSync(TEMPLATE_PATH, "utf8");

  let finalHtml = injectPlaceholder(templateHtml, "<!--__INLINE_STYLES__-->", stylesCss);
  finalHtml = injectPlaceholder(finalHtml, "<!--__ASSETS_PAYLOAD__-->", assetsPayloadHtml);
  finalHtml = injectPlaceholder(finalHtml, "<!--__INLINE_SCRIPT__-->", safeBundleJs);

  fs.mkdirSync(DIST_DIR, { recursive: true });
  fs.writeFileSync(DIST_HTML_PATH, finalHtml, "utf8");

  const sizeMb = (fs.statSync(DIST_HTML_PATH).size / (1024 * 1024)).toFixed(2);
  console.log(`Built standalone FPS HTML: ${DIST_HTML_PATH} (${sizeMb} MB)`);
}

buildStandaloneHtml().catch(err => {
  console.error(err);
  process.exit(1);
});
