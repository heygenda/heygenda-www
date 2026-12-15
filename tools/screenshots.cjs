// Adds a paired marketing capture to config/screenshots.json (AL1-SPEC-0014 §9).
//
//   node tools/screenshots.cjs <id> <theme> <capture.png> --source "<repo@commit>" --command "<capture command>"
//        --viewport "<description>" [--widths 720,1440] [--captured YYYY-MM-DD] [--dataset <name>] [--alt "<text>"]
//
// The original capture is never edited: derivatives are resized copies (PNG and WebP) made by Chromium's canvas at
// the original aspect ratio. The original is kept as the widest file when its width is in --widths, otherwise added.
// Records size, checksums, wallpaper, dataset version, locale, date, source, design-system version and command.
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const { chromium } = require("@playwright/test");

const root = path.resolve(__dirname, "..");
const [id, theme, file, ...rest] = process.argv.slice(2);
const opts = {};
for (let i = 0; i < rest.length; i += 2) opts[rest[i].replace(/^--/, "")] = rest[i + 1];
const IDS = ["android-myday", "android-lists", "windows-myday", "windows-lists", "web-myday", "web-lists", "ios-myday"];
if (!IDS.includes(id) || !["light", "dark"].includes(theme) || !file || !opts.source || !opts.command || !opts.viewport) {
  console.error("usage: node tools/screenshots.cjs <id> <light|dark> <capture.png> --source repo@commit --command '...' --viewport '...'");
  process.exit(2);
}
const sha = (buf) => crypto.createHash("sha256").update(buf).digest("hex");

(async () => {
  const original = fs.readFileSync(file);
  const browser = await chromium.launch();
  const page = await browser.newPage();
  const size = await page.evaluate(async (b64) => {
    const img = new Image(); img.src = "data:image/png;base64," + b64; await img.decode();
    return { w: img.naturalWidth, h: img.naturalHeight };
  }, original.toString("base64"));
  const defaults = /^(android|ios)-/.test(id) ? [390, 780] : [720, 1440];
  const widths = (opts.widths ? opts.widths.split(",").map(Number) : defaults).filter((w) => w <= size.w);
  const files = {}, webp = {};
  for (const w of widths) {
    const out = await page.evaluate(async ({ b64, w }) => {
      const img = new Image(); img.src = "data:image/png;base64," + b64; await img.decode();
      const h = Math.round(img.naturalHeight * w / img.naturalWidth);
      const c = document.createElement("canvas"); c.width = w; c.height = h;
      const ctx = c.getContext("2d"); ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = "high";
      ctx.drawImage(img, 0, 0, w, h);
      return { png: c.toDataURL("image/png").split(",")[1], webp: c.toDataURL("image/webp", 0.9).split(",")[1], h };
    }, { b64: original.toString("base64"), w });
    const base = `${id}-${theme}-${w}`;
    fs.writeFileSync(path.join(root, "public/images", base + ".png"), Buffer.from(out.png, "base64"));
    fs.writeFileSync(path.join(root, "public/images", base + ".webp"), Buffer.from(out.webp, "base64"));
    files[String(w)] = base + ".png"; webp[String(w)] = base + ".webp";
  }
  await browser.close();
  const widest = files[String(Math.max(...widths))];
  const manifestPath = path.join(root, "config/screenshots.json");
  const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
  const colors = JSON.parse(fs.readFileSync(path.join(root, "design/tokens/colors.json"), "utf8"));
  const dataset = JSON.parse(fs.readFileSync(path.join(root, "config/screenshot-dataset.json"), "utf8"));
  const [platform, screenKey] = id.split("-");
  const entry = manifest.screenshots[id] || { platform, screen: screenKey === "myday" ? "My Day" : "Lists", alt: "", themes: {} };
  const last = Math.max(...widths);
  entry.themes[theme] = {
    files, webp,
    width: last, height: Math.round(size.h * last / size.w),
    sha256: sha(fs.readFileSync(path.join(root, "public/images", widest))),
    original: { width: size.w, height: size.h, sha256: sha(original) },
    wallpaper: "mountains", wallpaperSha256: colors.wallpaper.mountains.sha256,
    // A platform's own synthetic fixtures (--dataset) when its screens do not use the shared dataset.
    dataset: opts.dataset || dataset.version, locale: dataset.locale,
    captured: opts.captured || new Date().toISOString().slice(0, 10),
    source: opts.source, designSystem: colors.$version, command: opts.command, viewport: opts.viewport,
  };
  if (opts.alt) entry.alt = opts.alt;
  manifest.screenshots[id] = entry;
  fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + "\n");
  console.log(`${id} ${theme}: ${size.w}x${size.h} -> ${widths.join(", ")} px`);
})();
