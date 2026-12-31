// Decides what may reach the printer. The connection (printer-server.mjs) asks here about every call.
//   Looking, slicing and pausing are always allowed. Starting a print needs a yes for that exact file. Resuming, cancelling and
//   the like need a yes each time. Everything else the printer connection can do is switched off.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { jobText, readJob, sha } from "./job.mjs";
import { home, profile, writePrivate } from "./profile.mjs";

export const GOOD_FOR = 60 * 60e3;
const FREE = new Set(["get_printer_status", "get_printer_filaments", "resolve_3mf_ams_slots", "list_3mf_plates", "list_3mf_plate_objects", "list_printer_files", "inspect_print_file", "camera_snapshot", "camera_select", "camera_stream_start", "camera_frame", "camera_stream_stop",
  "pause_print", "set_light", "get_stl_info", "list_templates", "save_template", "get_slice_settings", "slice_stl", "slice_with_template", "design_guidance", "cad_materials", "counterpart_print_progress", "counterpart_filament_presets", "counterpart_make_3mf"]);
export const ACTIONS = { resume_print: "carry on with the paused print", cancel_print: "stop the print for good", skip_objects: "leave out some pieces and keep printing the rest", clear_hms_errors: "clear the error on the printer", set_print_speed: "change the print speed", set_ams_slot: "tell the printer which filament is in a slot" };
export const PRINT_ARGS = new Set(["three_mf_path", "plate_index", "use_ams", "ams_slots", "ams_mapping", "auto_match_ams", "expected_spools", "bed_leveling", "flow_calibration", "vibration_calibration", "timelapse", "bed_type", "compact"]);
/** Which printer, with which code, through which program: that comes from the settings file, never from a call. */
export const FIXED = new Set(["host", "bambu_serial", "bambu_token", "bambu_model", "slicer_path", "slicer_type", "ffmpeg_path", "bridge_command", "template_dir", "connection_mode", "connection_type", "username", "password", "user_info", "dev_id", "dev_ip"]);
const NEEDS_MODEL = new Set(["inspect_print_file", "slice_stl", "slice_with_template", "print_3mf"]);
export const allowed = (tool) => FREE.has(tool) || tool === "print_3mf" || Object.hasOwn(ACTIONS, tool);

const store = () => path.join(home(), "approvals.json");
const load = () => { try { return JSON.parse(fs.readFileSync(store(), "utf8")).filter((a) => a.until > Date.now()); } catch { return []; } };
/** One at a time, so a yes can't be used twice by two sessions at the same moment. */
function locked(fn) {
  const lock = `${store()}.lock`; fs.mkdirSync(home(), { recursive: true, mode: 0o700 });
  for (let i = 0; ; i++) {
    try { fs.mkdirSync(lock); break; } catch (e) {
      if (e.code !== "EEXIST" && e.code !== "EPERM") throw e;
      try { if (Date.now() - fs.statSync(lock).mtimeMs > 10000) { fs.rmdirSync(lock); continue; } } catch { /* just released */ }
      if (i > 100) throw new Error("Another session is using the printer approvals. Try again."); Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 30);
    }
  }
  try { return fn(); } finally { fs.rmdirSync(lock); }
}
const add = (a) => locked(() => writePrivate(store(), JSON.stringify([...load().filter((x) => x.key !== a.key), { ...a, until: Date.now() + GOOD_FOR }], null, 2)));
const take = (key) => locked(() => { const l = load(), i = l.findIndex((a) => a.key === key); if (i < 0) return false; l.splice(i, 1); writePrivate(store(), JSON.stringify(l, null, 2)); return true; });

const printKey = (hash, plate) => `print:${hash}:${plate}`, ids = (v) => [v ?? []].flat().flatMap((x) => String(x).split(",")).map((x) => x.trim()).filter(Boolean).sort().join(",");
const actionKey = (tool, detail) => `do:${tool}:${detail}`;
/** What a yes to this file would mean. Throws when the file must not be printed. */
export function describePrint(file, plate = 1, model) {
  const full = path.resolve(file), buf = fs.readFileSync(full), p = profile(model), j = readJob(buf, plate, p); if (j.stop.length) throw new Error(`This can't be printed:\n${j.stop.map((s) => `  ✖ ${s}`).join("\n")}`);
  return { text: jobText(path.basename(full), j, p), key: printKey(sha(buf), plate), job: j };
}
export function describeAction(tool, detail = "") {
  if (!Object.hasOwn(ACTIONS, tool)) throw new Error(`Say which: ${Object.keys(ACTIONS).join(", ")}.`);
  const d = ids(detail); if (["skip_objects", "set_print_speed"].includes(tool) && !d) throw new Error(tool === "skip_objects" ? "Say which pieces: --detail 12,15 (numbers from list_3mf_plate_objects)." : "Say which speed: --detail silent, standard, sport or ludicrous.");
  return { text: `Printer: ${ACTIONS[tool]}${d ? ` (${d})` : ""}`, key: actionKey(tool, d) };
}
export const approve = (d) => add({ key: d.key, text: d.text.split("\n")[0] });

/** The answer for one call: { ok, args } to pass on, or { ok: false, why }. Uses up the yes it relied on. */
export function decide(tool, args = {}, { model } = {}) {
  const no = (why) => ({ ok: false, why });
  if (!allowed(tool)) return no(`${tool} is switched off in Print Studio. Heating by hand, deleting files and starting files already on the printer are done on the printer's own screen.`);
  if (args === null || typeof args !== "object" || Array.isArray(args)) return no("That call isn't written properly.");
  const fixed = Object.keys(args).filter((k) => FIXED.has(k)); if (fixed.length) return no(`Leave out ${fixed.join(", ")}: the printer and slicer come from the person's own settings.`);
  if (NEEDS_MODEL.has(tool) && model) args = { ...args, bambu_model: model };
  if (FREE.has(tool)) return { ok: true, args };
  if (tool !== "print_3mf") {
    const detail = ids(tool === "skip_objects" ? args.object_ids : tool === "set_print_speed" ? args.mode : ""), key = actionKey(tool, detail);
    return take(key) ? { ok: true, args } : no(`This needs the person's yes first. Tell them what will happen, then run: node printer.mjs approve --do ${tool}${detail ? ` --detail ${detail}` : ""}`);
  }
  const extra = Object.keys(args).filter((k) => !PRINT_ARGS.has(k) && k !== "bambu_model"); if (extra.length) return no(`Leave out ${extra.join(", ")}. What was approved is the sliced file as it is; slice again to change it.`);
  const index = args.plate_index ?? 0; if (!Number.isInteger(index) || index < 0) return no("plate_index counts from 0.");
  let buf; try { buf = fs.readFileSync(path.resolve(String(args.three_mf_path))); } catch { return no("There is no file at three_mf_path."); }
  let job; try { job = readJob(buf, index + 1, profile(model)); } catch (e) { return no(e.message); }
  if (job.stop.length) return no(`This can't be printed: ${job.stop.join(" ")}`);
  const key = printKey(sha(buf), index + 1);
  if (!take(key)) return no(`Nobody has said yes to printing this exact file. Show the person what it is, ask if the plate is empty and clean, then run: node printer.mjs approve "${args.three_mf_path}" --plate ${index + 1}. A yes is for one print, lasts an hour, and ends if the file changes.`);
  // Print the bytes that were approved, even if the file changes a moment later.
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "print-studio-")), copy = path.join(dir, path.basename(String(args.three_mf_path))); fs.writeFileSync(copy, buf, { mode: 0o600 });
  return { ok: true, args: { ...args, three_mf_path: copy, plate_index: index }, key };
}
