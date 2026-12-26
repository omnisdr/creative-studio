// Sign-in and one-time set-up for the demo hub. A passkey (Face ID, fingerprint, Touch ID, Windows Hello, device PIN)
// and a password are both always offered; after set-up the page offers whichever one is still off.
import { browserSupportsWebAuthn, startAuthentication, startRegistration } from "./webauthn-browser.js";

// After signing in, stay on the page that asked (connecting Gemini, adding photos); otherwise open the demos page.
const home = () => (location.pathname === "/" ? "/" : location.pathname + location.search);

const $ = (id) => document.getElementById(id);
const card = document.querySelector("main.card");
const join = card.dataset.mode === "join";
const invite = card.dataset.invite;

// Name the unlock the way the device does, so the button says what will happen.
const ua = navigator.userAgent;
const method = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1) ? "Face ID"
  : /Android/.test(ua) ? "fingerprint" : /Macintosh/.test(ua) ? "Touch ID" : /Windows/.test(ua) ? "Windows Hello" : "";
const label = (verb) => method ? `${verb} ${method}` : `${verb} Face ID or fingerprint`;
$("go").querySelector(".lbl").textContent = join ? label("Set up") : label("Sign in with");
if ($("go2")) $("go2").querySelector(".lbl").textContent = label("Add") + " too";
if (!browserSupportsWebAuthn()) for (const b of [$("go"), $("go2")]) if (b) { b.disabled = true; b.title = "This browser can't use passkeys; use your password."; }

const say = (el, text, kind = "") => { el.textContent = text; el.dataset.kind = kind; };
const post = async (path, body) => {
  const r = await fetch(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), credentials: "same-origin" });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(data.error || "Something went wrong. Try again."), { server: true });
  return data;
};
const why = (e, setup) => e.server ? e.message
  : e.name === "NotAllowedError" || e.name === "AbortError" ? "Cancelled. Tap the button to try again."
  : e.name === "InvalidStateError" ? "This device already has your passkey; you can sign in with it."
  : setup ? "Set-up didn't finish. Try again." : "Sign-in didn't finish. Try again.";

async function passkey(btn, msg, withInvite) {
  btn.disabled = true; say(msg, join ? "Follow your device's prompt…" : "Confirm on your device…");
  try {
    if (join) {
      const { flow, options } = await post("/_auth/register/options", withInvite ? { invite } : {});
      await post("/_auth/register/verify", { flow, response: await startRegistration({ optionsJSON: options }) });
    } else {
      const { flow, options } = await post("/_auth/login/options", {});
      await post("/_auth/login/verify", { flow, response: await startAuthentication({ optionsJSON: options }) });
    }
    return true;
  } catch (e) { btn.disabled = false; say(msg, why(e, join), "bad"); return false; }
}

async function password(form, msg, path, body) {
  const btn = form.querySelector("button"); btn.disabled = true; say(msg, "");
  try { await post(path, body); return true; }
  catch (e) { btn.disabled = false; say(msg, why(e, join), "bad"); return false; }
}

// Set-up done with one method: you're signed in; offer the other one (or open the demos).
function offerOther(did) {
  $("step1").hidden = true; $("step2").hidden = false;
  history.replaceState(null, "", "/");
  say($("done"), did === "passkey" ? `${method || "Passkey"} is on.` : "Password is set.", "ok");
  (did === "passkey" ? $("pw2") : $("go2")).hidden = false;
  if (did === "password" && $("go2").disabled) $("go2").hidden = true;
}

$("go").addEventListener("click", async () => {
  if (!(await passkey($("go"), $("msg"), true))) return;
  if (join) offerOther("passkey"); else location.replace(home());
});
$("pw").addEventListener("submit", async (ev) => {
  ev.preventDefault();
  const f = new FormData(ev.target);
  const ok = join
    ? await password(ev.target, $("msg"), "/_auth/password/set", { invite, password: f.get("password") })
    : await password(ev.target, $("msg"), "/_auth/password/login", { email: f.get("email"), password: f.get("password") });
  if (!ok) return;
  if (join) offerOther("password"); else location.replace(home());
});
$("go2")?.addEventListener("click", async () => { if (await passkey($("go2"), $("msg2"), false)) location.replace("/"); });
$("pw2")?.addEventListener("submit", async (ev) => {
  ev.preventDefault();
  if (await password(ev.target, $("msg2"), "/_auth/password/set", { password: new FormData(ev.target).get("password") })) location.replace("/");
});
