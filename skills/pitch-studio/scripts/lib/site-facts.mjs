// The facts of a demo or live site, written so a person, a search engine and an assistant all read the same thing.
// omni-demo-scaffold.mjs puts menuHtml() and localBusiness() into the page it serves; omni-golive.mjs reads them back.
import { createHash } from "node:crypto";

export const esc = (s) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const unesc = (s) => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&");
const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const ARROW = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"/></svg>';

/** Every service and price as HTML, one group per category. app.js only adds the tabs, so the page reads without a script. */
export function menuHtml(B) {
  const row = (s) => `<div class="row"><div class="row-main"><h3>${esc(s.name)}</h3><small>${s.mins} min</small></div><span class="p"><small>from</small> $${s.price}</span><button class="row-book" data-book="${esc(s.id)}" aria-label="Book ${esc(s.name)}"><span>Book</span>${ARROW}</button></div>`;
  const groups = Object.entries(B.categories).map(([k, c]) => `<div class="svc-group" data-group="${esc(k)}"><h3 class="svc-h">${esc(c.label)}</h3>${B.services.filter((s) => s.cat === k).map(row).join("")}</div>`);
  const extras = (B.extras || []).map((x) => `<div class="svc-group" data-group="x:${esc(x.id)}"><h3 class="svc-h">${esc(x.tab || x.name)}</h3><div class="row extra"><div class="row-main"><h3>${esc(x.name)}</h3>${x.blurb ? `<small>${esc(x.blurb)}</small>` : ""}</div><span class="p">$${x.price}</span></div></div>`);
  return groups.concat(extras).join("\n");
}

/** schema.org details for search engines: https://developers.google.com/search/docs/appearance/structured-data/local-business
 *  No star ratings: Google allows those only on sites that review other businesses. */
export function localBusiness(B, host = B.host) {
  const m = /^(.+?),\s*([A-Z]{2})\s+(\d{5}(?:-\d{4})?)$/.exec(String(B.address.line2).trim());
  const place = m ? { addressLocality: m[1], addressRegion: m[2], postalCode: m[3], addressCountry: B.address.country || "US" } : { addressLocality: B.address.line2, ...(B.address.country ? { addressCountry: B.address.country } : {}) };
  const prices = B.services.map((s) => s.price), hh = (h) => `${String(h === 24 ? 23 : h).padStart(2, "0")}:${h === 24 ? "59" : "00"}`;
  const open = DAYS.filter((_, i) => !(B.hours.closedDays || []).includes(i));
  const same = (B.social || []).map((s) => s.url).filter((u) => { try { return new URL(u).pathname.length > 1; } catch { return false; } });
  return {
    "@context": "https://schema.org", "@type": B.schemaType || "LocalBusiness", name: B.name, description: B.description, url: `https://${host}/`,
    image: `https://${host}/${B.images.og}`, telephone: B.phoneE164, priceRange: `$${Math.min(...prices)}-$${Math.max(...prices)}`,
    address: { "@type": "PostalAddress", streetAddress: B.address.line1, ...place },
    ...(B.address.lat && B.address.lng ? { geo: { "@type": "GeoCoordinates", latitude: B.address.lat, longitude: B.address.lng } } : {}),
    openingHoursSpecification: [{ "@type": "OpeningHoursSpecification", dayOfWeek: open, opens: hh(B.hours.open), closes: hh(B.hours.close) }],
    ...(same.length ? { sameAs: same } : {}),
    makesOffer: B.services.map((s) => ({ "@type": "Offer", price: String(s.price), priceCurrency: B.currency || "USD", itemOffered: { "@type": "Service", name: s.name } })),
  };
}
export const jsonLd = (o) => `<script type="application/ld+json">${JSON.stringify(o).replace(/</g, "\\u003c")}</script>`;

/** The words of a page as it is served, with no script run: what a search engine or an assistant reads first. */
export function servedText(html) {
  return unesc(String(html).replace(/<!--[\s\S]*?-->/g, " ").replace(/<(script|style|template|noscript|svg)\b[\s\S]*?<\/\1>/gi, " ").replace(/<(dialog)\b[\s\S]*?<\/\1>/gi, " ")
    .replace(/<\/?(p|div|h[1-6]|li|dt|dd|section|br|header|footer|figcaption|button)\b[^>]*>/gi, "\n").replace(/<[^>]+>/g, " "))
    .split("\n").map((l) => l.replace(/\s+/g, " ").trim()).filter(Boolean).join("\n");
}
export function readLd(html) {
  for (const m of String(html).matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)) { try { const o = JSON.parse(m[1]); if (o.name && o.address) return o; } catch { /* broken block */ } }
  return null;
}
/** Fingerprint of what the owner confirms: hours, address, phone, services and prices. Any later change needs a new yes. */
export const factsHash = (B) => createHash("sha256").update(JSON.stringify([B.name, B.phoneE164, B.address.line1, B.address.line2, B.hours.open, B.hours.close, B.hours.closedDays, B.hours.label,
  B.services.map((s) => [s.name, s.mins, s.price]), (B.extras || []).map((x) => [x.name, x.price])])).digest("hex").slice(0, 16);
export const is555 = (p) => { const d = String(p).replace(/\D/g, "").replace(/^1(?=\d{10}$)/, ""); return d.slice(0, 3) === "555" || d.slice(3, 6) === "555"; };
export { DAYS };
