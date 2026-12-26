#!/usr/bin/env node
// Tries a built demo site the way customers will: impatient double taps, a small phone, a dropped connection, long and
// foreign names, a keyboard with no mouse. Free: it runs in the browser on this computer and calls no paid service.
//
//   node scripts/demo-check.mjs <demo folder> [--biz business.json] [--design <dir>] [--json] [--shots <dir>]
//
// The folder is what omni-demo-scaffold.mjs wrote (it holds public/). business.json is looked for in it and one level up;
// with it, the check also builds a throwaway copy full of awkward names and tries that. The copy is never published.
//
// Each line is one of: ok · FAIL (a customer would hit it) · look (a person should decide) · unknown (it could not be
// checked, which is not the same as fine). Exit 0 = nothing failed, 1 = something failed, 3 = something is unknown.
import "./lib/help.mjs";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { dirname, extname, join, resolve, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { needCore } from "./lib/core.mjs";
import { isMain } from "./lib/main.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const core = (f) => import(pathToFileURL(join(needCore(), "scripts/lib", f)).href);
const PHONE = { width: 360, height: 740 }, DESK = { width: 1280, height: 860 };
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".png": "image/png", ".jpg": "image/jpeg", ".webp": "image/webp", ".svg": "image/svg+xml", ".mp4": "video/mp4", ".json": "application/json" };

/** Serve one folder on this computer only. /api/* answers 503, like a server that is down. */
export function serve(root) {
  const base = resolve(root);
  const srv = createServer((req, res) => {
    const p = decodeURIComponent(new URL(req.url, "http://x").pathname);
    if (p.startsWith("/api/")) return res.writeHead(503).end();
    const f = resolve(base, "." + (p.endsWith("/") ? p + "index.html" : p));
    if (!f.startsWith(base + sep) || !existsSync(f)) return res.writeHead(404).end();
    try { const b = readFileSync(f); res.writeHead(200, { "content-type": TYPES[extname(f)] || "application/octet-stream" }).end(b); } catch { res.writeHead(404).end(); }
  });
  return new Promise((ok) => srv.listen(0, "127.0.0.1", () => ok({ url: `http://127.0.0.1:${srv.address().port}/`, close: () => srv.close() })));
}

// ---- small helpers that run in the page --------------------------------------------------------------------------------
const wide = () => document.documentElement.scrollWidth - document.documentElement.clientWidth;
const cutOff = () => {   // words that run out of their own box, or off the edge of the screen or window
  const top = document.querySelector("dialog[open]") || document.body, edge = Math.min(document.documentElement.clientWidth, top.getBoundingClientRect().right), out = [];
  for (const el of top.querySelectorAll("h1,h2,h3,h4,p,a,button,li,dd,dt,label,b,small,span")) {
    const r = el.getBoundingClientRect(), s = getComputedStyle(el), own = [...el.childNodes].filter((n) => n.nodeType === 3 && n.textContent.trim());
    if (!own.length || r.width < 3 || r.height < 3 || s.visibility === "hidden" || s.textOverflow === "ellipsis" || r.left >= edge || r.right <= 0) continue;
    let strip = false; for (let p = el; p && p !== top; p = p.parentElement) if (/(auto|scroll)/.test(getComputedStyle(p).overflowX) && p.scrollWidth > p.clientWidth + 1 && p.id !== "bookBody") { strip = true; break; }
    if (strip) continue;   // a row made to be swiped
    const box = document.createRange(); let right = 0; for (const n of own) { box.selectNodeContents(n); right = Math.max(right, box.getBoundingClientRect().right); }
    if (right > edge + 1 || (/block|flex|grid|list-item/.test(s.display) && right > r.right + 2)) out.push(el.textContent.trim().replace(/\s+/g, " ").slice(0, 40));
  }
  return [...new Set(out)].slice(0, 4);
};
const targets = () => {
  const box = document.querySelector("dialog[open]") || document, out = [];
  for (const el of box.querySelectorAll("a[href],button,input:not([type=hidden]),select,textarea,[role=button],[role=tab]")) {
    const r = el.getBoundingClientRect(), s = getComputedStyle(el);
    if (r.width < 2 || r.height < 2 || s.visibility === "hidden" || +s.opacity === 0 || s.pointerEvents === "none" || el.disabled || el.closest("[aria-hidden=true],[inert]")) continue;
    if (r.right < 0 || r.left > innerWidth || (s.position === "absolute" && r.bottom < 0) || (r.top + scrollY < 0)) continue;   // a skip link waiting off screen
    const words = (el.parentElement?.textContent || "").trim().length - el.textContent.trim().length;
    if (el.tagName === "A" && s.display === "inline" && words > 3) continue;   // a link inside a sentence is allowed to be text-sized
    const m = Math.min(r.width, r.height);
    if (m < 43.5) out.push({ what: (el.getAttribute("aria-label") || el.textContent || el.getAttribute("placeholder") || el.id || el.tagName).trim().replace(/\s+/g, " ").slice(0, 40), px: Math.round(m) });
  }
  return out;
};
const JUNK = /\b(undefined|NaN)\b|\[object |\{\{\w+\}\}|\bnull\b/;

/** What a demo folder is like to use. Returns [{ id, what, state, note }]. */
export async function checkDemo(folder, { biz: bizFile, design, shots, only } = {}) {
  const root = resolve(folder), pub = existsSync(join(root, "public/index.html")) ? join(root, "public") : root;
  if (!existsSync(join(pub, "index.html"))) throw new Error(`There's no demo page in ${root}. Point this at the folder the demo was built into.`);
  const { openBrowser } = await core("browser.mjs");
  const out = [], put = (id, what, state, note = "") => out.push({ id, what, state, ...(note ? { note } : {}) });
  const browser = await openBrowser(), site = await serve(pub), made = [];
  const open = async (view = PHONE, url = site.url) => {
    const ctx = await browser.newContext({ viewport: view, hasTouch: view === PHONE, reducedMotion: "reduce" }), page = await ctx.newPage(), errors = [];
    page.setDefaultTimeout(6000);
    page.on("pageerror", (e) => errors.push(e.message.split("\n")[0]));
    await page.route("**/*", (r) => (new URL(r.request().url()).hostname === "127.0.0.1" ? r.continue() : r.abort()));   // no maps, fonts or other sites
    await page.goto(url, { waitUntil: "load" });
    return { page, errors, close: () => ctx.close() };
  };
  /** Run one try. If the try itself breaks, the result is unknown, never fine. */
  const attempt = async (id, what, fn) => { if (only && !only.includes(id)) return; try { const r = await fn(); if (r) put(id, what, r[0], r[1]); } catch (e) { put(id, what, "unknown", e.message.split("\n")[0].slice(0, 160)); } };
  const book = async (page, who) => {
    await page.locator("[data-book]:visible").first().click();
    await page.locator("#bookDlg[open]").waitFor();
    if (await page.locator("#bookBody .opt").count()) { await page.locator("#bookBody .opt").first().click(); await next(page); }
    for (const d of await page.locator("#bookBody [data-d]:not([disabled])").all()) { await d.click(); if (await page.locator("#timesBox .times button").count()) break; }
    await page.locator("#timesBox .times button").first().click(); await next(page);
    await page.fill("#fn", who); await page.fill("#ph", "(415) 555-0142");
  };
  const next = async (page) => { await page.waitForTimeout(480); await page.click("#bookNext"); };
  const booked = (page, who) => page.evaluate((n) => window.OD.load().appts.filter((a) => a.client === n).length, who);

  try {
    // 1. An impatient customer double taps every button.
    await attempt("double-tap", "Double tapping makes one booking", async () => {
      const { page, close } = await open(); try {
        const who = "Dee Double";
        await book(page, who); await page.waitForTimeout(480);
        await page.locator("#bookNext").dblclick();   // the second tap lands on the confirm step
        await page.waitForTimeout(100);
        if (await booked(page, who)) return ["fail", "The second tap of \"Continue\" confirmed the booking before they could read it."];
        await page.waitForTimeout(480); await page.locator("#bookNext").dblclick(); await page.waitForTimeout(150);
        const n = await booked(page, who);
        if (n !== 1) return ["fail", n ? `It made ${n} bookings.` : "It made no booking at all."];
        return (await page.locator("#bookDlg[open]").count()) ? ["ok"] : ["fail", "The second tap closed the confirmation, so they never saw that it worked."];
      } finally { await close(); }
    });
    // 2. Someone else takes the slot while they type.
    await attempt("booked-truth", "\"Booked\" only shows when it really is", async () => {
      const { page, close } = await open(); try {
        await book(page, "Lee Late"); await next(page); await page.waitForTimeout(480);
        await page.evaluate(() => {   // fill every chair at every time, so nothing is left to book
          const { slots, book, SERVICES, iso, addDays } = window.OD;
          for (let i = 0; i < 15; i++) { const d = iso(addDays(new Date(), i)); for (const s of SERVICES) for (let n = 0; n < 60; n++) { const t = slots(s.id, d)[0]; if (!t || !book({ service: s.id, date: d, start: t, client: "Taken" })) break; } }
        });
        await page.click("#bookNext"); await page.waitForTimeout(200);
        const said = await page.evaluate(() => document.querySelector("#bookDlg").innerText + " " + (document.querySelector("#toast")?.innerText || ""));
        if (!(await booked(page, "Lee Late")) && /\bbooked\b|on the books|all set/i.test(await page.locator("#bookDlg .dlg-head").innerText())) return ["fail", "It says they're booked, but no booking was made."];
        return /taken|another|full|try again|call us/i.test(said) ? ["ok"] : ["fail", "The time was gone and the page didn't say so."];
      } finally { await close(); }
    });
    // 3. What they typed survives going back, and closing the window by mistake.
    await attempt("typed-kept", "Typed details are kept", async () => {
      const { page, close } = await open(); try {
        await book(page, "Kay Keeper"); await page.click("#bookBack"); await next(page);
        if ((await page.inputValue("#fn")) !== "Kay Keeper") return ["fail", "Going back one step wiped the name they typed."];
        await page.keyboard.press("Escape"); await page.waitForTimeout(100);
        await page.evaluate(() => window.OD.openBook(window.OD.SERVICES[0].id)); await page.locator("#timesBox").waitFor();
        for (const d of await page.locator("#bookBody [data-d]:not([disabled])").all()) { await d.click(); if (await page.locator("#timesBox .times button").count()) break; }
        await page.locator("#timesBox .times button").first().click(); await next(page);
        return (await page.inputValue("#fn")) === "Kay Keeper" ? ["ok"] : ["fail", "Closing the booking window wiped the name they typed."];
      } finally { await close(); }
    });
    // 4. The connection drops in the middle of a call.
    await attempt("no-connection", "The call still answers when the connection drops", async () => {
      const { page, close } = await open(); try {
        if (!(await page.evaluate(() => !!window.OD?.openCall))) return ["unknown", "This page has no call demo."];
        const notice = await page.evaluate(() => { window.OD.openCall(); return document.querySelector("#callNotice")?.innerText || ""; });
        if (!/\bAI\b/.test(notice)) return ["fail", "It doesn't say it's an AI before the call starts."];
        await page.click("#callStart"); await page.locator("#chat .msg.ai").first().waitFor();
        await page.fill("#sayInput", "What are your hours?"); await page.locator("#sayForm button[type=submit]").click();
        const back = await page.waitForFunction(() => { const m = [...document.querySelectorAll("#chat .msg")], i = m.findIndex((x) => /what are your hours/i.test(x.textContent)); return i >= 0 && m.slice(i + 1).some((x) => x.classList.contains("ai")); }, null, { timeout: 5000 }).catch(() => null);
        const kept = await page.evaluate(() => /what are your hours/i.test(document.querySelector("#chat").innerText + document.querySelector("#sayInput").value));
        return !kept ? ["fail", "What they typed disappeared."] : back ? ["ok"] : ["fail", "It went quiet, with no message."];
      } finally { await close(); }
    });
    // 5. A small phone: nothing slides sideways, buttons are big enough for a thumb.
    const small = [], seen = new Set(), slides = [], cut = [];
    await attempt("small-phone", "Everything fits on a 360-pixel phone", async () => {
      const { page, close } = await open(); try {
        const look = async (where) => {
          const w = await page.evaluate(wide); if (w > 1) slides.push(`${where} is ${w} pixels too wide`);
          cut.push(...(await page.evaluate(cutOff)).map((t) => `"${t}"`));
          for (const t of await page.evaluate(targets)) if (!seen.has(t.what)) { seen.add(t.what); small.push(t); }
          if (shots) { mkdirSync(shots, { recursive: true }); await page.screenshot({ path: join(shots, `${where.replace(/\W+/g, "-")}.png`) }); }
        };
        await look("the page"); await page.locator("[data-book]:visible").first().click(); await look("booking step 1"); await page.keyboard.press("Escape");
        await book(page, "Wolfeschlegelsteinhausenbergerdorff Nguyễn"); await look("booking step 3"); await next(page); await page.waitForTimeout(480); await look("booking step 4");
        await page.click("#bookNext"); await page.waitForTimeout(150); await look("the confirmation");
        await page.waitForTimeout(480); await page.click("#bookNext"); await page.evaluate(() => window.OD?.openCall?.()); await look("the call");
        return slides.length ? ["fail", slides.join("; ") + "."] : cut.length ? ["fail", `Words run past the edge: ${[...new Set(cut)].slice(0, 4).join(", ")}.`] : ["ok"];
      } finally { await close(); }
    });
    const list = (a) => a.slice(0, 6).map((t) => `"${t.what}" (${t.px} px)`).join(", ") + (a.length > 6 ? ` and ${a.length - 6} more` : "");
    if (!only || only.includes("small-phone")) if (out.find((x) => x.id === "small-phone").state === "unknown") put("thumb", "Buttons are big enough to tap", "unknown", "The phone check didn't finish.");
    else { const tiny = small.filter((t) => t.px < 24); put("thumb", "Buttons are big enough to tap", tiny.length ? "fail" : small.length ? "look" : "ok", tiny.length ? `Under 24 pixels: ${list(tiny)}.` : small.length ? `Under 44 pixels, which is small for a thumb: ${list(small)}.` : ""); }
    // 6. No mouse.
    await attempt("keyboard", "It works with a keyboard alone", async () => {
      const { page, close } = await open(DESK); try {
        const blind = []; let reached = false;
        for (let i = 0; i < 30; i++) {
          await page.keyboard.press("Tab");
          const r = await page.evaluate(() => {
            const el = document.activeElement; if (!el || el === document.body) return null;
            const pic = () => { const s = getComputedStyle(el); return [s.outlineStyle === "none" || !parseFloat(s.outlineWidth) ? "" : s.outline, s.boxShadow, s.borderColor, s.backgroundColor, s.textDecoration, s.transform, s.top].join("|"); };
            const on = pic(); el.blur(); const off = pic(); el.focus();
            return { book: el.matches("[data-book]"), same: on === off, what: (el.getAttribute("aria-label") || el.textContent || el.id).trim().slice(0, 40) };
          });
          if (!r) break; if (r.same && !/iframe/i.test(r.what)) blind.push(r.what); if (r.book) reached = true;
        }
        if (!reached) return ["fail", "The Book button can't be reached with the Tab key."];
        if (blind.length) return ["fail", `You can't see where you are on: ${[...new Set(blind)].slice(0, 4).map((x) => `"${x}"`).join(", ")}.`];
        await page.locator("[data-book]:visible").first().focus(); await page.keyboard.press("Enter"); await page.locator("#bookDlg[open]").waitFor();
        await page.keyboard.press("Escape"); await page.waitForTimeout(150);
        if (await page.locator("#bookDlg[open]").count()) return ["fail", "Escape doesn't close the booking window."];
        return (await page.evaluate(() => document.activeElement?.matches("[data-book]"))) ? ["ok"] : ["fail", "Closing the booking window loses their place on the page."];
      } finally { await close(); }
    });
    // 7. One price everywhere: the menu, the booking and the receptionist.
    await attempt("one-price", "Every price is the same in the menu, the booking and on the phone", async () => {
      const { page, close } = await open(DESK); try {
        const bad = await page.evaluate(() => {
          const { SERVICES, CATS, openBook } = window.OD, out = [], num = (t) => { const m = String(t).replace(/,/g, "").match(/\d+(\.\d+)?/); return m ? +m[0] : null; };
          const menu = {}; for (const b of document.querySelectorAll("#svcMenu [data-book]")) if (b.dataset.book) menu[b.dataset.book] = num(b.closest(".row,[data-row],li,div")?.querySelector(".p")?.textContent);
          openBook(); const flow = {};
          for (const c of Object.keys(CATS)) { document.querySelector(`#bookBody [data-cat="${c}"]`)?.click(); for (const o of document.querySelectorAll("#bookBody .opt[data-svc]")) flow[o.dataset.svc] = num(o.querySelector("b")?.textContent); }
          for (const s of SERVICES) {
            let said = ""; const k = (s.kw || []).slice().sort((a, b) => b.length - a.length)[0];
            if (k && window.ODRules) { const c = window.ODRules({ onAI: (t) => { said = t; }, onEnd() {} }); c.reply(`how much is ${k}?`); }
            const phone = said.toLowerCase().includes(s.name.toLowerCase()) ? num(said.slice(said.toLowerCase().indexOf(s.name.toLowerCase()) + s.name.length)) : null;
            const all = [["menu", menu[s.id]], ["booking", flow[s.id]], ["phone", phone]].filter(([, v]) => v != null);
            if (menu[s.id] == null && flow[s.id] == null) out.push(`${s.name} is missing`);
            else if (new Set(all.map(([, v]) => v)).size > 1) out.push(`${s.name}: ${all.map(([w, v]) => `$${v} in the ${w}`).join(", ")}`);
          }
          return out;
        });
        return bad.length ? ["fail", bad.slice(0, 4).join("; ") + "."] : ["ok"];
      } finally { await close(); }
    });
    // 8. Broken code or leftovers a customer would see.
    await attempt("no-leftovers", "No errors or leftover code on the page", async () => {
      const { page, errors, close } = await open(DESK); try {
        await page.waitForTimeout(400); const text = await page.evaluate(() => document.body.innerText), m = text.match(JUNK);
        if (errors.length) return ["fail", `The page's code broke: ${errors[0]}`];
        if (m) return ["fail", `The page shows "${text.slice(Math.max(0, m.index - 20), m.index + 25).replace(/\s+/g, " ")}".`];
        const gone = await page.evaluate(() => [...document.images].filter((i) => i.complete && !i.naturalWidth && i.getBoundingClientRect().width).map((i) => i.getAttribute("src")));
        return gone.length ? ["fail", `Pictures that don't load: ${gone.slice(0, 3).join(", ")}.`] : ["ok"];
      } finally { await close(); }
    });
    // 9. The same demo with awkward facts, in a throwaway copy.
    await attempt("awkward-names", "Long, foreign and one-letter names still fit", async () => {
      const f = bizFile || [join(root, "business.json"), join(root, "../business.json")].find(existsSync);
      if (!f) return ["unknown", "business.json wasn't found; give it with --biz."];
      const dir = mkdtempSync(join(tmpdir(), "demo-check-")), look = design || [join(dirname(f), "design"), join(root, "design")].find(existsSync);
      made.push(dir); writeFileSync(join(dir, "business.json"), JSON.stringify(awkward(JSON.parse(readFileSync(f, "utf8")))));
      const r = spawnSync(process.execPath, [join(HERE, "omni-demo-scaffold.mjs"), "--biz", join(dir, "business.json"), "--out", join(dir, "site"), ...(existsSync(join(pub, "img")) ? ["--img", join(pub, "img")] : []), ...(look ? ["--design", look] : [])], { encoding: "utf8" });
      if (!existsSync(join(dir, "site/public/index.html"))) return ["unknown", `The awkward copy didn't build: ${(r.stderr || "").split("\n")[0]}`];
      const odd = await serve(join(dir, "site/public")); try {
        const bad = [];
        for (const [name, view] of [["phone", PHONE], ["computer", DESK]]) {
          const { page, errors, close } = await open(view, odd.url); try {
            const w = await page.evaluate(wide); if (w > 1) bad.push(`on a ${name} the page is ${w} pixels too wide`);
            const text = await page.evaluate(() => document.body.innerText); if (JUNK.test(text)) bad.push(`"${text.match(JUNK)[0]}" shows on the page`);
            if (errors.length) bad.push(`the page's code broke: ${errors[0]}`);
            const off = await page.evaluate(cutOff); if (off.length) bad.push(`on a ${name}, words run past the edge: ${off.map((t) => `"${t}"`).join(", ")}`);
            if (view === PHONE) {
              await page.locator("[data-book]:visible").first().click(); const b = await page.evaluate(wide), s = await page.evaluate(() => { const x = document.querySelector("#bookBody"); return x.scrollWidth - x.clientWidth; });
              if (b > 1 || s > 1) bad.push("the booking window slides sideways");
              const off = await page.evaluate(cutOff); if (off.length) bad.push(`in the booking window, words run past the edge: ${off.map((t) => `"${t}"`).join(", ")}`);
            }
            if (shots) { mkdirSync(shots, { recursive: true }); await page.screenshot({ path: join(shots, `awkward-${name}.png`) }); }
          } finally { await close(); }
        }
        return bad.length ? ["fail", [...new Set(bad)].join("; ") + "."] : ["ok"];
      } finally { odd.close(); }
    });
    if (!only) put("speed", "How fast it feels on a real phone", "not measured", "This computer can't stand in for a customer's phone and signal. Open it on yours.");
  } finally { site.close(); await browser.close(); }
  return out;
}

/** The same business with facts that break careless pages. For the throwaway copy only. */
export function awkward(biz) {
  const b = structuredClone(biz), long = "Bartholomew's Extraordinarily Long & Très Élégante Beauty Atelier";
  Object.assign(b, { name: long, short: long.slice(0, 34), owner: "Ø", headline: `Donaudampfschifffahrtsgesellschaft & ${biz.headline || ""}`, sampleClients: ["Wolfeschlegelsteinhausenbergerdorffwelche N.", "李", "O", "Nguyễn Thị Ánh Nguyệt", "محمد"] });
  b.services = b.services.map((s, i) => (i ? s : { ...s, name: "Keratin smoothing, balayage and gloss with a scalp treatment (long hair)", price: 1250 }));
  b.team = [{ name: "Wolfeschlegelsteinhausenbergerdorff" }, { name: "李", role: "Senior colour specialist and educator" }];
  b.address = { ...b.address, line1: "Suite 1200-B, 10880 Martin Luther King Jr. Memorial Boulevard Northwest" };
  delete b.live;
  return b;
}

const MARK = { ok: "ok     ", fail: "FAIL   ", look: "look   ", unknown: "unknown", "not measured": "not measured" };
export const verdict = (rows) => (rows.some((r) => r.state === "fail") ? 1 : rows.some((r) => r.state === "unknown") ? 3 : 0);
if (isMain(import.meta.url)) {
  const { readArgs } = await core("args.mjs"), a = readArgs(process.argv.slice(2), { flags: ["json"] });
  if (!a._[0]) { console.error("usage: node scripts/demo-check.mjs <demo folder> [--biz business.json] [--design <dir>] [--json] [--shots <dir>]"); process.exit(2); }
  try {
    const rows = await checkDemo(a._[0], { biz: a.biz, design: a.design, shots: a.shots && resolve(a.shots) });
    if (a.json) console.log(JSON.stringify(rows, null, 2));
    else { for (const r of rows) console.log(`${MARK[r.state]} ${r.what}${r.note ? `\n        ${r.note}` : ""}`); const v = verdict(rows); console.log(v === 1 ? "\nFix the FAIL lines before anyone sees this." : v === 3 ? "\nNothing failed, but the unknown lines weren't checked." : "\nNothing failed."); }
    process.exitCode = verdict(rows);
  } catch (e) { console.error(`✖ ${e.message}`); process.exitCode = 2; }
}
