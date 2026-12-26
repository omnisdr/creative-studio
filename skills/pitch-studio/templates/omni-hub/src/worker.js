// Demo hub Worker: many omni demos on one host, one path each (https://<host>/<demo>/), plus a private page per rep.
// Written into creative/hub/site/ by scripts/pitch-hub.mjs; ./hub.js (the manifest), ./site.js and ./access.js beside it.
//   /                      signed-in rep: their demos page; anyone else: a passkey sign-in (never a list of demos)
//   /join/<invite>         one-time passkey set-up for a rep (access.js)
//   /_auth/*               passkey sign-in API (access.js);  /reel/<demo>.mp4  a demo's reel, for its own rep only
//   /<demo>                301 to /<demo>/
//   /<demo>/api/*          that demo's voice endpoints (site.js), metered per demo and against the hub's monthly pool
//   /<demo>/api/seen       "someone opened it" (public/seen.js): counts only, no cookie, no names
//   /<demo>/<file>         that demo's own file, else the shared kit file in /_kit/ (kit files are stored once)
//   /<demo>/ after expiry  a polite "this preview has ended" page (410)
//   /r/...                 old rep-page links: sent to / (sign in)
//   /mcp, /authorize, /token, /register, /.well-known/oauth-*, /add/<sub>, /_inbox/*, /_ops/*
//                          briefs straight from the rep's Gemini app, and the reviewer machine's feed (inbox.js)
import HUB from "./hub.js";
import { createSite, Meter } from "./site.js";
import { Access, authPage, handleAuth, inviteFor, sessionOf } from "./access.js";
import { Inbox, addPhotosPage, authorize, handleInbox, handleOps, makeProvider, noteRefusedApp, noteVisit, oauthKv, serveDraft, serveSheet } from "./inbox.js";

export { Meter, Access, Inbox };
const sites = new Map();
const siteFor = (id) => { if (!sites.has(id)) sites.set(id, createSite(HUB.demos[id].biz)); return sites.get(id); };
const KIT = new Set(HUB.kitFiles || []);
const html = (body, status) => new Response(body, { status, headers: { "content-type": "text/html; charset=utf-8", "x-robots-tag": "noindex, nofollow", "cache-control": "no-store" } });

export function ended(d) {
  const esc = (s) => String(s || "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
  return `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex">
<title>This preview has ended</title><body style="margin:0;min-height:100vh;display:grid;place-items:center;font:16px/1.5 system-ui,sans-serif;background:#f6f3ee;color:#1d1b19">
<main style="max-width:28rem;padding:2rem;text-align:center"><h1 style="font-size:1.5rem;margin:0 0 .5rem">This preview has ended</h1>
<p style="margin:0;color:#6b645c">The demo for ${esc(d.name)} was a time-limited preview${d.agency ? ` from ${esc(d.agency)}` : ""}. Ask the person who sent it for a fresh link.</p></main></body></html>`;
}

async function site(req, env, ctx) {
  const url = new URL(req.url);
  const parts = url.pathname.split("/");          // "", first, ...rest
  const first = decodeURIComponent(parts[1] || "");
  if (first === "_kit" || first === "robots.txt" || first === "favicon.ico") return env.ASSETS.fetch(req);
  if (first === "authorize") {
    if (env.LIMITER) { const { success } = await env.LIMITER.limit({ key: "auth:" + (req.headers.get("cf-connecting-ip") || "x") }); if (!success) return new Response("Too many tries. Wait a minute.", { status: 429 }); }
    return authorize(req, env, HUB, okRedirect);
  }
  if (first === "add" && req.method === "GET") return addPhotosPage(req, env, HUB, parts[2] || "");
  if (first === "draft" && req.method === "GET") return serveDraft(req, env, HUB, url, parts);
  if (first === "sheet" && req.method === "GET") return serveSheet(req, env, HUB, parts);
  if (first === "_inbox") return handleInbox(req, env, HUB, url);
  if (first === "_ops") return handleOps(req, env, HUB, url);
  if (first === "_auth") {
    if (req.method === "POST") return (await handleAuth(req, env, HUB, url)) || new Response("Not found", { status: 404 });
    return /^\/_auth\/[a-z-]+\.(js|css)$/.test(url.pathname) ? env.ASSETS.fetch(req) : new Response("Not found", { status: 404 });
  }
  if (!first) {
    const who = await sessionOf(req, env, HUB);
    if (!who) return html(authPage({ mode: "signin", agency: HUB.rpName }), 200);
    const page = await env.ASSETS.fetch(new Request(new URL(`/_rep/${who.rep}/`, url)));
    const h = new Headers(page.headers);
    h.set("cache-control", "no-store"); h.set("x-robots-tag", "noindex, nofollow"); h.set("referrer-policy", "no-referrer");
    if (who.renew) h.append("set-cookie", who.renew);
    return new Response(page.body, { status: page.status, headers: h });
  }
  if (first === "join") {
    const inv = await inviteFor(parts[2] || "", env, HUB);
    const rep = inv ? HUB.reps[inv.rep] : null;
    return html(authPage({ mode: "join", name: rep?.name || "", email: rep?.emails?.[0] || "", agency: HUB.rpName, invite: inv ? parts[2] : "", error: inv ? "" : "This set-up link has expired or was already used. Ask for a new one, or sign in on the main page if you're already set up." }), inv ? 200 : 410);
  }
  if (first === "reel") {
    const id = (parts[2] || "").replace(/\.mp4$/, ""), who = await sessionOf(req, env, HUB), d = HUB.demos[id];
    if (!who || !d || d.rep !== who.rep) return new Response("Not found", { status: 404 });
    const r = await env.ASSETS.fetch(new Request(new URL(`/_rep/${who.rep}/${id}.mp4`, url), req));
    const h = new Headers(r.headers); h.set("cache-control", "private, no-store");
    return new Response(r.body, { status: r.status, headers: h });
  }
  if (first === "r") return Response.redirect(`${url.origin}/`, 302);
  const d = HUB.demos[first];
  if (!d) return html("<!doctype html><meta name=robots content=noindex><title>Not found</title><p>Not found.</p>", 404);
  if (parts.length === 2) return Response.redirect(`${url.origin}/${first}/${url.search}`, 301);
  if (d.expiresAt && Date.now() > Date.parse(d.expiresAt)) return html(ended(d), 410);
  const rest = parts.slice(2).join("/");
  if (rest === "api/seen") return noteVisit(req, env, HUB, first);
  if (rest.startsWith("api/")) {
    const pool = Number(env.POOL_USD) > 0 ? { key: `pool-${new Date().toISOString().slice(0, 7)}`, budgetUsd: Number(env.POOL_USD) } : null;
    const res = await siteFor(first).handle(req, env, ctx, { path: "/" + rest, budgetUsd: d.budgetUsd ?? 3, meterKey: `demo-${first}`, pool });
    return res || new Response("Not found", { status: 404 });
  }
  const own = await env.ASSETS.fetch(new Request(new URL(`/${first}/${rest}`, url), req));
  if (own.status !== 404 || !KIT.has(rest)) return own;
  return env.ASSETS.fetch(new Request(new URL(`/_kit/${rest}`, url), req));
}

// OAuth 2.1 (Gemini's "custom app" sign-in) wraps everything: /mcp needs its bearer token, /token, /register and the
// .well-known documents are the library's, and every other path falls through to site() above.
const { provider, okRedirect } = makeProvider(HUB, site);
export default {
  fetch(req, env, ctx) {
    if (!env.INBOX) return site(req, env, ctx);     // a hub built before Gemini intake: no OAuth storage to use
    if (req.method === "POST" && new URL(req.url).pathname === "/register") ctx.waitUntil?.(noteRefusedApp(req.clone(), env, okRedirect));
    return provider.fetch(req, { ...env, OAUTH_KV: oauthKv(env) }, ctx);
  },
};
