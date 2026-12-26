// Added to the user's page while they look at it, never to the file. Lets them change marked words, or point at a spot.
(() => {
  if (window.top === window) return;
  const tell = (m) => parent.postMessage({ studio: 1, ...m }, "*");
  const tidy = (s) => (s || "").replace(/\s+/g, " ").trim();
  const where = (el) => {
    if (el.id) return "#" + CSS.escape(el.id);
    const out = [];
    for (let e = el; e && e !== document.body && out.length < 4; e = e.parentElement) {
      if (e.id) { out.unshift("#" + CSS.escape(e.id)); break; }
      const same = [...(e.parentElement?.children || [])].filter((x) => x.tagName === e.tagName), c = [...e.classList].slice(0, 2).map((x) => "." + CSS.escape(x)).join("");
      out.unshift(e.tagName.toLowerCase() + c + (same.length > 1 ? `:nth-of-type(${same.indexOf(e) + 1})` : ""));
    }
    return out.join(" > ") || "body";
  };
  let mode = "", layer, pins = [];
  const size = () => ({ w: Math.max(document.documentElement.scrollWidth, innerWidth), h: Math.max(document.documentElement.scrollHeight, innerHeight) });
  function draw() {
    layer ??= document.documentElement.appendChild(Object.assign(document.createElement("div"), { id: "studio-pins" }));
    const s = size(); layer.style.cssText = `all:initial;position:absolute;left:0;top:0;width:0;height:0;z-index:2147483647`;
    layer.replaceChildren(...pins.map((p) => {
      const b = document.createElement("button"); b.type = "button"; b.textContent = p.n; b.title = p.text;
      b.style.cssText = `all:initial;position:absolute;left:${p.x * s.w - 14}px;top:${p.y * s.h - 14}px;width:28px;height:28px;border-radius:50% 50% 50% 4px;background:${p.on ? "#111" : "#d9480f"};color:#fff;font:600 13px/28px system-ui,sans-serif;text-align:center;cursor:pointer;box-shadow:0 0 0 2px #fff,0 3px 10px #0006`;
      b.onclick = (e) => { e.stopPropagation(); tell({ type: "open", id: p.id }); };
      return b;
    }));
  }
  function words() {
    const marked = [...document.querySelectorAll("[data-edit]")], list = marked.length ? marked : [...document.querySelectorAll("h1,h2,h3,p,button,a")].filter((e) => { const t = tidy(e.textContent); return t && t.length < 220 && !e.querySelector("h1,h2,h3,p,button,a,img,svg,video,input") && e.getClientRects().length; }).slice(0, 24);
    for (const e of list) {
      const was = tidy(e.innerText), what = e.dataset.edit || where(e);
      e.setAttribute("contenteditable", "plaintext-only"); if (e.contentEditable !== "plaintext-only") e.contentEditable = "true";
      e.spellcheck = true; e.style.outlineOffset = "4px"; e.style.cursor = "text";
      e.addEventListener("focus", () => { e.style.outline = "2px solid #d9480f"; }); e.addEventListener("blur", () => { e.style.outline = ""; });
      e.addEventListener("input", () => tell({ type: "words", what, was, now: tidy(e.innerText) }));
      e.addEventListener("keydown", (k) => { if (k.key === "Enter") { k.preventDefault(); e.blur(); } if (k.key === "Escape") e.blur(); });
    }
    addEventListener("click", (e) => { if (e.target.closest("a,button,[type=submit]")) e.preventDefault(); }, true);
    tell({ type: "editable", count: list.length });
  }
  addEventListener("click", (e) => {
    if (mode !== "point" || e.target.closest?.("#studio-pins")) return;
    e.preventDefault(); e.stopImmediatePropagation();
    const s = size(), el = e.target.closest?.("*") || document.body, pic = el.closest("img,svg,video");
    tell({ type: "point", x: (e.clientX + scrollX) / s.w, y: (e.clientY + scrollY) / s.h, target: where(pic || el), words: tidy(pic?.getAttribute("alt") || (el.children.length > 6 ? "" : el.innerText)).slice(0, 160) });
  }, true);
  for (const k of ["pointerdown", "mousedown", "submit"]) addEventListener(k, (e) => { if (mode === "point" && !e.target.closest?.("#studio-pins")) { e.stopImmediatePropagation(); if (k !== "pointerdown") e.preventDefault(); } }, true);
  addEventListener("message", (e) => {
    if (e.source !== parent || !e.data?.studio) return;
    const m = e.data;
    if (m.type === "mode") { mode = m.mode; document.documentElement.style.cursor = mode === "point" ? "crosshair" : ""; if (m.mode === "words") words(); }
    if (m.type === "pins") { pins = m.pins; draw(); }
    if (m.type === "goto") { const s = size(); scrollTo({ top: Math.max(0, m.y * s.h - innerHeight / 2), behavior: matchMedia("(prefers-reduced-motion:reduce)").matches ? "auto" : "smooth" }); }
  });
  addEventListener("resize", () => layer && draw()); addEventListener("load", () => layer && draw());
  tell({ type: "ready" });
})();
