#!/usr/bin/env node
// Looks at a business's current website the way a customer on a phone would, and puts it beside the new one. Free.
//
//   node scripts/prospect-check.mjs look <site> [<site> ...] [--json]
//       What a customer runs into on each site today, sites with the most trouble first. It opens the home page once and
//       a few of its links. The order helps you choose who to call; it is not a grade to show anyone.
//   node scripts/prospect-check.mjs card <current site> <new site or demo folder> --name "<business>" [--out before-after.png]
//       One picture: their site today beside the new one, on a computer and on a phone.
//
// Before you build: search the shared do-not-contact list, and find the date of their newest review or post
// (prospect.trading.lastActive in the brief). A business with no sign of life for 6 months gets a call first.
import { existsSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { needCore } from "./lib/core.mjs";
import { serve } from "./demo-check.mjs";
import { webFetch } from "./lib/net.mjs";
import { isMain } from "./lib/main.mjs";

const core = (f) => import(pathToFileURL(join(needCore(), "scripts/lib", f)).href);
const PHONE = { width: 390, height: 844 }, DESK = { width: 1440, height: 900 };
const SHUT = /just a moment|attention required|access denied|captcha|verify you are|are you a robot/i;

/** A web address, or a folder with index.html in it. Never a private network address. */
async function place(at) {
  const dir = resolve(at), pub = [join(dir, "public"), dir].find((d) => existsSync(join(d, "index.html")));
  if (!/^https?:/i.test(at) && pub && statSync(dir).isDirectory()) { const s = await serve(pub); return { url: s.url, local: true, close: s.close }; }
  const { publicUrl } = await core("http.mjs");
  return { url: (await publicUrl(/^https?:/i.test(at) ? at : `https://${at}`)).href, close() {} };
}
async function visit(browser, at, view, { mobile = false } = {}) {
  const { endedPrivate, keepPublic } = await core("browser.mjs"), own = at.local ? new URL(at.url).hostname : null;
  const ctx = await browser.newContext({ viewport: view, isMobile: mobile, hasTouch: mobile, deviceScaleFactor: 2, reducedMotion: "reduce" }), page = await ctx.newPage(), errors = [];
  page.on("pageerror", (e) => errors.push(e.message.split("\n")[0]));
  await keepPublic(page, own);
  let res = await page.goto(at.url, { waitUntil: "load", timeout: 45_000 }).catch((e) => ({ failed: e.message.split("\n")[0] }));
  if (!res?.failed && endedPrivate(page, own)) res = { failed: "it leads to a private network" };
  await page.waitForTimeout(900);
  return { page, res, errors, close: () => ctx.close() };
}

/** Runs in the page: only things a visitor can see or do. */
const facts = () => {
  const text = document.body?.innerText || "", links = [...document.querySelectorAll("a[href]")], shown = (el) => { const r = el.getBoundingClientRect(); return r.width > 1 && r.height > 1; };
  const years = [...text.matchAll(/(?:©|\(c\)|copyright)[^\n\d]{0,40}((?:19|20)\d\d)(?:\s*[-\u2013]\s*((?:19|20)\d\d))?/gi)].map((m) => +(m[2] || m[1]));
  let small = 0, all = 0; for (const el of document.querySelectorAll("p,li,a,span,td,dd")) { const own = [...el.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent.trim()).join(""); if (own.length > 1 && shown(el)) { const z = parseFloat(getComputedStyle(el).fontSize) * (window.visualViewport?.scale || 1); all += own.length; if (z < 12) small += own.length; } }
  return { title: document.title.trim(), words: text.trim().split(/\s+/).length, https: location.protocol === "https:", finalUrl: location.href,
    fitted: !!document.querySelector('meta[name=viewport][content*="width"]'), wide: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    small: all ? small / all : 0, year: years.length ? Math.max(...years) : null, call: links.some((a) => /^tel:/i.test(a.getAttribute("href"))),
    book: links.concat([...document.querySelectorAll("button")]).some((a) => shown(a) && /\b(book|appointment|reserve|schedule)\b/i.test(a.textContent + " " + (a.getAttribute("href") || ""))),
    prices: /\$\s?\d/.test(text), dead: [...document.images].filter((i) => i.complete && !i.naturalWidth && shown(i)).length,
    links: [...new Set(links.map((a) => a.href.split("#")[0]).filter((h) => h.startsWith(location.origin) && h !== location.href.split("#")[0] && !/\.(pdf|jpe?g|png|zip)$/i.test(h)))].slice(0, 6) };
};

/** What a customer runs into. Each finding is something seen today, in words you could say to the owner. */
export function findings(f, { broken = [], local = false, now = new Date() } = {}) {
  const out = [], add = (weight, say) => out.push({ weight, say });
  if (!f.https && !local) add(3, "The browser marks the site \"Not secure\".");
  if (!f.fitted) add(3, "It isn't made for phones: the page opens as a tiny version of the computer page.");
  else if (f.wide > 4) add(2, "On a phone the page slides sideways.");
  if (f.fitted && f.small > 0.25) add(1, "Much of the text is too small to read on a phone.");
  if (!f.book) add(3, "There's no way to book online from the home page.");
  if (!f.call) add(2, "The phone number can't be tapped to call.");
  if (!f.prices) add(1, "No prices on the home page.");
  if (broken.length) add(2, `${broken.length === 1 ? "A link leads" : `${broken.length} links lead`} to a page that doesn't work: ${broken.slice(0, 2).join(", ")}.`);
  if (f.dead) add(1, `${f.dead === 1 ? "A picture doesn't" : `${f.dead} pictures don't`} load.`);
  if (f.year && now.getFullYear() - f.year >= 2) add(1, `The bottom of the page still says ${f.year}.`);
  if (f.words < 40) add(1, "There's almost nothing to read on the home page.");
  return out.sort((a, b) => b.weight - a.weight);
}

export async function look(sites) {
  const { openBrowser } = await core("browser.mjs"), { fetchPublic } = await core("http.mjs"), browser = await openBrowser(), out = [];
  try {
    for (const s of sites) {
      let at; try { at = await place(s); } catch (e) { out.push({ site: s, state: "unknown", note: e.message }); continue; }
      const v = await visit(browser, at, PHONE, { mobile: true });
      try {
        if (v.res?.failed) { out.push({ site: s, state: "unknown", note: "It didn't open. Try it yourself before you say it's down." }); continue; }
        const f = await v.page.evaluate(facts), code = v.res?.status?.() ?? 200;
        if (code >= 400 || SHUT.test(f.title)) { out.push({ site: s, state: "unknown", note: `It doesn't let automated visitors in (${code}). Look at it on your phone.` }); continue; }
        const broken = [];
        for (const l of f.links) { try { const r = await (at.local ? webFetch : fetchPublic)(l, { signal: AbortSignal.timeout(10_000) }); r.body?.cancel(); if (r.status === 404 || r.status === 410 || r.status >= 500) broken.push(new URL(l).pathname); } catch { /* no answer: don't claim it's broken */ } }
        const found = findings(f, { broken, local: at.local });
        out.push({ site: s, state: "seen", need: found.reduce((n, x) => n + x.weight, 0), found: found.map((x) => x.say) });
      } finally { await v.close(); at.close(); }
    }
  } finally { await browser.close(); }
  return out.sort((a, b) => (b.need ?? -1) - (a.need ?? -1));
}

const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
/** One picture, two rows of evidence: today and the new one, each on a computer and a phone. */
export async function card(before, after, { name, out, date = new Date() }) {
  const { openBrowser } = await core("browser.mjs"), browser = await openBrowser(), shots = [];
  try {
    for (const s of [before, after]) {
      const at = await place(s), pair = [];
      try {
        for (const [view, mobile] of [[DESK, false], [PHONE, true]]) {
          const v = await visit(browser, at, view, { mobile });
          try {
            if (v.res?.failed || (v.res?.status?.() ?? 200) >= 400 || SHUT.test(await v.page.title())) throw new Error(`${s} didn't open for a picture. Take a screenshot of it yourself.`);
            await v.page.addStyleTag({ content: "html{scrollbar-gutter:auto!important}.switch[aria-label='Preview mode']{display:none!important}" }).catch(() => {});   // the demo's own controls aren't part of the site
            pair.push((await v.page.screenshot({ type: "jpeg", quality: 88 })).toString("base64"));
          } finally { await v.close(); }
        }
      } finally { at.close(); }
      shots.push(pair);
    }
    const col = (label, [d, p]) => `<section><h2>${label}</h2><div class="pair"><img class="d" src="data:image/jpeg;base64,${d}"><img class="p" src="data:image/jpeg;base64,${p}"></div></section>`;
    const page = await browser.newPage({ viewport: { width: 1600, height: 860 }, deviceScaleFactor: 2 });
    await page.setContent(`<!doctype html><meta charset="utf-8"><style>*{box-sizing:border-box;margin:0}body{width:1600px;padding:52px 56px 44px;background:#f4f2ee;color:#1b1a18;font:18px/1.4 -apple-system,"Segoe UI",Helvetica,Arial,sans-serif}
h1{font-size:34px;font-weight:600;letter-spacing:-.02em;margin-bottom:34px;overflow-wrap:anywhere}main{display:grid;grid-template-columns:1fr 1fr;gap:48px}h2{font-size:22px;font-weight:600;margin-bottom:16px}
.pair{position:relative;padding:0 0 64px}.d{display:block;width:636px;border-radius:12px;border:1px solid #d9d5cd}.p{position:absolute;right:0;bottom:0;width:170px;border-radius:20px;border:5px solid #1b1a18;background:#1b1a18}
footer{margin-top:26px;color:#6a665f;font-size:15px}</style><h1>${esc(name)}</h1><main>${col("Your site today", shots[0])}${col("The new one", shots[1])}</main><footer>Both opened on ${esc(date.toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric" }))}.</footer>`);
    await page.evaluate(() => Promise.all([...document.images].map((i) => i.decode())));
    const h = await page.evaluate(() => Math.ceil(document.body.getBoundingClientRect().height));
    await page.screenshot({ path: out, clip: { x: 0, y: 0, width: 1600, height: h } });
  } finally { await browser.close(); }
  return out;
}

if (isMain(import.meta.url)) {
  const { readArgs, run } = await core("args.mjs");
  run(async (argv) => {
    const a = readArgs(argv, { flags: ["json"] }), [cmd, ...rest] = a._;
    if (cmd === "look" && rest.length) {
      const rows = await look(rest);
      if (a.json) return console.log(JSON.stringify(rows, null, 2));
      for (const r of rows) console.log(`${r.site}\n${r.state === "unknown" ? `  unknown: ${r.note}` : r.found.length ? r.found.map((x) => `  - ${x}`).join("\n") : "  Nothing obvious is wrong. Lead with something other than \"your site is broken\"."}\n`);
      return console.log("Check each point on your own phone before you say it to the owner.");
    }
    if (cmd === "card" && rest.length === 2 && a.name) return console.log(`saved ${await card(rest[0], rest[1], { name: String(a.name), out: resolve(a.out || "before-after.png") })}`);
    throw new Error('Use: prospect-check.mjs look <site> [<site> ...]  or  prospect-check.mjs card <current site> <new site or demo folder> --name "<business>" [--out before-after.png]');
  });
}
