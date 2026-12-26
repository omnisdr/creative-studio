// The pure half of omni-brief.mjs: find, normalize and check an omni-brief/1. No Node APIs, so the demo hub Worker
// runs the same checks (check_brief / submit_brief over MCP) that the local build does. omni-brief.mjs re-exports all of it.
// Contract: references/omni-brief.schema.json (pitch-hub copies this file and the schema next to the Worker).
import { tradingCheck } from "./contact-rules.mjs";
import SCHEMA_JSON from "../../references/omni-brief.schema.json" with { type: "json" };

// ---- extraction -----------------------------------------------------------------------------------------------
export function extractBrief(text) {
  let t = String(text).replace(/^﻿/, "");
  // A raw .eml is often quoted-printable (=3D, =22, soft breaks "=\n", UTF-8 as =E2=80=9C).
  if (/Content-Transfer-Encoding:\s*quoted-printable/i.test(t) || (/=\r?\n/.test(t) && /=[0-9A-F]{2}/.test(t)))
    t = t.replace(/=\r?\n/g, "").replace(/(?:=[0-9A-F]{2})+/g, (m) => new TextDecoder().decode(Uint8Array.from(m.slice(1).split("="), (h) => parseInt(h, 16))));
  // An HTML mail part escapes quotes and wraps lines in tags.
  if (!t.includes('"omni-brief/1"') && t.includes("&quot;omni-brief/1&quot;"))
    t = t.replace(/<br\s*\/?>|<\/(?:p|div)>/gi, "\n").replace(/<[^>]+>/g, "").replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'")
      .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&");
  const fences = [...t.matchAll(/```[a-zA-Z-]*\s*\n([\s\S]*?)```/g)].map((m) => m[1]);
  const candidates = [...fences.filter((f) => f.includes("omni-brief/1")), ...fences];
  const i = t.indexOf("omni-brief/1");
  if (i >= 0) {
    const start = t.lastIndexOf("{", i), end = t.lastIndexOf("}");
    if (start >= 0 && end > start) candidates.push(t.slice(start, end + 1));
  }
  candidates.push(t);
  let lastErr;
  for (const c of candidates) {
    for (const s of [c, repair(c)]) {
      try { const o = JSON.parse(s); if (o && typeof o === "object") return o; } catch (e) { lastErr = e; }
    }
  }
  throw new Error("No brief found. Paste the whole block that starts with { and mentions omni-brief/1 (" + (lastErr?.message || "not JSON") + ")");
}
// Chat apps and mail clients smart-quote and leave trailing commas; undo only that.
function repair(s) {
  return s.replace(/[“”„‟″]/g, '"').replace(/[‘’]/g, "'").replace(/ /g, " ").replace(/,\s*([}\]])/g, "$1");
}

// ---- normalize: drop what means "nothing", then strip keys the contract doesn't have -----------------------------
// Empty strings, empty objects and null placeholders go (business.about: null stays: it means "no about"). Then every
// object is cut to the keys references/omni-brief.schema.json declares (all objects there are closed), so the stored
// brief always validates strictly. Omni-App's port does the same strip; dropped keys are reported, never silent.
export const SCHEMA = SCHEMA_JSON;
export function normalize(b, dropped = []) {
  const prune = (v, key) => {
    if (Array.isArray(v)) return v.map((x) => prune(x)).filter((x) => x !== undefined);
    if (v && typeof v === "object") {
      const o = {};
      for (const [k, x] of Object.entries(v)) { const w = prune(x, k); if (w !== undefined) o[k] = w; }
      return Object.keys(o).length || key === undefined ? o : undefined;
    }
    if (v === null && key === "about") return null;
    if (v === null || (typeof v === "string" && !v.trim())) return undefined;
    return v;
  };
  const strip = (v, sch, at) => {
    if (!sch || v === null || typeof v !== "object") return v;
    if (sch.oneOf) return strip(v, sch.oneOf.find((o) => o.type === "object" || o.properties), at);
    if (Array.isArray(v)) return sch.items ? v.map((x, i) => strip(x, sch.items, `${at}[${i}]`)) : v;
    if (sch.properties && sch.additionalProperties === false) {
      const o = {};
      for (const [k, x] of Object.entries(v)) {
        if (k in sch.properties) o[k] = strip(x, sch.properties[k], at ? `${at}.${k}` : k);
        else dropped.push(at ? `${at}.${k}` : k);
      }
      return o;
    }
    if (sch.additionalProperties && typeof sch.additionalProperties === "object")
      return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, strip(x, sch.additionalProperties, `${at}.${k}`)]));
    return v;
  };
  const p = prune(b);
  // A source written as a plain line ("Google listing https://…") becomes { what, where }: the URL in it, else the line.
  if (p && Array.isArray(p.sources)) p.sources = p.sources.map((s) => {
    if (typeof s !== "string") return s;
    const raw = s.match(/https?:\/\/\S+/)?.[0], url = raw?.replace(/[).,;]+$/, "");
    return { what: (raw ? s.replace(raw, "").replace(/[\s:–—-]+$/, "").trim() : s).slice(0, 300) || "source", where: url || s.slice(0, 300) };
  });
  return strip(p, SCHEMA, "");
}

// Colour words a rep or a model writes ("sage green", "gold accents") → an accent hex, first non-neutral match wins.
// ---- validation (plain English, for the reviewer and for the rep's assistant) ---------------------------------
const VIBES = ["warm", "luxe", "modern", "bold", "natural"];
const FORMATS = ["1:1", "4:5", "9:16", "16:9", "1.91:1"];
export function checkBrief(b) {
  const e = [], w = [];
  const str = (v) => typeof v === "string" && v.trim().length > 0;
  if (b?.schema !== "omni-brief/1") e.push(`"schema" must be "omni-brief/1"`);
  if (!str(b?.rep?.name)) e.push("rep.name is missing (who is pitching)");
  if (!["cold", "called", "replied", "meeting"].includes(b?.prospect?.stage)) e.push("prospect.stage must be cold, called, replied or meeting");
  const mt = b?.prospect?.meetingAt;
  if (mt != null && !(/^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}(:\d{2})?)?$/.test(mt) && !Number.isNaN(Date.parse(mt.slice(0, 10))))) e.push(`prospect.meetingAt "${mt}" must be a date like 2026-12-18 or 2026-12-18T14:00 (leave it out if no meeting is booked)`);
  const open = tradingCheck(b?.prospect || {}); e.push(...open.errors); w.push(...open.warnings);
  const p = b?.pack || {};
  if (p.site !== true) e.push("pack.site must be true (the demo site is the core of every pack)");
  if (p.ads && p.ads !== false) {
    if (!(Number.isInteger(p.ads.count) && p.ads.count >= 1 && p.ads.count <= 4)) e.push("pack.ads.count must be 1 to 4");
    for (const f of p.ads.formats || []) if (!FORMATS.includes(f)) e.push(`pack.ads.formats has "${f}"; use ${FORMATS.join(", ")}`);
  }
  if (p.productShots !== undefined && !(Number.isInteger(p.productShots) && p.productShots >= 0 && p.productShots <= 8)) e.push("pack.productShots must be 0 to 8");
  const B = b?.business || {};
  for (const k of ["name", "owner", "phone", "resourceNoun"]) if (!str(B[k])) e.push(`business.${k} is missing`);
  if (str(B.phone) && !e164(B.phone)) e.push(`business.phone "${B.phone}" is not a full US number (10 digits)`);
  if (!str(B.address?.line1) || !str(B.address?.line2)) e.push("business.address needs line1 (street) and line2 (City, ST zip)");
  const h = B.hours || {};
  if (!(Number.isInteger(h.open) && Number.isInteger(h.close) && h.open >= 0 && h.close <= 24 && h.open < h.close)) e.push("business.hours.open and close must be whole hours (24h clock) with open before close");
  if (!Array.isArray(h.closedDays) || h.closedDays.some((d) => !Number.isInteger(d) || d < 0 || d > 6)) e.push("business.hours.closedDays must be day numbers, 0 = Sunday to 6 = Saturday ([] if open every day)");
  else if (h.closedDays.length >= 7) e.push("business.hours.closedDays closes every day");
  const res = Array.isArray(B.resources) ? B.resources : [];
  if (!res.length) e.push(`business.resources needs at least one ${B.resourceNoun || "chair or room"}`);
  res.forEach((r, i) => { if (!str(r?.name) || !str(r?.type)) e.push(`business.resources[${i}] needs name and type`); });
  const types = new Set(res.map((r) => r?.type));
  const cats = B.categories && typeof B.categories === "object" ? B.categories : {};
  const ck = Object.keys(cats);
  if (!ck.length) e.push("business.categories is empty (one per thing a client books separately)");
  if (ck.length > 4) e.push(`business.categories has ${ck.length}; at most 4 (merge the smallest or move retail to extras)`);
  for (const k of ck) {
    if (!/^[a-z][a-z0-9-]*$/.test(k)) e.push(`business.categories key "${k}" must be lowercase letters`);
    if (!str(cats[k]?.label)) e.push(`business.categories.${k} needs a label`);
    if (!types.has(cats[k]?.uses)) e.push(`business.categories.${k}.uses "${cats[k]?.uses}" matches no resource type (${[...types].join(", ") || "none"})`);
  }
  const svc = Array.isArray(B.services) ? B.services : [];
  if (!svc.length) e.push("business.services is empty");
  svc.forEach((s, i) => {
    const n = s?.name || `#${i + 1}`;
    if (!str(s?.name)) e.push(`business.services[${i}] needs a name`);
    if (!cats[s?.cat]) e.push(`service "${n}" has category "${s?.cat}", which is not in business.categories`);
    if (!(Number.isInteger(s?.mins) && s.mins > 0 && s.mins % 15 === 0)) e.push(`service "${n}" minutes must be 15, 30, 45, 60 … (got ${s?.mins})`);
    if (!(typeof s?.price === "number" && s.price >= 0)) e.push(`service "${n}" needs a price as a number (starting price; 0 if free)`);
  });
  for (const c of ck) if (!svc.some((s) => s?.cat === c)) e.push(`category "${c}" has no services`);
  const br = B.brand || {};
  if (br.vibe && !VIBES.includes(br.vibe)) e.push(`business.brand.vibe must be one of ${VIBES.join(", ")}`);
  if (br.accent && !/^#[0-9a-f]{6}$/i.test(br.accent)) e.push(`business.brand.accent "${br.accent}" must be #rrggbb`);
  const hl = B.copy?.headline;
  if (hl && /<(?!\/?em>)/i.test(hl)) e.push("business.copy.headline may only use <em>…</em>");
  if (!Array.isArray(b?.sources) || !b.sources.length) e.push("sources is empty: every fact needs a source (a URL, 'owner on the phone', 'rep visited')");
  else b.sources.forEach((s, i) => { if (!str(s?.what) || !str(s?.where)) e.push(`sources[${i}] needs what and where`); });
  if (JSON.stringify(b || {}).includes("{{")) e.push('a value still contains "{{" (an unfilled placeholder)');
  // warnings: not blocking, but the reviewer should see them
  if (!str(B.copy?.headline)) w.push("no headline drafted; a plain one is used");
  if (!b?.photos?.some?.((x) => x.use === "logo")) w.push("no logo listed; the site needs img/logo.png before it scaffolds");
  if (!b?.photos?.some?.((x) => ["space", "owner"].includes(x.use))) w.push("no space or owner photo; the hero plate will be generated from the description alone (weaker)");
  if (b?.photos?.some?.((x) => x.people)) w.push("photos show people: fine for the draft; the reviewer confirms them before the link goes live");
  // The quality floor (references/demo-floor.md): a real, descriptive, multi-section page needs this material.
  const ph = (b?.photos || []).filter((x) => x.use !== "logo" && x.use !== "video");
  if (ph.length < 6) w.push(`only ${ph.length} photo(s): the floor is 6 or more (3+ of the space, 3+ of their work, the owner, the team); add direct links from their website, Google listing or booking page`);
  else if (ph.filter((x) => x.use === "space").length < 3) w.push("fewer than 3 photos of the space: the place section needs 3 or more (inside, chairs or rooms, the front)");
  if (!B.about) w.push("no owner story (business.about): the meet-the-owner section stays empty; find it on their about page, booking profile or Google listing");
  if (!(B.team || []).length) w.push("no team listed (business.team): add each stylist or artist from their booking page with role and a line about them, or the owner alone");
  if (!B.place) w.push("no place heading (business.place): write a specific line about their actual space from the photos and reviews");
  if ((b?.conflicts || []).length) w.push(`${b.conflicts.length} conflicting fact(s) noted; check them before deploy`);
  return { errors: e, warnings: w };
}

export function e164(phone) {
  const d = String(phone).replace(/\D/g, "");
  if (d.length === 10) return "+1" + d;
  if (d.length === 11 && d[0] === "1") return "+" + d;
  return null;
}
