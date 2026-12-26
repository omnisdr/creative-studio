// The one place that decides whether money may be spent. Every paid script and the image server go through here.
//
//   estimate → the user approves it (or has a budget) → reserve → call → commit
//
// Rules:
//   1. No paid call runs without an approval that covers it: an approved estimate, or a budget agreed beforehand.
//   2. The most a call can be expected to cost is held BEFORE it runs, under a lock, so calls running side by side can't overshoot
//      together. What it didn't use is given back as soon as the real cost is known.
//   3. A price we don't know is never guessed. It needs a cap the user put on that item by name.
//   4. A call that timed out may have been billed, so its money stays counted until someone checks.
//
// The ledger is ~/.creative-studio/spend/ledger.jsonl: one JSON object per line, only ever added to, whole micro-dollars.
// No dependencies and no network, so every script and the bundled server can import it.
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import BUILT_IN from "./prices.mjs";

export const MICRO = 1_000_000;
const DAY = 86_400_000;
export const ESTIMATE_LASTS_MS = DAY;
const ORPHAN_AFTER_MS = 60 * 60_000;       // a reservation this old belongs to a call that died
const LOCK_LASTS_MS = 10_000;

export const usd = (micro) => {
  const n = micro / MICRO;
  if (micro > 0 && n < 0.01) return `$${n.toFixed(4).replace(/0+$/, "")}`;
  return `$${n.toFixed(2)}`;
};
export const toMicro = (n) => Math.round(Number(n) * MICRO);
/** An amount of money someone typed. "0,01", "abc", less than nothing and a list are all errors, never "no limit". */
export function amountMicro(n, what = "The amount") {
  if (!["number", "string"].includes(typeof n) || String(n).trim() === "" || !Number.isFinite(Number(n)) || Number(n) < 0) throw Object.assign(new Error(`${what} must be a plain number of dollars, like 1.50. Nothing was sent or billed.`), { billed: false });
  return toMicro(n);
}

// ── where things live ───────────────────────────────────────────────────────────────────────────────────────────────
export function studioHome() { return path.resolve(process.env.CREATIVE_STUDIO_DATA || path.join(os.homedir(), ".creative-studio")); }
const spendDir = () => path.join(studioHome(), "spend");
export const ledgerPath = () => path.join(spendDir(), "ledger.jsonl");

/** The job is the creative/<slug>/ folder a call reads from or writes to. */
export function jobOf(value) {
  const strs = [];
  const walk = (v) => {
    if (typeof v === "string") strs.push(v);
    else if (Array.isArray(v)) v.forEach(walk);
    else if (v && typeof v === "object") Object.values(v).forEach(walk);
  };
  walk(value);
  for (const s of strs) {
    const m = s.match(/(?:^|[\\/])creative[\\/]([^\\/]+)[\\/]/i);
    if (m) return cleanJob(m[1]);
  }
  return "_unfiled";
}
export const cleanJob = (s) => String(s || "_unfiled").trim().toLowerCase().replace(/[^a-z0-9_.-]+/g, "-").replace(/^-+|-+$/g, "") || "_unfiled";

// ── prices ──────────────────────────────────────────────────────────────────────────────────────────────────────────
export function priceRows() {
  let own = [];
  try { own = JSON.parse(fs.readFileSync(path.join(studioHome(), "prices.json"), "utf8")).rows || []; } catch { /* none */ }
  return [...own.map((r) => ({ ...r, own: true })), ...BUILT_IN.rows];
}
const day = (t = Date.now()) => new Date(t).toISOString().slice(0, 10);

/** The row in force today for this model: the newest validFrom that has started, the user's own rows first. */
export function priceRow(model, kind, now = Date.now()) {
  const rows = priceRows().filter((r) => r.model === model && (!kind || r.kind === kind) && (!r.validFrom || r.validFrom <= day(now)));
  const pool = rows.some((r) => r.own) ? rows.filter((r) => r.own) : rows;
  return pool.sort((a, b) => String(b.validFrom || "").localeCompare(String(a.validFrom || "")))[0] || null;
}

// Common ways of writing the same size.
function tierOf(row, item) {
  if (typeof row.usd === "number") return null;
  const keys = Object.keys(row.usd);
  const want = String(item.tier ?? "").toLowerCase();
  const same = keys.find((k) => k.toLowerCase() === want);
  if (same) return same;
  if (item.kind === "image" && ["512", "0.5k", ""].includes(want)) return keys.includes("1K") ? "1K" : null;  // below 1K is billed as 1K when it has no price of its own
  return undefined;
}

/**
 * Price one item. An item is
 *   { kind: image|voice|music|transcribe|video, model, tier?: "2K"|"720p", units?: seconds|minutes, count?: 1,
 *     inputImages?, chars?, redo?, thinking?: "usual"|"deep"|"none", calls?: how many requests make the `count` pictures, quoteUsd?: a price the provider itself quoted, capEachUsd?: the user's cap, label? }
 * Returns { known, eachMicro, totalMicro: expected, mostMicro: what to hold for it, row, tier, why? }.
 */
export function price(item, now = Date.now()) {
  const count = Math.max(1, Math.ceil(Number(item.count) || 1));
  const micro = (n) => Math.max(0, Math.ceil(n * MICRO - 1e-6));
  const known = (each, extra, mostEach = each) => {
    const eachMicro = micro(each);
    return { known: true, count, eachMicro, totalMicro: eachMicro * count, mostMicro: micro(mostEach) * count, rate: Number(item.units) > 0 ? each / Number(item.units) : each, ...extra };
  };
  if (Number.isFinite(Number(item.quoteUsd)) && Number(item.quoteUsd) > 0) return known(Number(item.quoteUsd), { quoted: true, row: null });
  const row = priceRow(item.model, item.kind, now);
  const tier = row ? tierOf(row, item) : undefined;
  if (!row || tier === undefined) {
    const why = row ? `${item.model} has no listed price at ${item.tier}` : `${item.model} has no listed price`;
    if (Number(item.capEachUsd) > 0) return { ...known(Number(item.capEachUsd), { row: null }), known: false, capped: true, why };
    return { known: false, count, eachMicro: null, totalMicro: null, row: null, why };
  }
  const base = tier === null ? row.usd : row.usd[tier];
  const timed = row.unit === "second" || row.unit === "minute";
  const units = timed ? (Number(item.units) > 0 ? Math.max(Number(item.units), row.minUnits || 0) : 0) : 1;
  if (timed && !units) return { known: false, count, eachMicro: null, totalMicro: null, row, why: `how long the ${item.kind} is isn't known yet` };
  const fixed = (row.overhead || 0) + (row.perInputImage || 0) * (item.inputImages || 0) + (row.perThousandChars || 0) * ((item.chars || 0) / 1000);
  const t = item.kind === "image" && row.tokensPerMillion, share = Math.min(count, Math.max(1, Number(item.calls) || count)) / count;
  // What a call reads and thinks is billed once per call, however many pictures it returns.
  const extra = [0, 1].map((i) => (t ? share * ((BUILT_IN.promptTokens + (item.inputImages || 0) * BUILT_IN.tokensPerInputImage) * t.input + (BUILT_IN.thinking[item.thinking] || BUILT_IN.thinking.usual)[i] * t.text) / 1e6 : 0));
  const each = base * units + fixed + extra[0], most = base * units * (row.spread || 1) + fixed + extra[1];
  return known(each, { row, tier, rate: base, stale: isStale(row, now), retires: row.retires || null }, most);
}
/** "about $0.06", or "about $0.06, at most $0.08" when the two differ. */
export const costWords = (p) => `about ${usd(p.totalMicro)}${usd(p.mostMicro) === usd(p.totalMicro) ? "" : `, at most ${usd(p.mostMicro)}`}`;
export const isStale = (row, now = Date.now()) => now - Date.parse(row.checked) > (BUILT_IN.staleAfterDays || 90) * DAY;

const REDO = { image: 2, voice: 3, music: 2, video: 2, transcribe: 1 };
const UNIT_WORD = { image: ["image", "images"], voice: ["voice-over", "voice-overs"], music: ["music track", "music tracks"], video: ["video clip", "video clips"], transcribe: ["transcript", "transcripts"] };

export function describe(item) {
  const n = Math.max(1, Math.ceil(Number(item.count) || 1));
  const words = item.label || `${item.kind === "image" && item.thinking === "deep" ? "detailed " : ""}${UNIT_WORD[item.kind]?.[n > 1 ? 1 : 0] || item.kind}`;
  const long = item.kind === "transcribe" ? (item.units ? `${+Number(item.units).toFixed(1)} min` : "") : (item.units ? `${+Number(item.units).toFixed(1)} s` : "");
  const bits = [long, item.tier].filter(Boolean).join(", ");
  return bits ? `${words} (${bits})` : words;
}

// ── the ledger ──────────────────────────────────────────────────────────────────────────────────────────────────────
const nap = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
const id = (p) => `${p}_${crypto.randomBytes(6).toString("hex")}`;
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === "EPERM"; } };
const readLock = (f) => { try { return JSON.parse(fs.readFileSync(f, "utf8")); } catch { return null; } };

function lockIsDead(file) {
  const l = readLock(file);
  if (!l) { try { return Date.now() - fs.statSync(file).mtimeMs > LOCK_LASTS_MS; } catch { return false; } }   // half-written: give its owner time
  // On this computer a live owner keeps its lock, however slow: a laptop that slept mid-write wakes up still holding it.
  // Ten minutes is for a process number that was reused.
  return l.host === os.hostname() ? !alive(l.pid) || Date.now() > l.until + 600_000 : Date.now() > l.until;
}

/** Run fn while holding the ledger lock. A lock whose owner died, or that has expired, is taken over. */
export function locked(fn, { waitMs = 15_000 } = {}) {
  fs.mkdirSync(spendDir(), { recursive: true, mode: 0o700 });
  const file = path.join(spendDir(), "ledger.lock"), token = id("lock"), giveUp = Date.now() + waitMs;
  const take = (f, lasts) => {
    try { fs.writeFileSync(f, JSON.stringify({ token, pid: process.pid, host: os.hostname(), until: Date.now() + lasts }), { flag: "wx" }); return true; }
    catch (e) { if (["EEXIST", "EPERM", "EACCES", "EBUSY"].includes(e.code)) return false; throw e; }
  };
  while (!take(file, LOCK_LASTS_MS)) {
    if (lockIsDead(file)) {
      // Only one process may clear a dead lock, and it looks again first: another may have cleared and retaken it already.
      const guard = file + ".clearing";
      if (take(guard, 2_000)) { try { if (lockIsDead(file)) fs.rmSync(file, { force: true }); } finally { fs.rmSync(guard, { force: true }); } continue; }
      if (lockIsDead(guard)) fs.rmSync(guard, { force: true });
    }
    if (Date.now() > giveUp) throw new Error(`The spending record is busy (${file}). Nothing was sent or billed. Try again in a moment.`);
    nap(8 + Math.random() * 25);
  }
  holding = () => readLock(file)?.token === token;
  try { return fn(); }
  finally { if (holding()) fs.rmSync(file, { force: true }); holding = null; }
}
let holding = null;   // set while this process has the lock

function append(rec) {
  const file = ledgerPath();
  if (holding && !holding()) throw Object.assign(new Error("The spending record changed hands while this was waiting, so nothing was written. Try again."), { code: "LOST_LOCK", billed: false });
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  let lead = "";
  try {
    const size = fs.statSync(file).size;
    if (size) { const fd = fs.openSync(file, "r"), b = Buffer.alloc(1); fs.readSync(fd, b, 0, 1, size - 1); fs.closeSync(fd); if (b[0] !== 10) lead = "\n"; }   // a crash cut the last line short
  } catch { /* first line */ }
  fs.appendFileSync(file, lead + JSON.stringify({ at: new Date().toISOString(), ...rec }) + "\n", { mode: 0o600 });
  return rec;
}

export function readLedger() {
  let raw = "";
  try { raw = fs.readFileSync(ledgerPath(), "utf8"); } catch (e) { if (e.code !== "ENOENT") throw e; }
  const out = { estimates: new Map(), approvals: new Map(), calls: new Map(), bad: 0 };
  for (const line of raw.split("\n")) {
    if (!line.trim()) continue;
    let r; try { r = JSON.parse(line); } catch { out.bad++; continue; }
    if (r.type === "estimate") out.estimates.set(r.id, r);
    else if (r.type === "approval") out.approvals.set(r.id, { ...r });
    else if (r.type === "revoked") { const a = out.approvals.get(r.id); if (a) a.revoked = r.at; }
    else if (r.type === "call") out.calls.set(r.id, { ...(out.calls.get(r.id) || {}), ...r, startedAt: out.calls.get(r.id)?.startedAt || r.at });
  }
  return out;
}

// Older versions kept totals in nano-banana-mcp/.usage.json. They still count towards a job's ceiling.
let legacyDirs = [];
export function addLegacyUsageDir(dir) { if (dir && !legacyDirs.includes(dir)) legacyDirs.push(dir); }
function legacySpentMicro(job) {
  let n = 0;
  for (const d of legacyDirs) { try { n += toMicro(JSON.parse(fs.readFileSync(path.join(d, ".usage.json"), "utf8")).jobs?.[job] || 0); } catch { /* none */ } }
  return n;
}

const counted = (c) => (c.state === "released" ? 0 : c.micro || 0);
const monthOf = (t) => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`; };
export function spentOn(job, led = readLedger()) {
  let n = legacySpentMicro(job);
  for (const c of led.calls.values()) if (c.job === job) n += counted(c);
  return n;
}
/** NANO_BANANA_JOB_CAP_USD: set by the user or their reviewer. A budget agreed beforehand, and a ceiling for every job. */
export function jobCapMicro() {
  const raw = String(process.env.NANO_BANANA_JOB_CAP_USD ?? "").trim(); if (!raw || /^\$\{.*\}$/.test(raw)) return null;
  return amountMicro(raw, "The limit in NANO_BANANA_JOB_CAP_USD") || null;
}

// ── step 1: the estimate (free) ─────────────────────────────────────────────────────────────────────────────────────
export function estimate(job, items, { save = true, now = Date.now() } = {}) {
  job = cleanJob(job);
  if (!Array.isArray(items) || !items.length) throw new Error("Nothing to price: list what the job needs first.");
  const lines = items.map((it) => {
    const p = price(it, now), redo = Math.max(1, Number(it.redo) || REDO[it.kind] || 1);
    return { item: strip(it), words: describe(it), count: p.count, known: p.known, rate: p.rate, capped: !!p.capped, why: p.why, stale: p.stale || undefined, retires: p.retires || undefined, checked: p.row?.checked,
      eachMicro: p.eachMicro, expectedMicro: p.totalMicro, onceMicro: p.totalMicro === null ? null : p.mostMicro, highestMicro: p.totalMicro === null ? null : p.mostMicro * redo, redo };
  });
  const sum = (k) => lines.reduce((n, l) => n + (l[k] || 0), 0);
  const est = {
    type: "estimate", id: id("est"), job, lines, expectedMicro: sum("expectedMicro"), onceMicro: sum("onceMicro"), highestMicro: sum("highestMicro"),
    unpriced: lines.filter((l) => l.eachMicro === null).map((l) => `${l.words}: ${l.why}`),
    expires: new Date(now + ESTIMATE_LASTS_MS).toISOString(),
  };
  est.fingerprint = crypto.createHash("sha256").update(JSON.stringify([job, lines.map((l) => [l.item, l.eachMicro, l.redo])])).digest("hex").slice(0, 16);
  if (save) locked(() => append(est));
  return est;
}
const strip = (it) => Object.fromEntries(Object.entries({ kind: it.kind, model: it.model, tier: it.tier, units: it.units, count: it.count, inputImages: it.inputImages, chars: it.chars, quoteUsd: it.quoteUsd, capEachUsd: it.capEachUsd, redo: it.redo, thinking: it.thinking, calls: it.calls, label: it.label }).filter(([, v]) => v !== undefined && v !== null && v !== ""));

export function estimateText(est, { now = Date.now() } = {}) {
  const led = readLedger(), rows = [["What", "How many", "Each", "Expected", "At most", ""]];
  for (const l of est.lines) {
    const note = l.eachMicro === null ? "no price listed" : l.capped ? "no price listed; your cap" : l.redo > 1 ? `up to ${l.redo} tries` : "";
    rows.push([l.words, String(l.count), l.eachMicro === null ? "?" : usd(l.eachMicro), l.expectedMicro === null ? "?" : usd(l.expectedMicro), l.highestMicro === null ? "?" : usd(l.highestMicro), note]);
  }
  rows.push(["Total", "", "", usd(est.expectedMicro), usd(est.highestMicro), ""]);
  const w = rows[0].map((_, i) => Math.max(...rows.map((r) => r[i].length)));
  const out = rows.map((r) => r.map((c, i) => (i === 0 || i === 5 ? c.padEnd(w[i]) : c.padStart(w[i]))).join("  ").trimEnd());
  out.splice(1, 0, w.slice(0, 5).map((n) => "─".repeat(n)).join("  "));
  out.splice(-1, 0, w.slice(0, 5).map((n) => "─".repeat(n)).join("  "));
  out.push("", `Spent on this job so far: ${usd(spentOn(est.job, led))}. Not included: hosting, what ad platforms charge, your AI app's own plan.`);
  const cover = coverage(est, led, now);
  if (cover) out.push(cover);
  for (const u of est.unpriced) out.push(`! ${u}. It can't run until you set a most-you'd-pay for it.`);
  const stale = est.lines.filter((l) => l.stale); if (stale.length) out.push(`! Some prices were last checked on ${stale[0].checked}. Check the provider's price page before a big job.`);
  for (const l of est.lines) if (l.retires) out.push(`! ${l.item.model} stops working on ${l.retires}.`);
  return out.join("\n");
}
function coverage(est, led, now) {
  const fits = openApprovals(est.job, led, now).filter((a) => a.scope !== "estimate" && a.leftMicro >= (est.onceMicro ?? est.expectedMicro))[0];
  if (fits) return `Already covered by your budget: ${usd(fits.leftMicro)} left ${budgetWords(fits)}.`;
  return null;
}
const budgetWords = (a) => (a.scope === "month" ? "this month" : a.scope === "cap" ? "for this job (job limit)" : "for this job");

// ── step 2: the user's yes ──────────────────────────────────────────────────────────────────────────────────────────
// `via` says how we know: "form" (they clicked in the app), "terminal" (they typed it), "app-prompt" (the app asked before
// the command ran), "chat" (the agent passed on their words: a record, not proof), "config" (a budget in a file they set).
export function approveEstimate(estId, { maxUsd, via, words, now = Date.now() } = {}) {
  return locked(() => {
    const est = readLedger().estimates.get(estId);
    if (!est) throw new Error(`No estimate ${estId}. Make a new one first.`);
    if (Date.parse(est.expires) < now) throw new Error("That estimate is more than a day old. Make a new one, so the prices are current.");
    if (est.unpriced.length && !(est.highestMicro > 0)) throw new Error(`Nothing in this estimate has a price: ${est.unpriced.join("; ")}`);
    const max = maxUsd === undefined || maxUsd === null ? est.highestMicro : amountMicro(maxUsd, "The most you'd pay");
    if (!(max > 0)) throw new Error("The most you'd pay must be more than zero.");
    return append({ type: "approval", id: id("ok"), scope: "estimate", job: est.job, estimate: est.id, fingerprint: est.fingerprint, maxMicro: max,
      covers: est.lines.filter((l) => l.eachMicro !== null).map((l) => ({ kind: l.item.kind, model: l.item.model, rate: l.rate })),
      until: est.expires, via, words: words ? String(words).slice(0, 300) : undefined });
  });
}

/** A budget agreed beforehand: for one job, for this calendar month, or (repeat) for every month until it is revoked. */
export function setBudget({ job, month = false, repeat = false, usd: amount, via, words, now = Date.now() }) {
  const max = amountMicro(amount, "A budget");
  if (!(max > 0)) throw new Error("A budget must be more than zero.");
  if (!job && !month) throw new Error("A budget needs a job, or a month.");
  const d = new Date(now), until = month && !repeat ? new Date(d.getFullYear(), d.getMonth() + 1, 1).toISOString() : undefined;
  return locked(() => append({ type: "approval", id: id("ok"), scope: month ? "month" : "job", job: month ? undefined : cleanJob(job), maxMicro: max, until, via, words: words ? String(words).slice(0, 300) : undefined }));
}
export const revoke = (approvalId) => locked(() => {
  if (!readLedger().approvals.has(approvalId)) throw new Error(`No approval ${approvalId}.`);
  return append({ type: "revoked", id: approvalId });
});

/** Every approval that can still pay for something on this job, best fit first. */
export function openApprovals(job, led = readLedger(), now = Date.now()) {
  const current = [...led.approvals.values()].filter((a) => !(a.until && Date.parse(a.until) <= now) && (a.scope === "month" || a.job === job));
  // A newer budget replaces the older one of its kind: raising a limit doesn't add the two together, and cancelling the
  // newest doesn't bring an older one back.
  const last = (scope) => current.filter((a) => a.scope === scope).slice(-1).filter((a) => !a.revoked);
  const keep = [...current.filter((a) => a.scope === "estimate" && !a.revoked), ...last("job"), ...last("month")].map((a) => ({ ...a, leftMicro: Math.max(0, a.maxMicro - usedOf(a, led, now)) }));
  const cap = jobCapMicro();
  if (cap) keep.push({ id: "job-limit", scope: "cap", job, maxMicro: cap, leftMicro: Math.max(0, cap - spentOn(job, led)) });
  const order = { estimate: 0, job: 1, cap: 2, month: 3 };
  return keep.sort((a, b) => order[a.scope] - order[b.scope]);
}
// An approved estimate counts its own calls. A job budget counts everything spent on that job. A monthly budget counts
// this month's calls that a monthly budget paid for.
function usedOf(a, led, now) {
  if (a.scope === "job") return spentOn(a.job, led);
  let n = 0;
  for (const c of led.calls.values()) {
    if (a.scope === "estimate" ? c.approval === a.id : monthOf(c.startedAt) === monthOf(now) && led.approvals.get(c.approval)?.scope === "month") n += counted(c);
  }
  return n;
}

// `rate` is what one image, second or minute costs. A dearer one than the user saw needs a new yes.
const covers = (a, item, rate) => a.scope !== "estimate" || a.covers.some((c) => c.kind === item.kind && c.model === item.model && rate <= c.rate * (item.quoteUsd === undefined ? 1.0001 : 1.1));

// ── step 3: reserve, then commit ────────────────────────────────────────────────────────────────────────────────────
export class SpendRefused extends Error {
  constructor(message, info) { super(message); this.name = "SpendRefused"; this.code = "SPEND_REFUSED"; Object.assign(this, info); }
}

export function cheaper(item, limitMicro) {
  const row = priceRow(item.model, item.kind); if (!row || typeof row.usd === "number") return [];
  const now = price(item).totalMicro ?? Infinity;
  return Object.keys(row.usd).map((tier) => { const p = price({ ...item, tier }); return { tier, micro: p.totalMicro, most: p.mostMicro }; })
    .filter((t) => t.most <= limitMicro && t.micro < now)
    .sort((a, b) => b.micro - a.micro).slice(0, 2).map((t) => `${t.tier} would be ${usd(t.micro)}`);
}

/** Hold the money for one call, or throw SpendRefused. Nothing has been sent when this throws. */
export function reserve(job, item, { maxUsd, jobMaxUsd, now = Date.now() } = {}) {
  job = cleanJob(job);
  const p = price(item, now);
  if (p.eachMicro === null) {
    throw new SpendRefused(`${p.why}, so this didn't run. Nothing was sent or billed. Add the item to an estimate with the most you'd pay for it (--cap-each), then approve that.`, { job, item, reason: "no-price" });
  }
  const cost = p.mostMicro, words = costWords(p), most = maxUsd === undefined || maxUsd === null ? Infinity : amountMicro(maxUsd, "The limit for this call");
  if (jobMaxUsd !== undefined && jobMaxUsd !== null) amountMicro(jobMaxUsd, "The limit for this job");
  if (cost > most) {
    const alt = cheaper(item, most);
    throw new SpendRefused(`This would cost ${words}, over the ${usd(most)} limit you gave. Nothing was sent or billed.${alt.length ? ` ${alt.join("; ")}.` : ""}`, { job, item, costMicro: cost, reason: "max-cost" });
  }
  return locked(() => {
    const led = readLedger(), open = openApprovals(job, led, now), cap = open.find((a) => a.scope === "cap");
    if (cap && cap.leftMicro < cost) {
      const alt = cheaper(item, cap.leftMicro);
      throw new SpendRefused(`Spend cap reached for job "${job}": ${usd(cap.maxMicro - cap.leftMicro)} spent of ${usd(cap.maxMicro)}, and this is ${words}. Nothing was sent or billed. ` +
        `Ask whoever set the limit to raise NANO_BANANA_JOB_CAP_USD.${alt.length ? ` Within the limit: ${alt.join("; ")}.` : ""}`, { job, item, costMicro: cost, reason: "cap" });
    }
    if (jobMaxUsd > 0 && spentOn(job, led) + cost > toMicro(jobMaxUsd)) throw new SpendRefused(`Spend cap reached for job "${job}": ${usd(spentOn(job, led))} spent of the ${usd(toMicro(jobMaxUsd))} limit, and this is ${words}. Nothing was sent or billed.`, { job, item, costMicro: cost, reason: "cap" });
    // An item with no listed price needs a yes to its own cap; a general budget doesn't cover a guess.
    const fit = open.find((a) => a.leftMicro >= cost && covers(a, item, p.rate) && (p.known || a.scope === "estimate"));
    if (!fit) {
      const near = open.find((a) => a.leftMicro > 0), alt = near ? cheaper(item, near.leftMicro) : [];
      const why = !open.length ? "Nobody has approved spending on this job yet."
        : open.every((a) => a.leftMicro < cost) ? `What's left of the approval (${usd(Math.max(...open.map((a) => a.leftMicro)))}) isn't enough.`
        : "The approved estimate doesn't include this kind of item, or not at this price.";
      throw new SpendRefused(`${describe(item)} would cost ${words} for job "${job}". ${why} Nothing was sent or billed. ` +
        `Show the user an estimate and get their yes first.${alt.length ? ` Within what's left: ${alt.join("; ")}.` : ""}`, { job, item, items: [item], costMicro: cost, spentMicro: spentOn(job, led), reason: open.length ? "not-covered" : "no-approval" });
    }
    const rec = { type: "call", id: id("call"), state: "reserved", job, approval: fit.id, kind: item.kind, model: item.model, tier: item.tier, units: item.units, count: p.count, micro: cost, expectedMicro: p.totalMicro, eachMicro: p.eachMicro, pid: process.pid, tool: item.tool };
    append(rec);
    return { id: rec.id, job, micro: cost, expectedMicro: p.totalMicro, eachMicro: p.eachMicro, approval: fit.id, leftMicro: fit.leftMicro - cost };
  });
}

/** Would these items be covered right now? Throws the same SpendRefused as reserve, and holds nothing. For work made of several calls. */
export function check(job, items, { now = Date.now() } = {}) {
  job = cleanJob(job);
  const priced = items.map((item) => ({ item, p: price(item, now) }));
  const bad = priced.find((x) => x.p.eachMicro === null);
  if (bad) throw new SpendRefused(`${bad.p.why}, so this didn't run. Nothing was sent or billed.`, { job, item: bad.item, items, reason: "no-price" });
  const cost = priced.reduce((n, x) => n + x.p.mostMicro, 0), words = costWords({ totalMicro: priced.reduce((n, x) => n + x.p.totalMicro, 0), mostMicro: cost }), led = readLedger(), open = openApprovals(job, led, now), cap = open.find((a) => a.scope === "cap");
  if (cap && cap.leftMicro < cost) throw new SpendRefused(`Spend cap reached for job "${job}": ${usd(cap.maxMicro - cap.leftMicro)} spent of ${usd(cap.maxMicro)}, and this is ${words}. Nothing was sent or billed. Ask whoever set the limit to raise NANO_BANANA_JOB_CAP_USD.`, { job, items, costMicro: cost, reason: "cap" });
  if (open.some((a) => a.leftMicro >= cost && priced.every((x) => covers(a, x.item, x.p.rate) && (x.p.known || a.scope === "estimate")))) return { costMicro: cost };
  throw new SpendRefused(`This would cost ${words} for job "${job}", and no approval covers it. Nothing was sent or billed. Show the user an estimate and get their yes first.`, { job, items, costMicro: cost, reason: open.length ? "not-covered" : "no-approval" });
}

// After a call this must be written, so losing the lock means trying again rather than giving up.
const settle = (callId, rec, tries = 5) => { try { return locked(() => append({ type: "call", id: callId, ...rec })); } catch (e) { if (e.code !== "LOST_LOCK" || tries <= 1) throw e; return settle(callId, rec, tries - 1); } };
/** The call worked. Pass the real cost when the provider reports it, else the price list's figure stands. */
export function commit(charge, { actualUsd, count, output, source } = {}) {
  let micro = charge.expectedMicro ?? charge.micro;
  if (Number.isFinite(actualUsd)) micro = Math.max(0, toMicro(actualUsd));
  else if (Number.isFinite(count)) micro = charge.eachMicro * count;
  settle(charge.id, { state: "committed", micro, source: source || (Number.isFinite(actualUsd) ? "provider" : "price-list"), output: output ? String(output).slice(0, 400) : undefined });
  return { ...charge, micro, usd: micro / MICRO };
}
/** The provider confirmed nothing was billed. */
export const release = (charge, reason) => settle(charge.id, { state: "released", reason: String(reason || "").slice(0, 200) });
/** We can't tell whether it was billed. The money stays counted until `spend.mjs resolve`. */
export const holdUnknown = (charge, reason) => settle(charge.id, { state: "unknown", reason: String(reason || "").slice(0, 200) });

/**
 * reserve → fn(charge) → commit. fn returns { value, actualUsd?, count?, output? }.
 * An error marked `billed: false` gives the money back; anything else (a timeout, a dropped connection) keeps it counted.
 */
export async function paid(job, item, fn, opts = {}) {
  const charge = reserve(job, item, opts);
  let r;
  try { r = await fn(charge); }
  catch (e) {
    if (e?.billed === false) release(charge, e.message);
    else if (Number.isFinite(e?.billedUsd)) commit(charge, { actualUsd: e.billedUsd });
    else { holdUnknown(charge, e?.message); e.message += ` (It isn't known whether this was billed, so ${usd(charge.micro)} stays counted. After checking the provider's bill: spend.mjs resolve ${charge.id})`; }
    throw e;
  }
  const done = commit(charge, r || {});
  return { ...(r || {}), charge: done, usd: done.usd, leftMicro: charge.leftMicro + (charge.micro - done.micro) };
}

export function resolveCall(callId, { billed, usd: amount }) {
  const real = billed && amount !== undefined ? amountMicro(amount, "What was billed") : null;
  return locked(() => {
    const c = readLedger().calls.get(callId);
    if (!c) throw new Error(`No call ${callId}.`);
    if (c.state === "committed" || c.state === "released") throw new Error(`${callId} is already settled (${c.state}).`);
    return append({ type: "call", id: callId, state: billed ? "committed" : "released", micro: real ?? c.micro, source: "checked-by-user" });
  });
}

// ── looking back ────────────────────────────────────────────────────────────────────────────────────────────────────
export function receipt(job, { now = Date.now() } = {}) {
  job = cleanJob(job);
  const led = readLedger(), calls = [...led.calls.values()].filter((c) => c.job === job)
    .map((c) => (c.state === "reserved" && now - Date.parse(c.startedAt) > ORPHAN_AFTER_MS ? { ...c, state: "unknown", reason: "the call never reported back" } : c));
  return { job, calls, legacyMicro: legacySpentMicro(job), spentMicro: spentOn(job, led), approvals: openApprovals(job, led, now), unknown: calls.filter((c) => c.state === "unknown"), bad: led.bad };
}
export function receiptText(r) {
  const out = [`# Spending: ${r.job}`, "", "| When | What | Cost | |", "|---|---|---|---|"];
  for (const c of r.calls) {
    const mark = { committed: "", released: "not billed", unknown: "check the bill", reserved: "running" }[c.state];
    out.push(`| ${c.startedAt.slice(0, 16).replace("T", " ")} | ${c.count} × ${describe({ ...c, count: c.count })} · ${c.model} | ${usd(counted(c))} | ${mark} |`);
  }
  if (r.legacyMicro) out.push(`| earlier | recorded by an older version | ${usd(r.legacyMicro)} | |`);
  out.push(`| | **Total** | **${usd(r.spentMicro)}** | |`, "");
  for (const a of r.approvals) out.push(`- ${a.scope === "estimate" ? "Approved estimate" : a.scope === "cap" ? "Job limit" : a.scope === "month" ? "Monthly budget" : "Job budget"}: ${usd(a.leftMicro)} left of ${usd(a.maxMicro)}`);
  if (r.unknown.length) out.push("", `${r.unknown.length} call(s) ended without an answer, so their cost is still counted. Check the provider's bill, then: spend.mjs resolve <id> --billed yes|no (${r.unknown.map((c) => c.id).join(", ")})`);
  return out.join("\n") + "\n";
}

/** Totals for status screens. */
export function summary() {
  const led = readLedger(), byJob = {}, byModel = {}; let total = 0, month = 0;
  for (const c of led.calls.values()) { const n = counted(c); if (!n) continue; total += n; byJob[c.job] = (byJob[c.job] || 0) + n; byModel[c.model] = (byModel[c.model] || 0) + n; if (monthOf(c.startedAt) === monthOf(Date.now())) month += n; }
  const inUsd = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, +(v / MICRO).toFixed(4)]));
  return { totalUsd: +(total / MICRO).toFixed(4), thisMonthUsd: +(month / MICRO).toFixed(4), byJob: inUsd(byJob), byModel: inUsd(byModel), jobCapUsd: jobCapMicro() ? jobCapMicro() / MICRO : null, ledger: ledgerPath() };
}
