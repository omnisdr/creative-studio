// When a business may be contacted, and what a message to it must hold. No Node APIs: the demo hub's Worker runs the same
// rules as this machine (assembleHub copies this file next to it). Nothing here sends anything.
//
// Sources, checked 2026-12-25: FTC, "CAN-SPAM Act: A Compliance Guide for Business" (no exception for messages to
// businesses; a postal address and a working way to opt out in every message; opt-outs honoured within 10 business days).

const words = (s) => String(s || "").normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/&/g, " and ").replace(/['\u2019]/g, "")
  .replace(/[^\p{L}\p{N}]+/gu, " ").replace(/\b(llc|inc|ltd|co|corp|the)\b/g, " ").replace(/\s+/g, " ").trim();
const digits = (s) => String(s || "").replace(/\D/g, "").replace(/^1(?=\d{10}$)/, "");
const mail = (s) => String(s || "").trim().toLowerCase();

/** A do-not-contact entry, cleaned. Throws in plain words when there is nothing to match on. */
export function dncEntry({ business, phone, email, why, by }, at = Date.now()) {
  const e = { business: String(business || "").trim().slice(0, 120), phone: digits(phone).slice(0, 15), email: mail(email).slice(0, 160), why: String(why || "").trim().slice(0, 300), by: String(by || "").slice(0, 60), at };
  if (!words(e.business) && e.phone.length < 7 && !/^\S+@\S+\.\S+$/.test(e.email)) throw new Error("Give the business name, its phone number or its email.");
  return e;
}
/** The entry that matches this business, or null. One match on name, phone or email is enough. */
export function dncMatch(list, { business, phone, email } = {}) {
  const n = words(business), p = digits(phone), m = mail(email);
  return (list || []).find((e) => (n && words(e.business) === n) || (p.length >= 7 && e.phone === p) || (m && e.email === m)) || null;
}
export const dncWhy = (e) => `They're on the do-not-contact list${e.why ? ` ("${e.why}")` : ""} since ${new Date(e.at).toISOString().slice(0, 10)}. Don't build for them or contact them.`;

export const MAX_CONTACTS = 3, WAIT_DAYS = 4;
const DAY = 864e5;
/** Where one live demo stands: due, waiting or finished. contacts = [{ how, at }], oldest first. */
export function followUp({ contacts = [], liveAt, blocked = null, now = Date.now() }) {
  const n = contacts.length;
  if (blocked) return { state: "never", contacts: n, line: "On the do-not-contact list. Don't contact them again." };
  if (n >= MAX_CONTACTS) return { state: "done", contacts: n, line: `Contacted ${n} times, which is the most. Leave it with them now.` };
  if (!n) return { state: "send", contacts: 0, line: "You haven't told me you've sent it yet. Once you have, say how (text, email, call or visit)." };
  const due = contacts[n - 1].at + WAIT_DAYS * DAY;
  return due <= now ? { state: "due", contacts: n, due, line: `Follow up now (contact ${n + 1} of ${MAX_CONTACTS}).` }
    : { state: "wait", contacts: n, due, line: `Next follow-up from ${new Date(due).toISOString().slice(0, 10)} (contact ${n + 1} of ${MAX_CONTACTS}).` };
}

/** What we can say about visits, without names: { opens, lastAt, depth, book, call }. */
export function visitLine(v) {
  if (!v?.opens) return "Not opened yet, as far as we can tell.";
  const did = [v.depth >= 90 ? "read to the bottom" : v.depth >= 40 ? `read about ${Math.round(v.depth / 10) * 10}% of the page` : "", v.book ? "tried booking" : "", v.call ? "tried the call" : ""].filter(Boolean);
  return `Opened ${v.opens} time${v.opens > 1 ? "s" : ""}, last on ${new Date(v.lastAt).toISOString().slice(0, 10)}${did.length ? `. Someone ${did.join(", ")}` : ""}.`;
}

const US = /,\s*(A[KLRZ]|C[AOT]|D[CE]|FL|GA|HI|I[ADLN]|K[SY]|LA|M[ADEINOST]|N[CDEHJMVY]|O[HKR]|P[AR]|RI|S[CD]|T[NX]|UT|V[AT]|W[AIVY])\.?\s+\d{5}(-\d{4})?\s*$/;
export const countryOf = (address) => (US.test(String(address?.line2 || "")) ? "US" : "unknown");

const OPT_OUT = /\b(unsubscribe|opt[ -]?out|reply\b.{0,30}\b(stop|no thanks|remove)|(won'?t|will not|never) (contact|email|message) you again|don'?t want (more|any more|further) (emails?|messages?))/i;
/** What stops a marketing email from going out. country: "US" is checked; anything else is reported as unknown. */
export function emailFaults({ subject = "", body = "", postalAddress = "", country = "US" }) {
  const bad = [], flat = (s) => String(s).toLowerCase().replace(/[\s,]+/g, " ").trim(), text = flat(body);
  if (!postalAddress) bad.push("There is no postal address for your business to put in it. US law asks for one in every marketing email.");
  else if (!text.includes(flat(postalAddress))) bad.push("Your postal address is missing.");
  if (!OPT_OUT.test(body)) bad.push("It has no way to say no. Add a line such as: Reply \"stop\" and I won't contact you again.");
  if (/^\s*(re|fwd?)\s*:/i.test(subject)) bad.push("The subject starts with \"Re:\" or \"Fwd:\" but it is not a reply. US law forbids misleading subject lines.");
  if (!subject.trim()) bad.push("It has no subject.");
  return { bad, unknown: country === "US" ? [] : ["I only know the US rules for marketing email. Rules elsewhere differ, and some countries need consent first: check before sending."] };
}

/** The next message to send, for a person to read, change and send themselves. */
export function followUpDraft({ business, owner, rep, agency, url, contacts = 0, visits, postalAddress, country }) {
  const first = String(owner || "").trim().split(/\s+/)[0], hi = first ? `Hi ${first},` : "Hello,";
  const middle = contacts <= 0 ? `I made ${business} a working preview of a new website, with online booking. It's here:\n${url}\n\nIt opens on your phone. The prices are samples until you check them.`
    : contacts === 1 ? `A few days ago I sent you the preview site I made for ${business}. Here it is again in case it got buried:\n${url}\n\nIs there anything on it you'd want changed?`
    : `This is my last note about the preview site for ${business}:\n${url}\n\nIf the timing is wrong, no problem. The preview stays up until its end date.`;
  const subject = contacts <= 0 ? `A preview site for ${business}` : contacts === 1 ? `Your ${business} preview` : `Last note about your ${business} preview`;
  const body = `${hi}\n\n${middle}\n\n${rep || ""}${agency ? `\n${agency}` : ""}${postalAddress ? `\n${postalAddress}` : ""}\n\nReply "stop" and I won't contact you again.`;
  return { subject, body, ...emailFaults({ subject, body, postalAddress, country }) };
}

/** Is the business still trading? The brief says when it was last seen active. */
export const FRESH_DAYS = 183;
export function tradingCheck(prospect = {}, today = Date.now()) {
  const t = prospect.trading || {}, spoke = ["called", "replied", "meeting"].includes(prospect.stage);
  if (t.closed) return { errors: ["prospect.trading says the business is permanently closed. Don't build for it."], warnings: [] };
  if (t.lastActive) {
    const at = Date.parse(t.lastActive);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(t.lastActive) || Number.isNaN(at) || at > today + DAY) return { errors: [`prospect.trading.lastActive "${t.lastActive}" must be a past date like 2026-11-30`], warnings: [] };
    if (today - at > FRESH_DAYS * DAY && !spoke) return { errors: [`The newest sign of life is from ${t.lastActive}, more than 6 months ago. Call them first; when you've spoken, set prospect.stage to "called".`], warnings: [] };
    return { errors: [], warnings: [] };
  }
  return { errors: [], warnings: spoke ? [] : ["we don't know if they're still open: look at the date of their newest review or post (prospect.trading.lastActive), or call them first"] };
}
