#!/usr/bin/env node
// Go-live pack: the business said yes, so the demo becomes their real site. Costs nothing and publishes nothing.
//   confirm    --biz <business.json> --by "<owner's name>"     the owner checked the hours, prices and services: write it down
//   questions  --biz <business.json> --site <dir>              five customer questions, to answer from the page's own words
//   check      --biz <business.json> --site <dir> (--demo <dir or https address> | --no-demo) [--json]
//   note       --biz <business.json> --out <file.md>           one page for the owner about their Google Business Profile
// Build the site first with: omni-demo-scaffold.mjs --live. Exit 0 = ready, 1 = something must be fixed, 2 = wrong usage.
import "./lib/help.mjs";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { webFetch } from "./lib/net.mjs";
import { DAYS, factsHash, is555, localBusiness, readLd, servedText } from "./lib/site-facts.mjs";
import { isMain } from "./lib/main.mjs";

const norm = (s) => String(s).toLowerCase().replace(/[\u2018\u2019]/g, "'").replace(/\s+/g, " ").trim();
const clock = (h) => `${h % 12 || 12}${h >= 12 && h < 24 ? "pm" : "am"}`;

/** Five questions a customer would ask, with the fact each answer has to contain. */
export function questionsFor(B) {
  const s = B.services[0], t = B.services[1] || s, closed = (B.hours.closedDays || [])[0], day = DAYS[closed ?? 1];
  return [
    { ask: `How much is ${s.name.toLowerCase()}?`, needs: [s.name, `$${s.price}`] },
    { ask: `How long does ${t.name.toLowerCase()} take?`, needs: [t.name, `${t.mins} min`] },
    { ask: `Are you open on ${day}?`, needs: closed === undefined ? [clock(B.hours.open)] : [day.slice(0, 3), "closed"] },
    { ask: "Where are you?", needs: [B.address.line1] },
    { ask: "What number do I call?", needs: [B.phone] },
  ];
}

/** Every problem that must be fixed before the site can go live, in plain words. page = the HTML as served. */
export function goLiveFaults({ B, page, headers = "", robots = "", script = "", demo = null, answers = null }) {
  const bad = [], text = servedText(page), low = norm(text), ld = readLd(page), all = page + script;
  if (!B.live?.host) bad.push(`business.json has no live.host (the real site's address).`);
  // 1. Sample data
  if (/concept preview|sample menu|not the live site|\bsample (data|prices?)\b/i.test(text)) bad.push(`The page still has demo wording: "${text.match(/[^\n]*(concept preview|sample menu|not the live site|sample (data|prices?))[^\n]*/i)[0].slice(0, 90)}". Change it in business.json and rebuild.`);
  if (/linden lane|100 example street|\bexample\.(com|org)\b/i.test(all)) bad.push("The page still has details from the example business.");
  if (is555(B.phoneE164) || /\b555[-. ]?01\d\d\b/.test(text)) bad.push(`The phone number (${B.phone}) is a made-up 555 number.`);
  if (/id="(bookDlg|callDlg|omni)"/.test(page)) bad.push("The page still has the demo booking or call window. Its bookings are saved only in the visitor's own browser, so the business would never see them. Rebuild with --live.");
  if (/lorem ipsum|\{\{\w+\}\}/i.test(all)) bad.push("The page has filler text or an unfilled blank.");
  // 2. The words on the page, the machine-readable details and business.json must agree
  if (!ld) bad.push("The page has no machine-readable business details (schema.org).");
  else {
    const want = localBusiness(B, B.live?.host || B.host), offer = new Map((ld.makesOffer || []).map((o) => [norm(o.itemOffered?.name), o.price]));
    for (const [k, name] of [["name", "name"], ["telephone", "phone number"], ["url", "web address"]]) if (ld[k] !== want[k]) bad.push(`The ${name} differs: the page's data says "${ld[k]}", business.json says "${want[k]}".`);
    if (JSON.stringify(ld.address) !== JSON.stringify(want.address)) bad.push("The address in the page's data differs from business.json.");
    if (JSON.stringify(ld.openingHoursSpecification) !== JSON.stringify(want.openingHoursSpecification)) bad.push("The opening hours in the page's data differ from business.json.");
    if (ld.aggregateRating || ld.review) bad.push("The page's data has star ratings. Google allows those only on sites that review other businesses.");
    const rows = new Map([...page.matchAll(/<h3>([^<]+)<\/h3><small>[^<]*<\/small><\/div><span class="p"><small>from<\/small> \$([\d.]+)/g)].map((m) => [norm(m[1].replace(/&amp;/g, "&").replace(/&quot;/g, '"')), m[2]]));
    for (const s of B.services) {
      const seen = rows.get(norm(s.name)), data = offer.get(norm(s.name));
      if (seen === undefined) bad.push(`"${s.name}" is not on the page as served.`);
      if (new Set([seen, data, String(s.price)].filter((x) => x !== undefined)).size > 1 || data === undefined) bad.push(`The price of "${s.name}" does not match everywhere: page $${seen ?? "?"}, page data $${data ?? "?"}, business.json $${s.price}.`);
    }
  }
  const digits = text.replace(/[^\d]/g, "");
  if (!digits.includes(B.phoneE164.replace(/\D/g, "").slice(-10))) bad.push("The phone number is not on the page as text.");
  for (const l of B.hours.label) if (!low.includes(norm(l))) bad.push(`The hours line "${l}" is not on the page as text.`);
  const label = norm(B.hours.label.join(" "));
  for (const h of [B.hours.open, B.hours.close]) if (!new RegExp(`(^|\\D)${h % 12 || 12}(:00)?(\\D|$)`).test(label) && !(h === 12 && /noon/.test(label)) && !(h === 24 && /midnight/.test(label))) bad.push(`The hours shown to people ("${B.hours.label.join(", ")}") don't include ${clock(h)}, but the hours given to search engines do.`);
  // 3. The owner has confirmed, and nothing changed since
  const c = B.live?.confirmed;
  if (!c?.by || !c?.on) bad.push(`The owner has not confirmed the hours, prices and services yet. Ask them, then run: omni-golive.mjs confirm --biz <file> --by "<their name>".`);
  else if (c.facts !== factsHash(B)) bad.push(`Something changed after ${c.by} confirmed the facts on ${c.on}. Ask them again, then run confirm.`);
  // 4. Findable, with the demo copy hidden
  if (/<meta[^>]+robots[^>]+noindex/i.test(page) || /x-robots-tag:[^\n]*noindex/i.test(headers)) bad.push("The live page is still hidden from search engines (noindex).");
  if (/user-agent:\s*\*\s*\n\s*disallow:\s*\/\s*$/im.test(robots)) bad.push("robots.txt still keeps search engines out.");
  if (demo === null) bad.push("The demo copy was not looked at. Pass --demo <its folder or address>, or --no-demo if there isn't one.");
  else if (demo !== false && !(/<meta[^>]+robots[^>]+noindex/i.test(demo.page) || /x-robots-tag:[^\n]*noindex/i.test(demo.headers))) bad.push("The demo copy is not hidden from search engines, so it would compete with the real site.");
  // 5. The question test: every answer quotes the page and holds the fact
  if (!answers) bad.push("The five customer questions have not been answered from the page yet. Run questions first.");
  else for (const q of questionsFor(B)) {
    const a = answers.find((x) => x.ask === q.ask), quote = norm(a?.quote || "");
    if (!quote) bad.push(`No answer yet: "${q.ask}"`);
    else if (!low.includes(quote)) bad.push(`"${q.ask}": the quote is not on the page as served: "${a.quote}"`);
    else if (!q.needs.every((n) => quote.includes(norm(n)))) bad.push(`"${q.ask}": the quote does not answer it (it should contain ${q.needs.join(" and ")}).`);
  }
  return bad;
}

export function profileNote(B) {
  return `# Keep your Google listing and your website saying the same thing

For ${B.name}. One page, five minutes a month.

Google shows your **Business Profile** (the box with your hours, map and reviews) in Search and Maps, and says it also helps your business appear in its AI answers. When the profile and the website disagree, customers turn up at the wrong time.

**Today, check that the profile says exactly this:**

- Name: ${B.name}
- Address: ${B.address.line1}, ${B.address.line2}
- Phone: ${B.phone}
- Hours: ${B.hours.label.join("; ")}
- Website: https://${B.live?.host || B.host}/

**Each time something changes** (hours, a price, a service, a holiday closing): change the profile at business.google.com and tell whoever looks after your website, the same day.

**Holidays:** set special hours in the profile a week ahead.

**Reviews:** answer them in your own words. Never pay for, trade for or write your own reviews; US rules forbid fake ones.

**What nobody can promise:** a first place in Google or in an AI answer. Be careful with anyone who sells that.
`;
}

const dirPage = (d) => ({ page: readFileSync(join(d, "public/index.html"), "utf8"), headers: existsSync(join(d, "public/_headers")) ? readFileSync(join(d, "public/_headers"), "utf8") : "" });
async function demoPage(where) {
  if (!/^https?:\/\//.test(where)) return dirPage(resolve(where));
  const r = await webFetch(where, { redirect: "follow", signal: AbortSignal.timeout(15000) });
  if (r.status === 404 || r.status === 410) return false; // taken down: nothing left to hide
  if (!r.ok) throw new Error(`the demo answered ${r.status}, so I can't tell whether it is hidden`);
  return { page: await r.text(), headers: `x-robots-tag: ${r.headers.get("x-robots-tag") || ""}` };
}

async function main() {
  const [cmd, ...rest] = process.argv.slice(2), arg = (n) => { const i = rest.indexOf("--" + n); return i >= 0 ? rest[i + 1] : undefined; }, has = (n) => rest.includes("--" + n);
  const usage = () => { console.error(readFileSync(new URL(import.meta.url), "utf8").split("\n").slice(1, 8).map((l) => l.replace(/^\/\/ ?/, "")).join("\n")); process.exit(2); };
  if (!["confirm", "questions", "check", "note"].includes(cmd) || !arg("biz")) usage();
  const file = resolve(arg("biz")), B = JSON.parse(readFileSync(file, "utf8"));
  if (cmd === "confirm") {
    if (!arg("by")) usage();
    B.live = { ...B.live, confirmed: { by: arg("by"), on: new Date().toISOString().slice(0, 10), facts: factsHash(B) } };
    writeFileSync(file, JSON.stringify(B, null, 2) + "\n");
    return console.log(`Written down: ${arg("by")} confirmed the hours, address, phone, services and prices today. If any of them changes, ask again.`);
  }
  if (cmd === "note") { if (!arg("out")) usage(); writeFileSync(resolve(arg("out")), profileNote(B)); return console.log(`Written: ${resolve(arg("out"))}`); }
  if (!arg("site")) usage();
  const site = resolve(arg("site")), qa = join(site, "customer-questions.json"), { page, headers } = dirPage(site);
  if (cmd === "questions") {
    const old = existsSync(qa) ? JSON.parse(readFileSync(qa, "utf8")) : [];
    const list = questionsFor(B).map((q) => ({ ask: q.ask, quote: old.find((o) => o.ask === q.ask)?.quote || "" }));
    writeFileSync(qa, JSON.stringify(list, null, 2) + "\n");
    console.log(`The page as served, with no script run:\n\n${servedText(page)}\n\nAnswer each question using only the words above. Put the exact words you used in "quote" in:\n${qa}\n\n${list.map((q, i) => `${i + 1}. ${q.ask}`).join("\n")}\n\nIf the page doesn't answer one, leave it empty: that is the finding.`);
    return;
  }
  const read = (f) => (existsSync(join(site, "public", f)) ? readFileSync(join(site, "public", f), "utf8") : "");
  const demo = has("no-demo") ? false : arg("demo") ? await demoPage(arg("demo")) : null;
  const bad = goLiveFaults({ B, page, headers, robots: read("robots.txt"), script: read("business.js"), demo, answers: existsSync(qa) ? JSON.parse(readFileSync(qa, "utf8")) : null });
  if (has("json")) console.log(JSON.stringify({ ready: !bad.length, faults: bad }, null, 2));
  else console.log(bad.length ? `Not ready to go live. ${bad.length} thing(s) to fix:\n- ${bad.join("\n- ")}` : `Ready to go live at https://${B.live.host}/. The page, its data and business.json agree, ${B.live.confirmed.by} confirmed the facts on ${B.live.confirmed.on}, and all five customer questions are answered on the page.\nPublishing is still a person's decision.`);
  process.exit(bad.length ? 1 : 0);
}
if (isMain(import.meta.url)) main().catch((e) => { console.error(`omni-golive: ${e.message}`); process.exit(1); });
