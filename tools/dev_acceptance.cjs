// Acceptance run of the pricing, comparison and Features pages on a deployed site (AL1-SPEC-0028 V13): screenshots of
// pricing in annual and monthly mode, the comparison and Features at desktop and phone width in light and dark, and
// checks against the deployed pages: catalog prices per cadence, status labels and no buttons on plans that are not
// available, no discount copy, no checkout, every call to action resolves, keyboard reach with a visible focus that the
// sticky header never covers, the cadence toggle by keyboard, the comparison anchor below the header, and axe (WCAG 2.2
// AA, contrast included) in both themes. Never against prod.
//
//   node tools/dev_acceptance.cjs <outdir> [--base https://todelora.dev]
//
// Writes <outdir>/*.png (CSS px 1440×900 and 390×844, device scale 1, full page) and <outdir>/acceptance.json; exits 1
// when a check fails.
const fs = require("node:fs");
const path = require("node:path");
const { chromium } = require("@playwright/test");
const { AxeBuilder } = require("@axe-core/playwright");

const args = process.argv.slice(2);
const at = args.indexOf("--base");
const BASE = (at >= 0 ? args.splice(at, 2)[1] : "https://todelora.dev").replace(/\/$/, "");
if (/(?:todelora|heygenda)\.com/.test(BASE)) throw new Error("never against prod");
const [outdir] = args;
if (!outdir) throw new Error("usage: node tools/dev_acceptance.cjs <outdir> [--base https://todelora.dev]");
fs.mkdirSync(outdir, { recursive: true });

const catalog = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "config", "billing-catalog.json"), "utf8"));
const euro = (cents) => "€" + (cents % 100 ? (cents / 100).toFixed(2) : String(cents / 100));
const SIZES = { desktop: { width: 1440, height: 900 }, phone: { width: 390, height: 844 } };
const THEMES = ["light", "dark"];
const COPY_PAGES = ["/", "/pricing/", "/features/", "/faq/", "/features/platforms/"];
const DISCOUNT = /save\s*\d+\s*%|\d+\s*%\s*off|\bdiscount|half (?:as much|the price|price)|\bcheaper\b|\bdeal\b/i;
const CHECKOUT = /checkout|stripe|paddle|lemonsqueezy|\/buy\b|purchase/i;

const checks = [];
const check = (name, ok, detail = "") => {
  checks.push({ name, ok: !!ok, detail });
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${detail ? ": " + detail : ""}`);
};

async function open(browser, size, theme, url) {
  const context = await browser.newContext({ viewport: SIZES[size], colorScheme: theme, locale: "en-US" });
  const page = await context.newPage();
  const response = await page.goto(BASE + url, { waitUntil: "networkidle" });
  await page.evaluate(() => document.fonts.ready);
  return { context, page, status: response.status() };
}

async function fullShot(page, file) {
  // Lazy pictures load before the full-page picture is taken.
  await page.evaluate(async () => {
    // Instant scrolling: the site scrolls smoothly, and a picture taken mid-scroll draws the sticky header mid-page.
    for (let y = 0; y < document.body.scrollHeight; y += 500) { window.scrollTo({ top: y, behavior: "instant" }); await new Promise((r) => setTimeout(r, 40)); }
    window.scrollTo({ top: 0, behavior: "instant" });
  });
  await page.waitForFunction(() => window.scrollY === 0);
  await page.waitForLoadState("networkidle");
  await page.screenshot({ path: path.join(outdir, file), fullPage: true });
}

async function cadence(page, which) {
  await page.locator(`[data-cadence-choice="${which}"]`).click();
  await page.waitForFunction((w) => document.querySelector(`[data-cadence-choice="${w}"]`).getAttribute("aria-pressed") === "true", which);
}

async function visiblePrices(page) {
  return page.$$eval("article.plan", (cards) => cards.map((c) => ({
    plan: c.dataset.plan,
    price: [...c.querySelectorAll(".plan-price")].filter((p) => !p.hidden && p.offsetParent).map((p) => p.textContent.replace(/\s+/g, " ").trim()),
    status: c.querySelector(".status")?.textContent.trim() || "",
    actions: [...c.querySelectorAll("a, button")].filter((e) => e.offsetParent).map((e) => e.textContent.trim()),
  })));
}

async function keyboard(page, label) {
  // Tab through the page: every stop shows a focus indicator and is not under the sticky header.
  const problems = [];
  let stops = 0;
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.locator("body").focus();
  for (let i = 0; i < 250; i++) {
    await page.keyboard.press("Tab");
    const info = await page.evaluate(async () => {
      const el = document.activeElement;
      if (!el || el === document.body) return null;
      // Smooth scrolling moves the page after the key press: measure once it has settled.
      let last = -1;
      for (let n = 0; n < 60 && window.scrollY !== last; n++) { last = window.scrollY; await new Promise((r) => setTimeout(r, 50)); }
      const header = document.querySelector("header");
      const r = el.getBoundingClientRect();
      const cs = getComputedStyle(el);
      const ring = (cs.outlineStyle !== "none" && parseFloat(cs.outlineWidth) > 0) || (cs.boxShadow && cs.boxShadow !== "none");
      // Covered: what is drawn at the element's visible centre is neither the element nor inside it.
      const x = Math.min(Math.max(r.left + r.width / 2, 1), window.innerWidth - 1);
      const y = Math.min(Math.max(r.top + Math.min(r.height, 40) / 2, 1), window.innerHeight - 1);
      const hit = document.elementFromPoint(x, y);
      const covered = !!hit && hit !== el && !el.contains(hit) && !hit.contains(el) && !!(header && header.contains(hit));
      return {
        id: el.id || el.getAttribute("href") || el.getAttribute("aria-label") || el.textContent.trim().slice(0, 40),
        inHeader: !!(header && header.contains(el)),
        top: r.top, bottom: r.bottom, height: window.innerHeight, ring, covered,
        visible: r.width > 0 && r.height > 0,
      };
    });
    if (!info) continue;
    if (info.inHeader && stops > 3 && i > 3 && info.top < 0) break;
    stops++;
    if (!info.visible) continue;
    if (!info.ring) problems.push(`${info.id}: no focus indicator`);
    if (!info.inHeader && info.covered) problems.push(`${info.id}: under the sticky header`);
    if (info.top >= info.height || info.bottom <= 0) problems.push(`${info.id}: out of view`);
    const back = await page.evaluate(() => document.activeElement && document.activeElement.closest("footer") && document.activeElement === [...document.querySelectorAll("footer a, footer button")].pop());
    if (back) break;
  }
  check(`keyboard ${label}: ${stops} stops, focus visible and clear of the sticky header`, problems.length === 0, problems.slice(0, 6).join("; "));
}

(async () => {
  const browser = await chromium.launch();
  const report = { base: BASE, run: new Date().toISOString(), catalog: { pricing_version: catalog.pricing_version }, screenshots: [], ctas: {} };
  const want = {
    year: { personal: euro(catalog.plans.personal.year) + "per year", family: euro(catalog.plans.family.year) + "per year" },
    month: { personal: euro(catalog.plans.personal.month) + "per month", family: euro(catalog.plans.family.month) + "per month" },
  };

  for (const size of Object.keys(SIZES)) {
    for (const theme of THEMES) {
      const tag = `${size}-${theme}`;
      const { context, page } = await open(browser, size, theme, "/pricing/");
      // Annual is the default cadence.
      const pressed = await page.locator('[data-cadence-choice="year"]').getAttribute("aria-pressed");
      check(`pricing ${tag}: annual is the default`, pressed === "true");
      for (const which of ["year", "month"]) {
        if (which === "month") await cadence(page, "month");
        const cards = await visiblePrices(page);
        for (const plan of ["personal", "family"]) {
          const card = cards.find((c) => c.plan === plan);
          const shown = (card?.price || []).join(" ").replace(/\s+/g, "");
          check(`pricing ${tag} ${which}: ${plan} shows ${want[which][plan]}`, shown === want[which][plan].replace(/\s+/g, ""), shown);
          check(`pricing ${tag} ${which}: ${plan} is "Not available yet" with no button`, card?.status === "Not available yet" && card.actions.length === 0,
            `${card?.status} / ${card?.actions.join(",")}`);
        }
        const file = `pricing-${which === "year" ? "annual" : "monthly"}-${tag}.png`;
        await fullShot(page, file);
        report.screenshots.push(file);
      }
      // The comparison, reached by its anchor: its heading sits below the sticky header.
      await page.goto(BASE + "/pricing/#compare-title", { waitUntil: "networkidle" });
      const gap = await page.evaluate(() => {
        const h = document.getElementById("compare-title").getBoundingClientRect();
        const header = document.querySelector("header").getBoundingClientRect();
        return { top: h.top, headerBottom: header.bottom };
      });
      check(`comparison ${tag}: anchor heading clear of the sticky header`, gap.top >= gap.headerBottom - 1, `${Math.round(gap.top)} vs ${Math.round(gap.headerBottom)}`);
      const section = page.locator("section[aria-labelledby=compare-title]");
      await section.screenshot({ path: path.join(outdir, `compare-${tag}.png`) });
      report.screenshots.push(`compare-${tag}.png`);
      for (const url of ["/pricing/", "/features/"]) {
        await page.goto(BASE + url, { waitUntil: "networkidle" });
        const axe = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
        check(`axe ${url} ${tag}`, axe.violations.length === 0, axe.violations.map((v) => `${v.id} (${v.nodes.length})`).join(", "));
      }
      await page.goto(BASE + "/features/", { waitUntil: "networkidle" });
      await fullShot(page, `features-${tag}.png`);
      report.screenshots.push(`features-${tag}.png`);
      if (theme === "light") {
        await page.goto(BASE + "/pricing/", { waitUntil: "networkidle" });
        await keyboard(page, `/pricing/ ${size}`);
        // The cadence toggle works from the keyboard.
        await page.locator('[data-cadence-choice="month"]').focus();
        await page.keyboard.press("Enter");
        const monthly = await page.locator('[data-cadence-choice="month"]').getAttribute("aria-pressed");
        await page.keyboard.press("Shift+Tab");
        await page.keyboard.press(" ");
        const yearly = await page.locator('[data-cadence-choice="year"]').getAttribute("aria-pressed");
        check(`pricing ${size}: cadence toggle by keyboard (Enter, Space)`, monthly === "true" && yearly === "true");
        await page.goto(BASE + "/features/", { waitUntil: "networkidle" });
        await keyboard(page, `/features/ ${size}`);
      }
      await context.close();
    }
  }

  // Copy and links across the customer pages: no discount copy, no checkout, every call to action answers.
  const { context, page } = await open(browser, "desktop", "light", "/");
  const targets = new Map();
  for (const url of COPY_PAGES) {
    const response = await page.goto(BASE + url, { waitUntil: "networkidle" });
    check(`page ${url} answers 200`, response.status() === 200, String(response.status()));
    const text = await page.evaluate(() => document.body.innerText);
    const hit = DISCOUNT.exec(text);
    check(`no discount copy on ${url}`, !hit, hit ? hit[0] : "");
    const links = await page.$$eval("a[href], form[action]", (els) => els.map((e) => ({ href: e.href || e.action, text: (e.textContent || "").trim().replace(/\s+/g, " ").slice(0, 60), cta: e.matches(".btn, .button, [class*=btn], [class*=cta]") })));
    const pay = links.filter((l) => CHECKOUT.test(l.href) || CHECKOUT.test(l.text));
    check(`no checkout link or form on ${url}`, pay.length === 0, pay.map((l) => l.href).join(", "));
    for (const l of links.filter((l) => l.cta)) targets.set(l.href, l.text);
  }
  for (const [href, text] of targets) {
    let status = 0;
    try { status = (await page.request.get(href, { maxRedirects: 5 })).status(); } catch { status = -1; }
    report.ctas[href] = { text, status };
    check(`call to action "${text}" → ${href}`, status === 200, String(status));
  }
  await context.close();
  await browser.close();

  report.checks = checks;
  report.passed = checks.every((c) => c.ok);
  fs.writeFileSync(path.join(outdir, "acceptance.json"), JSON.stringify(report, null, 2) + "\n");
  console.log(`${checks.filter((c) => c.ok).length}/${checks.length} checks passed; ${report.screenshots.length} screenshots`);
  process.exit(report.passed ? 0 : 1);
})();
