// Briefs straight from the rep's Gemini app. The hub is a Gemini "custom app" (a remote MCP server): the rep adds
// https://<host>/mcp once in Gemini (Settings → Connected apps → Add a custom app) and signs in here with their own
// passkey or password. From then on Gemini checks and sends briefs itself; nothing goes by email.
//
//   /mcp                      MCP over streamable HTTP (stateless, JSON): check_brief, submit_brief, my_demos and more (TOOLS)   [OAuth bearer]
//   /authorize                OAuth consent: the rep's own sign-in, then "Allow Gemini to send your briefs"     [session]
//   /token /register /.well-known/oauth-*   OAuth 2.1 + Dynamic Client Registration (workers-oauth-provider, MIT)
//   /add/<submission>         add photos to a submission from the phone                                           [session]
//   /draft/<submission>/      the rep's own first build (and every rebuild after an edit), before anyone approves  [session]
//   /_inbox/mine              the rep's submissions and where each one is (the demos page shows these)           [session]
//   /_inbox/photo/<sub>       POST one photo (the add page shrinks it to 1600 px first)                           [session]
//   /_ops/listen|pending|sub/<id>|photo/<id>/<n>|status/<id>|draft/<id>/…   the reviewer's machine      [Ed25519 signature]
//
// The loop: submit_brief → the reviewer's machine builds it → status "draft" with a preview at /draft/<id>/ → the rep
// looks on their phone and asks Gemini for changes (edit_demo) → rebuilt → … → send_for_approval → the reviewer's
// Approve / Edit / Deny → live.
//
// The Inbox Durable Object keeps submissions, their photos, and the OAuth records (the library stores tokens and codes
// only as hashes and encrypts props). Nothing here publishes: a submission only ever reaches the reviewer, who approves
// on their own machine. Revoking a rep (pitch-hub revoke) bumps their epoch, which also cuts off their Gemini connection.
import { AuthorizationError, CallToolRequestSchema, CfWorkerJsonSchemaValidator, ListToolsRequestSchema, OAuthProvider, Server, WebStandardStreamableHTTPServerTransport } from "./vendor/mcp-oauth.js";
import { checkBrief, extractBrief, normalize } from "./brief-core.mjs";
import { MAX_CONTACTS, countryOf, dncEntry, dncMatch, dncWhy, followUp, followUpDraft, visitLine } from "./contact-rules.mjs";
import { authPage, sessionOf, sha256 } from "./access.js";
import { designSheet } from "./sheet.js";

const enc = new TextEncoder();
const CHUNK = 96 * 1024, MAX_PHOTOS = 8, MAX_PHOTO_BYTES = 2.5 * 1024 * 1024, MAX_BRIEF = 100 * 1024, KEEP_SUBS = 300;
const json = (o, status = 200, headers = {}) => new Response(JSON.stringify(o), { status, headers: { "content-type": "application/json", "cache-control": "no-store", "x-robots-tag": "noindex", ...headers } });
const b64 = (bytes) => { let s = ""; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000)); return btoa(s); };
const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const unb64u = (s) => unb64(s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4));
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const newId = () => "w" + new Date().toISOString().slice(2, 10).replace(/-/g, "") + "-" + [...crypto.getRandomValues(new Uint8Array(5))].map((b) => b.toString(16).padStart(2, "0")).join("");

/** Durable Object: one instance ("inbox") per hub. JSON ops over fetch, plus the reviewer machine's WebSocket. */
export class Inbox {
  constructor(state) { this.state = state; this.s = state.storage; }
  sockets() { try { return this.state.getWebSockets?.("ops") || []; } catch { return []; } }
  broadcast(msg) { for (const ws of this.sockets()) try { ws.send(JSON.stringify(msg)); } catch { /* closed */ } }
  webSocketMessage(ws, m) { if (m === "ping") ws.send("pong"); }
  webSocketClose() {}
  async fetch(req) {
    if (req.headers.get("upgrade") === "websocket") {
      const pair = new WebSocketPair();
      this.state.acceptWebSocket(pair[1], ["ops"]);
      pair[1].send(JSON.stringify({ type: "hello" }));
      return new Response(null, { status: 101, webSocket: pair[0] });
    }
    const { op, ...a } = await req.json();
    const s = this.s, now = Date.now();
    const subs = async () => [...(await s.list({ prefix: "sub:" })).values()];
    switch (op) {
      // ---- OAuth storage (a KV namespace's API, see oauthKv) ----
      case "kv.get": {
        const r = await s.get("kv:" + a.key);
        if (r && r.exp && r.exp <= now) { await s.delete("kv:" + a.key); return json(null); }
        return json(r || null);
      }
      case "kv.put": await s.put("kv:" + a.key, { v: a.value, exp: a.exp || 0, meta: a.meta ?? null }); return json({ ok: true });
      case "kv.delete": await s.delete("kv:" + a.key); return json({ ok: true });
      case "kv.list": {
        const limit = Math.max(1, Math.min(Number(a.limit) || 1000, 1000));
        const page = await s.list({ prefix: "kv:" + (a.prefix || ""), ...(a.cursor ? { startAfter: "kv:" + a.cursor } : {}), limit: limit + 1 });
        const rows = [...page.entries()], more = rows.length > limit, keys = [];
        for (const [k, r] of rows.slice(0, limit)) if (!(r.exp && r.exp <= now)) keys.push({ name: k.slice(3), ...(r.exp ? { expiration: Math.floor(r.exp / 1000) } : {}), ...(r.meta != null ? { metadata: r.meta } : {}) });
        return json({ keys, list_complete: !more, ...(more ? { cursor: rows[limit - 1][0].slice(3) } : {}) });
      }
      // ---- submissions ----
      case "sub.create": {
        const dup = (await subs()).find((x) => x.rep === a.sub.rep && x.hash === a.sub.hash && now - x.at < 10 * 60e3);
        if (dup) return json({ ok: true, sub: dup, duplicate: true });         // Gemini retried the same brief
        await s.put("sub:" + a.sub.id, a.sub);
        const all = (await subs()).sort((x, y) => y.at - x.at);
        for (const old of all.slice(KEEP_SUBS)) await this.drop(old);
        this.broadcast({ type: "new", id: a.sub.id });
        return json({ ok: true, sub: a.sub });
      }
      case "sub.get": return json((await s.get("sub:" + a.id)) || null);
      // Design sheets: the rep's look at a brief before it's sent. Kept 14 days, the newest 200.
      case "sheet.put": {
        await s.put("sheet:" + a.sheet.id, a.sheet);
        const old = [...(await s.list({ prefix: "sheet:" })).entries()].map(([k, v]) => [k, v.at || 0]).sort((x, y) => y[1] - x[1]);
        for (const [k, t] of old.slice(200)) await s.delete(k);
        for (const [k, t] of old) if (now - t > 14 * 864e5) await s.delete(k);
        return json({ ok: true });
      }
      case "sheet.get": return json((await s.get("sheet:" + a.id)) || null);
      // An app whose sign-in callback isn't on the allowed list tried to connect: keep its host (never more) so the
      // reviewer can allow it on purpose (hub.json mcp.redirectHosts).
      case "reg.reject": {
        const host = String(a.host || "").toLowerCase().slice(0, 120);
        if (!/^[a-z0-9.-]+$/.test(host)) return json({ ok: false });
        const list = ((await s.get("rej")) || []).filter((x) => x.host !== host);
        await s.put("rej", [{ host, at: now }, ...list].slice(0, 10));
        return json({ ok: true });
      }
      case "reg.rejected": return json((await s.get("rej")) || []);
      case "sub.list": return json((await subs()).filter((x) => !a.rep || x.rep === a.rep).sort((x, y) => y.at - x.at).slice(0, a.limit || 30));
      // Anything waiting on the reviewer's machine: new briefs, edits not made yet, briefs just sent for approval.
      case "sub.pending": return json((await subs()).filter((x) => x.status === "received" || x.status === "editing" || (x.status === "review" && x.sentAt && x.sentAt > (x.seenAt || 0))).sort((x, y) => x.at - y.at));
      case "sub.update": {
        const x = await s.get("sub:" + a.id);
        if (!x) return json({ ok: false, error: "no such submission" }, 404);
        if (a.from && !a.from.includes(x.status)) return json({ ok: false, error: `submission is ${x.status}` }, 409);
        const next = { ...x, ...a.set, updatedAt: now, history: [...(x.history || []), { status: a.set.status || x.status, at: now }].slice(-20) };
        // A change the rep asked for while the last one was building is still to do: keep showing "making your change".
        if (next.status === "draft" && (next.edits?.length || 0) > (next.editsDone || 0)) next.status = "editing";
        await s.put("sub:" + a.id, next);
        return json({ ok: true, sub: next });
      }
      case "photo.put": {
        const x = await s.get("sub:" + a.id);
        if (!x) return json({ ok: false, error: "no such submission" }, 404);
        if ((x.photos || 0) >= MAX_PHOTOS) return json({ ok: false, error: `That's ${MAX_PHOTOS} photos already, the most one brief takes.` }, 409);
        const n = (x.photos || 0) + 1, parts = [];
        for (let i = 0; i < a.data.length; i += CHUNK) parts.push(a.data.slice(i, i + CHUNK));
        for (let i = 0; i < parts.length; i++) await s.put(`ph:${a.id}:${n}:${i}`, parts[i]);
        await s.put(`phm:${a.id}:${n}`, { type: a.type, chunks: parts.length, at: now });
        await s.put("sub:" + a.id, { ...x, photos: n, updatedAt: now });
        this.broadcast({ type: "photo", id: a.id, n });
        return json({ ok: true, n });
      }
      case "photo.get": {
        const m = await s.get(`phm:${a.id}:${a.n}`);
        if (!m) return json(null);
        let data = ""; for (let i = 0; i < m.chunks; i++) data += (await s.get(`ph:${a.id}:${a.n}:${i}`)) || "";
        return json({ type: m.type, data });
      }
      // ---- the rep's edit requests and hand-off to the reviewer ----
      case "sub.edit": {
        const x = await s.get("sub:" + a.id);
        if (!x || x.rep !== a.rep) return json({ ok: false, error: "No such brief." }, 404);
        // A live demo can still change: the rep's edits make a new version on the private preview; the live link stays as
        // it is until the reviewer approves that version.
        if (!["draft", "editing", "live"].includes(x.status)) return json({ ok: false, error: x.status === "review" ? "It's with the reviewer now; ask them for changes." : x.status === "needs-fix" ? "This brief didn't build. Fix the brief and build it again with submit_brief." : x.status === "planning" || x.status === "received" ? "The first build isn't ready yet. Ask again in a minute." : `It can't be changed while it's ${x.status}.` }, 409);
        const edits = [...(x.edits || []), { n: (x.edits?.length || 0) + 1, text: a.text, at: now }].slice(-50);
        const next = { ...x, edits, status: "editing", updatedAt: now, history: [...(x.history || []), { status: "editing", at: now }].slice(-20) };
        await s.put("sub:" + a.id, next);
        this.broadcast({ type: "edit", id: a.id });
        return json({ ok: true, sub: next });
      }
      case "sub.send": {
        const x = await s.get("sub:" + a.id);
        if (!x || x.rep !== a.rep) return json({ ok: false, error: "No such brief." }, 404);
        if (x.status !== "draft") return json({ ok: false, error: x.status === "editing" ? "An edit is still being made; send it once the new build is ready." : `It's ${x.status}, so there's nothing to send.` }, 409);
        const next = { ...x, status: "review", sentNote: a.note || "", sentAt: now, updatedAt: now, history: [...(x.history || []), { status: "review", at: now }].slice(-20) };
        await s.put("sub:" + a.id, next);
        this.broadcast({ type: "review", id: a.id });
        return json({ ok: true, sub: next });
      }
      // ---- draft builds (the rep's private preview) ----
      case "draft.reset": {
        for (const k of (await s.list({ prefix: `df:${a.id}:` })).keys()) await s.delete(k);
        for (const k of (await s.list({ prefix: `dfm:${a.id}:` })).keys()) await s.delete(k);
        return json({ ok: true });
      }
      case "draft.put": {
        const parts = []; for (let i = 0; i < a.data.length; i += CHUNK) parts.push(a.data.slice(i, i + CHUNK));
        for (let i = 0; i < parts.length; i++) await s.put(`df:${a.id}:${a.path}:${i}`, parts[i]);
        await s.put(`dfm:${a.id}:${a.path}`, { type: a.type, chunks: parts.length });
        return json({ ok: true });
      }
      case "draft.get": {
        const m = await s.get(`dfm:${a.id}:${a.path}`);
        if (!m) return json(null);
        let data = ""; for (let i = 0; i < m.chunks; i++) data += (await s.get(`df:${a.id}:${a.path}:${i}`)) || "";
        return json({ type: m.type, data });
      }
      // ---- who must not be contacted, what visitors did, and who was contacted when (contact-rules.mjs) ----
      case "dnc.list": return json((await s.get("dnc")) || []);
      case "dnc.add": {
        const list = (await s.get("dnc")) || [], same = dncMatch(list, a.entry);
        if (same) for (const k of ["business", "phone", "email", "why"]) same[k] = same[k] || a.entry[k];   // fill gaps, keep the first date
        else list.push(a.entry);
        await s.put("dnc", list);
        return json({ ok: true, entry: same || a.entry, already: !!same });
      }
      case "dnc.remove": {
        const list = (await s.get("dnc")) || [], hit = dncMatch(list, a.entry);
        if (hit) await s.put("dnc", list.filter((e) => e !== hit));
        return json({ ok: !!hit, entry: hit });
      }
      case "seen.add": {
        const v = (await s.get("vis:" + a.demo)) || { opens: 0, depth: 0, book: 0, call: 0 };
        if (a.open) { v.opens++; v.lastAt = now; }
        v.depth = Math.max(v.depth, a.depth || 0); v.book += a.book ? 1 : 0; v.call += a.call ? 1 : 0;
        await s.put("vis:" + a.demo, v);
        return json({ ok: true });
      }
      case "contact.add": {
        const list = (await s.get("con:" + a.demo)) || [];
        list.push({ how: a.how, at: now, by: a.by });
        await s.put("con:" + a.demo, list.slice(-20));
        return json({ ok: true, contacts: list });
      }
      case "activity": {
        const out = {};
        for (const id of a.demos || []) out[id] = { visits: (await s.get("vis:" + id)) || null, contacts: (await s.get("con:" + id)) || [] };
        return json({ dnc: (await s.get("dnc")) || [], demos: out });
      }
      default: return json({ error: "unknown op" }, 400);
    }
  }
  async drop(x) {
    await this.fetch(new Request("https://inbox/", { method: "POST", body: JSON.stringify({ op: "draft.reset", id: x.id }) }));
    for (let n = 1; n <= (x.photos || 0); n++) {
      const m = await this.s.get(`phm:${x.id}:${n}`);
      for (let i = 0; i < (m?.chunks || 0); i++) await this.s.delete(`ph:${x.id}:${n}:${i}`);
      await this.s.delete(`phm:${x.id}:${n}`);
    }
    await this.s.delete("sub:" + x.id);
  }
}

/** POST /register from an app whose callback host isn't allowed: note the host(s) for the reviewer. */
export async function noteRefusedApp(req, env, okRedirect) {
  try {
    const m = JSON.parse(await req.text()), uris = m?.redirect_uris || [];
    const bad = [...new Set((Array.isArray(uris) ? uris : []).filter((u) => !okRedirect(u)).map((u) => { try { return new URL(u).hostname; } catch { return ""; } }).filter(Boolean))].slice(0, 4);
    for (const host of bad) await inbox(env)("reg.reject", { host });
  } catch { /* not JSON: nothing to note */ }
}

const inbox = (env) => { const stub = env.INBOX.get(env.INBOX.idFromName("inbox")); return async (op, a = {}) => (await stub.fetch("https://inbox/", { method: "POST", body: JSON.stringify({ op, ...a }) })).json(); };

/** A Workers KV-shaped view of the Inbox object, for workers-oauth-provider (it needs get/put/delete/list on OAUTH_KV). */
export function oauthKv(env) {
  const db = inbox(env);
  const read = (r, opt) => { if (!r) return null; const type = typeof opt === "string" ? opt : opt?.type; return type === "json" ? JSON.parse(r.v) : r.v; };
  return {
    async get(key, opt) { return read(await db("kv.get", { key }), opt); },
    async getWithMetadata(key, opt) { const r = await db("kv.get", { key }); return { value: read(r, opt), metadata: r?.meta ?? null }; },
    async put(key, value, o = {}) {
      const exp = o.expiration ? o.expiration * 1000 : o.expirationTtl ? Date.now() + o.expirationTtl * 1000 : 0;
      await db("kv.put", { key, value: typeof value === "string" ? value : JSON.stringify(value), exp, meta: o.metadata ?? null });
    },
    async delete(key) { await db("kv.delete", { key }); },
    async list(o = {}) { return db("kv.list", { prefix: o.prefix || "", cursor: o.cursor || "", limit: o.limit || 1000 }); },
  };
}

// ---- what the rep sees about one submission ------------------------------------------------------------------------
export function statusLine(x, HUB) {
  const who = HUB.reviewer || "your reviewer";
  switch (x.status) {
    case "received": return "Got it. The build starts in a moment.";
    case "planning": return "Building and designing your demo now. The first preview takes a few minutes (up to about 10).";
    case "draft": return `Your build is ready to look at: https://${HUB.host}/draft/${x.id}/${x.editProblem ? ` (The last change didn't go through: ${x.editProblem})` : ""}`;
    case "editing": return "Making your change and rebuilding. About a minute for words, a few minutes for design changes.";
    case "needs-fix": return `Needs a fix before it can be built: ${(x.problems || []).slice(0, 6).join("; ")}`;
    case "review": return `Built. Waiting for ${who}'s OK.`;
    case "changes": return `${who} asked for a change; it's being updated.`;
    case "denied": return `Not going out${x.note ? `: ${x.note}` : "."}`;
    case "live": return `Live: ${x.url}${x.updateNote ? ` (${who} didn't take your last update: ${x.updateNote})` : ""}. Ask for a change any time; the live link stays as it is until the new version is approved.`;
    case "failed": return `The build hit a problem; ${who} has been told.`;
    default: return x.status;
  }
}
const publicSub = (x, HUB) => ({ id: x.id, business: x.business, status: x.status, message: statusLine(x, HUB), url: x.status === "live" ? x.url || null : null,
  preview: x.draft && !["live", "denied"].includes(x.status) ? `https://${HUB.host}/draft/${x.id}/` : null, edits: (x.edits || []).length, photos: x.photos || 0, at: new Date(x.at).toISOString() });

// ---- MCP tools -------------------------------------------------------------------------------------------------------
const BRIEF_ARG = { type: "string", description: "The whole pitch brief as JSON text: the block with \"schema\": \"omni-brief/1\"." };
export const TOOLS = [
  { name: "check_brief", title: "Check a pitch brief",
    description: "Checks a pitch brief (omni-brief/1) and lists anything to fix, in plain English. Sends nothing. Run it before submit_brief.",
    inputSchema: { type: "object", properties: { brief_json: BRIEF_ARG }, required: ["brief_json"] },
    annotations: { title: "Check a pitch brief", readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false } },
  { name: "design_sheet", title: "Make a design sheet",
    description: "Makes a one-page design sheet from the brief for the rep to look over before it's sent: the logo, colours, every photo and video found (with where each came from), the headline and the page plan, with anything still missing. Returns a link the rep opens on their phone and can save as a PDF. Sends nothing. Make a fresh one after each round of changes; submit_brief only when the rep says it's right.",
    inputSchema: { type: "object", properties: { brief_json: BRIEF_ARG }, required: ["brief_json"] },
    annotations: { title: "Make a design sheet", readOnlyHint: true, destructiveHint: false, idempotentHint: false, openWorldHint: false } },
  { name: "submit_brief", title: "Build the demo",
    description: "Starts building the demo from a checked pitch brief. The first build is designed for this business and ready in a few minutes (up to about 10) as a private preview only the rep can open (get_draft gives the link); nothing goes to the reviewer until the rep says so with send_for_approval. Returns a link the rep opens on their phone to add photos. Several leads can build at once: send each one's brief and they build side by side.",
    inputSchema: { type: "object", properties: { brief_json: BRIEF_ARG, note: { type: "string", description: "Anything the reviewer should know, in the rep's words (optional)." } }, required: ["brief_json"] },
    annotations: { title: "Send a pitch brief", readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false } },
  { name: "get_draft", title: "See the build",
    description: "Where the rep's demo build is and the private preview link to open on their phone, plus what the build shows and what to check. Use after submit_brief or edit_demo; if it says it's still building, wait a little and ask again.",
    inputSchema: { type: "object", properties: { id: { type: "string", description: "Which demo: the business name or the id from submit_brief or my_demos. Needed when more than one is in progress." } } },
    annotations: { title: "See the build", readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false } },
  { name: "start_here", title: "How to work with me",
    description: "Read this first in every new conversation: the full guide for building a demo with the rep (the interview, what a good brief needs, how to submit, preview, edit and publish). Follow it exactly.",
    inputSchema: { type: "object", properties: {} },
    annotations: { title: "How to work with me", readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false } },
  { name: "edit_demo", title: "Change the demo",
    description: "Asks for a change to the rep's demo build, in plain words. Anything about facts and words (\"the brow tint is $40\", \"headline about walk-ins\") or anything about the look: layout, section order, fonts, colours, spacing, photo placement, buttons, motion, overall style (\"full-screen hero photo with the headline over it\", \"black and gold, serif headings\", \"undo that\"). Several changes can go in one request. Works on a live demo too: the change goes to the private preview and the live link stays the same until the reviewer approves the new version (send_for_approval again). Once the reviewer has approved a demo, the rep's later updates go live as soon as they send them. Words take about a minute, design changes a few minutes; then get_draft again. Only facts the rep gives or found; never invent.",
    inputSchema: { type: "object", properties: { id: { type: "string", description: "Which demo: the business name or the id. Needed when more than one is in progress." }, change: { type: "string", description: "What to change, in the rep's words, with any new facts." } }, required: ["change"] },
    annotations: { title: "Change the demo", readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false } },
  { name: "send_for_approval", title: "Send to the reviewer",
    description: "When the rep is happy with the build, sends it to the reviewer to approve. While it waits, changes go through the reviewer; once it's live the rep can ask for changes again. The live link comes once it's approved (my_demos).",
    inputSchema: { type: "object", properties: { id: { type: "string", description: "Which demo: the business name or the id. Needed when more than one is in progress." }, note: { type: "string", description: "Anything the reviewer should know, in the rep's words (optional)." } } },
    annotations: { title: "Send to the reviewer", readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false } },
  { name: "my_demos", title: "My demos",
    description: "Lists the rep's sent briefs and where each one is (building, needs a fix, waiting for approval, live, not going out), plus their live demo links: whether each was opened, and whether a follow-up is due.",
    inputSchema: { type: "object", properties: {} },
    annotations: { title: "My demos", readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false } },
  { name: "log_contact", title: "Write down a contact",
    description: "The rep says they sent the demo link or followed up. Writes down when and how, so the next follow-up date is right. At most 3 contacts per business. Sends nothing.",
    inputSchema: { type: "object", properties: { id: { type: "string", description: "Which live demo: the business name or the id." }, how: { type: "string", enum: ["text", "email", "call", "visit", "message"], description: "How they reached them." } }, required: ["id", "how"] },
    annotations: { title: "Write down a contact", readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false } },
  { name: "follow_up_draft", title: "Draft the next message",
    description: "Writes the next message about a live demo for the rep to read, change and send themselves. Refuses when none is due, after 3 contacts, or when the business is on the do-not-contact list. Sends nothing. Never offer to send it.",
    inputSchema: { type: "object", properties: { id: { type: "string", description: "Which live demo: the business name or the id." } }, required: ["id"] },
    annotations: { title: "Draft the next message", readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false } },
  { name: "do_not_contact", title: "Never contact this business",
    description: "Someone asked not to be contacted, or the rep says to leave them alone. Adds them to the list every rep shares, right away: no new demo is built for them and no message is drafted. Only the reviewer can take a business off the list.",
    inputSchema: { type: "object", properties: { business: { type: "string" }, phone: { type: "string" }, email: { type: "string" }, why: { type: "string", description: "In a few words, e.g. 'asked us to stop on the phone'." } }, required: ["business"] },
    annotations: { title: "Never contact this business", readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false } },
];

function parseBrief(text) {
  if (typeof text !== "string" || !text.trim()) return { problems: ["brief_json is empty: pass the whole brief as JSON text"] };
  if (text.length > MAX_BRIEF) return { problems: ["the brief is too long (over 100 KB)"] };
  try {
    const dropped = [], brief = normalize(extractBrief(text), dropped);
    const { errors, warnings } = checkBrief(brief);
    return { brief, problems: errors, warnings, dropped };
  } catch (e) { return { problems: [String(e.message || e)] }; }
}
const text = (t, extra = {}) => ({ content: [{ type: "text", text: t }], ...extra });

export async function callTool(name, args, { env, HUB, rep, host }) {
  const db = inbox(env), R = HUB.reps[rep];
  // A business on the do-not-contact list stops here: before a check passes, a build starts or a demo goes to be approved.
  const blocked = async (B) => dncMatch(await db("dnc.list"), { business: B?.name, phone: B?.phone, email: B?.email });
  if (name === "check_brief") {
    const p = parseBrief(args.brief_json), no = await blocked(p.brief?.business);
    if (no) return text(dncWhy(no), { isError: true, structuredContent: { ok: false, doNotContact: true, problems: [dncWhy(no)] } });
    if (p.problems.length) return text(`Fix these, then check again:\n- ${p.problems.join("\n- ")}`, { structuredContent: { ok: false, problems: p.problems } });
    return text(`The brief for ${p.brief.business.name} is ready to send.${p.warnings.length ? `\nWorth knowing (not blocking):\n- ${p.warnings.join("\n- ")}` : ""}`, { structuredContent: { ok: true, warnings: p.warnings } });
  }
  if (name === "design_sheet") {
    const p = parseBrief(args.brief_json);
    if (!p.brief) return text(`The sheet couldn't be made: ${p.problems.join("; ")}`, { isError: true });
    const id = "s" + [...crypto.getRandomValues(new Uint8Array(8))].map((b) => b.toString(16).padStart(2, "0")).join("");
    await db("sheet.put", { sheet: { id, rep, at: Date.now(), brief: p.brief, problems: p.problems, warnings: p.warnings } });
    const url = `https://${host}/sheet/${id}/`;
    return text(`Here's the design sheet for ${p.brief.business?.name || "the demo"}: ${url}\nLook it over and tell me anything to change. When it's right, I'll send it to be built.`, { structuredContent: { ok: true, url, missing: p.problems.length + p.warnings.length } });
  }
  if (name === "submit_brief") {
    const p = parseBrief(args.brief_json), no = await blocked(p.brief?.business);
    if (no) return text(dncWhy(no), { isError: true, structuredContent: { ok: false, doNotContact: true, problems: [dncWhy(no)] } });
    if (p.problems.length) return text(`Not sent. Fix these first:\n- ${p.problems.join("\n- ")}`, { isError: true, structuredContent: { ok: false, problems: p.problems } });
    if (p.brief.rep?.name && R.name && p.brief.rep.name.trim().toLowerCase() !== R.name.trim().toLowerCase()) p.brief.rep.name = R.name;
    const sub = { id: newId(), rep, at: Date.now(), status: "received", business: p.brief.business.name, brief: p.brief, note: String(args.note || "").slice(0, 1000),
      warnings: p.warnings, dropped: p.dropped.length, photos: 0, hash: await sha256(JSON.stringify(p.brief)), history: [{ status: "received", at: Date.now() }] };
    const r = await db("sub.create", { sub });
    const x = r.sub, add = `https://${host}/add/${x.id}`;
    return text(`Building the demo for ${x.business} now${r.duplicate ? " (this brief was already sent a moment ago; nothing new was started)" : ""}. The first preview is being designed for them and takes a few minutes (up to about 10); add photos now, then ask to see it.\n` +
      `Add photos of the business from your phone: ${add}\nNothing goes to ${HUB.reviewer || "the reviewer"} until you say so.`,
      { structuredContent: { ok: true, id: x.id, business: x.business, status: x.status, addPhotos: add, duplicate: !!r.duplicate } });
  }
  if (name === "get_draft" || name === "edit_demo" || name === "send_for_approval") {
    // The rep may have several leads going at once: id can be the brief's id or the business name. Without one, it
    // only guesses when there's a single demo it could mean; otherwise it asks which.
    const pick = async () => {
      const list = await db("sub.list", { rep, limit: 20 });
      if (args.id) {
        const q = String(args.id).trim(), ql = q.toLowerCase();
        const byId = await db("sub.get", { id: q });
        if (byId && byId.rep === rep) return { x: byId };
        const named = list.filter((x) => String(x.business || "").toLowerCase() === ql);
        const loose = named.length ? named : list.filter((x) => String(x.business || "").toLowerCase().includes(ql));
        const open = loose.filter((x) => x.status !== "denied");
        return open.length ? { x: open.find((x) => x.status !== "live") || open[0] } : {};
      }
      const open = list.filter((x) => !["live", "denied"].includes(x.status));
      if (open.length > 1) return { many: open };
      if (open.length) return { x: open[0] };
      if (name !== "edit_demo") return {};
      const live = list.filter((x) => x.status === "live");
      return live.length > 1 ? { many: live } : { x: live[0] };
    };
    const { x, many } = await pick();
    if (many) return text(`Which one? You have ${many.length} going: ${many.map((m) => m.business).join(", ")}. Say the business name.`, { isError: true, structuredContent: { ok: false, which: many.map((m) => ({ id: m.id, business: m.business, status: m.status })) } });
    if (!x) return text(args.id ? "I can't find that demo." : "There's no demo in progress. Make a brief and build it first.", { isError: true });
    if (name === "get_draft") {
      const p = publicSub(x, HUB), plan = x.repPlan;
      const lines = [`${x.business}: ${p.message}`];
      if (x.status === "draft" && plan) lines.push(`What it shows: ${plan.summary}`, ...(plan.checks?.length ? ["Worth checking:", ...plan.checks.map((c) => `- ${c}`)] : []));
      if (x.status === "draft") lines.push("Look at it on your phone. Tell me anything to change, or say \"send it\" when it's right.");
      return text(lines.join("\n"), { structuredContent: { ...p, plan: plan || null } });
    }
    if (name === "edit_demo") {
      const change = String(args.change || "").trim().slice(0, 2000);
      if (!change) return text("Say what to change.", { isError: true });
      const r = await db("sub.edit", { id: x.id, rep, text: change });
      if (!r.ok) return text(r.error, { isError: true });
      return text(`Got it: making that change to ${x.business} and rebuilding.${x.status === "live" ? " The live link stays as it is until the new version is approved; this goes to your private preview." : ""} Give it about a minute (a few for design changes), then ask to see it.`, { structuredContent: { ok: true, id: x.id, status: "editing" } });
    }
    const no = await blocked(x.brief?.business); if (no) return text(dncWhy(no), { isError: true });
    const r = await db("sub.send", { id: x.id, rep, note: String(args.note || "").slice(0, 1000) });
    if (!r.ok) return text(r.error, { isError: true });
    return text(x.url ? `Publishing your update to ${x.business}. The live link (${x.url}) shows it in a minute or two.` : `Sent ${x.business} to ${HUB.reviewer || "the reviewer"}. You'll see the live link here once it's approved (ask "how are my demos?").`, { structuredContent: { ok: true, id: x.id, status: "review" } });
  }
  if (name === "start_here") {
    const g = String(HUB.guide || "").replace(/\{\{REP\}\}/g, R?.name || "the rep");
    return text(g || "Interview the rep about the business, call check_brief, then submit_brief. Never invent facts.");
  }
  if (name === "my_demos") {
    const subs = (await db("sub.list", { rep, limit: 20 })).map((x) => publicSub(x, HUB));
    const live = await liveOf(env, HUB, rep, host);
    const lines = [
      subs.length ? "Briefs you sent:\n" + subs.map((s) => `- ${s.business} (${s.at.slice(0, 10)}, id ${s.id}): ${s.message}`).join("\n") : "No briefs sent yet.",
      live.length ? "Live demos:\n" + live.map((d) => `- ${d.name}: ${d.url}${d.endsOn ? ` (until ${d.endsOn})` : ""}\n  ${d.seen} ${d.followUp.line}`).join("\n") : "No live demos right now.",
      `Your demos page: https://${host}/`,
    ];
    return text(lines.join("\n\n"), { structuredContent: { submissions: subs, live } });
  }
  if (name === "do_not_contact") {
    let entry; try { entry = dncEntry({ ...args, by: rep }); } catch (e) { return text(e.message, { isError: true }); }
    const r = await db("dnc.add", { entry });
    return text(`${r.already ? "They were already on the list" : "Done"}. Nobody here will build for ${entry.business || "them"} or write to them.`, { structuredContent: { ok: true, already: r.already } });
  }
  if (name === "log_contact" || name === "follow_up_draft") {
    const q = String(args.id || "").trim().toLowerCase(), all = await liveOf(env, HUB, rep, host);
    const hit = all.filter((d) => d.id === q || d.name.toLowerCase() === q), some = hit.length ? hit : all.filter((d) => q && d.name.toLowerCase().includes(q));
    if (some.length !== 1) return text(some.length ? `Which one: ${some.map((d) => d.name).join(", ")}?` : "I can't find that live demo.", { isError: true });
    const d = some[0], D = HUB.demos[d.id], state = d.followUp.state;
    if (name === "log_contact") {
      const how = ["text", "email", "call", "visit", "message"].includes(args.how) ? args.how : "message";
      const r = await db("contact.add", { demo: d.id, how, by: rep }), f = followUp({ contacts: r.contacts, blocked: state === "never" });
      return text(`Written down. ${r.contacts.length > MAX_CONTACTS ? `That's ${r.contacts.length} contacts, more than the ${MAX_CONTACTS} we allow. ` : ""}${f.line}`, { structuredContent: { ok: true, followUp: f } });
    }
    if (!["send", "due"].includes(state)) return text(d.followUp.line, { isError: true, structuredContent: { ok: false, followUp: d.followUp } });
    const m = followUpDraft({ business: d.name, owner: D.biz?.owner, rep: R?.name, agency: HUB.rpName, url: d.url, contacts: d.followUp.contacts, visits: d.visits, postalAddress: HUB.postalAddress, country: countryOf(D.biz?.address) });
    if (m.bad.length) return text(`I can't draft an email yet: ${m.bad.join(" ")} ${HUB.reviewer || "The reviewer"} sets the postal address once for everyone. A call or a visit is fine meanwhile.`, { isError: true, structuredContent: { ok: false, problems: m.bad } });
    return text(`Here's a draft. Read it, change what you like, and send it yourself. Then tell me you sent it.\n\nSubject: ${m.subject}\n\n${m.body}${m.unknown.length ? `\n\nBefore you send: ${m.unknown.join(" ")}` : ""}`, { structuredContent: { ok: true, subject: m.subject, body: m.body, unknown: m.unknown } });
  }
  return text(`Unknown tool ${name}`, { isError: true });
}

/** A rep's live demos with what visitors did and whether a follow-up is due. */
async function liveOf(env, HUB, rep, host) {
  const mine = Object.entries(HUB.demos || {}).filter(([, d]) => d.rep === rep && !(d.expiresAt && Date.parse(d.expiresAt) < Date.now()));
  const act = await inbox(env)("activity", { demos: mine.map(([id]) => id) });
  return mine.map(([id, d]) => {
    const a = act.demos[id] || {}, no = dncMatch(act.dnc, { business: d.name, phone: d.contact?.phone, email: d.contact?.email });
    return { id, name: d.name, url: `https://${host}/${id}/`, endsOn: d.expiresAt ? d.expiresAt.slice(0, 10) : null, visits: a.visits, seen: visitLine(a.visits), followUp: followUp({ contacts: a.contacts, liveAt: d.liveAt, blocked: no }) };
  });
}

/** POST /<demo>/api/seen from the demo page (public/seen.js). Counts, never identifies: no cookie is set, no address or
 *  browser detail is kept. A signed-in rep's own visits don't count. */
export async function noteVisit(req, env, HUB, demo) {
  const done = new Response(null, { status: 204, headers: { "cache-control": "no-store" } });
  if (req.method !== "POST" || !env.INBOX) return done;
  if (req.headers.get("origin") !== `https://${env.HOST || new URL(req.url).host}`) return new Response("Forbidden", { status: 403 });
  if (env.LIMITER) { const { success } = await env.LIMITER.limit({ key: "seen:" + (req.headers.get("cf-connecting-ip") || "x") }); if (!success) return done; }
  if (await sessionOf(req, env, HUB)) return done;
  let o; try { o = JSON.parse((await req.text()).slice(0, 200)); } catch { return done; }
  const depth = [25, 50, 75, 100].includes(o?.depth) ? o.depth : 0;
  if (o && (o.open === 1 || depth || o.book === 1 || o.call === 1)) await inbox(env)("seen.add", { demo, open: o.open === 1, depth, book: o.book === 1, call: o.call === 1 });
  return done;
}

const mcpHandler = (HUB) => ({
  async fetch(req, env, ctx) {
    const p = ctx.props || {}, rep = HUB.reps?.[p.rep];
    if (!rep || (rep.epoch || 0) !== p.epoch) return json({ error: "invalid_token", error_description: "This connection was turned off. Connect again from your AI app." }, 401, { "www-authenticate": 'Bearer error="invalid_token"' });
    if (env.LIMITER) {
      const { success } = await env.LIMITER.limit({ key: "mcp:" + p.rep });
      if (!success) {
        // The hub's own connection limit (30 requests a minute per rep), said as such so Gemini can tell the rep it isn't
        // the design studio's usage limit. A tool call gets a tool answer Gemini will read out; anything else gets a 429.
        const msg = "MCP connection limit reached: the demo hub allows 30 requests a minute from your AI app, and that was used up. Wait one minute and ask again. Nothing is lost, and this isn't the design studio's usage limit.";
        let body = null; try { body = await req.clone().json(); } catch { /* not JSON */ }
        if (body?.method === "tools/call" && body.id !== undefined) return json({ jsonrpc: "2.0", id: body.id, result: { content: [{ type: "text", text: msg }], isError: true } });
        return json({ error: "rate_limited", error_description: msg }, 429, { "retry-after": "60" });
      }
    }
    const host = env.HOST || new URL(req.url).host;
    const server = new Server({ name: "demo-hub", title: HUB.rpName ? `${HUB.rpName} demos` : "Demo hub", version: "1.0.0" }, {
      capabilities: { tools: {} }, jsonSchemaValidator: new CfWorkerJsonSchemaValidator(),
      instructions: "Demo websites for local businesses, built from the rep's pitch brief. Call start_here first in every new conversation and follow its guide. The rep isn't technical: answer in one to three short plain sentences, one question at a time, never mention tools, code, data or technical terms, and always say what happens next. check_brief, then submit_brief to build it; get_draft gives the rep a private preview link; edit_demo makes the changes the rep asks for (then get_draft again); send_for_approval when the rep is happy. my_demos lists everything, with whether each demo was opened and when a follow-up is due. When the rep says they sent or followed up, call log_contact. follow_up_draft writes the next message; the rep sends it. If a business asks not to be contacted, call do_not_contact straight away. Never invent facts.",
    });
    server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: TOOLS }));
    server.setRequestHandler(CallToolRequestSchema, async (r) => callTool(r.params.name, r.params.arguments || {}, { env, HUB, rep: p.rep, host }));
    const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    await server.connect(transport);
    return transport.handleRequest(req);
  },
});

// ---- OAuth: the provider wraps the whole Worker; /authorize is ours --------------------------------------------------
export function makeProvider(HUB, site) {
  const host = HUB.host || "localhost";
  // Gemini registers six callbacks in one go (/r/ and /a/ on Google's production, test and sandbox relays), so all three
  // Google hosts must pass or the whole registration is refused. Seen 2026-12-15: "The Google redirect URL was rejected".
  const redirectHosts = HUB.mcp?.redirectHosts || ["oauth-redirect.googleusercontent.com", "oauth-redirect-test.googleusercontent.com", "oauth-redirect-sandbox.googleusercontent.com"];
  const okRedirect = (u) => { try { const x = new URL(u); return x.protocol === "https:" && redirectHosts.includes(x.hostname); } catch { return false; } };
  const provider = new OAuthProvider({
    apiRoute: "/mcp", apiHandler: mcpHandler(HUB), defaultHandler: { fetch: site },
    authorizeEndpoint: "/authorize", tokenEndpoint: "/token", clientRegistrationEndpoint: "/register",
    scopesSupported: ["briefs"], accessTokenTTL: 3600, refreshTokenTTL: 90 * 86400,
    resourceMetadata: { resource: `https://${host}/mcp`, authorization_servers: [`https://${host}`], resource_name: HUB.rpName ? `${HUB.rpName} demos` : "Demo hub" },
    // Only Gemini's own OAuth redirect host may register: a stranger can't point a sign-in at their own server.
    clientRegistrationCallback: ({ clientMetadata }) => {
      const uris = clientMetadata?.redirect_uris || clientMetadata?.redirectUris || [];
      if (!Array.isArray(uris) || !uris.length || !uris.every(okRedirect)) return { code: "invalid_redirect_uri", description: `Only these apps can connect: ${redirectHosts.join(", ")}`, status: 400 };
    },
  });
  return { provider, okRedirect };
}

/** GET/POST /authorize: the rep signs in with their own passkey or password, then allows Gemini. */
export async function authorize(req, env, HUB, okRedirect) {
  const oauth = env.OAUTH_PROVIDER, page = (h, status = 200, headers) => new Response(h, { status, headers: headers || { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "x-frame-options": "DENY", "x-robots-tag": "noindex" } });
  try {
    if (req.method === "POST") {
      const who = await sessionOf(req, env, HUB);
      if (!who) return page(authPage({ mode: "signin", agency: HUB.rpName, sub: "Sign in to connect your AI app to your demos." }), 401);
      const form = await req.formData(), handle = String(form.get("handle") || "");
      if (form.get("decision") !== "approve") { const d = await oauth.denyConsent(req, handle); return new Response(null, { status: 302, headers: d.headers }); }
      const a = await oauth.approveConsent(req, handle, { scope: ["briefs"] });
      if (!(a.request.redirectUri && okRedirect(a.request.redirectUri))) return page(consentError("This app isn't allowed to connect."), 400);
      const rep = HUB.reps[who.rep];
      const { redirectTo } = await oauth.completeAuthorization({ request: a.request, userId: who.rep, metadata: { name: rep.name }, scope: a.request.scope, props: { rep: who.rep, epoch: rep.epoch || 0 } });
      a.headers.set("Location", redirectTo);
      return new Response(null, { status: 302, headers: a.headers });
    }
    const request = await oauth.parseAuthRequest(req);
    if (!okRedirect(request.redirectUri)) return page(consentError("This app isn't allowed to connect."), 400);
    const who = await sessionOf(req, env, HUB);
    if (!who) return page(authPage({ mode: "signin", agency: HUB.rpName, sub: "Sign in to connect your AI app to your demos." }));
    const details = await oauth.describeConsent(request), consent = await oauth.beginConsent(request);
    consent.headers.set("content-type", "text/html; charset=utf-8"); consent.headers.set("cache-control", "no-store"); consent.headers.set("x-robots-tag", "noindex");
    if (who.renew) consent.headers.append("set-cookie", who.renew);
    return new Response(consentPage({ name: who.name, agency: HUB.rpName, client: details.clientName, redirectHost: details.redirectHost, handle: consent.handle }), { headers: consent.headers });
  } catch (e) {
    if (e instanceof AuthorizationError && e.redirectTo) return Response.redirect(e.redirectTo, 302);
    if (e instanceof AuthorizationError) return page(consentError(e.description || "That connection link didn't work. Start again from Gemini."), 400);
    throw e;
  }
}

function shell(title, inner) {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta name="robots" content="noindex,nofollow"><meta name="color-scheme" content="light dark"><meta name="referrer" content="no-referrer">
<title>${esc(title)}</title><link rel="stylesheet" href="/_auth/auth.css"></head><body><main class="card">${inner}</main>`;
}
const consentError = (msg) => shell("Can't connect", `<h1>Can't connect</h1><p class="err" role="alert">${esc(msg)}</p><p class="sub"><a href="/">Go to your demos</a></p></main></body></html>`);
function consentPage({ name, agency, client, redirectHost, handle }) {
  return shell("Connect Gemini", `<h1>Connect Gemini, ${esc(name)}?</h1>
<p class="sub">${esc(client || "Gemini")} wants to send pitch briefs for you.</p>
<ul class="grant"><li>Check your briefs and send them for review</li><li>See where your briefs are and your live demo links</li></ul>
<p class="fine">It can't publish anything, see anyone else's demos, or change your sign-in. Connection goes back to <b>${esc(redirectHost)}</b>. Turn it off any time in Gemini's Connected apps.</p>
<form method="post" class="row2"><input type="hidden" name="handle" value="${esc(handle)}">
<button class="go" name="decision" value="approve" type="submit"><span class="lbl">Allow</span></button>
<button class="alt" name="decision" value="deny" type="submit">Not now</button></form></main></body></html>`);
}

/** GET /add/<submission>: add photos to a brief from the phone. */
export async function addPhotosPage(req, env, HUB, id) {
  const who = await sessionOf(req, env, HUB);
  const h = (b, status = 200) => new Response(b, { status, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "x-robots-tag": "noindex", "referrer-policy": "no-referrer", ...(who?.renew ? { "set-cookie": who.renew } : {}) } });
  if (!who) return h(authPage({ mode: "signin", agency: HUB.rpName, sub: "Sign in to add photos to your brief." }));
  const x = /^w[0-9]{6}-[0-9a-f]{10}$/.test(id) ? await inbox(env)("sub.get", { id }) : null;
  if (!x || x.rep !== who.rep) return h(consentError("That brief isn't yours or doesn't exist."), 404);
  const closed = ["live", "denied"].includes(x.status);
  return h(shell(`Photos for ${x.business}`, `<h1>Photos for ${esc(x.business)}</h1>
<p class="sub">${closed ? "This brief is finished, so it can't take more photos." : `Add up to ${MAX_PHOTOS} photos of the space, the outside, the logo or the owner (only if they said yes). They're shrunk on your phone before they upload.`}</p>
${closed ? "" : `<label class="go pick"><input type="file" id="files" accept="image/*" multiple hidden><span class="lbl">Choose photos</span></label>`}
<p class="msg" id="msg" role="status" aria-live="polite" data-id="${esc(x.id)}" data-have="${x.photos || 0}" data-max="${MAX_PHOTOS}">${x.photos ? `${x.photos} photo${x.photos > 1 ? "s" : ""} added so far.` : ""}</p>
<a class="skip" href="/">Back to my demos →</a></main>${closed ? "" : `<script type="module" src="/_auth/photos.js"></script>`}</body></html>`));
}

/** GET /draft/<submission>/<file>: the rep's own build, before approval. The demo's own files come from the Inbox;
 *  shared kit files from /_kit/. Only the rep who sent the brief can open it. */
/** GET /sheet/<id>/: the design sheet, for its own rep only. */
export async function serveSheet(req, env, HUB, parts) {
  const id = parts[2] || "", h = { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "x-robots-tag": "noindex", "referrer-policy": "no-referrer",
    "content-security-policy": "default-src 'none'; img-src https: data:; media-src https:; style-src 'unsafe-inline'; script-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'" };
  if (!/^s[0-9a-f]{16}$/.test(id)) return new Response("Not found", { status: 404 });
  const who = await sessionOf(req, env, HUB);
  if (!who) return new Response(authPage({ mode: "signin", agency: HUB.rpName, sub: "Sign in to see your design sheet." }), { headers: h });
  const x = await inbox(env)("sheet.get", { id });
  if (!x || x.rep !== who.rep) return new Response("Not found", { status: 404, headers: { "cache-control": "no-store" } });
  return new Response(designSheet({ brief: x.brief, problems: x.problems, warnings: x.warnings, agency: HUB.rpName, at: x.at }), { headers: h });
}

export async function serveDraft(req, env, HUB, url, parts) {
  const id = parts[2] || "";
  if (!/^w[0-9]{6}-[0-9a-f]{10}$/.test(id)) return new Response("Not found", { status: 404 });
  // The reviewer's look before deciding (the agency app's decision page): a link the reviewer machine signed with the
  // ops key, valid until its expiry (at most 7 days). The first load trades it for a cookie scoped to this one draft.
  const grant = await reviewGrant(req, url, HUB, id);
  const who = grant.ok ? null : await sessionOf(req, env, HUB);
  if (!grant.ok && !who) return new Response(authPage({ mode: "signin", agency: HUB.rpName, sub: "Sign in to see your demo build." }), { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "x-robots-tag": "noindex" } });
  const db = inbox(env), x = await db("sub.get", { id });
  if (!x || !x.draft || (!grant.ok && x.rep !== who.rep)) return new Response("Not found", { status: 404, headers: { "cache-control": "no-store" } });
  if (grant.fromQuery) {
    const left = Math.max(1, Math.floor((grant.exp - Date.now()) / 1000));
    return new Response(null, { status: 302, headers: { location: `${url.origin}/draft/${id}/`, "cache-control": "no-store", "referrer-policy": "no-referrer",
      "set-cookie": `rv_${id.replace(/-/g, "_")}=${grant.token}; Path=/draft/${id}/; Max-Age=${left}; Secure; HttpOnly; SameSite=Lax` } });
  }
  if (parts.length === 3) return Response.redirect(`${url.origin}/draft/${id}/`, 301);
  let rest = parts.slice(3).map(decodeURIComponent).join("/");
  if (!rest || rest.endsWith("/")) rest += "index.html";
  if (rest.startsWith("api/")) return json({ error: "The live voice works once the demo is approved." }, 404);
  const f = await db("draft.get", { id, path: rest });
  const h = { "cache-control": "no-store", "x-robots-tag": "noindex, nofollow", "referrer-policy": "no-referrer" };
  if (f) return new Response(unb64(f.data), { headers: { ...h, "content-type": f.type } });
  const kit = await env.ASSETS.fetch(new Request(new URL(`/_kit/${rest}`, url)));
  return kit.status === 200 ? kit : new Response("Not found", { status: 404, headers: h });
}

/** A reviewer preview grant for draft <id>: "<exp ms>.<sig>" in ?rv= (first load) or the rv_<id> cookie. The signature is
 *  the ops key's Ed25519 over "GET\n/draft/<id>/\n<exp>\n<sha256 hex of the empty body>", the same string shape as /_ops. */
export async function reviewGrant(req, url, HUB, id) {
  const cookie = (req.headers.get("cookie") || "").split(/;\s*/).find((c) => c.startsWith(`rv_${id.replace(/-/g, "_")}=`));
  const q = url.searchParams.get("rv"), token = q || (cookie ? cookie.slice(cookie.indexOf("=") + 1) : "");
  const m = /^(\d{13})\.([A-Za-z0-9_-]{40,120})$/.exec(token || "");
  const key = HUB.ops?.key;
  if (!m || !key) return { ok: false };
  const exp = Number(m[1]);
  if (exp <= Date.now() || exp - Date.now() > 7 * 86400e3) return { ok: false };
  try {
    const k = await crypto.subtle.importKey("raw", unb64u(key), { name: "Ed25519" }, false, ["verify"]);
    const ok = await crypto.subtle.verify({ name: "Ed25519" }, k, unb64u(m[2]), enc.encode(`GET\n/draft/${id}/\n${m[1]}\n${await hexOf(new Uint8Array())}`));
    return ok ? { ok: true, exp, token, fromQuery: !!q } : { ok: false };
  } catch { return { ok: false }; }
}

/** /_inbox/*: the signed-in rep's own submissions. */
export async function handleInbox(req, env, HUB, url) {
  const who = await sessionOf(req, env, HUB);
  if (!who) return json({ error: "Sign in first." }, 401);
  const db = inbox(env);
  if (req.method === "GET" && url.pathname === "/_inbox/mine") return json({ submissions: (await db("sub.list", { rep: who.rep, limit: 20 })).map((x) => publicSub(x, HUB)),
    live: (await liveOf(env, HUB, who.rep, env.HOST || url.host)).map((d) => ({ id: d.id, seen: d.seen, next: d.followUp.line, due: d.followUp.state === "due" })) });
  const m = url.pathname.match(/^\/_inbox\/photo\/(w[0-9]{6}-[0-9a-f]{10})$/);
  if (req.method === "POST" && m) {
    if (req.headers.get("origin") !== `https://${env.HOST || url.host}`) return json({ error: "Wrong origin." }, 403);
    const type = (req.headers.get("content-type") || "").split(";")[0].trim();
    if (!["image/jpeg", "image/png", "image/webp"].includes(type)) return json({ error: "Photos only (JPEG, PNG or WebP)." }, 415);
    const x = await db("sub.get", { id: m[1] });
    if (!x || x.rep !== who.rep) return json({ error: "Not found." }, 404);
    if (["live", "denied"].includes(x.status)) return json({ error: "This brief is finished." }, 409);
    const bytes = new Uint8Array(await req.arrayBuffer());
    if (!bytes.length || bytes.length > MAX_PHOTO_BYTES) return json({ error: "That photo is too big." }, 413);
    const r = await db("photo.put", { id: x.id, type, data: b64(bytes) });
    return r.ok ? json({ ok: true, n: r.n }) : json({ error: r.error }, 409);
  }
  return json({ error: "Not found." }, 404);
}

// ---- the reviewer's machine (pitch-hub listen): every request signed with the hub's ops key ---------------------------
const hexOf = async (bytes) => [...new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))].map((b) => b.toString(16).padStart(2, "0")).join("");
export async function opsSigned(req, url, HUB, body = new Uint8Array()) {
  const key = HUB.ops?.key;
  const ts = req.headers.get("x-ops-ts") || url.searchParams.get("ts") || "", sig = req.headers.get("x-ops-sig") || url.searchParams.get("sig") || "";
  if (!key || !/^\d{13}$/.test(ts) || !sig || Math.abs(Date.now() - Number(ts)) > 300e3) return false;
  try {
    const k = await crypto.subtle.importKey("raw", unb64u(key), { name: "Ed25519" }, false, ["verify"]);
    return await crypto.subtle.verify({ name: "Ed25519" }, k, unb64u(sig), enc.encode(`${req.method}\n${url.pathname}\n${ts}\n${await hexOf(typeof body === "string" ? enc.encode(body) : body)}`));
  } catch { return false; }
}
export async function handleOps(req, env, HUB, url) {
  const raw = ["POST", "PUT"].includes(req.method) ? new Uint8Array(await req.arrayBuffer()) : new Uint8Array();
  if (!(await opsSigned(req, url, HUB, raw))) return json({ error: "unsigned" }, 401);
  const body = req.method === "POST" ? new TextDecoder().decode(raw) : "";
  const db = inbox(env);
  // The rep's private preview: reset, one PUT per file, then a status "draft" with draft: { v, files } turns it on.
  let d = url.pathname.match(/^\/_ops\/draft\/(w[0-9]{6}-[0-9a-f]{10})\/reset$/);
  if (req.method === "POST" && d) return json(await db("draft.reset", { id: d[1] }));
  d = url.pathname.match(/^\/_ops\/draft\/(w[0-9]{6}-[0-9a-f]{10})\/(.+)$/);
  if (req.method === "PUT" && d) {
    const path = decodeURIComponent(d[2]);
    if (!/^[A-Za-z0-9._\/-]{1,200}$/.test(path) || path.includes("..")) return json({ error: "bad path" }, 400);
    if (raw.length > MAX_PHOTO_BYTES * 2) return json({ error: "too big" }, 413);
    return json(await db("draft.put", { id: d[1], path, type: (req.headers.get("content-type") || "application/octet-stream").split(";")[0], data: b64(raw) }));
  }
  if (url.pathname === "/_ops/listen") {
    if (req.headers.get("upgrade") !== "websocket") return json({ error: "WebSocket only" }, 426);
    return env.INBOX.get(env.INBOX.idFromName("inbox")).fetch(req);
  }
  if (req.method === "GET" && url.pathname === "/_ops/rejected") return json({ rejected: await db("reg.rejected") });
  // The reviewer's side of the do-not-contact list (only here can a business come off it) and every demo's visits.
  if (url.pathname === "/_ops/dnc") {
    if (req.method === "GET") return json({ list: await db("dnc.list") });
    if (req.method === "POST") {
      const a = JSON.parse(body || "{}");
      try { return json(await db(a.op === "remove" ? "dnc.remove" : "dnc.add", { entry: dncEntry({ ...a, by: HUB.reviewer || "reviewer" }) })); } catch (e) { return json({ ok: false, error: e.message }, 409); }
    }
  }
  if (req.method === "GET" && url.pathname === "/_ops/activity") {
    const out = []; for (const rep of Object.keys(HUB.reps || {})) for (const d of await liveOf(env, HUB, rep, env.HOST || url.host)) out.push({ rep, ...d });
    return json({ demos: out });
  }
  if (req.method === "GET" && url.pathname === "/_ops/pending") return json({ pending: (await db("sub.pending")).map(({ brief, ...x }) => x) });
  let m = url.pathname.match(/^\/_ops\/sub\/(w[0-9]{6}-[0-9a-f]{10})$/);
  if (req.method === "GET" && m) { const x = await db("sub.get", { id: m[1] }); return x ? json(x) : json({ error: "Not found." }, 404); }
  m = url.pathname.match(/^\/_ops\/photo\/(w[0-9]{6}-[0-9a-f]{10})\/(\d{1,2})$/);
  if (req.method === "GET" && m) {
    const p = await db("photo.get", { id: m[1], n: Number(m[2]) });
    return p ? new Response(unb64(p.data), { headers: { "content-type": p.type, "cache-control": "no-store" } }) : json({ error: "Not found." }, 404);
  }
  // The reviewer builds a demo for a rep from their own machine (pitch-hub submit): the same submission a rep's AI app
  // makes, so it goes through the same build and lands on that rep's page. send: put it in for approval once built.
  if (req.method === "POST" && url.pathname === "/_ops/submit") {
    const a = JSON.parse(body || "{}");
    if (!HUB.reps?.[a.rep]) return json({ ok: false, error: "no such rep" }, 409);
    const p = parseBrief(String(a.brief_json || "")), no = dncMatch(await db("dnc.list"), { business: p.brief?.business?.name, phone: p.brief?.business?.phone });
    if (no) return json({ ok: false, problems: [dncWhy(no)] }, 409);
    if (p.problems.length) return json({ ok: false, problems: p.problems }, 409);
    const R = HUB.reps[a.rep];
    if (R.name) p.brief.rep = { ...(p.brief.rep || {}), name: R.name };
    const sub = { id: newId(), rep: a.rep, at: Date.now(), status: "received", business: p.brief.business.name, brief: p.brief, note: String(a.note || "").slice(0, 1000),
      warnings: p.warnings, dropped: p.dropped.length, photos: 0, hash: await sha256(JSON.stringify(p.brief)), byReviewer: true, autoSend: !!a.send, history: [{ status: "received", at: Date.now() }] };
    const r = await db("sub.create", { sub });
    return json({ ok: true, id: r.sub.id, business: r.sub.business, duplicate: !!r.duplicate });
  }
  m = url.pathname.match(/^\/_ops\/status\/(w[0-9]{6}-[0-9a-f]{10})$/);
  if (req.method === "POST" && m) {
    const a = JSON.parse(body || "{}");
    const STATUSES = ["planning", "draft", "needs-fix", "review", "changes", "denied", "live", "failed"];
    if (!STATUSES.includes(a.status)) return json({ error: "bad status" }, 400);
    const set = { status: a.status };
    if (Array.isArray(a.problems)) set.problems = a.problems.slice(0, 20).map((p) => String(p).slice(0, 300));
    if (typeof a.note === "string") set.note = a.note.slice(0, 600);
    if (typeof a.url === "string" && a.url.startsWith(`https://${env.HOST || url.host}/`)) set.url = a.url;
    if (typeof a.demo === "string") set.demo = a.demo.slice(0, 60);
    if (a.draft && typeof a.draft === "object") set.draft = { v: Number(a.draft.v) || 1, files: Number(a.draft.files) || 0, at: Date.now() };
    if (Number.isInteger(a.editsDone)) set.editsDone = a.editsDone;
    if (a.seen) set.seenAt = Date.now();
    if ("updateNote" in a) set.updateNote = a.updateNote ? String(a.updateNote).slice(0, 600) : "";
    if ("editProblem" in a) set.editProblem = a.editProblem ? String(a.editProblem).slice(0, 400) : "";
    if (a.repPlan && typeof a.repPlan === "object") set.repPlan = { summary: String(a.repPlan.summary || "").slice(0, 600), checks: (a.repPlan.checks || []).slice(0, 5).map((c) => String(c).slice(0, 300)) };
    const r = await db("sub.update", { id: m[1], set, ...(Array.isArray(a.from) ? { from: a.from } : {}) });
    return json(r, r.ok ? 200 : r.error === "no such submission" ? 404 : 409);
  }
  return json({ error: "Not found." }, 404);
}
