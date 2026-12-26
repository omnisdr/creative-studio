// Omni demo Worker: serves the static preview and the voice endpoints (src/site.js) for one business.
// Every business fact comes from ./business.js, which the scaffold writes from business.json.
// Spend meter: BUDGET_USD (wrangler var, default 3; a signed deploy approval may override it) caps the paid models;
// past it the page falls back to the free browser voice and the rules engine.
import BIZ from "./business.js";
import { createSite, Meter } from "./site.js";

export { Meter };
const site = createSite(BIZ);
const budgetOf = (env) => { const n = Number(env.BUDGET_USD); return Number.isFinite(n) && n >= 0 ? n : 3; };

export default {
  async fetch(req, env, ctx) {
    return (await site.handle(req, env, ctx, { budgetUsd: budgetOf(env) })) || env.ASSETS.fetch(req);
  },
};
