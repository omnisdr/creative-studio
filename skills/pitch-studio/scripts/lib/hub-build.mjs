// Demo hub assembly: every live demo on one Worker (one path each), shared kit files stored once, and a private page
// per rep that lists their live demos with the link, the reel and a short talk track. Pure file work, no network.
import { createHash } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
export const KIT = join(HERE, "../../templates/omni-demo");
export const HUB_TPL = join(HERE, "../../templates/omni-hub");
// Cloudflare Workers static assets, files per Worker version (developers.cloudflare.com/workers/platform/limits/,
// checked 2026-12-14): Free 20,000 · Paid 100,000. Each file at most 25 MiB.
export const ASSET_LIMIT = { free: 20000, paid: 100000 };
export const MAX_ASSET_BYTES = 25 * 1024 * 1024;

export const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const sha = (file) => createHash("sha256").update(readFileSync(file)).digest("hex");
const walk = (dir, out = []) => { if (!existsSync(dir)) return out; for (const e of readdirSync(dir, { withFileTypes: true })) { const p = join(dir, e.name); if (e.isDirectory()) walk(p, out); else out.push(p); } return out; };
export const countFiles = (dir) => walk(dir).length;

/** Kit files a demo can borrow from /_kit/ (everything the scaffold copies unchanged). */
export function kitFiles() {
  return readdirSync(join(KIT, "public")).filter((f) => /\.(js|css)$/.test(f) && f !== "business.js" && f !== "brand.css");
}

const SHOW = {
  booking: "booking online in under a minute",
  voice: "the AI receptionist answering the phone",
  calendar: "the owner's calendar filling itself",
  ads: "the ads, then the site they land on",
  video: "the reel, then the live site",
};
const DAY = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

/** The rep's talk track, from the brief alone: what to lead with, three things to try, what is still unconfirmed. */
export function talkTrack(brief, biz, now = new Date()) {
  const B = brief.business, P = brief.prospect || {};
  const svc = biz.services[0];
  const closed = new Set(biz.hours?.closedDays || []);
  // A weekday, not "tomorrow": the rep reads this days after the build. Saturday first (busy), then any open day.
  const day = DAY[[6, 5, 4, 3, 2, 1, 0].find((d) => !closed.has(d)) ?? 6];
  const ask = biz.parking ? "Where do I park?" : biz.walkIns ? "Do you take walk-ins?" : `Are you open on ${DAY[[1, 2, 3, 4, 5, 6, 0].find((d) => !closed.has(d)) ?? 6]}?`;
  const pains = (P.pains || []).join(" ").toLowerCase();
  const third = /call|phone|voicemail|miss|answer/.test(pains)
    ? "Call again and ask to book: the receptionist answers when nobody at the front desk can"
    : /instagram|dm|message|text/.test(pains)
      ? "Open Omni-App and show the inbox: calls, bookings and messages land in one place"
      : "Open Omni-App and show the day view: every booking and call in one place";
  const tryIt = biz.callButtons === false
    ? [`Book a ${svc.name} for ${day}, then flip the switch at the bottom to Omni-App: it's on the calendar`, third.replace(/^Call again[^:]*: /, "Show the chat assistant: ")]
    : [`Tap "Call now" and ask "${ask}"`, `Book a ${svc.name} for ${day}, then flip the switch at the bottom to Omni-App: it's on the calendar`, third];
  const toConfirm = [
    ...(brief.notChecked || []),
    ...(brief.conflicts || []).map((c) => (typeof c === "string" ? c : c.what || c.field || JSON.stringify(c))),
    `Prices are starting prices from ${B.website ? "their website" : "your research"}; ${B.owner || "the owner"} confirms them`,
  ].slice(0, 6);
  return { lead: SHOW[P.showFirst] || SHOW.booking, tryIt, toConfirm, contact: P.contact || B.owner || "", meetingAt: P.meetingAt || null };
}

/** HANDOFF.md for the reviewer's files (same words the rep sees on their page). */
export function handoffMd(name, url, talk, reel) {
  return `# ${name}: your demo is ready
Demo: ${url} (sample prices; photos with people stay off until the owner says yes)
Lead with: ${talk.lead}

Try it before the call
${talk.tryIt.map((t, i) => `${i + 1}. ${t}`).join("\n")}
${reel ? "\nReel: on your demo page (9:16, for a text or DM)\n" : ""}
Still to confirm with them: ${talk.toConfirm.join("; ") || "nothing"}
Next step: paste the demo link into your Gemini pitch assistant ("demo is ready") for talking points and a practice call.
`;
}

const days = (iso, now) => Math.max(0, Math.ceil((Date.parse(iso) - now) / 86400e3));
const fmtDate = (iso) => new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric" });

/** The rep's private page: every live demo (newest first), copy-link buttons, reel, talk track. */
export function repPage({ rep, demos, host, agency, now = Date.now() }) {
  const live = demos.filter((d) => !d.expiresAt || Date.parse(d.expiresAt) > now).sort((a, b) => Date.parse(b.liveAt || 0) - Date.parse(a.liveAt || 0));
  const ended = demos.filter((d) => d.expiresAt && Date.parse(d.expiresAt) <= now).slice(0, 10);
  const card = (d) => {
    const url = `https://${host}/${d.id}/`;
    return `<article class="demo">
  <header><div><h2>${esc(d.name)}</h2><p class="meta">${esc(d.city || "")}${d.city ? " · " : ""}live since ${esc(fmtDate(d.liveAt))}${d.expiresAt ? ` · ${days(d.expiresAt, now)} days left` : ""}</p></div>
  <a class="open" href="${esc(url)}" target="_blank" rel="noopener">Open demo</a></header>
  <div class="link"><code>${esc(url)}</code><button type="button" data-copy="${esc(url)}">Copy link</button><button type="button" class="share" data-share="${esc(url)}" data-title="${esc(d.name)}" hidden>Share</button></div>
  <p class="seen" data-seen="${esc(d.id)}" hidden></p>
  <p class="lead"><span>Lead with</span> ${esc(d.talk.lead)}</p>
  <ol class="try">${d.talk.tryIt.map((t) => `<li>${esc(t)}</li>`).join("")}</ol>
  ${d.reel ? `<details class="reel"><summary>Reel (9:16, for a text or DM)</summary><video src="/reel/${esc(d.id)}.mp4" controls playsinline preload="none"></video><a href="/reel/${esc(d.id)}.mp4" download="${esc(d.slug)}-reel.mp4">Download the reel</a></details>` : ""}
  ${d.talk.toConfirm.length ? `<p class="confirm"><span>Still to confirm</span> ${d.talk.toConfirm.map(esc).join(" · ")}</p>` : ""}
</article>`;
  };
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="robots" content="noindex, nofollow"><meta name="color-scheme" content="light dark">
<meta name="theme-color" content="#f6f2ea" media="(prefers-color-scheme: light)"><meta name="theme-color" content="#13110e" media="(prefers-color-scheme: dark)">
<title>${esc(rep.name)}’s demos</title>
<style>
:root{--bg:#f6f2ea;--paper:#fffdf8;--ink:#1d1a16;--ink2:#5d564c;--line:#e6ded0;--gold:#8a5f1f;--gold-l:#d9b06a;--chip:#f1e8d8;--ok:#2f6f48;
--shadow:0 1px 0 rgba(0,0,0,.03),0 14px 34px -20px rgba(60,40,10,.3);--serif:"Iowan Old Style","Palatino Linotype",Palatino,Georgia,serif;
--sans:-apple-system,BlinkMacSystemFont,"SF Pro Text","Segoe UI Variable Text","Segoe UI",system-ui,sans-serif;--mono:"SF Mono",ui-monospace,Menlo,Consolas,monospace;--out:cubic-bezier(.22,1,.36,1)}
@media (prefers-color-scheme:dark){:root{--bg:#13110e;--paper:#1c1915;--ink:#f3ece0;--ink2:#b3a998;--line:#302a23;--gold:#e0b977;--gold-l:#ecd3a2;--chip:#28221b;--ok:#8fd1a6;--shadow:0 18px 40px -24px rgba(0,0,0,.8)}}
*{box-sizing:border-box}[hidden]{display:none!important}html{-webkit-text-size-adjust:100%}
body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.55 var(--sans);-webkit-font-smoothing:antialiased;-webkit-tap-highlight-color:transparent}
::selection{background:var(--gold-l);color:#1d1a16}
:focus-visible{outline:2px solid var(--gold);outline-offset:2px}
.wrap{max-width:760px;margin:0 auto;padding:max(48px,env(safe-area-inset-top)) 20px max(72px,env(safe-area-inset-bottom))}
h1{font:400 clamp(38px,7vw,56px)/1.04 var(--serif);letter-spacing:-.02em;margin:0 0 12px;text-wrap:balance}
.lede{color:var(--ink2);margin:0 0 32px;font-size:17px;max-width:56ch;text-wrap:pretty}
.count{color:var(--ink);font-weight:600}
.demo{background:var(--paper);border:1px solid var(--line);border-radius:20px;box-shadow:var(--shadow);padding:22px 22px 18px;margin-bottom:14px}
.demo header{display:flex;justify-content:space-between;gap:16px;align-items:flex-start}
.demo h2{font:400 27px/1.15 var(--serif);margin:0;text-wrap:balance}.meta{margin:5px 0 0;color:var(--ink2);font-size:14px;font-variant-numeric:tabular-nums}
.open,.link button{display:inline-flex;align-items:center;justify-content:center;min-height:44px;border-radius:999px;font:600 14px/1 var(--sans);cursor:pointer;text-decoration:none;touch-action:manipulation;transition:background-color .2s var(--out),border-color .2s var(--out),color .2s var(--out),transform .15s var(--out)}
.open{flex:none;background:var(--ink);color:var(--bg);padding:0 18px}
.open:hover{background:color-mix(in oklab,var(--ink) 86%,var(--gold))}
.open:active,.link button:active{transform:scale(.97)}
.link{display:flex;gap:6px;align-items:center;margin:16px 0 14px;background:var(--chip);border-radius:14px;padding:6px 6px 6px 14px}
.link code{font:500 13px/1.35 var(--mono);flex:1;min-width:0;overflow-wrap:anywhere;color:var(--ink)}
.link button{flex:none;border:1px solid var(--line);background:var(--paper);color:var(--ink);padding:0 14px}
.link button:hover{border-color:var(--ink)}
.link button.done{border-color:var(--ok);color:var(--ok)}
.seen{margin:0 0 4px;font-size:15px}.seen[data-due]{color:var(--gold);font-weight:600}
.lead,.confirm{margin:12px 0;color:var(--ink2);font-size:15px;text-wrap:pretty}.lead span,.confirm span{display:block;font:600 13px/1.6 var(--sans);color:var(--gold)}
.try{margin:6px 0 4px;padding-left:22px;font-size:15px}.try li{margin:5px 0;padding-left:2px}.try li::marker{color:var(--gold);font-variant-numeric:tabular-nums}
.reel{margin:14px 0 4px;border-top:1px solid var(--line);padding-top:6px}.reel summary{cursor:pointer;font-weight:600;font-size:14px;min-height:44px;display:flex;align-items:center}
.reel video{display:block;width:min(260px,100%);aspect-ratio:9/16;border-radius:16px;margin:8px 0 10px;background:#000}
.reel a{display:inline-flex;align-items:center;min-height:44px;font-size:14px;color:var(--gold);text-underline-offset:.2em}
.empty{padding:32px 24px;text-align:center;color:var(--ink2)}
.old{margin-top:36px;color:var(--ink2);font-size:14px}.old h2{font:600 14px/1.4 var(--sans);color:var(--ink);margin:0 0 6px}.old ul{margin:0;padding-left:18px}.old li{margin:3px 0}
footer{margin-top:56px;color:var(--ink2);font-size:13px;border-top:1px solid var(--line);padding-top:18px;display:flex;flex-wrap:wrap;justify-content:space-between;gap:6px 16px}
@media (max-width:560px){.wrap{padding-inline:16px}.demo{padding:18px 16px 14px;border-radius:18px}.demo header{flex-direction:column;gap:12px}.open{align-self:stretch;min-height:48px}
  .link{flex-wrap:wrap;padding:10px}.link code{flex-basis:100%;padding:2px 4px 6px}.link button{flex:1}}
.acct{margin-top:40px;background:var(--paper);border:1px solid var(--line);border-radius:20px;padding:22px}
.acct h2{font:400 24px/1.2 var(--serif);margin:0 0 6px}.acct p{margin:0 0 14px;color:var(--ink2);font-size:15px;text-wrap:pretty}
.acct-row{margin-bottom:14px}.pill{min-height:46px;padding:0 18px;border-radius:999px;border:1px solid var(--line);background:var(--chip);color:var(--ink);font:600 14px var(--sans);cursor:pointer}
.pill:hover{border-color:var(--ink)}.pill:disabled{opacity:.5;cursor:not-allowed}
.acct-pw{display:flex;flex-wrap:wrap;gap:10px;align-items:flex-end}.acct-pw label{flex:1 1 240px;display:grid;gap:6px;font-size:14px;font-weight:600;color:var(--ink2)}
.acct-pw input{min-height:46px;border:1px solid var(--line);border-radius:12px;padding:0 12px;background:var(--bg);color:var(--ink);font:16px var(--sans)}
.acct-msg{min-height:1.4em;margin:12px 0 0!important}.acct-msg[data-kind=ok]{color:var(--ok)}.acct-msg[data-kind=bad]{color:#b4432f}
.out{margin-top:8px;background:none;border:0;padding:8px 0;color:var(--ink2);font:600 14px var(--sans);text-decoration:underline;text-underline-offset:.2em;cursor:pointer}
.briefs{margin:0 0 30px}.briefs h2,.gem h2{font:400 24px/1.2 var(--serif);margin:0 0 10px}
.briefs ul{list-style:none;margin:0;padding:0;display:grid;gap:10px}
.brief{background:var(--paper);border:1px solid var(--line);border-radius:16px;padding:14px 16px;display:grid;gap:4px}
.brief b{font:600 16px/1.3 var(--sans)}.brief p{margin:0;color:var(--ink2);font-size:14.5px;text-wrap:pretty;overflow-wrap:anywhere}
.brief .chip{justify-self:start;font:600 12px/1 var(--sans);padding:6px 10px;border-radius:999px;background:var(--chip);color:var(--ink)}
.brief[data-s=needs-fix] .chip,.brief[data-s=denied] .chip,.brief[data-s=failed] .chip{color:#b4432f}.brief[data-s=live] .chip{color:var(--ok)}
.brief a{color:var(--gold);font-weight:600;font-size:14px;text-underline-offset:.2em}
.gem{margin-top:24px;background:var(--paper);border:1px solid var(--line);border-radius:20px;padding:22px}
.gem p,.gem ol{margin:0 0 12px;color:var(--ink2);font-size:15px;text-wrap:pretty}.gem ol{padding-left:20px}.gem li{margin:4px 0}
@media (prefers-reduced-motion:reduce){.open,.link button{transition:none}}
</style></head><body><main class="wrap">
<h1>${esc(rep.name)}’s demos</h1>
<p class="lede">${live.length ? `<span class="count">${live.length} live.</span> ` : ""}Every demo you sent that’s live right now. Each link works for ${esc(String(rep.days || 30))} days; send a new brief to refresh one. Only you can open this page: it’s behind your sign-in.</p>
<section class="briefs" id="briefs" aria-labelledby="briefs-h" hidden><h2 id="briefs-h">Briefs you sent</h2><ul id="briefList"></ul></section>
${live.length ? live.map(card).join("\n") : `<div class="demo empty">No live demos yet. Send a brief from your pitch assistant and it shows up here once it’s approved.</div>`}
${ended.length ? `<section class="old"><h2>Ended</h2><ul>${ended.map((d) => `<li>${esc(d.name)}: ended ${esc(fmtDate(d.expiresAt))}</li>`).join("")}</ul></section>` : ""}
<section class="acct" id="acct" aria-labelledby="acct-h">
<h2 id="acct-h">Sign-in options</h2>
<p>Use any of these on any device: Face ID or fingerprint where the device has it, your password anywhere.</p>
<div class="acct-row"><button type="button" class="pill" id="addKey">Add Face ID or fingerprint on this device</button></div>
<form class="acct-pw" id="setPw"><input type="email" name="username" autocomplete="username" value="${esc(rep.emails?.[0] || "")}" hidden readonly>
<label>Set or change your password <input type="password" name="password" autocomplete="new-password" minlength="8" required placeholder="At least 8 characters"></label>
<button type="submit" class="pill">Save password</button></form>
<p class="acct-msg" id="acctMsg" role="status" aria-live="polite"></p>
<button type="button" class="out" id="signOut">Sign out</button>
</section>
<section class="gem" aria-labelledby="gem-h">
<h2 id="gem-h">Send briefs from Gemini</h2>
<p>Connect once and your pitch assistant sends briefs straight here. No email, no copy and paste.</p>
<ol><li>On a computer, open gemini.google.com, then Settings, then <b>Connected apps</b>, then <b>Add a custom app</b>.</li>
<li>Paste this address and save. Sign in here when it asks, then press <b>Allow</b>.</li></ol>
<div class="link"><code>https://${esc(host)}/mcp</code><button type="button" data-copy="https://${esc(host)}/mcp">Copy</button></div>
<p>After that it works on your phone too. Tell your assistant "send it" when a brief is ready.</p>
</section>
<footer><span>Updated ${esc(new Date(now).toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" }))}.</span>${agency ? `<span>${esc(agency)}</span>` : ""}</footer>
</main>
<p class="sr" id="sr" aria-live="polite" style="position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)"></p>
<script>
(function(){
var sr=document.getElementById("sr");
if(navigator.share)document.querySelectorAll("[data-share]").forEach(function(b){b.hidden=false;});
function copied(b){var t=b.textContent;b.textContent="Copied";b.classList.add("done");sr.textContent="Link copied";setTimeout(function(){b.textContent=t;b.classList.remove("done");},1600);}
function fallback(text,b){var ta=document.createElement("textarea");ta.value=text;ta.setAttribute("readonly","");ta.style.position="fixed";ta.style.opacity="0";document.body.appendChild(ta);ta.select();try{document.execCommand("copy");copied(b);}catch(e){}ta.remove();}
document.addEventListener("click",function(e){
  var s=e.target.closest("[data-share]");if(s){navigator.share({title:s.dataset.title,url:s.dataset.share}).catch(function(){});return;}
  var b=e.target.closest("[data-copy]");if(!b)return;
  if(navigator.clipboard&&window.isSecureContext)navigator.clipboard.writeText(b.dataset.copy).then(function(){copied(b);},function(){fallback(b.dataset.copy,b);});else fallback(b.dataset.copy,b);
});
})();
</script>
<script type="module" src="/_auth/account.js"></script>
<script type="module" src="/_auth/briefs.js"></script>
</body></html>
`;
}

/** Add the visit counter to a demo's page, and say in its footer that visits are counted. */
export function countVisits(page) {
  const note = `<p class="fine visits">Visits to this preview are counted. No names, no cookies.</p>`, at = page.lastIndexOf("</footer>");
  const script = `<script src="seen.js" defer></script>`;
  page = at >= 0 ? page.slice(0, at) + note + page.slice(at) : page.replace("</body>", note + "</body>");
  return page.includes("</body>") ? page.replace("</body>", script + "\n</body>") : page + script;
}

/** Parse the scaffold's src/business.js (an `export default <json>;` module) back into data. */
export function readWorkerBiz(file) {
  const s = readFileSync(file, "utf8");
  const i = s.indexOf("export default ");
  return JSON.parse(s.slice(i + 15).trim().replace(/;\s*$/, ""));
}

/**
 * Writes <out>/{public, src, wrangler.toml} for every live demo.
 * demos: [{ id, slug, name, rep, liveDir, expiresAt, liveAt, budgetUsd, talk, reel, city }]
 * cfg: { host, worker, agency, poolUsd, reps: { key: { name, token, days } } }
 */
export function assembleHub({ out, demos, cfg, now = Date.now() }) {
  rmSync(join(out, "public"), { recursive: true, force: true });
  rmSync(join(out, "src"), { recursive: true, force: true });
  mkdirSync(join(out, "public/_kit"), { recursive: true });
  mkdirSync(join(out, "src"), { recursive: true });
  const kit = kitFiles();
  const kitHash = new Map(kit.map((f) => [f, sha(join(KIT, "public", f))]));
  for (const f of kit) copyFileSync(join(KIT, "public", f), join(out, "public/_kit", f));
  copyFileSync(join(HUB_TPL, "public/seen.js"), join(out, "public/_kit/seen.js"));
  copyFileSync(join(KIT, "public/robots.txt"), join(out, "public/robots.txt"));
  writeFileSync(join(out, "public/_headers"), "/*\n  X-Robots-Tag: noindex, nofollow\n  Referrer-Policy: strict-origin-when-cross-origin\n  X-Content-Type-Options: nosniff\n");
  const manifest = { demos: {}, kitFiles: [...kit, "seen.js"] };
  const tooBig = [];
  for (const d of demos) {
    const pub = join(d.liveDir, "public");
    for (const file of walk(pub)) {
      const rel = relative(pub, file).replace(/\\/g, "/");
      if (rel === "_headers" || rel === "robots.txt") continue;
      if (kitHash.get(rel) && kitHash.get(rel) === sha(file)) continue; // served from /_kit/
      if (statSync(file).size > MAX_ASSET_BYTES) { tooBig.push(`${d.id}/${rel}`); continue; }
      mkdirSync(dirname(join(out, "public", d.id, rel)), { recursive: true });
      if (rel === "index.html") writeFileSync(join(out, "public", d.id, rel), countVisits(readFileSync(file, "utf8")));
      else copyFileSync(file, join(out, "public", d.id, rel));
    }
    const biz = readWorkerBiz(join(d.liveDir, "worker-biz.js"));
    manifest.demos[d.id] = { biz, name: d.name, agency: cfg.agency || "", budgetUsd: d.budgetUsd ?? 3, expiresAt: d.expiresAt || null, liveAt: d.liveAt || null, ...(d.contact ? { contact: d.contact } : {}) };
  }
  // Rep pages sit in /_rep/<key>/ (never served directly: the Worker shows one only to its signed-in rep at /).
  manifest.rpName = cfg.agency || "Demos";
  manifest.host = cfg.host;
  manifest.reviewer = cfg.reviewer || "";
  manifest.postalAddress = cfg.postalAddress || "";   // US law asks for one in every marketing email (follow_up_draft)
  // Gemini intake (inbox.js): the reviewer machine's public key (pitch-hub listen signs with the private half, which
  // never leaves that machine) and the OAuth redirect hosts allowed to connect.
  if (cfg.opsKey) manifest.ops = { key: cfg.opsKey };
  manifest.mcp = { redirectHosts: cfg.mcpRedirectHosts || ["oauth-redirect.googleusercontent.com", "oauth-redirect-test.googleusercontent.com", "oauth-redirect-sandbox.googleusercontent.com"] };
  // The rep's skill, served by the start_here tool so any MCP app (Gemini, Muse, …) can follow it without an upload.
  // {{REP}} is filled per rep when the tool is called.
  const guideDir = join(HERE, "../../gemini-app/omni-pitch");
  if (existsSync(join(guideDir, "SKILL.md"))) {
    const fill = (t) => t.replace(/\{\{AGENCY\}\}/g, cfg.agency || "the agency").replace(/\{\{REVIEWER\}\}/g, cfg.reviewer || "the reviewer")
      .replace(/\{\{HUB\}\}/g, `https://${cfg.host}/`).replace(/\{\{INTAKE\}\}/g, cfg.intakeEmail || "the agency's intake address");
    manifest.guide = fill(readFileSync(join(guideDir, "SKILL.md"), "utf8").replace(/^---[\s\S]*?\n---\n/, "")) +
      (existsSync(join(guideDir, "brief-guide.md")) ? "\n\n# Brief guide\n\n" + fill(readFileSync(join(guideDir, "brief-guide.md"), "utf8").replace(/^---[\s\S]*?\n---\n/, "")) : "");
  }
  manifest.reps = {};
  for (const [key, rep] of Object.entries(cfg.reps || {})) {
    const mine = demos.filter((d) => d.rep === key);
    for (const d of mine) manifest.demos[d.id].rep = key;
    const dir = join(out, "public/_rep", key);
    mkdirSync(dir, { recursive: true });
    for (const d of mine) if (d.reel && existsSync(join(d.liveDir, "reel.mp4")) && statSync(join(d.liveDir, "reel.mp4")).size <= MAX_ASSET_BYTES) copyFileSync(join(d.liveDir, "reel.mp4"), join(dir, `${d.id}.mp4`));
    writeFileSync(join(dir, "index.html"), repPage({ rep: { ...rep, days: cfg.days }, demos: mine, host: cfg.host, agency: cfg.agency, now }));
    manifest.reps[key] = { name: rep.name, emails: rep.emails || [], epoch: rep.epoch || 0, invites: (rep.invites || []).filter((i) => Date.parse(i.exp) > now).map(({ hash, exp }) => ({ hash, exp })) };
  }
  for (const f of readdirSync(join(HUB_TPL, "public/_auth"))) { mkdirSync(join(out, "public/_auth"), { recursive: true }); copyFileSync(join(HUB_TPL, "public/_auth", f), join(out, "public/_auth", f)); }
  writeFileSync(join(out, "src/hub.js"), "// Written by pitch-hub.mjs: every live demo's voice facts, budget and expiry. Rebuilt on each publish.\nexport default " + JSON.stringify(manifest, null, 2) + ";\n");
  copyFileSync(join(KIT, "src/site.js"), join(out, "src/site.js"));
  copyFileSync(join(HUB_TPL, "src/worker.js"), join(out, "src/worker.js"));
  copyFileSync(join(HUB_TPL, "src/access.js"), join(out, "src/access.js"));
  copyFileSync(join(HUB_TPL, "src/inbox.js"), join(out, "src/inbox.js"));
  copyFileSync(join(HUB_TPL, "src/sheet.js"), join(out, "src/sheet.js"));
  // The same brief checks the local build runs, so Gemini hears about a problem the moment it checks or sends.
  writeFileSync(join(out, "src/brief-core.mjs"), readFileSync(join(HERE, "brief-core.mjs"), "utf8").replace("../../references/omni-brief.schema.json", "./omni-brief.schema.json"));
  copyFileSync(join(HERE, "contact-rules.mjs"), join(out, "src/contact-rules.mjs"));
  copyFileSync(join(HERE, "../../references/omni-brief.schema.json"), join(out, "src/omni-brief.schema.json"));
  mkdirSync(join(out, "src/vendor"), { recursive: true });
  for (const f of readdirSync(join(HUB_TPL, "src/vendor"))) copyFileSync(join(HUB_TPL, "src/vendor", f), join(out, "src/vendor", f));
  const limiterId = String(1000 + [...cfg.worker].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 8999, 11));
  writeFileSync(join(out, "wrangler.toml"), readFileSync(join(HUB_TPL, "wrangler.toml"), "utf8")
    .replace(/\{\{worker\}\}/g, cfg.worker).replace(/\{\{host\}\}/g, cfg.host).replace(/\{\{poolUsd\}\}/g, String(cfg.poolUsd ?? 20)).replace(/\{\{limiterId\}\}/g, limiterId));
  return { files: countFiles(join(out, "public")), demos: demos.length, tooBig };
}

/** How many more demos fit, from the files the current hub uses. */
export function capacity({ files, demos, plan = "free" }) {
  const limit = ASSET_LIMIT[plan] || ASSET_LIMIT.free;
  const shared = kitFiles().length + 3 + readdirSync(join(HUB_TPL, "public/_auth")).length; // _kit, robots, _headers, build stamp, the _auth files
  const perDemo = demos ? Math.max(8, Math.ceil((files - shared) / demos)) : 12;
  return { limit, files, perDemo, more: Math.max(0, Math.floor((limit - files) / perDemo)), max: Math.floor((limit - shared) / perDemo) };
}
