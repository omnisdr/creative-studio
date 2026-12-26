// The reviewer machine's side of the hub's /_ops feed (templates/omni-hub/src/inbox.js): every request is signed with
// an Ed25519 key that lives only on this machine. The hub knows just the public half (hub.json opsKey, published in the
// manifest), so there is no shared secret to put in Cloudflare or in a credential store.
//
//   signature over: "<METHOD>\n<path>\n<unix ms>\n<sha256 hex of the body>"   headers x-ops-ts, x-ops-sig (base64url)
import { createHash, createPrivateKey, generateKeyPairSync, sign } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

const sha = (s) => createHash("sha256").update(s).digest("hex");

/** Make the signing key if there isn't one (private half to keyFile, never printed). Returns the public half, base64url. */
export function ensureOpsKey(keyFile) {
  if (!existsSync(keyFile)) {
    const { privateKey } = generateKeyPairSync("ed25519");
    mkdirSync(dirname(keyFile), { recursive: true });
    writeFileSync(keyFile, privateKey.export({ format: "pem", type: "pkcs8" }), { mode: 0o600 });
    try { chmodSync(keyFile, 0o600); } catch { /* Windows: the user profile already limits it */ }
  }
  return publicOf(keyFile);
}
export function publicOf(keyFile) {
  const pub = createPrivateKey(readFileSync(keyFile)).export({ format: "jwk" });
  return pub.x;   // the raw 32-byte public key, base64url
}

export function signer(keyFile) {
  const key = createPrivateKey(readFileSync(keyFile));
  return (method, path, body = "") => {
    const ts = String(Date.now());
    return { ts, sig: sign(null, Buffer.from(`${method}\n${path}\n${ts}\n${sha(body)}`), key).toString("base64url") };
  };
}

/** A link the reviewer can open without a rep's sign-in: draft <sub> on the hub until now + ttl (the hub caps it at
 *  7 days). Checked by reviewGrant in templates/omni-hub/src/inbox.js. */
export function reviewLink(keyFile, host, sub, { ttlMs = 7 * 86400e3 - 60e3, nowMs = Date.now() } = {}) {
  const key = createPrivateKey(readFileSync(keyFile)), exp = String(nowMs + ttlMs);
  const sig = sign(null, Buffer.from(`GET\n/draft/${sub}/\n${exp}\n${sha("")}`), key).toString("base64url");
  return `https://${host}/draft/${sub}/?rv=${exp}.${sig}`;
}

/** A small client for https://<host>/_ops/*. fetchImpl is swappable for tests. */
export function opsClient({ host, keyFile, fetchImpl = fetch, origin = `https://${host}` }) {
  const s = signer(keyFile);
  const call = async (method, path, obj, type) => {
    const body = obj === undefined ? "" : Buffer.isBuffer(obj) ? obj : JSON.stringify(obj), { ts, sig } = s(method, path, body);
    const r = await fetchImpl(origin + path, { method, headers: { "x-ops-ts": ts, "x-ops-sig": sig, ...(body.length ? { "content-type": type || "application/json" } : {}) }, ...(body.length ? { body } : {}) });
    if (!r.ok && r.status !== 409) throw new Error(`${method} ${path}: HTTP ${r.status}`);
    return r;
  };
  return {
    rejected: async () => (await (await call("GET", "/_ops/rejected")).json()).rejected || [],
    pending: async () => (await (await call("GET", "/_ops/pending")).json()).pending || [],
    sub: async (id) => (await call("GET", `/_ops/sub/${id}`)).json(),
    photo: async (id, n) => { const r = await call("GET", `/_ops/photo/${id}/${n}`); return { type: r.headers.get("content-type") || "image/jpeg", bytes: Buffer.from(await r.arrayBuffer()) }; },
    dnc: async (body) => (await (body ? call("POST", "/_ops/dnc", body) : call("GET", "/_ops/dnc"))).json(),
    activity: async () => (await (await call("GET", "/_ops/activity")).json()).demos || [],
    submit: async (body) => (await call("POST", "/_ops/submit", body)).json(),
    status: async (id, body) => (await call("POST", `/_ops/status/${id}`, body)).json(),
    draftReset: async (id) => (await call("POST", `/_ops/draft/${id}/reset`)).json(),
    draftPut: async (id, path, bytes, type) => (await call("PUT", `/_ops/draft/${id}/${path.split("/").map(encodeURIComponent).join("/")}`, Buffer.from(bytes), type)).json(),
    listenUrl: () => { const { ts, sig } = s("GET", "/_ops/listen"); return `${origin.replace(/^http/, "ws")}/_ops/listen?ts=${ts}&sig=${sig}`; },
  };
}
