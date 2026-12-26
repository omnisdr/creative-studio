#!/usr/bin/env node
// craft-lint on the drawn page: one planted fault per page, plus the look-alikes that must stay quiet. $0, offline.
// The drawn checks skip without playwright-core.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { CORE, harness } from "./lib/harness.mjs";

const h = harness(CORE, { label: "page" }), { t, TMP } = h, D = path.join(TMP, "page"); fs.mkdirSync(D, { recursive: true });
const L = await h.imp("scripts/lib/page-lint.mjs"), CL = await h.imp("scripts/craft-lint.mjs"), { openBrowser } = await h.imp("scripts/lib/browser.mjs");
const BRAND = `# BRAND\n## Palette (≤5, role · meaning)\n- bg #FFF8EF · background\n- ink #2A1A10 · text\n- accent #C2410C · order\n## Type\n- display: Georgia 700 (Google Fonts)\n- text: Arial\n- corners: 12px\n## Voice\nwarm, like #FF00FF\n`;

console.log("\n# brand file and exceptions");
await t("the brand file gives colours, fonts and corners, and only from their own parts", () => {
  const b = L.brandRules(BRAND); assert.deepEqual(b.colours.map((c) => c.hex), ["#FFF8EF", "#2A1A10", "#C2410C"]); assert.deepEqual(b.fonts.map((f) => `${f.role}:${f.name}`), ["display:Georgia", "text:Arial"]); assert.equal(b.corners, 12);
});
await t("tints and greys are fine; a stranger colour and a near miss are named with the fix", () => {
  const b = L.brandRules(BRAND), see = (hex, what = "a background") => L.drift({ colour: { [hex]: { n: 2, who: "a.btn", what } }, font: {}, corner: {} }, b, "x");
  assert.deepEqual(see("#C2410C"), []); assert.deepEqual(see("#F3F3F1"), []); assert.deepEqual(see("#E98A63"), [], "a lighter tint of the accent"); assert.match(see("#7C3AED")[0].fix, /Use #C2410C \(accent\)/); assert.match(see("#C64A12", "a button")[0].message, /almost accent/);
  const f = L.drift({ colour: {}, font: { Inter: { n: 3, who: "p" }, Arial: { n: 9, who: "p" } }, corner: { 0: { n: 1, who: "button", what: 44 }, 12: { n: 1, who: "button", what: 44 } } }, b, "x"); assert.deepEqual(f.map((x) => x.rule), ["brand-font", "brand-corners"]); assert.match(f[0].fix, /Georgia for headings and Arial for text/);
});
await t("an exception needs a reason and a name; old lists still work and say so; unused ones are reported", () => {
  const d = path.join(D, "waive"); fs.mkdirSync(d); fs.writeFileSync(path.join(d, "a.html"), "<style>.x{transition: all .2s}</style>");
  const run = (o) => { fs.writeFileSync(path.join(d, ".craft-lint-ignore.json"), typeof o === "string" ? o : JSON.stringify(o)); const r = h.node([path.join(CORE, "scripts/craft-lint.mjs"), path.join(d, "a.html"), "--json"]); return { status: r.status, rules: JSON.parse(r.stdout).findings.map((f) => f.rule) }; };
  assert.deepEqual(run({ waivers: [{ rule: "slop-transition-all", reason: "Third-party widget", by: "Dana" }] }), { status: 0, rules: [] });
  assert.deepEqual(run({ waivers: [{ rule: "slop-transition-all", reason: "", by: "Dana" }] }), { status: 2, rules: ["slop-transition-all", "waiver-no-reason"] }); assert.equal(run({ waivers: [{ rule: "*", reason: "all of it", by: "Dana" }] }).status, 2);
  assert.deepEqual(run({ ignoreRules: ["slop-transition-all"] }), { status: 0, rules: ["waiver-no-reason"] }); assert.deepEqual(run({ waivers: [{ rule: "slop-transition-all", reason: "Widget", by: "Dana" }, { rule: "bug-text-wrap-star", reason: "Old theme", by: "Dana" }] }).rules, ["waiver-unused"]);
  assert.deepEqual(run("{oops"), { status: 2, rules: ["slop-transition-all", "waiver-unreadable"] });
});

console.log("\n# the drawn page");
let browser; try { browser = await openBrowser(); } catch { /* no browser here */ }
if (!browser) h.skip("page faults", "playwright-core not found (set PLAYWRIGHT_DIR)");
else try {
  const wrap = (css, body) => `<!doctype html><html lang="en"><meta name="viewport" content="width=device-width"><style>body{margin:0;background:#FFF8EF;color:#2A1A10;font:16px Arial}main{padding:40px}${css}</style><main>${body}</main></html>`;
  const look = async (html, { phone = false } = {}) => { const p = await browser.newPage({ viewport: phone ? { width: 390, height: 844 } : { width: 1200, height: 800 }, isMobile: phone, hasTouch: phone }); try { await p.setContent(html); return await L.lintPage(p, { file: "x", phone }); } finally { await p.close(); } };
  const FAULTS = {
    "text-covered": [".w{position:relative}.o{position:absolute;inset:0;background:#C2410C}", `<div class="w"><p>Open until nine every day</p><div class="o"></div></div>`],
    "text-cut-off": [".b{width:90px;overflow:hidden;white-space:nowrap}", `<p class="b">Book your table for Saturday</p>`],
    "never-appears": [".r{opacity:0}", `<div style="height:1500px"></div><p class="r">Our story began in 1984</p>`],
    "hover-moves-page": [".h{border:1px solid;padding:8px}.h:hover{padding:20px}", `<a class="h" href="#" style="display:inline-block">Menu</a><p>Under the link</p>`],
    "placeholder-words": ["", "<p>Lorem ipsum dolor sit amet</p>"],
    "placeholder-unconfirmed": ["", "<p>Open Mondays (not confirmed)</p>"],
    "dom-button-low": [".btn{display:inline-block;padding:14px;background:#C2410C;color:#fff}", `<h1>Bread at six</h1><div style="height:900px"></div><a class="btn" href="#">Order</a>`],
  };
  for (const [rule, [css, body]] of Object.entries(FAULTS)) await t(`finds ${rule}, says how to fix it, and nothing else`, async () => { const f = await look(wrap(css, body)); assert.deepEqual([...new Set(f.map((x) => x.rule))], [rule], JSON.stringify(f)); assert.ok(f[0].fix.length > 15); });
  await t("a link in the very corner is judged too, not only ones the pointer starts away from", async () => { const f = await look(wrap("main{padding:0}.h{display:inline-block;border:1px solid;padding:8px}.h:hover{padding:20px}", `<a class="h" href="#">Menu</a><p>Under it</p>`)); assert.equal(f[0]?.rule, "hover-moves-page"); });
  await t("finds words running out of a button, and small buttons on a phone", async () => {
    const a = await look(wrap(".b{display:inline-block;width:60px;white-space:nowrap;background:#C2410C}", `<a class="b" href="#">Reserve a table now</a>`)); assert.equal(a[0]?.rule, "text-cut-off");
    const b = await look(wrap("button{width:18px;height:18px;padding:0;border:0}", `<button aria-label="Close">x</button><p>See <a href="#">our terms</a> first</p>`), { phone: true }); assert.deepEqual(b.map((x) => x.rule), ["tap-too-small"], JSON.stringify(b));
  });
  await t("a second button further down is fine when the first is on screen", async () => { const b = `<a class="btn" href="#" style="display:inline-block;padding:14px">Order</a>`; assert.deepEqual(await look(wrap("", `<h1>Bread at six</h1>${b}<div style="height:900px"></div>${b}`)), []); });
  await t("stays quiet on the look-alikes", async () => {
    const f = await look(wrap(`header{position:sticky;top:0;background:#fff;z-index:2;padding:12px}.e{width:90px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.hero{position:relative;background:#2A1A10;color:#fff}.hero i{position:absolute;inset:0;background:rgba(0,0,0,.3)}.hero h1{position:relative}.r{opacity:0;transition:opacity .5s}.r.in{opacity:1}.c:hover{transform:translateY(-4px);box-shadow:0 8px 20px #0003}.sr-only{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}@keyframes m{to{transform:translateX(-300px)}}.m{white-space:nowrap;animation:m 3s linear infinite}`,
      `<header>Bakery</header><div class="hero"><i></i><h1>Bread at six</h1></div><p class="e">A long name that is shortened on purpose</p><a class="c" href="#" style="display:inline-block;padding:14px">Order</a><div style="overflow:hidden"><p class="m" aria-hidden="true">Rye Wheat Spelt Rye Wheat Spelt</p></div><span class="sr-only">For screen readers</span><dialog><p>Hidden talk</p></dialog><div style="height:1200px"></div><p class="r">Comes in late</p><script>new IntersectionObserver((l)=>l.forEach((x)=>x.isIntersecting&&x.target.classList.add("in"))).observe(document.querySelector(".r"))</script>`)); assert.deepEqual(f, []);
  });
  await t("the command line finds BRAND.md above the page and checks against it", () => {
    const job = path.join(D, "job"), site = path.join(job, "site"); fs.mkdirSync(site, { recursive: true }); fs.writeFileSync(path.join(job, "BRAND.md"), BRAND); fs.writeFileSync(path.join(site, "index.html"), wrap("button{background:#6D28D9;color:#fff;border:0;border-radius:0;padding:14px 20px;font:16px Verdana}", "<h1 style='font-family:Georgia'>Bread at six</h1><button>Order</button>"));
    const r = h.node([path.join(CORE, "scripts/craft-lint.mjs"), path.join(site, "index.html"), "--render", "--json"]), f = JSON.parse(r.stdout).findings; assert.deepEqual(f.map((x) => x.rule).sort(), ["brand-colour", "brand-corners", "brand-font"], r.stdout); assert.equal(r.status, 0, "looks are for a person to judge"); assert.ok(f.every((x) => x.fix));
  });
} finally { await browser.close(); }
h.done();
