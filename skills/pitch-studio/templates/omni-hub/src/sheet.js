// The design sheet: one printable page the rep looks over before a brief is sent. It shows what the build will start
// from: the logo, the colours, the photos and videos found (and where), the headline, and the page plan with anything
// still missing. The rep asks their AI app for changes, gets a fresh sheet, and sends the brief when it's right.
// "Save as PDF" is the browser's own print. Pictures load from where they were found; nothing is copied here.
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const plain = (s) => String(s ?? "").replace(/<[^>]*>/g, "");
const httpsUrl = (u) => { try { const x = new URL(String(u)); return x.protocol === "https:" ? x.href : ""; } catch { return ""; } };
const HEX = /^#[0-9a-f]{3}([0-9a-f]{3})?$/i;
const USE = { logo: "Logo", space: "Their space", gallery: "Their work", team: "Team", owner: "Owner", product: "Products", about: "About", video: "Video" };

export function designSheet({ brief, problems = [], warnings = [], agency = "", at = Date.now() }) {
  const b = brief?.business || {}, brand = b.brand || {}, copy = b.copy || {};
  const photos = Array.isArray(brief?.photos) ? brief.photos : [];
  const logo = photos.find((p) => p.use === "logo" && httpsUrl(p.url));
  const pics = photos.filter((p) => p.use !== "logo" && p.use !== "video");
  const videos = photos.filter((p) => p.use === "video");
  const colours = [...(HEX.test(brand.accent || "") ? [{ hex: brand.accent, label: "Accent" }] : []), ...(Array.isArray(brand.colors) ? brand.colors : []).filter((c) => HEX.test(c?.hex || c)).map((c) => ({ hex: c.hex || c, label: c.label || "" }))];
  const seen = Array.isArray(brand.colorsSeen) ? brand.colorsSeen : [];
  const cats = Object.values(b.categories || {}), services = Array.isArray(b.services) ? b.services : [];
  const team = Array.isArray(b.team) ? b.team : [];
  const hasAbout = !!(b.about && (b.about.body || b.about.story));
  const plan = [
    ["Hero", copy.headline ? plain(copy.headline) : "", "a headline"],
    ["Services and prices", services.length ? `${services.length} services in ${cats.length || 1} group${cats.length === 1 ? "" : "s"}` : "", "their menu"],
    ["Their space", b.place?.heading || (pics.some((p) => p.use === "space") ? "from their photos" : ""), "photos of the space"],
    ["Meet the owner", hasAbout ? `${b.owner || "the owner"}'s story` : "", "the owner's story"],
    ["Team", team.length ? team.map((t) => t.name).filter(Boolean).join(", ") : "", "who works there"],
    ["Gallery", pics.filter((p) => p.use === "gallery").length ? `${pics.filter((p) => p.use === "gallery").length} photos of their work` : "", "photos of their work"],
    ["Visit and booking", b.address?.line1 ? `${b.address.line1}, ${b.address.line2 || ""}` : "", "the address"],
  ];
  const tile = (p) => {
    const u = httpsUrl(p.url);
    return `<figure>${u ? `<img src="${esc(u)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : `<div class="ph">${esc(p.file || "attached photo")}</div>`}
      <figcaption><b>${esc(USE[p.use] || p.use)}</b>${p.caption ? ` · ${esc(p.caption)}` : ""}${p.people ? ` · <span class="warn">shows a person</span>` : ""}${u ? `<br><a href="${esc(u)}">${esc(new URL(u).hostname)}</a>` : ""}</figcaption></figure>`;
  };
  const accent = colours[0]?.hex || "#1f1f1f";
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex"><title>Design sheet · ${esc(b.name || "demo")}</title>
<style>
:root{--a:${esc(accent)};--ink:#191919;--mute:#6b6b6b;--line:#e6e2dc}
*{box-sizing:border-box}body{margin:0;font:15px/1.5 system-ui,-apple-system,"Segoe UI",sans-serif;color:var(--ink);background:#f6f4f0}
main{max-width:860px;margin:0 auto;padding:24px 18px 64px;background:#fff}
header{display:flex;gap:16px;align-items:center;border-bottom:3px solid var(--a);padding-bottom:14px}
header img{width:72px;height:72px;object-fit:contain;border:1px solid var(--line);border-radius:12px;background:#fff}
h1{font:600 26px/1.15 Georgia,"Times New Roman",serif;margin:0}h2{font-size:13px;letter-spacing:.08em;text-transform:uppercase;color:var(--mute);margin:26px 0 10px}
.sub{color:var(--mute);margin:2px 0 0}.row{display:flex;flex-wrap:wrap;gap:10px}
.sw{display:flex;align-items:center;gap:8px;border:1px solid var(--line);border-radius:999px;padding:4px 12px 4px 4px;font-size:13px}
.sw i{width:26px;height:26px;border-radius:50%;display:inline-block;border:1px solid rgba(0,0,0,.1)}
.chip{border:1px solid var(--line);border-radius:999px;padding:4px 12px;font-size:13px}
.sample{border:1px solid var(--line);border-radius:14px;padding:18px;background:linear-gradient(135deg,#fff,#faf8f5)}
.sample h3{font:600 24px/1.2 Georgia,serif;margin:0 0 6px}.sample p{margin:0;color:var(--mute)}
.sample .btn{display:inline-block;margin-top:12px;background:var(--a);color:#fff;border-radius:999px;padding:8px 16px;font-weight:600;font-size:14px}
.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(180px,1fr));gap:12px}
figure{margin:0;border:1px solid var(--line);border-radius:12px;overflow:hidden;break-inside:avoid}
figure img,.ph{width:100%;aspect-ratio:4/3;object-fit:cover;display:block;background:#eee}.ph{display:grid;place-items:center;color:var(--mute);font-size:13px}
figcaption{padding:8px 10px;font-size:12.5px}figcaption a{color:var(--mute)}
table{width:100%;border-collapse:collapse}td{padding:9px 6px;border-bottom:1px solid var(--line);vertical-align:top}td:first-child{font-weight:600;width:38%}
.ok{color:#1d6b3a}.miss,.warn{color:#a2501a}ul{margin:0;padding-left:20px}
.bar{position:sticky;bottom:0;display:flex;gap:10px;justify-content:center;padding:12px;background:rgba(255,255,255,.95);border-top:1px solid var(--line)}
.bar button{font:600 15px system-ui;padding:12px 20px;border-radius:999px;border:0;background:var(--ink);color:#fff;min-height:44px}
@media print{body{background:#fff}main{padding:0}.bar{display:none}figure img{aspect-ratio:3/2}}
</style></head><body><main>
<header>${logo ? `<img src="${esc(httpsUrl(logo.url))}" alt="" referrerpolicy="no-referrer">` : ""}<div><h1>${esc(b.name || "New demo")}</h1>
<p class="sub">${esc([b.kind, b.address?.line2].filter(Boolean).join(" · "))}</p><p class="sub">Design sheet${agency ? ` from ${esc(agency)}` : ""} · ${esc(new Date(at).toLocaleDateString("en-US", { dateStyle: "medium" }))}</p></div></header>

<h2>Look and feel</h2>
<div class="row">${colours.map((c) => `<span class="sw"><i style="background:${esc(c.hex)}"></i>${esc(c.label || c.hex)} ${esc(c.hex)}</span>`).join("")}
${seen.map((s) => `<span class="chip">${esc(s)}</span>`).join("")}${brand.vibe ? `<span class="chip">Feel: ${esc(brand.vibe)}</span>` : ""}
${!colours.length && !seen.length ? `<span class="miss">No colours yet: the logo's colours are used.</span>` : ""}</div>
<div class="sample" style="margin-top:12px"><h3>${esc(plain(copy.headline) || b.name || "")}</h3><p>${esc(plain(copy.tagline))}</p><span class="btn">Book now</span></div>

<h2>Photos (${pics.length})</h2>
${pics.length ? `<div class="grid">${pics.map(tile).join("")}</div>` : `<p class="miss">No photos yet. Real photos of their space and work make the demo.</p>`}
${videos.length ? `<h2>Videos (${videos.length})</h2><ul>${videos.map((v) => `<li>${httpsUrl(v.url) ? `<a href="${esc(httpsUrl(v.url))}">${esc(v.caption || new URL(httpsUrl(v.url)).hostname)}</a>` : esc(v.file || "attached video")}</li>`).join("")}</ul>` : ""}

<h2>The page, top to bottom</h2>
<table>${plan.map(([s, have, need]) => `<tr><td>${esc(s)}</td><td>${have ? `<span class="ok">✓</span> ${esc(have)}` : `<span class="miss">Still needed: ${esc(need)}</span>`}</td></tr>`).join("")}</table>

${problems.length || warnings.length ? `<h2>Before it's sent</h2><ul>${[...problems, ...warnings].slice(0, 12).map((x) => `<li>${esc(x)}</li>`).join("")}</ul>` : ""}
<p class="sub" style="margin-top:22px">Tell your assistant anything to change. It makes a fresh sheet, and sends the demo to be built when you say it's right.</p>
</main><div class="bar"><button onclick="print()">Save as PDF</button></div></body></html>`;
}
