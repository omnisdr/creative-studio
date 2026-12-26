/**
 * Demo hub mailroom (Google Apps Script, runs in the reviewer's own Google account; free, no keys).
 *
 * 1. Saves each pitch brief a rep emails you into a Drive folder that Drive for Desktop syncs to the build machine:
 *    My Drive/<FOLDER_NAME>/<date>-<message id>/{message.txt, attachments…, meta.json (written last)}.
 * 2. Reads the result.json the build machine writes back into that folder and replies to the rep in the same
 *    thread: the brief needs a fix, the demo is waiting for your OK, the demo is live (link + talk track), or you
 *    sent it back with a note. Replies go only to the rep who sent the brief, only to addresses listed in REPS, and
 *    only with links on HOST. It never writes to anyone else.
 *
 * Install (once): script.google.com > New project > paste this file > fill CONFIG > Run "setup" > allow access.
 * setup() creates the folder and a trigger that runs every 5 minutes. Run "uninstall" to stop it.
 */
const CONFIG = {
  FOLDER_NAME: "Pitch Inbox",            // in My Drive; point the build machine's hub.json "inbox" at its synced copy
  SUBJECT: "Pitch brief",                // a brief email's subject contains this
  REPS: { "rep@example.com": "Rep" },    // lower-case address → first name; mail from anyone else is ignored
  HOST: "preview.example.com",           // every link sent to a rep must start with https://HOST/
  REVIEWER_EMAIL: "",                    // optional: your address, for a heads-up when a demo waits for you
  NOTIFY_REPS: true,                     // false: save briefs only, send nothing
  LOOKBACK_DAYS: 14,
};

function setup() {
  folder_();
  ScriptApp.getProjectTriggers().filter((t) => t.getHandlerFunction() === "run").forEach((t) => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger("run").timeBased().everyMinutes(5).create();
  run();
  Logger.log("Ready. Folder: My Drive/" + CONFIG.FOLDER_NAME + " · checks every 5 minutes.");
}
function uninstall() {
  ScriptApp.getProjectTriggers().forEach((t) => ScriptApp.deleteTrigger(t));
}
function run() {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(1000)) return;
  try { saveNew_(); sendUpdates_(); } finally { lock.releaseLock(); }
}

function folder_() {
  const it = DriveApp.getRootFolder().getFoldersByName(CONFIG.FOLDER_NAME);
  return it.hasNext() ? it.next() : DriveApp.getRootFolder().createFolder(CONFIG.FOLDER_NAME);
}
const reps_ = () => Object.fromEntries(Object.entries(CONFIG.REPS).map(([k, v]) => [k.toLowerCase().trim(), v]));
const addr_ = (from) => String(from || "").toLowerCase().replace(/^.*<|>.*$/g, "").trim();

// ---- 1. save new briefs ------------------------------------------------------------------------------------
function saveNew_() {
  const props = PropertiesService.getScriptProperties();
  const seen = new Set(JSON.parse(props.getProperty("seen") || "[]"));
  const reps = reps_();
  const root = folder_();
  const tz = Session.getScriptTimeZone();
  const threads = GmailApp.search(`subject:("${CONFIG.SUBJECT}") newer_than:${CONFIG.LOOKBACK_DAYS}d`, 0, 30);
  for (const th of threads) {
    for (const m of th.getMessages()) {
      const id = m.getId();
      if (seen.has(id)) continue;
      seen.add(id);
      const from = addr_(m.getFrom());
      if (!reps[from] || m.getSubject().indexOf(CONFIG.SUBJECT) < 0) continue;
      const name = Utilities.formatDate(m.getDate(), tz, "yyyyMMdd-HHmm") + "-" + id;
      const f = root.createFolder(name);
      f.createFile("message.txt", m.getPlainBody() || "", MimeType.PLAIN_TEXT);
      const files = [];
      for (const a of m.getAttachments({ includeInlineImages: false })) {
        if (a.getSize() > 25 * 1024 * 1024) continue;
        const safe = a.getName().replace(/[\\/:*?"<>|]+/g, "_").slice(0, 120) || "attachment";
        f.createFile(a.copyBlob().setName(safe));
        files.push(safe);
      }
      // meta.json last: the build machine starts only once it is there.
      f.createFile("meta.json", JSON.stringify({ from, rep: reps[from], subject: m.getSubject(), date: m.getDate().toISOString(), messageId: id, threadId: th.getId(), attachments: files }, null, 2), MimeType.PLAIN_TEXT);
    }
  }
  props.setProperty("seen", JSON.stringify([...seen].slice(-800)));
}

// ---- 2. tell the rep what happened -----------------------------------------------------------------------------
function sendUpdates_() {
  const root = folder_();
  const cutoff = Date.now() - 60 * 86400e3;
  const subs = root.getFolders();
  while (subs.hasNext()) {
    const f = subs.next();
    if (f.getDateCreated().getTime() < cutoff) continue;
    const res = readJson_(f, "result.json");
    const meta = readJson_(f, "meta.json");
    if (!res || !meta || !res.status) continue;
    const mark = "notified-" + res.status + "-" + String(res.at || "").replace(/[^0-9]/g, "").slice(0, 14);
    if (f.getFilesByName(mark).hasNext()) continue;
    const msg = compose_(res, meta);
    if (msg && CONFIG.NOTIFY_REPS && reps_()[addr_(meta.from)]) {
      try { GmailApp.getMessageById(meta.messageId).reply(msg); }
      catch (e) { GmailApp.sendEmail(addr_(meta.from), "Re: " + meta.subject, msg); }
    }
    if (res.status === "failed" && CONFIG.REVIEWER_EMAIL)
      GmailApp.sendEmail(CONFIG.REVIEWER_EMAIL, "Demo build failed: " + (res.business || ""), `The brief ${meta.rep} sent (${meta.subject}) didn't build. Run "node scripts/pitch-hub.mjs status" on the build machine; the error is in creative/hub/state.json under ${f.getName()}.`);
    if (res.status === "review" && CONFIG.REVIEWER_EMAIL)
      GmailApp.sendEmail(CONFIG.REVIEWER_EMAIL, "Demo waiting for your OK: " + (res.business || ""), `${meta.rep} sent a brief for ${res.business}. It's built and waiting.\n\nDouble-click "Approve demos" on your desktop to preview it and press Approve.`);
    f.createFile(mark, new Date().toISOString(), MimeType.PLAIN_TEXT);
  }
}

function readJson_(folder, name) {
  const it = folder.getFilesByName(name);
  if (!it.hasNext()) return null;
  try { return JSON.parse(it.next().getBlob().getDataAsString()); } catch (e) { return null; }
}
const link_ = (u) => (typeof u === "string" && u.indexOf("https://" + CONFIG.HOST + "/") === 0 ? u : "");
const lines_ = (a, n) => (Array.isArray(a) ? a : []).slice(0, n || 6).map((s) => String(s).slice(0, 300));

function compose_(r, meta) {
  const hi = "Hi " + (meta.rep || "there") + ",\n\n";
  const biz = String(r.business || "your brief").slice(0, 80);
  const reviewer = String(r.reviewer || "Your reviewer").slice(0, 40);
  if (r.status === "needs-fix") {
    return hi + `The brief for ${biz} needs a fix before it can build:\n\n` + lines_(r.problems, 12).map((p) => "- " + p).join("\n") +
      `\n\nPaste this whole email into your pitch assistant and say "fix the brief". It sends you a corrected brief to email back here.`;
  }
  if (r.status === "review") return hi + `Got it. The demo for ${biz} is built and waiting for ${reviewer}'s OK. You'll get the link in this thread as soon as it's live.`;
  if (r.status === "live") {
    const url = link_(r.url), page = link_(r.repPage);
    if (!url) return null;
    return hi + `${biz} is live:\n${url}\n\n` +
      (r.lead ? `Lead with: ${String(r.lead).slice(0, 120)}\n\n` : "") +
      (lines_(r.tryIt, 3).length ? "Try it before the call:\n" + lines_(r.tryIt, 3).map((t, i) => `${i + 1}. ${t}`).join("\n") + "\n\n" : "") +
      (lines_(r.toConfirm).length ? "Still to confirm with them:\n" + lines_(r.toConfirm).map((t) => "- " + t).join("\n") + "\n\n" : "") +
      (page ? `All your demos${r.reel ? " (and this one's reel)" : ""}: ${page}\n\n` : "") +
      `Paste the demo link into your pitch assistant and say "demo is ready" for talking points and a practice call.`;
  }
  if (r.status === "rejected") return hi + `${reviewer} sent the ${biz} demo back:\n\n${String(r.note || "(no note)").slice(0, 600)}\n\nPaste this email into your pitch assistant and say "fix the brief", then email the new brief here.`;
  if (r.status === "failed") return hi + `Something went wrong building the ${biz} demo. ${reviewer} has been told and will take a look; you don't need to do anything.`;
  return null;
}
