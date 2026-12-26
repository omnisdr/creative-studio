// fetch() that also works on networks where requests must go through a proxy (cloud sessions, offices). The how is in Creative Studio.
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { CORE, hasCore } from "./core.mjs";
const core = hasCore ? import(pathToFileURL(join(CORE, "scripts/lib/http.mjs")).href) : null;
export async function webFetch(url, init = {}) { const H = await core, dispatcher = H ? await H.wayOut(String(url)) : undefined; return fetch(url, dispatcher ? { ...init, dispatcher } : init); }
/** The same for an address a stranger's page or brief gave us: public addresses only, checked again at every redirect. */
export async function publicFetch(url, init = {}) { const H = await core; if (!H) throw new Error("Pitch Studio needs the Creative Studio skill to open web pages safely."); return H.fetchPublic(String(url), init); }
