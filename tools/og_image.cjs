// The Open Graph image (public/images/og-image.png, 1200×630) rendered by Chromium from the logo and the brand name, so a
// rename never leaves the old name in link previews (AL1-SPEC-0017). The approved leaves (D-046) on the left, the
// lowercase two-tone wordmark in Manrope, the tagline in the link color and the line below, on the page color (no gradient).
//
//   node tools/og_image.cjs
const fs = require("node:fs");
const path = require("node:path");
const { chromium } = require("@playwright/test");

const root = path.resolve(__dirname, "..");
const colors = JSON.parse(fs.readFileSync(path.join(root, "design/tokens/colors.json"), "utf8")).color;
const fonts = JSON.parse(fs.readFileSync(path.join(root, "design/tokens/typography.json"), "utf8")).family.sans;
const logo = fs.readFileSync(path.join(root, "public/images/todelora-symbol-256.png")).toString("base64");
const font = fs.readFileSync(path.join(root, "public/fonts/Manrope-VariableFont_wght.woff2")).toString("base64");
const NAME = "Todelora";

const html = `<!doctype html><html><head><style>
  @font-face { font-family: "Manrope"; src: url(data:font/woff2;base64,${font}) format("woff2"); font-weight: 200 800; }
  html, body { margin: 0; }
  body { width: 1200px; height: 630px; display: flex; align-items: center; font-family: ${fonts};
    background: ${colors.page.light}; color: ${colors.text.light}; }
  img { width: 340px; height: 340px; margin: 0 56px 0 90px; }
  h1 { font-size: 112px; font-weight: 600; line-height: 1.1; margin: 0 0 18px; letter-spacing: -0.035em; }
  h1 .lora { color: ${colors["wordmark-accent"].light}; }
  .tag { font-size: 40px; color: ${colors.link.light}; margin: 0 0 14px; }
  .sub { font-size: 33px; margin: 0; }
</style></head><body>
  <img src="data:image/png;base64,${logo}" alt="">
  <div><h1 aria-label="${NAME}">tode<span class="lora">lora</span></h1><p class="tag">Your personal to-do companion</p><p class="sub">Organize your day. Simplify your life.</p></div>
</body></html>`;

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1200, height: 630 }, deviceScaleFactor: 1 });
  await page.setContent(html);
  await page.evaluate(() => document.fonts.ready);
  const out = path.join(root, "public/images/og-image.png");
  await page.screenshot({ path: out });
  await browser.close();
  console.log(`og-image.png: 1200x630, ${NAME}`);
})().catch((e) => { console.error(e); process.exit(1); });
