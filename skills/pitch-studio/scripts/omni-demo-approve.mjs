#!/usr/bin/env node
// Approver side of the omni-demo deploy gate. Ed25519 via node:crypto (no dependencies).
//   keygen --key <private.pem> --pub <public.pem>   make the approver key pair once; the private key never prints
//   sign   --request <deploy-request.json> --key <private.pem> [--budget <usd>] [--days <n>] [--out <approval.json>]
// The approval binds slug, worker, host, build hash and budget; any change to the site after signing voids it.
import "./lib/help.mjs";
import { generateKeyPairSync, createPrivateKey, sign } from "node:crypto";
import { readFileSync, writeFileSync, existsSync, mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { canonical, MAX_BUDGET_USD } from "./lib/omni-approval.mjs";

const [cmd, ...rest] = process.argv.slice(2);
const arg = (n, d) => { const i = rest.indexOf("--" + n); return i >= 0 ? rest[i + 1] : d; };
const die = (m, c = 2) => { console.error(m); process.exit(c); };

if (cmd === "keygen") {
  const keyPath = resolve(arg("key") || die("keygen needs --key <private.pem>"));
  const pubPath = resolve(arg("pub") || die("keygen needs --pub <public.pem>"));
  if (existsSync(keyPath)) die(`refusing to overwrite ${keyPath}; move it away first if you mean to rotate`);
  const { privateKey, publicKey } = generateKeyPairSync("ed25519");
  mkdirSync(dirname(keyPath), { recursive: true }); mkdirSync(dirname(pubPath), { recursive: true });
  writeFileSync(keyPath, privateKey.export({ type: "pkcs8", format: "pem" }), { mode: 0o600 });
  writeFileSync(pubPath, publicKey.export({ type: "spki", format: "pem" }));
  console.log(`private key written to ${keyPath} (keep it there, never share it)\npublic key written to ${pubPath} (commit this one)`);
} else if (cmd === "sign") {
  const reqPath = resolve(arg("request") || die("sign needs --request <deploy-request.json>"));
  const req = JSON.parse(readFileSync(reqPath, "utf8"));
  for (const k of ["slug", "worker", "host", "hash", "budgetUsd"]) if (req[k] == null || req[k] === "") die(`request is missing ${k}`);
  const budgetUsd = Number(arg("budget", req.budgetUsd));
  if (!(budgetUsd > 0) || budgetUsd > MAX_BUDGET_USD) die(`budget must be above 0 and at most $${MAX_BUDGET_USD}`);
  const days = Number(arg("days", 7));
  const grant = { slug: req.slug, worker: req.worker, host: req.host, hash: req.hash, budgetUsd,
    requester: req.requester || "", expires: new Date(Date.now() + days * 864e5).toISOString() };
  const key = createPrivateKey(readFileSync(resolve(arg("key") || die("sign needs --key <private.pem>"))));
  const signature = sign(null, Buffer.from(canonical(grant)), key).toString("base64");
  const out = resolve(arg("out", resolve(dirname(reqPath), "approval.json")));
  writeFileSync(out, JSON.stringify({ ...grant, signature }, null, 2) + "\n");
  console.log(`approved ${grant.slug} → ${grant.host} at $${budgetUsd}, expires ${grant.expires}\nwrote ${out}; send this file back to the requester`);
} else {
  die("usage: omni-demo-approve.mjs keygen --key <private.pem> --pub <public.pem>\n       omni-demo-approve.mjs sign --request <deploy-request.json> --key <private.pem> [--budget <usd>] [--days 7]");
}
