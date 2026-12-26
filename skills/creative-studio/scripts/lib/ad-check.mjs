// Decides whether an ad is ready: who or what AI made, the disclosure it needs, whether its claims are backed, whether the
// hidden tag is still there, and what to switch off at each platform. Pure: reads a job folder, sends nothing anywhere.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { goodForDays, LAWS, PLATFORMS, STATEMENT } from "./ad-rules.mjs";
import { readAiUse } from "./ai-use.mjs";
import { checkClaims, findFacts, readFacts } from "./claims.mjs";
import { AMAZON_PERFORMER, readTag } from "./image-tags.mjs";

export const adPath = (dir) => path.join(dir, "ad.json");
export function readAd(dir) { try { return JSON.parse(fs.readFileSync(adPath(dir), "utf8")); } catch (e) { if (e.code === "ENOENT") throw new Error(`There is no ${adPath(dir)} yet. Start one with: ad-check.mjs start ${dir}`); throw new Error(`${adPath(dir)} isn't valid JSON: ${e.message}`); } }
export const plain = (s) => String(s || "").toLowerCase().normalize("NFKC").replace(/[\u2018\u2019]/g, "'").replace(/[^\p{L}\p{N}%$' ]+/gu, " ").replace(/\s+/g, " ").trim();
const firstLine = (s) => String(s || "").trim().split(/\n/)[0];
/** What is said: typed in, or read from a file. A transcript (.json) is best, because it is what people really hear. */
const heard = (t) => { try { const j = JSON.parse(t); return j.text || (j.words || j).map((w) => w.text ?? w.word).join(" "); } catch { return t; } };
export const spokenText = (dir, ad) => (ad.spoken?.file ? heard(fs.readFileSync(path.resolve(dir, ad.spoken.file), "utf8")) : typeof ad.spoken === "string" ? ad.spoken : "");
const fresh = (checked, now) => now - Date.parse(checked) < goodForDays * 86_400_000;
const isVideo = (f) => /\.(mp4|mov|webm)$/i.test(f), isPicture = (f) => /\.(png|jpe?g|webp)$/i.test(f);

/** The words ad-compose set on each finished picture, from its own reports. They are read here so nobody has to copy them out. */
export function printed(dir) {
  const out = [];
  for (const f of ["ads-report.json", "ads/ads-report.json"]) {
    let r; try { r = JSON.parse(fs.readFileSync(path.join(dir, f), "utf8")); } catch { continue; }
    for (const a of r.ads || []) { const file = path.join(path.dirname(f), path.basename(a.file)).split(path.sep).join("/"); if (fs.existsSync(path.join(dir, file))) out.push({ file, words: a.words || null, ok: a.ok }); }
  }
  return out;
}

/** What the ad must say, worked out from what AI made. Same answer for every US state: the strictest rule wins. */
export function neededDisclosure(ad, items) {
  const used = items.filter((i) => !i.unused), person = used.some((i) => i.person === true), voice = used.some((i) => i.kind === "voice" && i.realistic !== false), clone = used.some((i) => i.person === "real" || i.voice_of);
  const laws = []; if (person) laws.push("ny-performer", "ca-performer", "pa-content"); else if (voice || clone) laws.push("ca-performer", "pa-content");
  const needed = person || voice || clone;
  return { needed, person, voice, text: needed ? `${STATEMENT.performer} ${STATEMENT.content}` : "", laws };
}

export function checkAd(dir, { now = Date.now() } = {}) {
  const ad = readAd(dir), use = readAiUse(dir), items = use.items.filter((i) => !i.unused), rows = [];
  const add = (id, status, what, fix, law) => rows.push({ id, status, what, ...(fix && status !== "pass" && status !== "n/a" ? { fix } : {}), ...(law ? { law: LAWS[law]?.law || law, source: LAWS[law]?.source } : {}) });
  const answer = (id) => ad.answers?.[id]?.words;
  const ads = ad.ads || [], files = ads.flatMap((a) => a.files || []), spoken = spokenText(dir, ad), seconds = Number(ad.seconds) || 0;

  if (ad.advert === false) { add("advert", "n/a", "Not an advert, so the ad rules don't apply. A platform may still have its own AI setting; tick it."); return finish(dir, ad, rows, null, now); }
  if (!ads.length) add("copy", "fail", "The ad's own text isn't written down yet.", "Fill in ads[] in ad.json: files, text, headline, description.");
  for (const f of files) if (!fs.existsSync(path.resolve(dir, f))) add(`file:${f}`, "fail", `${f} doesn't exist.`, "Fix the path in ad.json.");

  const made = printed(dir), here = new Set(files.map((f) => path.normalize(f))), missed = made.filter((m) => !here.has(path.normalize(m.file)));
  if (missed.length) add("all-files", "fail", `Finished pictures that aren't in ad.json, so nobody checked them: ${missed.map((m) => m.file).join(", ")}.`, "Add each to its ad in ad.json, or delete the ones you won't use.");
  const poor = made.filter((m) => m.ok === false && here.has(path.normalize(m.file))); if (poor.length) add("picture-checks", "fail", `These failed their own check for reading and fit: ${poor.map((m) => m.file).join(", ")}.`, "Run ad-compose again until each shows a tick.");

  // 1. Do we know what AI made?
  const blank = items.filter((i) => i.kind !== "music" && i.kind !== "voice" && (i.person === null || i.person === undefined));
  add("ai-record", blank.length ? "fail" : "pass", blank.length ? `Nobody has said whether these show a person: ${blank.map((i) => i.file).join(", ")}.` : items.length ? `${items.length} AI-made file${items.length > 1 ? "s" : ""} on record.` : "No AI-made files on record.", "Look at each one, then: ad-check.mjs note <job> <file> --person no|yes|real  (add --unused if it isn't in the ad)");

  // 2. Things not to make at all.
  const real = items.filter((i) => (i.person === "real" || i.voice_of) && !(String(i.consent || "").length > 7));
  if (real.length) add("likeness", "fail", `A real person made or changed with AI, with no written yes on record: ${real.map((i) => i.file).join(", ")}.`, "Get their written permission and record it with --consent, or take it out.", "likeness");
  if (ad.healthProfessional) add("health-pro", "fail", "An AI-made doctor, dentist, nurse or other health professional.", "Use a real one, with permission, or don't show one.", "health-pro");
  if (ad.politics) add("politics", answer("politics") ? "pass" : "fail", "Political or election ads have their own state rules.", "Stop and get advice first. This check doesn't cover them.");
  if (ad.industry === "property" && items.some((i) => i.kind === "image" || i.kind === "video")) {
    const p = ad.property || {}; add("property", p.note && p.originalLink ? "pass" : "fail", "Changed photos of property for sale or rent need a note beside the picture and a link to the original.", "Set property.note and property.originalLink in ad.json, and put both beside the picture. Brightness and cropping alone don't count as changes.", "property");
  }

  // 3. The disclosure.
  const need = neededDisclosure(ad, items), said = ad.disclosure?.text || need.text, inWords = (t) => said && plain(t).includes(plain(said));
  if (!need.needed) add("disclosure", "n/a", "No AI person and no AI voice, so no disclosure line is needed.");
  else if (ad.disclosure?.needed === false) add("disclosure", String(ad.disclosure.reason || "").trim().length > 9 ? "pass" : "fail", `The user decided no disclosure is needed: "${ad.disclosure.reason || ""}".`, "Record their reason.");
  else {
    if (ad.disclosure?.text && !plain(ad.disclosure.text).includes(plain(STATEMENT.performer))) add("disclosure-words", ad.language && !/^en/i.test(ad.language) ? "unknown" : "fail", "The disclosure isn't in the law's own words.", ad.language && !/^en/i.test(ad.language) ? "Have a native speaker check the translation says the same thing." : `Use exactly: "${need.text}"`, "ca-performer");
    const late = ads.filter((a) => !inWords(firstLine(a.text)));
    add("disclosure-text", late.length || !ads.length ? "fail" : "pass", late.length ? `The disclosure isn't in the first line of the ad text of: ${late.map((a) => a.name || a.files?.[0]).join(", ")}.` : "The disclosure is the first line of the ad text.", `Start the ad text with: "${said}"`, need.laws[0]);
    if (files.some(isVideo) || need.voice || spoken) {
      const w = plain(spoken).split(" "), early = plain(said).split(" ").length + Math.max(12, Math.round(w.length * 0.2)), times = plain(spoken).split(plain(said)).length - 1;
      const ok = inWords(w.slice(0, early).join(" ")) && (seconds <= 60 || times >= 2);
      add("disclosure-spoken", ok ? "pass" : "fail", ok ? "The disclosure is said aloud near the start." : !spoken ? "What is said in the video isn't written down, so the spoken disclosure can't be checked." : times ? (seconds > 60 && times < 2 ? "It's over a minute long, so the disclosure has to be said twice." : "The disclosure is said too late.") : "The disclosure isn't said aloud.", `Say it in the first few seconds: "${said}"`, "ca-performer");
    }
    add("disclosure-lawyer", answer("disclosure-lawyer") ? "pass" : "unknown", "Text beside a still, and speech in a video, keep the picture clean. No court has ruled on whether that is prominent enough.", "Tell the user once. A real person, or no person, avoids the question. Record what they choose: ad-check.mjs answer <job> disclosure-lawyer --words \"…\"");
  }

  // 4. Nothing about AI on the picture itself.
  const mark = /\b(?:ai[- ]generated|made (?:with|by) ai|synthetic performer|created (?:with|by) ai)\b/i, onPicture = [...(ad.onScreen || []), ...ads.flatMap((a) => (a.files || []).some(isPicture) ? [a.headline, a.badge] : []), ...made.flatMap((m) => Object.values(m.words || {}))].filter((t) => mark.test(t || ""));
  add("clean-picture", onPicture.length ? "fail" : ad.looked?.cleanPicture ? "pass" : "unknown", onPicture.length ? `There is AI wording on the picture: "${onPicture[0]}".` : ad.looked?.cleanPicture ? "Looked at every file: no AI mark on any picture or frame." : "Nobody has looked for a leftover AI mark on the finished files yet.", onPicture.length ? "Move it to the ad text. Nothing about AI goes on the visual." : "Open every file. Then: ad-check.mjs looked <job>. If a mark is there, make the picture again; never rub it out.");

  // 5. Could it mislead about the product?
  const scenes = items.filter((i) => ["image", "video"].includes(i.kind));
  if (scenes.length) add("true-to-product", ad.looked?.comparedWith ? "pass" : "unknown", ad.looked?.comparedWith ? `Compared with ${ad.looked.comparedWith}: same product.` : "AI pictures or video haven't been compared with the real product.", "Put them side by side: shape, label, size, colour, what it can do. Then: ad-check.mjs looked <job> --compared-with <real photo>. If it isn't the same, fix the ad; a label doesn't excuse it.", "pa-content");

  // 6. The words.
  const lines = [...ads.flatMap((a) => ["text", "headline", "description", "badge", "sub", "cta"].filter((k) => a[k]).map((k) => ({ where: `${a.name || "ad"} ${k}`, text: strip(a[k], said) }))), ...(spoken ? [{ where: "spoken", text: strip(spoken, said) }] : []), ...(ad.onScreen || []).map((t) => ({ where: "on screen", text: t }))];
  const typed = new Set(lines.map((l) => plain(l.text)));
  for (const m of made) for (const [k, v] of Object.entries(m.words || {})) if (v && !typed.has(plain(v))) { typed.add(plain(v)); lines.push({ where: `on the picture (${k})`, text: v }); }
  const silent = ads.filter((a) => !["text", "headline", "description"].some((k) => String(a[k] || "").trim())); if (silent.length && ads.length) add("copy", "fail", `The text that runs with the ad is empty for: ${silent.map((a) => a.name || a.files?.[0]).join(", ")}.`, "Fill in text, headline and description in ad.json.");
  const unread = files.filter((f) => isPicture(f) && !made.some((m) => m.words && path.normalize(m.file) === path.normalize(f))); if (unread.length && !answer("words-on-picture") && !(ad.onScreen || []).length) add("words-on-picture", "unknown", `These pictures weren't made by ad-compose, so their words can't be read here: ${unread.join(", ")}.`, "Look at each. List any words on it in onScreen in ad.json, or record that there are none: ad-check.mjs answer <job> words-on-picture --words \"no words on them\"");
  const factsFile = findFacts(dir), claims = checkClaims(lines, readFacts(factsFile), { industry: ad.industry }), open = claims.filter((c) => !(c.status === "unknown" && answer(claimId(c))));
  for (const c of open) rows.push({ id: claimId(c), status: c.status, what: `${c.where}: "${c.claim}". ${c.why}`, fix: c.fix, source: c.source });
  if (!open.length && lines.length) add("claims", "pass", `Every number and claim is backed, in the ad text and on the pictures.`);

  // 7. The hidden tag.
  const pics = files.filter((f) => isPicture(f) && fs.existsSync(path.resolve(dir, f)));
  if (scenes.length && pics.length) {
    const tags = pics.map((f) => ({ f, t: readTag(path.resolve(dir, f)) })), bare = tags.filter((x) => !x.t.ai && !(x.t.credentials && !ad.shoppingFeed));
    add("hidden-tag", bare.length ? (ad.shoppingFeed ? "fail" : "unknown") : "pass", bare.length ? `The hidden AI tag is missing from: ${bare.map((x) => x.f).join(", ")}.` : "The hidden AI tag is in every picture.", "ad-check.mjs tag <file> puts it back. Viewers never see it. Google Merchant Center requires it.");
    if ((ad.platforms || []).includes("amazon") && need.person) { const no = tags.filter((x) => !x.t.keywords.includes(AMAZON_PERFORMER)); add("amazon-tag", no.length ? "fail" : "pass", no.length ? `Amazon's hidden keyword is missing from: ${no.map((x) => x.f).join(", ")}.` : "Amazon's hidden keyword is in every picture.", "ad-check.mjs tag <file> --amazon"); }
  }

  // 8. Each platform.
  if (!ad.platforms?.length) add("platforms", "fail", "Where the ad will run isn't written down.", `Set platforms in ad.json: ${Object.keys(PLATFORMS).join(", ")}.`);
  for (const k of ad.platforms || []) {
    const p = PLATFORMS[k]; if (!p) { add(`platform:${k}`, "unknown", `There are no notes here for "${k}".`, "Check its AI and automatic-change settings by hand."); continue; }
    const why = [];
    for (const a of ads) {
      if (p.headlineMax && String(a.headline || "").length > p.headlineMax) why.push(`${a.name}: the headline is ${a.headline.length} characters; the limit is ${p.headlineMax}`);
      if (p.descriptionMax && String(a.description || "").length > p.descriptionMax) why.push(`${a.name}: the description is ${a.description.length} characters; the limit is ${p.descriptionMax}`);
      if (p.banned) { const m = p.banned.exec([a.text, a.headline, a.description].join(" ")); if (m) why.push(`${p.name} doesn't take ads for "${m[0]}"`); }
    }
    for (const z of p.sizes || []) if (!files.some((f) => f.includes(z))) why.push(`there is no ${z} file for ${p.name}`);
    if (why.length) add(`platform:${k}`, "fail", `${why.join(". ")}.`, "Fix it in ad.json or make the missing size.");
    else if (!fresh(p.checked, now)) add(`platform:${k}`, "unknown", `The notes for ${p.name} were last checked on ${p.checked}.`, `Look at ${p.source} again.`);
    else add(`platform:${k}`, "pass", `${p.name}: limits fit. Its switches are in PLATFORM-SETTINGS.md.`);
  }
  for (const l of new Set(need.laws)) if (!fresh(LAWS[l].checked, now)) add(`law:${l}`, "unknown", `${LAWS[l].law} was last checked on ${LAWS[l].checked}.`, `Look at it again: ${LAWS[l].source}`, l);
  return finish(dir, ad, rows, need, now);
}
const claimId = (c) => `claim:${c.rule || "number"}:${plain(c.claim).replace(/ /g, "-").slice(0, 30)}`;
const strip = (t, said) => (said ? String(t).split(said).join(" ") : String(t));

function finish(dir, ad, rows, need, now) {
  const count = (s) => rows.filter((r) => r.status === s).length, order = { fail: 0, unknown: 1, pass: 2, "n/a": 3 };
  return { ready: !count("fail") && !count("unknown"), fail: count("fail"), unknown: count("unknown"), rows: rows.sort((a, b) => order[a.status] - order[b.status]), disclosure: need?.needed ? need.text : null, fingerprint: adFingerprint(dir), checked: new Date(now).toISOString(), note: "A checklist, not legal advice." };
}
/** Changes when anything the check looked at changes, so an old result can't be used for a new ad. */
export function adFingerprint(dir) {
  const h = crypto.createHash("sha256"), ad = readAd(dir);
  h.update(JSON.stringify(ad)).update(JSON.stringify(readAiUse(dir).items));
  h.update(JSON.stringify(printed(dir)));
  for (const f of [...(ad.ads || []).flatMap((a) => a.files || []), ad.spoken?.file, findFacts(dir)].filter(Boolean)) { try { h.update(fs.readFileSync(path.resolve(dir, f))); } catch { h.update(`missing ${f}`); } }
  return h.digest("hex").slice(0, 24);
}

/** The page a person follows while setting the ad up. */
export function platformSettings(dir, { now = Date.now() } = {}) {
  const ad = readAd(dir), need = neededDisclosure(ad, readAiUse(dir).items), strict = need.needed || (ad.ads || []).some((a) => /\d/.test(`${a.text}${a.headline}`)), out = [`# Settings to check before the ad goes live`, "", "Ad platforms now change ads by themselves, often switched on by default. A change can take out your disclosure or add a claim nobody approved. Creative Studio isn't connected to your ad accounts, so these are yours to click.", ""];
  if (need.needed) out.push(`**First line of the ad text, everywhere:** ${ad.disclosure?.text || need.text}`, "");
  for (const k of ad.platforms || []) {
    const p = PLATFORMS[k]; if (!p) { out.push(`## ${k}`, "", "No notes for this one. Look for AI labels and automatic changes yourself.", ""); continue; }
    out.push(`## ${p.name}`, "");
    if (need.needed || readAiUse(dir).items.some((i) => !i.unused)) out.push(`- [ ] **AI setting.** ${p.ai}`);
    for (const m of p.mustOff) out.push(strict ? `- [ ] **Switch off:** ${m}` : `- [ ] Your choice: ${m}`);
    for (const m of p.choose) out.push(`- [ ] Your choice: ${m}`);
    for (const m of p.notes || []) out.push(`- [ ] ${m}`);
    out.push("", `${p.where ? `Where: ${p.where}. ` : ""}[Source](${p.source}), checked ${p.checked}${fresh(p.checked, now) ? "" : ". **Out of date: check again**"}.`, "");
  }
  out.push("## The day after launch", "", "- [ ] Take a screenshot of each ad as it runs and give it to Creative Studio. It compares the words with what you approved.", "");
  return out.join("\n");
}

/** Compare what is running with what was approved. `seen` is the text read off a screenshot. */
export function compareLive(dir, name, seen) {
  const ad = readAd(dir), a = (ad.ads || []).find((x) => x.name === name); if (!a) throw new Error(`There is no ad called "${name}" in ad.json.`);
  const need = neededDisclosure(ad, readAiUse(dir).items), s = plain(seen), problems = [];
  if (need.needed && ad.disclosure?.needed !== false && !s.includes(plain(ad.disclosure?.text || need.text))) problems.push("The disclosure isn't showing.");
  if (a.headline && !s.includes(plain(a.headline))) problems.push(`The headline isn't "${a.headline}" any more.`);
  if (a.description && !s.includes(plain(a.description))) problems.push("The description has changed, or isn't shown here.");
  const start = plain(firstLine(a.text)).slice(0, 60); if (a.text && !s.includes(start)) problems.push("The first line of the text has changed.");
  const extra = numbersNotIn(seen, [a.text, a.headline, a.description, a.cta, a.badge, a.sub, ...(ad.onScreen || [])].join(" ")); if (extra.length) problems.push(`These numbers weren't in the approved ad: ${extra.join(", ")}. (Likes and dates are fine.)`);
  return { ok: !problems.length, problems };
}
const numbersNotIn = (seen, ours) => { const have = new Set(String(ours).match(/\d+(?:[.,]\d+)*%?/g) || []); return [...new Set(String(seen).match(/\$?\d+(?:[.,]\d+)*%/g) || [])].filter((n) => !have.has(n.replace("$", ""))); };
