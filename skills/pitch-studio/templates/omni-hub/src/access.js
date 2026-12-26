// Rep sign-in for the demo hub: passkeys (Face ID, Touch ID, fingerprint, Windows Hello, a device PIN) or a password.
// WebAuthn checks come from SimpleWebAuthn (vendor/webauthn-server.js, MIT); this file only stores and routes.
//
//   GET  /join/<invite>             set-up page: a passkey or a password, once (invite links are single-use, 7 days)
//   POST /_auth/register/{options,verify}   add a passkey (with a live invite, or signed in: "add this device")
//   POST /_auth/login/{options,verify}      passkey sign-in (usernameless: the passkey says who it is)
//   POST /_auth/password/set        set or change the password (with a live invite, or signed in)
//   POST /_auth/password/login      email + password (PBKDF2-SHA256, 100k rounds; 10 misses lock the account 15 min)
//   POST /_auth/logout
//
// Invites live in the manifest only as SHA-256 hashes (pitch-hub invite <rep> prints the link and publishes).
// The Access Durable Object holds passkeys, one-time challenges, used invites and sessions (stored hashed).
// Revoking a rep (pitch-hub revoke <rep>) bumps their epoch: every passkey and session from before stops working.
import { generateAuthenticationOptions, generateRegistrationOptions, verifyAuthenticationResponse, verifyRegistrationResponse } from "./vendor/webauthn-server.js";

export const COOKIE = "__Host-hub_s";
const SESSION_DAYS = 90, RENEW_BELOW_DAYS = 30, CHALLENGE_MS = 5 * 60e3;
const PBKDF2_ROUNDS = 100000, MIN_PASSWORD = 8, MAX_MISSES = 10, LOCK_MS = 15 * 60e3; // 100k = the Workers PBKDF2 ceiling
const enc = new TextEncoder();
const b64u = (bytes) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const unb64u = (s) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4)), (c) => c.charCodeAt(0));
const rand = (n = 32) => b64u(crypto.getRandomValues(new Uint8Array(n)));
export const sha256 = async (s) => [...new Uint8Array(await crypto.subtle.digest("SHA-256", enc.encode(s)))].map((b) => b.toString(16).padStart(2, "0")).join("");
const json = (o, status = 200, headers = {}) => new Response(JSON.stringify(o), { status, headers: { "content-type": "application/json", "cache-control": "no-store", "x-robots-tag": "noindex", ...headers } });

/** Durable Object: one instance ("access") per hub. Tiny JSON op API over fetch; every op is atomic inside the object. */
export class Access {
  constructor(state) { this.s = state.storage; }
  async fetch(req) {
    const { op, ...a } = await req.json();
    const now = Date.now(), s = this.s;
    switch (op) {
      case "challenge.put": await s.put(`ch:${a.flow}`, { ...a.data, exp: now + CHALLENGE_MS }); return json({ ok: true });
      case "challenge.take": { const c = await s.get(`ch:${a.flow}`); await s.delete(`ch:${a.flow}`); return json(c && c.exp > now ? c : null); }
      case "invite.used": return json({ used: !!(await s.get(`inv:${a.hash}`)) });
      case "invite.use": { if (await s.get(`inv:${a.hash}`)) return json({ ok: false }); await s.put(`inv:${a.hash}`, now); return json({ ok: true }); }
      case "cred.put": await s.put(`cred:${a.cred.id}`, a.cred); return json({ ok: true });
      case "cred.get": return json((await s.get(`cred:${a.id}`)) || null);
      case "cred.counter": { const c = await s.get(`cred:${a.id}`); if (c) { c.counter = a.counter; c.usedAt = now; await s.put(`cred:${a.id}`, c); } return json({ ok: !!c }); }
      case "session.put": await s.put(`ses:${a.hash}`, a.data); return json({ ok: true });
      case "session.get": { const v = await s.get(`ses:${a.hash}`); if (v && v.exp <= now) { await s.delete(`ses:${a.hash}`); return json(null); } return json(v || null); }
      case "session.delete": await s.delete(`ses:${a.hash}`); return json({ ok: true });
      case "pw.put": await s.put(`pw:${a.rep}`, a.pw); await s.delete(`miss:${a.rep}`); return json({ ok: true });
      case "pw.get": { const m = (await s.get(`miss:${a.rep}`)) || { n: 0, until: 0 }; return json({ pw: (await s.get(`pw:${a.rep}`)) || null, locked: m.until > now }); }
      case "pw.miss": { const m = (await s.get(`miss:${a.rep}`)) || { n: 0, until: 0 }; m.n += 1; if (m.n >= MAX_MISSES) { m.until = now + LOCK_MS; m.n = 0; } await s.put(`miss:${a.rep}`, m); return json({ locked: m.until > now }); }
      case "pw.ok": await s.delete(`miss:${a.rep}`); return json({ ok: true });
      default: return json({ error: "unknown op" }, 400);
    }
  }
}

async function pbkdf2(password, salt, rounds = PBKDF2_ROUNDS) {
  const key = await crypto.subtle.importKey("raw", enc.encode(password.normalize("NFKC")), "PBKDF2", false, ["deriveBits"]);
  return b64u(new Uint8Array(await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: unb64u(salt), iterations: rounds }, key, 256)));
}
const sameString = (a, b) => { if (a.length !== b.length) return false; let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i); return d === 0; };
const passwordProblem = (pw) => typeof pw !== "string" || pw.length < MIN_PASSWORD ? `Use at least ${MIN_PASSWORD} characters.` : pw.length > 200 ? "That password is too long." : null;

const store = (env) => { const stub = env.ACCESS.get(env.ACCESS.idFromName("access")); return async (op, a = {}) => (await stub.fetch("https://access/", { method: "POST", body: JSON.stringify({ op, ...a }) })).json(); };
const cookieOf = (req) => (req.headers.get("cookie") || "").split(/;\s*/).find((c) => c.startsWith(COOKIE + "="))?.slice(COOKIE.length + 1) || "";
const setCookie = (value, maxAge) => `${COOKIE}=${value}; Path=/; Max-Age=${maxAge}; HttpOnly; Secure; SameSite=Lax`;

/** The signed-in rep for this request, or null. Renews the session cookie when it has under 30 days left. */
export async function sessionOf(req, env, HUB) {
  const raw = cookieOf(req);
  if (!raw || !env.ACCESS) return null;
  const db = store(env), hash = await sha256(raw);
  const s = await db("session.get", { hash });
  const rep = s && HUB.reps?.[s.rep];
  if (!rep || s.epoch !== (rep.epoch || 0)) return null;
  let renew = null;
  if (s.exp - Date.now() < RENEW_BELOW_DAYS * 864e5) {
    const exp = Date.now() + SESSION_DAYS * 864e5;
    await db("session.put", { hash, data: { ...s, exp } });
    renew = setCookie(raw, SESSION_DAYS * 86400);
  }
  return { rep: s.rep, name: rep.name, renew };
}

async function newSession(env, rep, epoch) {
  const raw = rand(32);
  await store(env)("session.put", { hash: await sha256(raw), data: { rep, epoch, exp: Date.now() + SESSION_DAYS * 864e5, at: Date.now() } });
  return setCookie(raw, SESSION_DAYS * 86400);
}

/** A live invite for this token: { rep, hash } or null (unknown, expired, revoked or already used). */
export async function inviteFor(token, env, HUB) {
  if (!/^[A-Za-z0-9_-]{20,64}$/.test(token || "")) return null;
  const hash = await sha256(token);
  for (const [key, rep] of Object.entries(HUB.reps || {})) {
    const inv = (rep.invites || []).find((i) => i.hash === hash);
    if (!inv) continue;
    if (Date.parse(inv.exp) <= Date.now()) return null;
    if ((await store(env)("invite.used", { hash })).used) return null;
    return { rep: key, hash };
  }
  return null;
}

/** Answers /_auth/* (POST, same origin only). Returns null for any other path. */
export async function handleAuth(req, env, HUB, url) {
  if (!/^\/_auth\/(register\/(options|verify)|login\/(options|verify)|password\/(set|login)|logout)$/.test(url.pathname)) return null;
  if (req.method !== "POST") return null;
  const origin = `https://${env.HOST || url.host}`, rpID = env.HOST || url.hostname;
  if (req.headers.get("origin") !== origin) return json({ error: "Wrong origin." }, 403);
  if (env.LIMITER) { const { success } = await env.LIMITER.limit({ key: "auth:" + (req.headers.get("cf-connecting-ip") || "x") }); if (!success) return json({ error: "Too many tries. Wait a minute." }, 429); }
  const db = store(env), body = await req.json().catch(() => ({})), rpName = HUB.rpName || "Demos";
  const fail = (msg, status = 400) => json({ error: msg }, status);
  try {
    switch (url.pathname) {
      case "/_auth/register/options": {
        // With an invite (first set-up) or from a signed-in session ("add this device").
        const inv = body.invite ? await inviteFor(body.invite, env, HUB) : null;
        const who = inv ? null : await sessionOf(req, env, HUB);
        if (!inv && !who) return fail(body.invite ? "This set-up link has expired or was already used. Ask for a new one." : "Sign in first.", body.invite ? 410 : 401);
        const repKey = inv ? inv.rep : who.rep, rep = HUB.reps[repKey];
        const options = await generateRegistrationOptions({
          rpName, rpID, userName: rep.emails?.[0] || rep.name, userDisplayName: rep.name, userID: enc.encode(`${repKey}:${rep.epoch || 0}`),
          attestationType: "none", authenticatorSelection: { residentKey: "required", userVerification: "required" },
        });
        const flow = rand(18);
        await db("challenge.put", { flow, data: { kind: "reg", challenge: options.challenge, rep: repKey, hash: inv ? inv.hash : null } });
        return json({ flow, options });
      }
      case "/_auth/register/verify": {
        const c = await db("challenge.take", { flow: String(body.flow || "") });
        if (!c || c.kind !== "reg") return fail("That took too long. Tap the button again.");
        const rep = HUB.reps[c.rep];
        if (!rep) return fail("Unknown account.", 401);
        if (c.hash ? !rep.invites?.some((i) => i.hash === c.hash && Date.parse(i.exp) > Date.now()) : (await sessionOf(req, env, HUB))?.rep !== c.rep) return fail("This set-up link has expired.", 410);
        const v = await verifyRegistrationResponse({ response: body.response, expectedChallenge: c.challenge, expectedOrigin: origin, expectedRPID: rpID, requireUserVerification: true });
        if (!v.verified || !v.registrationInfo) return fail("Your device didn't confirm it. Try again.");
        if (c.hash && !(await db("invite.use", { hash: c.hash })).ok) return fail("This set-up link was already used.", 410);
        const k = v.registrationInfo.credential;
        await db("cred.put", { cred: { id: k.id, publicKey: b64u(k.publicKey), counter: k.counter, transports: k.transports || [], rep: c.rep, epoch: rep.epoch || 0, device: v.registrationInfo.credentialDeviceType, at: Date.now() } });
        return json({ ok: true, name: rep.name }, 200, c.hash ? { "set-cookie": await newSession(env, c.rep, rep.epoch || 0) } : {});
      }
      case "/_auth/login/options": {
        const options = await generateAuthenticationOptions({ rpID, userVerification: "required" });
        const flow = rand(18);
        await db("challenge.put", { flow, data: { kind: "auth", challenge: options.challenge } });
        return json({ flow, options });
      }
      case "/_auth/login/verify": {
        const c = await db("challenge.take", { flow: String(body.flow || "") });
        if (!c || c.kind !== "auth") return fail("That took too long. Tap the button again.");
        const id = String(body.response?.id || "");
        const cred = id && (await db("cred.get", { id }));
        const rep = cred && HUB.reps?.[cred.rep];
        if (!rep || cred.epoch !== (rep.epoch || 0)) return fail("This passkey isn't set up here (or was turned off). Use your set-up link first.", 401);
        const v = await verifyAuthenticationResponse({
          response: body.response, expectedChallenge: c.challenge, expectedOrigin: origin, expectedRPID: rpID, requireUserVerification: true,
          credential: { id: cred.id, publicKey: unb64u(cred.publicKey), counter: cred.counter, transports: cred.transports },
        });
        if (!v.verified) return fail("Your device didn't confirm it. Try again.", 401);
        await db("cred.counter", { id: cred.id, counter: v.authenticationInfo.newCounter });
        return json({ ok: true, name: rep.name }, 200, { "set-cookie": await newSession(env, cred.rep, rep.epoch || 0) });
      }
      case "/_auth/password/set": {
        const problem = passwordProblem(body.password);
        if (problem) return fail(problem);
        const inv = body.invite ? await inviteFor(body.invite, env, HUB) : null;
        const who = inv ? null : await sessionOf(req, env, HUB);
        if (!inv && !who) return fail(body.invite ? "This set-up link has expired or was already used. Ask for a new one." : "Sign in first.", body.invite ? 410 : 401);
        const repKey = inv ? inv.rep : who.rep, rep = HUB.reps[repKey];
        if (inv && !(await db("invite.use", { hash: inv.hash })).ok) return fail("This set-up link was already used.", 410);
        const salt = rand(16);
        await db("pw.put", { rep: repKey, pw: { salt, hash: await pbkdf2(body.password, salt), rounds: PBKDF2_ROUNDS, epoch: rep.epoch || 0, at: Date.now() } });
        return json({ ok: true, name: rep.name }, 200, inv ? { "set-cookie": await newSession(env, repKey, rep.epoch || 0) } : {});
      }
      case "/_auth/password/login": {
        const email = String(body.email || "").trim().toLowerCase(), password = String(body.password || "");
        const wrong = () => fail("That email and password don't match.", 401);
        const repKey = Object.keys(HUB.reps || {}).find((k) => (HUB.reps[k].emails || []).includes(email));
        if (!repKey || !password) { await pbkdf2(password || "x", "AAAAAAAAAAAAAAAAAAAAAA"); return wrong(); } // same work either way
        const rep = HUB.reps[repKey], { pw, locked } = await db("pw.get", { rep: repKey });
        if (locked) return fail("Too many wrong tries. Wait 15 minutes, or use Face ID / fingerprint.", 429);
        if (!pw || pw.epoch !== (rep.epoch || 0)) { await pbkdf2(password, "AAAAAAAAAAAAAAAAAAAAAA"); return wrong(); }
        if (!sameString(await pbkdf2(password, pw.salt, pw.rounds), pw.hash)) { const m = await db("pw.miss", { rep: repKey }); return m.locked ? fail("Too many wrong tries. Wait 15 minutes, or use Face ID / fingerprint.", 429) : wrong(); }
        await db("pw.ok", { rep: repKey });
        return json({ ok: true, name: rep.name }, 200, { "set-cookie": await newSession(env, repKey, rep.epoch || 0) });
      }
      case "/_auth/logout": {
        const raw = cookieOf(req);
        if (raw) await db("session.delete", { hash: await sha256(raw) });
        return json({ ok: true }, 200, { "set-cookie": setCookie("", 0) });
      }
    }
  } catch (e) {
    return fail("Sign-in didn't go through. Try again.", 400);
  }
  return null;
}

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

/** Sign-in page (mode "signin") or one-time set-up page (mode "join"). Both offer a passkey AND a password, always;
 *  after set-up the page offers whichever one is still off. Behaviour lives in /_auth/auth.js. */
export function authPage({ mode, name = "", email = "", agency = "", invite = "", error = "", sub = "" }) {
  const join = mode === "join";
  const title = join ? `Set up sign-in${name ? ` for ${name}` : ""}` : "Your demos";
  const seal = `<div class="seal" aria-hidden="true"><svg viewBox="0 0 48 48" width="34" height="34" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M14 20a10 10 0 0 1 20 0v3"/><path d="M19 21a5 5 0 0 1 10 0c0 7-2 12-5 16"/><path d="M24 24c0 6-1.5 10-4 13"/><path d="M14 27c0 4-1 7-3 10"/><path d="M34 27c0 5-1 9-3 12"/></svg></div>`;
  const pwForm = join
    ? `<form class="pw" id="pw" autocomplete="on"><input type="email" name="username" autocomplete="username" value="${esc(email)}" hidden readonly>
<label>Password <input type="password" name="password" autocomplete="new-password" minlength="8" required placeholder="At least 8 characters"></label>
<button class="alt" type="submit">Set password</button></form>`
    : `<form class="pw" id="pw" autocomplete="on"><label>Email <input type="email" name="email" autocomplete="username" inputmode="email" required></label>
<label>Password <input type="password" name="password" autocomplete="current-password" required></label>
<button class="alt" type="submit">Sign in with password</button></form>`;
  const body = error ? `<p class="err" role="alert">${esc(error)}</p>${join ? `<p class="sub"><a href="/">Go to sign-in</a></p>` : ""}` : `
<section class="step" id="step1">
<button class="go" type="button" id="go"><span class="lbl">${join ? "Set up Face ID or fingerprint" : "Sign in with Face ID or fingerprint"}</span></button>
<div class="or"><span>or</span></div>
${pwForm}
<p class="msg" id="msg" role="status" aria-live="polite"></p>
</section>
${join ? `<section class="step" id="step2" hidden>
<p class="done" id="done"></p>
<button class="go" type="button" id="go2" hidden><span class="lbl">Add Face ID or fingerprint too</span></button>
<form class="pw" id="pw2" hidden><input type="email" name="username" autocomplete="username" value="${esc(email)}" hidden readonly>
<label>Add a password too <input type="password" name="password" autocomplete="new-password" minlength="8" required placeholder="At least 8 characters"></label>
<button class="alt" type="submit">Set password</button></form>
<p class="msg" id="msg2" role="status" aria-live="polite"></p>
<a class="skip" href="/">Open my demos →</a>
</section>
<p class="tip">You can use both: Face ID or fingerprint where your device has it, your password anywhere. Add more devices later from your demos page.</p>` : ""}`;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta name="robots" content="noindex,nofollow"><meta name="color-scheme" content="light dark"><meta name="referrer" content="no-referrer">
<meta name="theme-color" content="#f6f2ea" media="(prefers-color-scheme: light)"><meta name="theme-color" content="#13110e" media="(prefers-color-scheme: dark)">
<title>${esc(title)}</title><link rel="stylesheet" href="/_auth/auth.css"></head>
<body><main class="card" data-mode="${join ? "join" : "signin"}" data-invite="${esc(invite)}">
${seal}${agency ? `<p class="eyebrow">${esc(agency)}</p>` : ""}
<h1>${join ? `Hi${name ? ` ${esc(name)}` : ""}, let's set up your sign-in` : "Your demos"}</h1>
<p class="sub">${esc(sub) || (join ? "So only you can open your demos page. Pick either one now; you can add the other right after." : "Sign in to see your live demos.")}</p>
${body}
</main>${error ? "" : `<script type="module" src="/_auth/auth.js"></script>`}</body></html>`;
}
