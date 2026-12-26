const $ = (q, r = document) => r.querySelector(q), main = $("#main");
const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids.filter((k) => k != null && k !== false)); return n; };
const say = (t) => { $("#say").textContent = t; clearTimeout(say.t); say.t = setTimeout(() => ($("#say").textContent = ""), 4000); };
const post = async (p, b) => { const r = await fetch(p, { method: "POST", body: JSON.stringify(b) }).catch(() => null); if (!r) throw new Error("This page has stopped. Go back to the chat."); const j = await r.json(); if (!r.ok) throw new Error(j.error); return j; };
const clock = (t) => `${Math.floor(t / 60)}:${(t % 60).toFixed(1).padStart(4, "0")}`;
const S = await (await fetch("/api/state")).json();
$("#ask").textContent = S.ask; document.title = S.ask;
let view = "computer", frames = new Map(); // iframe window -> handler
addEventListener("message", (e) => { if (e.origin === S.side && e.data?.studio) frames.get(e.source)?.(e.data); });
const tell = (frame, m) => frame.contentWindow?.postMessage({ studio: 1, ...m }, S.side);
const thanks = (t) => { main.replaceChildren(el("div", { className: "thanks" }, el("div", {}, el("h2", { textContent: "Got it, thank you." }), el("p", { className: "soft", textContent: t })))); $("#views").hidden = true; $("#ask").textContent = "All done"; };
const pages = S.items.some((i) => i.kind === "page" && !i.w);
$("#views").hidden = !pages;
let onView = () => {};
for (const b of document.querySelectorAll("#views button")) b.onclick = () => { view = b.dataset.view; for (const x of document.querySelectorAll("#views button")) x.setAttribute("aria-pressed", x === b); onView(); };

if (S.mode === "pick") pick(); else point();

function pick() {
  let chosen = null; const words = S.items.map(() => new Map()), cards = [];
  const box = el("div", { className: "options" });
  const why = el("textarea", { id: "why", placeholder: "What you liked, or what is missing. A few words is plenty." });
  const go = el("button", { className: "go", type: "button", textContent: "Use this one", disabled: true });
  const none = el("button", { className: "plain", type: "button", textContent: "None of these" });
  const choose = (n) => { chosen = n; cards.forEach((c, i) => { c.card.classList.toggle("on", i === n); c.btn.textContent = i === n ? "Chosen" : "Choose this"; c.btn.setAttribute("aria-pressed", i === n); }); go.disabled = false; go.textContent = `Use "${S.items[n].title}"`; };
  for (const it of S.items) {
    const fit = el("div", { className: "fit" }), btn = el("button", { type: "button", textContent: "Choose this", onclick: () => choose(it.n) }), hint = el("p", { className: "soft", hidden: true, textContent: "Click any words in it to change them." });
    btn.setAttribute("aria-pressed", "false"); btn.setAttribute("aria-label", `Choose ${it.title}`);
    let size = () => {};
    if (it.kind === "page") {
      const f = el("iframe", { src: it.src, title: it.title }); f.setAttribute("sandbox", "allow-scripts allow-same-origin"); fit.append(f);
      size = () => { const w = it.w || (view === "phone" ? 390 : 1280), h = it.h || (view === "phone" ? 780 : 860), k = fit.clientWidth / w; f.style.width = `${w}px`; f.style.height = `${h}px`; f.style.transform = `scale(${k})`; fit.style.height = `${h * k}px`; };
      f.onload = () => frames.set(f.contentWindow, (m) => {
        if (m.type === "ready") return;
        if (m.type === "editable") hint.hidden = !m.count;
        if (m.type === "words") { if (m.now === m.was) words[it.n].delete(m.what); else words[it.n].set(m.what, { what: m.what, was: m.was, now: m.now }); if (chosen !== it.n) choose(it.n); }
      }) && tell(f, { type: "mode", mode: "words" });
    } else fit.append(it.kind === "film" ? el("video", { src: it.src, controls: true, playsInline: true, preload: "metadata" }) : el("img", { src: it.src, alt: it.title }));
    const card = el("article", { className: "option" }, fit, el("div", { className: "text" }, el("h2", { textContent: it.title }), it.why && el("p", { textContent: it.why }), hint, btn));
    cards.push({ card, btn, size }); box.append(card);
  }
  const done = async (n) => { try { await post("/api/finish", { n, why: why.value, words: n === null ? [] : [...words[n].values()] }); thanks("Go back to the chat. Work carries on from there."); } catch (e) { say(e.message); } };
  go.onclick = () => done(chosen); none.onclick = () => (why.value.trim() ? done(null) : (say("Say in a few words what is missing."), why.focus()));
  main.append(box, el("section", { className: "end" }, el("label", { htmlFor: "why", textContent: "Why? (this helps next time)" }), why, el("div", { className: "row" }, none, go)));
  onView = () => { box.classList.toggle("tall", view === "phone" || S.items.every((i) => i.h > i.w)); cards.forEach((c) => c.size()); };
  onView(); new ResizeObserver(() => cards.forEach((c) => c.size())).observe(box);
}

function point() {
  let now = S.items[0], list = S.comments, draft = null, on = null, frame = null, film = null, using = false;
  const tabs = el("div", { className: "tabs" }), stage = el("div", { className: "view" }), bar = el("div", { className: "film", hidden: true }), top = el("div", { className: "top new" }), ol = el("ol"), finish = el("button", { className: "go", type: "button" });
  const mine = () => list.filter((c) => c.n === now.n || c.item === now.name || c.item === now.title);
  const live = () => mine().filter((c) => c.x !== undefined && c.status !== "accepted" && (!film || c.t === undefined || Math.abs(c.t - film.currentTime) < 0.75) && (now.kind !== "page" || now.w || !c.view || c.view === view));
  const number = (c) => list.indexOf(c) + 1;
  function pins() {
    const p = (using ? [] : live()).map((c) => ({ id: c.id, n: number(c), x: c.x, y: c.y, text: c.text, on: c.id === on })); if (draft?.x !== undefined) p.push({ id: "new", n: "+", x: draft.x, y: draft.y, text: "New", on: true });
    if (frame) return tell(frame, { type: "pins", pins: p });
    const hold = $(".hold", stage); if (!hold) return; hold.querySelectorAll(".pin").forEach((n) => n.remove());
    for (const q of p) { const b = el("button", { type: "button", className: `pin${q.on ? " on" : ""}`, textContent: q.n, title: q.text, onclick: (e) => { e.stopPropagation(); if (q.id !== "new") pickNote(q.id); } }); b.style.left = `${q.x * 100}%`; b.style.top = `${q.y * 100}%`; b.setAttribute("aria-label", `Comment ${q.n}: ${q.text}`); hold.append(b); }
  }
  function pickNote(id) { on = id; const c = list.find((x) => x.id === id); if (film && c.t !== undefined) { film.pause(); film.currentTime = c.t; } if (frame && c.y !== undefined) tell(frame, { type: "goto", y: c.y }); notes(); pins(); $("li.on", ol)?.scrollIntoView({ block: "nearest" }); }
  function start(d) { draft = d; on = null; film?.pause(); composer(); pins(); $("textarea", top).focus(); }
  function composer() {
    if (!draft) {
      const use = frame && el("button", { type: "button", textContent: using ? "Back to pointing" : "Use the page normally", onclick: () => { using = !using; tell(frame, { type: "mode", mode: using ? "" : "point" }); composer(); pins(); } });
      top.replaceChildren(el("p", { style: "margin:0", textContent: using ? "The page works as normal now." : film ? "Pause where something is off, then click on it." : "Click on anything you'd change." }), el("div", { className: "row", style: "justify-content:flex-start" }, use, el("button", { type: "button", textContent: "Comment on the whole thing", onclick: () => start({}) }))); return;
    }
    const box = el("textarea", { placeholder: "What would you change?" }); box.setAttribute("aria-label", "What would you change?");
    const save = async () => { try { const r = await post("/api/comment", { n: now.n, ...draft, view: now.kind === "page" && !now.w ? view : "", text: box.value }); list = r.comments; draft = null; composer(); notes(); pins(); } catch (e) { say(e.message); } };
    box.onkeydown = (e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) save(); if (e.key === "Escape") { draft = null; composer(); pins(); } };
    top.replaceChildren(el("strong", { textContent: draft.words ? `On "${draft.words.slice(0, 60)}"` : draft.t !== undefined ? `At ${clock(draft.t)}` : draft.x !== undefined ? "On this spot" : "On the whole thing" }), box, el("div", { className: "row" }, el("button", { className: "plain", type: "button", textContent: "Cancel", onclick: () => { draft = null; composer(); pins(); } }), el("button", { className: "go", type: "button", textContent: "Add comment", onclick: save })));
  }
  const NAMES = { open: "Waiting", claimed: "Being worked on", reopened: "Waiting again", done: "Changed. Is it right?", accepted: "You're happy with this" };
  function notes() {
    const act = async (b) => { try { list = (await post("/api/move", b)).comments; notes(); pins(); } catch (e) { say(e.message); } };
    ol.replaceChildren(...mine().map((c) => {
      const li = el("li", { className: c.id === on ? "on" : "" }), place = c.t !== undefined ? `at ${clock(c.t)}` : c.words ? `"${c.words.slice(0, 40)}"` : c.x !== undefined ? "show me" : "";
      li.append(el("div", { className: "row", style: "justify-content:space-between" }, el("strong", { textContent: number(c) }), el("span", { className: `state ${c.status}`, textContent: NAMES[c.status] })), el("p", { textContent: c.text }), place && el("button", { type: "button", className: "where", textContent: place, onclick: () => pickNote(c.id) }));
      if (c.note) li.append(el("p", { className: "soft", textContent: c.status === "done" ? `What changed: ${c.note}` : c.note }));
      if (c.pics.length) li.append(el("div", { className: "ba" }, ...c.pics.map((k) => el("figure", {}, el("img", { src: `/shot/${c.id}/${k}?${c.history.length}`, alt: `${k}` }), el("figcaption", { textContent: k === "before" ? "Before" : "After" })))));
      if (c.status === "done") li.append(el("div", { className: "row" }, el("button", { type: "button", textContent: "Yes, that's right", onclick: () => act({ id: c.id, do: "accept" }) }), el("button", { type: "button", className: "plain", textContent: "Not yet", onclick: () => { const t = el("textarea", { placeholder: "What is still off?" }); t.setAttribute("aria-label", "What is still off?"); li.append(t, el("button", { type: "button", textContent: "Send back", onclick: () => act({ id: c.id, do: "reopen", note: t.value }) })); t.focus(); } })));
      if (c.status === "open") li.append(el("div", { className: "row" }, el("button", { type: "button", className: "plain", textContent: "Remove", onclick: () => act({ id: c.id, do: "withdraw" }) })));
      return li;
    })); if (!mine().length) ol.append(el("p", { className: "soft", style: "margin:.4rem", textContent: "No comments yet." }));
    const n = list.filter((c) => ["open", "reopened", "claimed"].includes(c.status)).length; finish.textContent = n ? `Send ${n} comment${n > 1 ? "s" : ""}` : list.some((c) => c.status === "done") ? "Finish for now" : "Looks good, nothing to change";
  }
  function open(it) {
    now = it; draft = null; on = null; film = frame = null; using = false; frames.clear(); bar.hidden = true;
    for (const b of tabs.children) b.setAttribute("aria-pressed", +b.dataset.n === it.n);
    if (it.kind === "page") {
      frame = el("iframe", { src: it.src, title: it.title }); frame.setAttribute("sandbox", "allow-scripts allow-same-origin allow-forms"); if (it.w) frame.style.cssText = `width:${it.w}px;height:${it.h}px`; const f = frame; stage.replaceChildren(f);
      f.onload = () => { frames.set(f.contentWindow, (m) => { if (m.type === "point") start({ x: m.x, y: m.y, target: m.target, words: m.words }); if (m.type === "open") pickNote(m.id); if (m.type === "ready") { tell(f, { type: "mode", mode: using ? "" : "point" }); pins(); } }); tell(f, { type: "mode", mode: using ? "" : "point" }); pins(); };
    } else {
      const m = it.kind === "film" ? (film = el("video", { src: it.src, playsInline: true, preload: "auto" })) : el("img", { src: it.src, alt: it.title }), hold = el("div", { className: "hold" }, m);
      hold.onclick = (e) => { const r = hold.getBoundingClientRect(); start({ x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height, ...(film ? { t: film.currentTime } : {}) }); };
      stage.replaceChildren(hold);
      if (film) {
        const v = film, play = el("button", { type: "button", textContent: "Play", onclick: () => (v.paused ? v.play() : v.pause()) }), r = el("input", { type: "range", min: 0, max: 1000, value: 0 }), o = el("output", { textContent: "0:00.0" }); r.setAttribute("aria-label", "Place in the film");
        r.oninput = () => { v.pause(); v.currentTime = r.value / 1000 * v.duration; }; v.onplay = v.onpause = () => { play.textContent = v.paused ? "Play" : "Pause"; };
        v.ontimeupdate = v.onloadedmetadata = v.onseeked = () => { r.value = v.currentTime / v.duration * 1000 || 0; o.textContent = `${clock(v.currentTime)} / ${clock(v.duration || 0)}`; pins(); };
        bar.replaceChildren(play, r, o); bar.hidden = false;
      }
    }
    stage.classList.toggle("phone", it.kind === "page" && !it.w && view === "phone"); $("#views").hidden = it.kind !== "page" || !!it.w; composer(); notes(); pins();
  }
  if (S.items.length > 1) tabs.append(...S.items.map((it) => { const b = el("button", { type: "button", textContent: it.title, onclick: () => open(it) }); b.dataset.n = it.n; return b; })); else tabs.hidden = true;
  onView = () => { stage.classList.toggle("phone", now.kind === "page" && !now.w && view === "phone"); pins(); };
  finish.onclick = async () => { if (draft && $("textarea", top)?.value.trim()) return say("Add or cancel the comment you're writing first."); try { await post("/api/finish", {}); thanks(list.some((c) => ["open", "reopened", "claimed"].includes(c.status)) ? "Your comments are in. Go back to the chat." : "Go back to the chat."); } catch (e) { say(e.message); } };
  main.append(el("div", { className: "desk" }, el("div", { className: "board" }, tabs, stage, bar), el("aside", { className: "notes" }, top, ol, el("div", { className: "foot" }, finish))));
  open(now);
}
