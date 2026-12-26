// The reviewer machine ↔ the agency app's demo screens. The app never calls this machine and never deploys: the listener
// pushes signed demo events to it and pulls the decisions staff made there (approve, edit, reject), applies each through
// the same path as the local review page, then acks them. Same signing scheme as the hub's /_ops feed (lib/hub-ops.mjs),
// with its own key: the app holds only the public half.
//
//   POST <origin>/hooks/demo-hub/events          { event_id, type, at, demo: { id, slug, name, … } }
//   GET  <origin>/hooks/demo-hub/decisions       → { decisions: [{ id, act, note, approver, approvalId, at }] }
//   POST <origin>/hooks/demo-hub/decisions/ack   { approvalIds: [...] }
import { createHash } from "node:crypto";
import { signer } from "./hub-ops.mjs";

export const EVENTS_PATH = "/hooks/demo-hub/events";
export const DECISIONS_PATH = "/hooks/demo-hub/decisions";
export const ACK_PATH = "/hooks/demo-hub/decisions/ack";
export const BRIEFS_PATH = "/hooks/demo-hub/briefs";   // { demo_id, brief } ≤ 256 KiB; append-only on the app's side
const BRIEF_MAX = 256 * 1024;
const ACTS = new Set(["approve", "edit", "reject"]);

/** The app's event type for a demo's current state, and the time that state began (unique per round). */
export function omniType(d) {
  if (!d) return null;
  if (["ready", "live-update"].includes(d.status)) return { type: d.stage === "draft" ? "demo.submitted" : "demo.review", since: d.builtAt };
  if (d.status === "approved") return { type: "demo.approved", since: d.approvedAt };
  if (d.status === "live") return { type: "demo.live", since: d.liveAt };
  if (d.status === "rejected") return { type: "demo.rejected", since: d.rejectedAt };
  if (d.status === "expired") return { type: "demo.expired", since: d.expiresAt };
  if (d.status === "retired") return { type: "demo.revoked", since: d.retiredAt || d.expiresAt };
  return null;
}

const iso = (t) => { const n = Date.parse(t || ""); return Number.isFinite(n) ? new Date(n).toISOString() : new Date().toISOString(); };

/** The event body, in the app's strict shape (unknown fields are refused there, so optional ones are left out, not null). */
export function omniEvent(cfg, d, { type, since }, { preview } = {}) {
  const demo = { id: d.id, slug: d.slug || d.id, name: d.name };
  if (d.city) demo.city = d.city;
  if (d.rep) demo.rep = cfg.reps?.[d.rep]?.name || d.rep;
  if (["demo.approved", "demo.live", "demo.expired"].includes(type) && cfg.host) demo.preview_url = `https://${cfg.host}/${d.id}/`;
  // In review: a signed draft link the hub honours for up to 7 days, so the approver sees what they decide on.
  if (type === "demo.review" && !demo.preview_url && preview) { const u = preview(d); if (/^https:\/\//.test(u || "")) demo.preview_url = u; }
  if (typeof d.imageryUsd === "number") demo.imagery_usd = d.imageryUsd;
  if (typeof d.people === "boolean") demo.people = d.people;
  if (d.expiresAt && ["demo.approved", "demo.live", "demo.expired"].includes(type)) demo.expires_at = iso(d.expiresAt);
  if (type === "demo.rejected" && d.decisionNote) demo.note = String(d.decisionNote).slice(0, 600);
  return { event_id: `${d.id}:${type}:${Date.parse(since || "") || 0}`, type, at: iso(since), demo };
}

/** Events not yet delivered: one per demo whose state moved since the last one the app accepted. */
export function pendingEvents(cfg, state, { preview } = {}) {
  const sent = state.omni?.sent || {}, refused = state.omni?.refused || {}, out = [];
  for (const d of Object.values(state.demos || {})) {
    const t = omniType(d);
    if (!t) continue;
    const ev = omniEvent(cfg, d, t, { preview });
    if (sent[d.id] !== ev.event_id && refused[d.id] !== ev.event_id) out.push(ev);
  }
  return out.sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
}

export function omniClient({ origin, keyFile, fetchImpl = fetch }) {
  const s = signer(keyFile), base = String(origin).replace(/\/+$/, "");
  const call = async (method, path, obj) => {
    const body = obj === undefined ? "" : JSON.stringify(obj), { ts, sig } = s(method, path, body);
    const r = await fetchImpl(base + path, { method, headers: { "x-ops-ts": ts, "x-ops-sig": sig, ...(body ? { "content-type": "application/json" } : {}) }, ...(body ? { body } : {}) });
    if (!r.ok) {
      // 400/422 answer { error: "invalid", paths: [...] }: field paths only, never values, so they're safe to log.
      let paths = []; try { const j = await r.json(); if (Array.isArray(j?.paths)) paths = j.paths.map(String).slice(0, 12); } catch { /* text body */ }
      throw Object.assign(new Error(`${method} ${path}: HTTP ${r.status}${paths.length ? ` (${paths.join(", ")})` : ""}`), { status: r.status, paths });
    }
    return r;
  };
  return {
    event: async (ev) => call("POST", EVENTS_PATH, ev),
    decisions: async () => (await (await call("GET", DECISIONS_PATH)).json()).decisions || [],
    ack: async (approvalIds) => call("POST", ACK_PATH, { approvalIds }),
    brief: async (demo_id, brief) => call("POST", BRIEFS_PATH, { demo_id, brief }),
  };
}

/** One round: push what changed, then pull, apply and ack decisions. `decide(id, act, note, who)` is the review page's
 *  own action path and returns { ok, message }. A decision that fails isn't acked, so it comes back next round; one
 *  already applied (ack lost) is acked again without being applied twice. Caller saves state. */
export async function omniSync(cfg, state, { client, decide, preview, briefOf, loadState = () => state, log = () => {} }) {
  state.omni ||= { sent: {}, applied: {} };
  let pushed = 0, applied = 0;
  // A 400/413 means this event's shape was refused: park it until the demo changes and go on with the rest.
  // Anything else (network, 401, 5xx) stops the round and retries next minute.
  const push = async () => {
    for (const ev of pendingEvents(cfg, state, { preview })) {
      try { await client.event(ev); state.omni.sent[ev.demo.id] = ev.event_id; pushed++; }
      catch (e) {
        log(`omni-app event ${ev.type} ${ev.demo.id}: ${e.message}`);
        if ([400, 413].includes(e.status)) { (state.omni.refused ||= {})[ev.demo.id] = ev.event_id; continue; }
        break;
      }
    }
  };
  await push();
  if (briefOf) await sendBriefs(state, { client, briefOf, log });
  let list = [];
  try { list = await client.decisions(); } catch (e) { log(`omni-app decisions: ${e.message}`); return { pushed, applied, acked: 0 }; }
  const ack = [];
  for (const x of list) {
    if (!x?.approvalId) continue;
    if (state.omni.applied[x.approvalId]) { ack.push(x.approvalId); continue; }
    const st = loadState();
    if (!ACTS.has(x.act) || !st.demos?.[x.id]) { log(`omni-app decision ${x.approvalId}: ${!ACTS.has(x.act) ? `unknown act ${x.act}` : `no demo ${x.id}`}; acked and dropped`); ack.push(x.approvalId); continue; }
    const r = await decide(x.id, x.act, x.note || "", { approver: x.approver || "", approvalId: x.approvalId });
    log(`omni-app ${x.act} ${x.id} by ${x.approver || "?"}: ${r.ok ? "done" : r.message}`);
    if (!r.ok) continue;
    Object.assign(state, loadState(), { omni: state.omni });   // decide() saved its own state
    state.omni.applied[x.approvalId] = new Date().toISOString();
    ack.push(x.approvalId); applied++;
  }
  if (ack.length) { try { await client.ack(ack); } catch (e) { log(`omni-app ack: ${e.message}`); } }
  // Applied decisions moved demos: push those states now rather than a minute later.
  if (applied) await push();
  const keep = Object.entries(state.omni.applied).sort((a, b) => b[1].localeCompare(a[1])).slice(0, 200);
  state.omni.applied = Object.fromEntries(keep);
  return { pushed, applied, acked: ack.length };
}

/** Each demo's current brief, once per change, after the app knows the demo (an event for it was accepted). A brief
 *  the app refuses (422: failing paths only) or that is over the size limit isn't retried until it changes. Only the
 *  demo id and status are logged, never the brief: it carries the prospect's details. */
export async function sendBriefs(state, { client, briefOf, log = () => {} }) {
  state.omni.briefs ||= {};
  let sent = 0;
  for (const id of Object.keys(state.omni.sent || {})) {
    const brief = briefOf(id);
    if (!brief) continue;
    const body = JSON.stringify(brief), sha = createHash("sha256").update(body).digest("hex");
    if (state.omni.briefs[id]?.sha === sha) continue;
    if (Buffer.byteLength(body) > BRIEF_MAX - 64) { state.omni.briefs[id] = { sha, status: 413 }; log(`omni-app brief ${id}: over 256 KiB, not sent`); continue; }
    try { await client.brief(id, brief); state.omni.briefs[id] = { sha, status: 200 }; sent++; }
    catch (e) {
      if ([413, 422].includes(e.status)) { state.omni.briefs[id] = { sha, status: e.status }; log(`omni-app brief ${id}: refused (HTTP ${e.status}${e.paths?.length ? `: ${e.paths.join(", ")}` : ""})`); }
      else { log(`omni-app brief ${id}: ${e.status ? `HTTP ${e.status}` : "unreachable"}; retrying next round`); break; }
    }
  }
  return sent;
}
