// One comment log for pictures, films, pages and the video editor: comments.jsonl, one line per thing that happened, nothing
// ever rewritten. A person opens, accepts and reopens; the assistant takes a comment and answers it. Nobody accepts their
// own work.
import fs from "node:fs";
import path from "node:path";

const MOVES = {
  take: { by: "agent", from: ["open", "reopened"], to: "claimed" },
  done: { by: "agent", from: ["open", "reopened", "claimed"], to: "done" },
  accept: { by: "person", from: ["done"], to: "accepted" },
  reopen: { by: "person", from: ["done", "accepted"], to: "reopened" },
  withdraw: { by: "person", from: ["open", "reopened", "claimed", "done"], to: "withdrawn" },
};
export const readLog = (file) => {
  if (!fs.existsSync(file)) return [];
  return fs.readFileSync(file, "utf8").split("\n").flatMap((l) => { try { return l.trim() ? [JSON.parse(l)] : []; } catch { return []; } }); // a half-written last line is not worth losing the rest
};
/** The comments as they stand now, oldest first. Each keeps its history, so "done" always comes with what was said. */
export function comments(events) {
  const all = new Map();
  for (const e of events) {
    if (e.do === "open") { const { do: _, ...c } = e; all.set(e.id, { ...c, status: "open", history: [] }); continue; }
    const c = all.get(e.id), m = MOVES[e.do];
    if (!c || !m) continue;
    c.status = m.to; c.history.push({ do: e.do, at: e.at, ...(e.note ? { note: e.note } : {}), ...(e.before ? { before: e.before } : {}), ...(e.after ? { after: e.after } : {}) });
  }
  return [...all.values()];
}
const write = (file, e) => { fs.mkdirSync(path.dirname(path.resolve(file)), { recursive: true }); const old = fs.existsSync(file) ? fs.readFileSync(file, "utf8") : ""; fs.appendFileSync(file, `${old && !old.endsWith("\n") ? "\n" : ""}${JSON.stringify(e)}\n`); return e; }; // a cut-off last line must not swallow the next one
const clip = (s, n) => String(s ?? "").replace(/\s+/g, " ").trim().slice(0, n);
const part = (v) => (Number.isFinite(+v) && v !== null && v !== "" ? +Math.min(1, Math.max(0, +v)).toFixed(4) : undefined);

/** where: { item, t, x, y, view, target, words, file, before }. x and y are parts of the picture or page, 0 to 1. */
export function open(file, where, text, now = new Date()) {
  text = String(text ?? "").trim().slice(0, 2000);
  if (!text) throw new Error("Write what you'd change first.");
  const n = readLog(file).filter((e) => e.do === "open").length + 1, keep = { item: clip(where.item, 200), file: clip(where.file, 200), view: clip(where.view, 20), target: clip(where.target, 300), words: clip(where.words, 160), before: clip(where.before, 300) };
  const t = Number.isFinite(where.t) ? +Math.max(0, where.t).toFixed(3) : undefined;
  return write(file, { do: "open", id: `c${n}`, at: now.toISOString(), text, ...Object.fromEntries(Object.entries({ ...keep, t, x: part(where.x), y: part(where.y) }).filter(([, v]) => v !== undefined && v !== "")) });
}
export function move(file, id, what, { by, note, before, after } = {}, now = new Date()) {
  const m = MOVES[what], c = comments(readLog(file)).find((x) => x.id === id);
  if (!m) throw new Error(`Use one of: ${Object.keys(MOVES).join(", ")}.`);
  if (!c) throw new Error(`There is no comment ${id}.`);
  if (by !== m.by) throw new Error(m.by === "person" ? `Only the person who asked can ${what} a comment. Show them the result and let them decide.` : `Only the assistant can mark a comment ${what}.`);
  if (!m.from.includes(c.status)) throw new Error(`Comment ${id} is ${c.status}, so it can't be marked ${what}.`);
  if (what === "done" && !clip(note, 9)) throw new Error("Say what changed, in one plain sentence.");
  if (what === "reopen" && !clip(note, 9)) throw new Error("Say what is still not right.");
  write(file, { do: what, id, at: now.toISOString(), by, ...(note ? { note: String(note).trim().slice(0, 2000) } : {}), ...(before ? { before } : {}), ...(after ? { after } : {}) });
  return comments(readLog(file)).find((x) => x.id === id);
}
export const waiting = (file) => comments(readLog(file)).filter((c) => ["open", "reopened", "claimed"].includes(c.status));
const at = (t) => `${Math.floor(t / 60)}:${(t % 60).toFixed(1).padStart(4, "0")}`;
/** One comment as a line an assistant can act on. */
export function say(c) {
  const where = [c.item, c.file && c.file !== c.item ? c.file : "", c.t !== undefined ? `at ${at(c.t)}` : "", c.words ? `on "${c.words}"` : "", c.x !== undefined ? `${Math.round(c.x * 100)}% across, ${Math.round(c.y * 100)}% down` : "", c.view || ""].filter(Boolean).join(", ");
  const last = c.history.at(-1);
  return `${c.id} [${c.status}] ${where}: ${c.text}${last?.do === "reopen" ? ` | Still not right: ${last.note}` : ""}${c.target ? ` | element: ${c.target}` : ""}`;
}
