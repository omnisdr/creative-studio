// "Sign-in options" on a rep's demos page: add a passkey on this device, set or change the password, sign out.
import { browserSupportsWebAuthn, startRegistration } from "./webauthn-browser.js";

const $ = (id) => document.getElementById(id);
const msg = $("acctMsg");
const say = (text, kind = "") => { msg.textContent = text; msg.dataset.kind = kind; };
const post = async (path, body = {}) => {
  const r = await fetch(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), credentials: "same-origin" });
  const data = await r.json().catch(() => ({}));
  if (r.status === 401) { location.replace("/"); throw new Error("Signed out."); }
  if (!r.ok) throw Object.assign(new Error(data.error || "Something went wrong. Try again."), { server: true });
  return data;
};

const ua = navigator.userAgent;
const method = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1) ? "Face ID"
  : /Android/.test(ua) ? "fingerprint" : /Macintosh/.test(ua) ? "Touch ID" : /Windows/.test(ua) ? "Windows Hello" : "";
const add = $("addKey");
if (method) add.textContent = `Add ${method} on this device`;
if (!browserSupportsWebAuthn()) { add.disabled = true; add.title = "This browser can't use passkeys."; }

add.addEventListener("click", async () => {
  add.disabled = true; say("Follow your device's prompt…");
  try {
    const { flow, options } = await post("/_auth/register/options");
    await post("/_auth/register/verify", { flow, response: await startRegistration({ optionsJSON: options }) });
    say(`${method || "Passkey"} is on for this device.`, "ok");
  } catch (e) {
    say(e.server ? e.message : e.name === "InvalidStateError" ? "This device already has your passkey." : e.name === "NotAllowedError" ? "Cancelled." : "That didn't finish. Try again.", e.name === "NotAllowedError" ? "" : "bad");
  }
  add.disabled = false;
});

$("setPw").addEventListener("submit", async (ev) => {
  ev.preventDefault();
  const btn = ev.target.querySelector("button"); btn.disabled = true;
  try { await post("/_auth/password/set", { password: new FormData(ev.target).get("password") }); ev.target.reset(); say("Password saved.", "ok"); }
  catch (e) { say(e.message, "bad"); }
  btn.disabled = false;
});

$("signOut").addEventListener("click", async () => { try { await post("/_auth/logout"); } catch {} location.replace("/"); });
