// Calls to paid APIs. The important part is what an error says about money:
//   e.billed === false   the provider answered with an error status, so nothing was charged
//   e.billed undefined   no answer (timeout, dropped line): it may have been charged
import dns from "node:dns";
import http from "node:http";
import net from "node:net";
import tls from "node:tls";

const RETRY_STATUS = new Set([408, 429, 500, 502, 503, 504]);
const nap = (ms) => new Promise((r) => setTimeout(r, ms));

export class HttpError extends Error {
  constructor(status, answer, who) {
    const body = Array.isArray(answer) && answer.length === 1 ? answer[0] : answer;   // Google's Interactions service puts its errors in a list
    const badKey = [].concat(body?.error?.details || []).some((d) => d?.reason === "API_KEY_INVALID") || /^API key not valid/i.test(body?.error?.message || "");   // new-style keys (AQ.…) only say it in words
    const msg = body?.error?.message || body?.detail?.message || (typeof body?.detail === "string" ? body.detail : "") || body?.message || (typeof body === "string" ? body.slice(0, 300) : JSON.stringify(body)?.slice(0, 300)) || "";
    super(`${who || "The service"} ${badKey ? "didn't accept the key. Copy it again from https://aistudio.google.com/apikey into the plugin's settings or your keys.env, whole and without spaces. Nothing was billed." : `answered ${status}: ${msg}`}${!badKey && (status === 401 || status === 403) ? " (check the key and that its account has billing on)" : ""}`);
    this.name = "HttpError"; this.status = status; this.body = body; this.billed = false;
  }
}

function retryAfter(res) {
  const h = res.headers.get("retry-after"); if (!h) return 0;
  const s = Number(h); if (s >= 0) return Math.min(s, 60) * 1000;
  return Math.max(0, Math.min(Date.parse(h) - Date.now(), 60_000)) || 0;
}

// Some networks (cloud sessions, offices) only let requests out through a proxy named in HTTPS_PROXY. Node ignores that unless
// NODE_USE_ENV_PROXY=1 was set before it started, so the tunnel is opened here. Certificates are checked as usual.
export function proxyFor(host, env = process.env) {
  const p = env.HTTPS_PROXY || env.https_proxy; if (!p || env.NODE_USE_ENV_PROXY === "1" || !/^http:\/\//.test(p)) return null;
  const skip = String(env.NO_PROXY || env.no_proxy || "").split(/[\s,]+/).filter(Boolean).map((e) => e.replace(/:\d+$/, "").replace(/^\*?\./, "").toLowerCase());
  if (/^(localhost|127\.|\[?::1)/.test(host) || skip.some((e) => e === "*" || host === e || host.endsWith(`.${e}`))) return null; return new URL(p);
}
const tunnel = (proxy) => (o, done) => {
  const port = o.port || 443, to = `${o.hostname}:${port}`, auth = proxy.username ? { "Proxy-Authorization": `Basic ${Buffer.from(`${decodeURIComponent(proxy.username)}:${decodeURIComponent(proxy.password)}`).toString("base64")}` } : {};
  const fail = (code, m) => done(Object.assign(new Error(m), { code }), null), req = http.request({ host: proxy.hostname, port: proxy.port || 80, method: "CONNECT", path: to, headers: { Host: to, ...auth }, timeout: 20_000 });
  req.once("connect", (res, socket) => {
    if (res.statusCode !== 200) { socket.destroy(); return fail("PROXY_REFUSED", `the network's proxy refused ${o.hostname} (${res.statusCode})`); }
    const s = tls.connect({ socket, servername: o.servername || o.hostname, ALPNProtocols: ["http/1.1"] }); s.once("secureConnect", () => { s.removeAllListeners("error"); done(null, s); }); s.once("error", (e) => done(e, null));
  });
  req.once("timeout", () => req.destroy(Object.assign(new Error("the network's proxy didn't answer"), { code: "PROXY_REFUSED" }))); req.once("error", (e) => done(Object.assign(e, { code: "PROXY_REFUSED" }), null)); req.end();
};
// Node also gives up on an answer after five minutes of silence. A long, sharp video can take more than that, so slow calls
// use a copy of Node's own connection pool with that limit off (their own timeoutMs still applies).
const pools = {};
/** The way out for one address: undefined = straight there. For plain fetch: fetch(url, { dispatcher: await wayOut(url) }). */
export async function wayOut(url, slow = false) {
  const u = new URL(url), proxy = u.protocol === "https:" ? proxyFor(u.hostname) : null; if (!slow && !proxy) return undefined;
  const id = `${slow}|${proxy?.href || ""}`; if (pools[id]) return pools[id];
  try {
    // Node 26 keeps its pool under ".2" and leaves a wrapper under ".1" that ignores these options, so ".2" is asked first.
    const real = () => globalThis[Symbol.for("undici.globalDispatcher.2")] || globalThis[Symbol.for("undici.globalDispatcher.1")];
    if (!real()) await fetch("data:,x");
    const Pool = real()?.constructor; return Pool ? (pools[id] = new Pool({ ...(slow ? { headersTimeout: 0, bodyTimeout: 0 } : {}), ...(proxy ? { connect: tunnel(proxy) } : {}) })) : undefined;
  } catch { return undefined; }
}

// Redirects, one step at a time, so a key never travels to a different company. (fetch() on its own only drops Authorization.)
// Google hands finished files over between its own addresses, so those count as one place.
const GOOGLE = /(?:^|\.)(?:googleapis|google|googleusercontent)\.com$/;
const samePlace = (a, b) => a.origin === b.origin || (a.protocol === "https:" && b.protocol === "https:" && GOOGLE.test(a.hostname) && GOOGLE.test(b.hostname));
async function follow(url, init, slow) {
  let at = new URL(url), headers = init.headers || {}, dispatcher = init.dispatcher;
  for (let hops = 0; ; hops++) {
    const res = await fetch(at, { ...init, headers, ...(dispatcher ? { dispatcher } : {}), redirect: "manual" }), to = res.headers.get("location");
    if (![301, 302, 303, 307, 308].includes(res.status) || !to) return res;
    await res.body?.cancel().catch(() => {});
    const next = new URL(to, at), same = samePlace(at, next), moved = (m) => Object.assign(new Error(m), { code: "MOVED" });
    if (hops >= 5) throw moved("kept sending us from one address to another.");
    if (!/^https?:$/.test(next.protocol) || (at.protocol === "https:" && next.protocol !== "https:")) throw moved("sent us to an address that isn't safe to open.");
    if (init.method && !["GET", "HEAD"].includes(init.method) && !(same && res.status >= 307)) throw moved(`sent the request on to ${next.host}, so it was stopped there.`);
    if (!same) headers = Object.fromEntries(Object.entries(headers).filter(([k]) => /^(?:accept|accept-language|user-agent|range)$/i.test(k)));
    at = next; dispatcher = await wayOut(at.href, slow);
  }
}

/**
 * One JSON request. Retries only when the provider says "not now" (an error status is free at every provider we use), never
 * after silence, because the first try may have gone through. `idempotent: true` allows that too (reads, and submits that
 * carry an idempotency key).
 */
export async function call(url, { method = "GET", headers = {}, json, body, who, timeoutMs = 300_000, tries = 3, idempotent = method === "GET", raw = false, slow = false } = {}) {
  let last; const dispatcher = await wayOut(url, slow);
  for (let i = 0; i < tries; i++) {
    let res;
    try {
      res = await follow(url, { method, headers: json !== undefined ? { "Content-Type": "application/json", ...headers } : headers, body: json !== undefined ? JSON.stringify(json) : body, signal: AbortSignal.timeout(timeoutMs), ...(dispatcher ? { dispatcher } : {}) }, slow);
    } catch (e) {
      if (e.code === "MOVED") throw Object.assign(new Error(`${who || "The service"} ${e.message}`), { billed: false });
      const cause = e?.cause?.code || e?.name || "";
      last = Object.assign(new Error(`${who || "The service"} didn't answer (${cause === "PROXY_REFUSED" ? e.cause.message : cause || e.message}).`), { cause: e });
      if (["ENOTFOUND", "ECONNREFUSED", "EAI_AGAIN", "ENETUNREACH", "CERT_HAS_EXPIRED", "PROXY_REFUSED"].includes(cause)) last.billed = false;   // never reached them
      if (i < tries - 1 && (idempotent || last.billed === false)) { await nap(1000 * 2 ** i); continue; }
      throw last;
    }
    if (res.ok) {
      if (raw) return res;
      const text = await res.text();
      try { return text ? JSON.parse(text) : {}; } catch { throw new Error(`${who || "The service"} sent something that isn't JSON: ${text.slice(0, 200)}`); }
    }
    const text = await res.text().catch(() => ""); let parsed = text; try { parsed = JSON.parse(text); } catch { /* keep text */ }
    last = new HttpError(res.status, parsed, who);
    if (RETRY_STATUS.has(res.status) && i < tries - 1) { await nap(retryAfter(res) || 1200 * 2 ** i); continue; }
    throw last;
  }
  throw last;
}

// Google's API. The override exists for the test suite's stand-in server, so it only accepts this computer.
export function googleUrl(p) {
  const o = process.env.CREATIVE_STUDIO_GOOGLE_BASE;
  return `${o && /^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(o) ? o : "https://generativelanguage.googleapis.com"}/${p}`;
}
/** Headers every Interactions call needs. The revision pins the answer's shape. */
export const googleHeaders = (key) => ({ "x-goog-api-key": key, "Api-Revision": "2026-05-20" });

/** A web address someone gave us, safe to fetch: public http(s) only, never the local network. */
export async function publicUrl(input) {
  const u = new URL(input);
  if (!/^https?:$/.test(u.protocol) || u.username || u.password) throw new Error(`Only plain web addresses work here: ${input}`);
  const host = u.hostname.replace(/^\[|\]$/g, "").replace(/\.$/, "");
  if (isPrivateHost(host)) throw new Error(`${host} is on a private network, so it wasn't opened.`);
  if (net.isIP(host)) return u;
  const ips = await dns.promises.lookup(host, { all: true }).then((l) => l.map((a) => a.address), () => []);
  if (ips.some(isPrivateIp)) throw new Error(`${host} is on a private network, so it wasn't opened.`);
  // Behind a proxy this computer often can't look names up at all; the proxy does, and it can't see our local network.
  if (!ips.length && !(u.protocol === "https:" && proxyFor(host))) throw new Error(`There's no website at ${host}.`);
  return u;
}
/** A name or address that is plainly on the local network, without looking it up. */
export const isPrivateHost = (h) => { const host = String(h).replace(/^\[|\]$/g, "").replace(/\.$/, ""); return /^(?:localhost|.*\.(?:localhost|local|internal|lan|home\.arpa))$/i.test(host) || isPrivateIp(host); };
/** Open a public web page or file. Every step of a redirect is checked, not only the first address. */
export async function fetchPublic(url, init = {}) {
  let at = await publicUrl(url);
  for (let hops = 0; hops < 8; hops++) {
    const dispatcher = await wayOut(at.href), res = await fetch(at, { ...init, ...(dispatcher ? { dispatcher } : {}), redirect: "manual" }), to = res.headers.get("location");
    if (![301, 302, 303, 307, 308].includes(res.status) || !to) return res;
    await res.body?.cancel().catch(() => {}); at = await publicUrl(new URL(to, at).href);
  }
  throw new Error(`${at.host} kept sending us from one address to another.`);
}
const PRIVATE = new net.BlockList();
for (const [a, n] of [["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16], ["172.16.0.0", 12], ["192.0.0.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15], ["224.0.0.0", 3]]) PRIVATE.addSubnet(a, n, "ipv4");
for (const [a, n] of [["::", 127], ["fc00::", 7], ["fe80::", 10], ["fec0::", 10], ["ff00::", 8]]) PRIVATE.addSubnet(a, n, "ipv6");
/** The eight numbers of an IPv6 address. */
function groups(ip) {
  const s = ip.replace(/%.*$/, "").replace(/(\d+)\.(\d+)\.(\d+)\.(\d+)$/, (_, a, b, c, d) => `${((+a << 8) | +b).toString(16)}:${((+c << 8) | +d).toString(16)}`);
  const [head, tail] = s.split("::"), h = head ? head.split(":") : [], t = tail ? tail.split(":") : [];
  return [...h, ...(s.includes("::") ? Array(8 - h.length - t.length).fill("0") : []), ...t].map((x) => parseInt(x, 16));
}
export function isPrivateIp(ip) {
  const s = String(ip).toLowerCase(), kind = net.isIP(s);
  if (kind === 4) return PRIVATE.check(s, "ipv4");
  if (kind !== 6) return false;
  // An IPv4 address can hide inside an IPv6 one: ::ffff:a.b.c.d, ::a.b.c.d, 64:ff9b::a.b.c.d and 2002:abcd::.
  const g = groups(s), v4 = (hi, lo) => isPrivateIp(`${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`), zero = (n) => g.slice(0, n).every((x) => !x);
  if ((zero(5) && g[5] === 0xffff) || zero(6) || (g[0] === 0x64 && g[1] === 0xff9b)) return v4(g[6], g[7]) || PRIVATE.check(s.replace(/%.*$/, ""), "ipv6");
  if (g[0] === 0x2002) return v4(g[1], g[2]);
  return PRIVATE.check(s.replace(/%.*$/, ""), "ipv6");
}

/** Download a finished file, with a size limit, straight to disk. Never sends our keys unless told to. */
export async function download(url, out, { headers = {}, who = "The download", maxBytes = 2_000_000_000, timeoutMs = 600_000 } = {}) {
  const fs = await import("node:fs"), path = await import("node:path"), { Readable } = await import("node:stream"), { pipeline } = await import("node:stream/promises");
  const res = await call(url, { headers, who, timeoutMs, raw: true });
  fs.mkdirSync(path.dirname(path.resolve(out)), { recursive: true });
  const part = `${out}.part`; let n = 0;
  await pipeline(Readable.fromWeb(res.body), async function* (src) { for await (const c of src) { n += c.length; if (n > maxBytes) throw new Error("That file is far bigger than expected, so the download was stopped."); yield c; } }, fs.createWriteStream(part));
  if (!n) { fs.rmSync(part, { force: true }); throw new Error(`${who} was empty.`); }
  fs.renameSync(part, out);
  return n;
}
