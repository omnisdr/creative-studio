// Shared by omni-demo-approve.mjs and omni-demo-deploy.mjs: build hash, canonical grant text, signature check.
import { createHash, createPublicKey, verify } from "node:crypto";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";

export const MAX_BUDGET_USD = 25; // hard ceiling for any single approval; the approver picks the real number
const SKIP = new Set(["node_modules", ".wrangler", "qa", ".git"]);
const SKIP_FILES = new Set(["deploy-request.json", "approval.json"]);

// sha256 over every deployable file (path + NUL + bytes), sorted, so the same tree always gives the same hash.
export function buildHash(siteDir) {
  const files = [];
  const walk = (d) => { for (const n of readdirSync(d)) { const p = join(d, n);
    if (statSync(p).isDirectory()) { if (!SKIP.has(n)) walk(p); } else if (!SKIP_FILES.has(n)) files.push(p); } };
  walk(siteDir);
  const h = createHash("sha256");
  for (const f of files.map((p) => relative(siteDir, p).split(sep).join("/")).sort()) {
    h.update(f + "\0"); h.update(readFileSync(join(siteDir, f))); h.update("\0");
  }
  return h.digest("hex");
}

export const canonical = (g) => JSON.stringify(["omni-demo-deploy/v1", g.slug, g.worker, g.host, g.hash, g.budgetUsd, g.requester, g.expires]);

// Returns null when the approval is good for this exact build, else the reason it is not.
export function checkApproval(approval, pubPem, expect) {
  let ok = false;
  try { ok = verify(null, Buffer.from(canonical(approval)), createPublicKey(pubPem), Buffer.from(approval.signature || "", "base64")); }
  catch { ok = false; }
  if (!ok) return "signature does not verify against the approver's public key";
  if (Date.parse(approval.expires) < Date.now()) return `approval expired ${approval.expires}`;
  for (const k of ["slug", "worker", "host", "hash"]) if (approval[k] !== expect[k]) return `${k} changed since approval (${approval[k]} → ${expect[k]})`;
  if (!(approval.budgetUsd > 0) || approval.budgetUsd > MAX_BUDGET_USD) return "budget outside the allowed range";
  return null;
}
