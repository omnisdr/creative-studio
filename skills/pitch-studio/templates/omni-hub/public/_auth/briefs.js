// The rep's demos page: briefs sent from Gemini and where each one is. Refreshes every 20 s while the page is open.
const list = document.getElementById("briefList"), box = document.getElementById("briefs");
const CHIP = { received: "Received", planning: "Building", draft: "Ready for you to look at", editing: "Making your change", "needs-fix": "Needs a fix", review: "With your reviewer", changes: "Being updated", denied: "Not going out", live: "Live", failed: "Problem" };

function el(tag, props = {}, kids = []) {
  const n = Object.assign(document.createElement(tag), props);
  for (const k of kids) n.append(k);
  return n;
}

async function load() {
  if (!list || document.hidden) return;
  try {
    const r = await fetch("/_inbox/mine", { credentials: "same-origin", cache: "no-store" });
    if (!r.ok) return;
    const { submissions = [], live = [] } = await r.json();
    for (const d of live) for (const p of document.querySelectorAll(`[data-seen="${CSS.escape(d.id)}"]`)) {
      p.textContent = `${d.seen} ${d.next}`; p.toggleAttribute("data-due", !!d.due); p.hidden = false;
    }
    box.hidden = !submissions.length;
    list.replaceChildren(...submissions.map((s) => {
      const li = el("li", { className: "brief" }, [
        el("b", { textContent: s.business }),
        el("span", { className: "chip", textContent: CHIP[s.status] || s.status }),
        el("p", { textContent: s.status === "live" ? `Sent ${new Date(s.at).toLocaleDateString()}.` : s.status === "draft" ? `Open it, then tell Gemini anything to change, or "send it" when it's right.${s.edits ? ` ${s.edits} change${s.edits > 1 ? "s" : ""} so far.` : ""}` : s.message }),
      ]);
      li.dataset.s = s.status;
      if (s.url) li.append(el("a", { href: s.url, target: "_blank", rel: "noopener", textContent: "Open demo" }));
      else if (s.preview) li.append(el("a", { href: s.preview, target: "_blank", rel: "noopener", textContent: s.status === "editing" ? "Open the last build" : "Open your build" }));
      if (!s.url && !["live", "denied"].includes(s.status))
        li.append(el("a", { href: `/add/${encodeURIComponent(s.id)}`, textContent: s.photos ? `Photos: ${s.photos} · add more` : "Add photos" }));
      return li;
    }));
  } catch { /* offline: try again on the next tick */ }
}

load();
setInterval(load, 20000);
document.addEventListener("visibilitychange", load);
