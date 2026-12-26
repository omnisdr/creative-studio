/* Client site behaviour: services menu, optional 3D gallery, booking funnel, live call demo. Facts from business.js. */
(function () {
  const { B: BIZ, NOUN, CATS, SERVICES, EXTRAS, svc, slots, book, iso, addDays, fmt12, isClosed } = OD;
  const $ = (s, r = document) => r.querySelector(s);
  const toast = (t) => { const el = $("#toast"); el.textContent = t; el.classList.add("show"); clearTimeout(toast.t); toast.t = setTimeout(() => el.classList.remove("show"), 3600); };
  OD.toast = toast;

  /* ---------- services menu ---------- */
  let tab = Object.keys(CATS)[0];
  const money = (n) => `$${n}`;
  const h = (x) => String(x ?? "").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`); // what a visitor types is text, never page code
  const ARROW = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"/></svg>';
  const phoneFmt = (p) => { const d = String(p || "").replace(/\D/g, "").replace(/^1(?=\d{10}$)/, ""); return d.length === 10 ? `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}` : p; };
  const withStaff = (c) => (c ? [c.staff, c.name].filter(Boolean).join(" · ") : "First available");
  function renderMenu() {
    if (!$("#svcTabs")) return;
    $("#svcTabs").innerHTML = Object.entries(CATS).map(([k, c]) => `<button role="tab" aria-selected="${k === tab}" data-t="${k}">${c.label}</button>`).join("") +
      EXTRAS.map((x) => `<button role="tab" aria-selected="${tab === "x:" + x.id}" data-t="x:${x.id}">${x.tab || x.name}</button>`).join("");
    // Every service is already in the page as served (lib/site-facts.mjs); the tabs only choose which group shows.
    const groups = document.querySelectorAll("#svcMenu [data-group]");
    if (groups.length) { $("#svcMenu").classList.add("tabbed"); groups.forEach((g) => { g.hidden = g.dataset.group !== tab; }); return; }
    const extra = EXTRAS.find((x) => "x:" + x.id === tab);
    if (extra) { $("#svcMenu").innerHTML = `<div class="row extra"><div class="row-main"><h3>${extra.name}</h3>${extra.blurb ? `<small>${extra.blurb}</small>` : ""}</div><span class="p">${money(extra.price)}</span></div>`; return; }
    $("#svcMenu").innerHTML = SERVICES.filter((s) => s.cat === tab).map((s) =>
      `<div class="row"><div class="row-main"><h3>${s.name}</h3><small>${s.mins} min</small></div><span class="p"><small>from</small> ${money(s.price)}</span><button class="row-book" data-book="${s.id}" aria-label="Book ${s.name.replace(/"/g, "&quot;")}"><span>Book</span>${ARROW}</button></div>`).join("");
  }
  if ($("#svcTabs")) $("#svcTabs").addEventListener("click", (e) => { const b = e.target.closest("[data-t]"); if (b) { tab = b.dataset.t; renderMenu(); } });
  renderMenu();

  /* ---------- 3D gallery carousel (optional: runs only when the page has #deckStage with 2+ posts) ---------- */
  (function () {
    const cards = [...document.querySelectorAll("#deckStage .post")], n = cards.length, dots = $("#deckDots");
    if (n < 2) return;
    let cur = 0, timer;
    dots.innerHTML = cards.map(() => "<i></i>").join("");
    function paint() {
      cards.forEach((el, i) => {
        let d = ((i - cur + n + n / 2) % n) - n / 2; // shortest signed distance
        const a = Math.abs(d);
        el.style.transform = `translateX(${d * 34}%) translateZ(${-a * 220}px) rotateY(${d * -32}deg) scale(${1 - a * .06})`;
        el.style.opacity = a > 1.5 ? 0 : a > 0 ? .75 : 1;
        el.style.filter = a ? "brightness(.62) saturate(.85)" : "none";
        el.style.zIndex = 10 - Math.round(a * 2);
        el.setAttribute("aria-hidden", a ? "true" : "false");
      });
      [...dots.children].forEach((d, i) => d.classList.toggle("on", i === cur));
    }
    const go = (i) => { cur = (i + n) % n; paint(); };
    const auto = () => { clearInterval(timer); if (!matchMedia("(prefers-reduced-motion: reduce)").matches) timer = setInterval(() => go(cur + 1), 4800); };
    $("#deckPrev").onclick = () => { go(cur - 1); auto(); };
    $("#deckNext").onclick = () => { go(cur + 1); auto(); };
    cards.forEach((el, i) => el.addEventListener("click", () => { go(i); auto(); }));
    let x0 = null; const st = $("#deckStage");
    st.addEventListener("pointerdown", (e) => { x0 = e.clientX; });
    st.addEventListener("pointerup", (e) => { if (x0 !== null && Math.abs(e.clientX - x0) > 40) { go(cur + (e.clientX < x0 ? 1 : -1)); auto(); } x0 = null; });
    $("#deck").addEventListener("mouseenter", () => clearInterval(timer));
    $("#deck").addEventListener("mouseleave", auto);
    // pointer tilt on the active card
    st.addEventListener("pointermove", (e) => { const el = cards[cur], r = el.getBoundingClientRect(), px = (e.clientX - r.left) / r.width - .5, py = (e.clientY - r.top) / r.height - .5; if (Math.abs(px) > .8 || Math.abs(py) > .8) return; el.style.transition = "transform .15s linear"; el.style.transform = `rotateY(${px * 14}deg) rotateX(${-py * 12}deg) translateZ(40px) scale(1.02)`; el.style.setProperty("--gl", .5 + px + py); });
    st.addEventListener("pointerleave", () => { cards[cur].style.transition = ""; paint(); });
    paint(); auto();
  })();

  if (BIZ.live) return; // a live site books through the business's own system or phone; the rest is the demo's

  /* ---------- booking funnel ---------- */
  const dlg = $("#bookDlg");
  const B = { step: 1, cat: Object.keys(CATS)[0], svc: null, date: null, time: null, name: "", phone: "", email: "", notes: "", done: null };
  const TITLES = ["Choose your service", "Pick a day and time", "Your details", "Confirm"];
  const dLabel = (d) => new Date(d + "T12:00:00").toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" });

  let lastK = null;
  function openBook(id) {
    lastK = null;
    Object.assign(B, { step: 1, svc: null, date: null, time: null, done: null });
    if (id && svc(id)) { B.svc = id; B.cat = svc(id).cat; B.step = 2; }
    renderBook(); if (!dlg.open) dlg.showModal();
  }
  function renderBook() {
    const body = $("#bookBody"), s = B.svc && svc(B.svc);
    const k = B.done ? "done" : B.step;
    if (k !== lastK) { body.dataset.dir = typeof k === "number" && typeof lastK === "number" && k < lastK ? "back" : "fwd"; body.classList.remove("enter"); void body.offsetWidth; body.classList.add("enter"); lastK = k; } else body.classList.remove("enter");
    $("#bookStep").textContent = B.done ? "Booked" : `Step ${B.step} of 4`;
    $("#bookTitle").textContent = B.done ? "You’re on the books" : TITLES[B.step - 1];
    $("#bookProg").style.width = (B.done ? 100 : B.step * 25) + "%";
    $("#bookBack").hidden = B.step === 1 || !!B.done;
    $("#bookSum").textContent = s && !B.done ? `${s.name} · from $${s.price}${B.date && B.time ? " · " + fmt12(B.time) : ""}` : "";
    const next = $("#bookNext");
    next.textContent = B.done ? "Done" : B.step === 4 ? "Confirm booking" : "Continue";
    next.disabled = !B.done && ((B.step === 1 && !B.svc) || (B.step === 2 && !(B.date && B.time)));

    queueMicrotask(() => body.querySelectorAll(".opt,.cats button,.days button").forEach((b, i) => b.style.setProperty("--i", i)));
    if (B.done) {
      const a = B.done, c = OD.CHAIRS.find((x) => x.id === a.chair);
      body.innerHTML = `<div class="done"><div class="tick"><svg viewBox="0 0 24 24" width="30" height="30" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg></div><h3>See you ${dLabel(a.date)}</h3><p class="empty">A confirmation text would go to ${a.phone ? phoneFmt(a.phone) : "your phone"}.</p></div>
        <div class="receipt"><dl><dt>Service</dt><dd>${svc(a.service).name}</dd><dt>When</dt><dd>${dLabel(a.date)} at ${fmt12(a.start)}</dd><dt>With</dt><dd>${withStaff(c)}</dd><dt>Name</dt><dd>${h(a.client)}</dd></dl></div>
        <p class="fine">Demo: open <b>Omni-App</b> at the bottom to see this appointment appear on the ${NOUN} calendar.</p>`;
      return;
    }
    if (B.step === 1) {
      body.innerHTML = `<div class="cats">${Object.entries(CATS).map(([k, c]) => `<button data-cat="${k}" aria-pressed="${B.cat === k}"><b>${c.label}</b><small>${c.blurb}</small></button>`).join("")}</div>
        <div class="opts">${SERVICES.filter((x) => x.cat === B.cat).map((x) => `<button class="opt" data-svc="${x.id}" aria-pressed="${B.svc === x.id}"><span>${x.name}<br><small>${x.mins} min</small></span><b>from $${x.price}</b></button>`).join("")}</div>`;
    } else if (B.step === 2) {
      const days = []; for (let i = 0, d = new Date(); days.length < 14; i++) { d = addDays(new Date(), i); days.push(iso(d)); }
      body.innerHTML = `<div class="days">${days.map((d) => { const dt = new Date(d + "T12:00:00"), closed = isClosed(d); return `<button data-d="${d}" aria-pressed="${B.date === d}" ${closed ? "disabled" : ""}><small>${dt.toLocaleDateString("en-US", { weekday: "short" })}</small><b>${dt.getDate()}</b><small>${closed ? "Closed" : dt.toLocaleDateString("en-US", { month: "short" })}</small></button>`; }).join("")}</div>
        <div id="timesBox"></div>`;
      renderTimes(true);
    } else if (B.step === 3) {
      body.innerHTML = `<form id="detForm" novalidate>
        <div class="field"><label for="fn">Full name</label><input id="fn" name="name" value="${h(B.name)}" autocomplete="name" aria-describedby="fn-err"><span class="err" id="fn-err" data-e="fn"></span></div>
        <div class="two"><div class="field"><label for="ph">Mobile</label><input id="ph" name="tel" type="tel" value="${h(B.phone)}" inputmode="tel" autocomplete="tel" aria-describedby="ph-err"><span class="err" id="ph-err" data-e="ph"></span></div>
        <div class="field"><label for="em">Email <span class="opt-tag">optional</span></label><input id="em" name="email" type="email" value="${h(B.email)}" autocomplete="email" spellcheck="false"></div></div>
        <div class="field"><label for="nt">Anything we should know? <span class="opt-tag">optional</span></label><textarea id="nt" name="notes" rows="3">${h(B.notes)}</textarea></div></form>`;
    } else {
      const c = OD.chairFor(B.svc, B.date, B.time);
      body.innerHTML = `<div class="receipt"><dl><dt>Service</dt><dd>${s.name} · ${s.mins} min</dd><dt>When</dt><dd>${dLabel(B.date)} at ${fmt12(B.time)}</dd><dt>With</dt><dd>${withStaff(c)}</dd><dt>Name</dt><dd>${h(B.name)}</dd><dt>Mobile</dt><dd>${phoneFmt(B.phone)}</dd><dt>Estimate</dt><dd>from $${s.price}, paid in person</dd></dl></div>
        <p class="fine">No card needed. Free cancellation up to 24 hours before.</p>`;
    }
  }
  function renderTimes(anim) {
    const box = $("#timesBox"); if (!box) return;
    if (!B.date) { box.innerHTML = `<p class="empty">Pick a day to see open times.</p>`; return; }
    const list = slots(B.svc, B.date);
    box.innerHTML = list.length ? `<div class="times${anim ? " in" : ""}">${list.map((t, i) => `<button data-t="${t}" style="--i:${i}" aria-pressed="${B.time === t}">${fmt12(t)}</button>`).join("")}</div>` : `<p class="empty">Fully booked that day. Try another.</p>`;
  }
  dlg.addEventListener("click", (e) => {
    if (e.target.closest("[data-close]") || e.target === dlg) return dlg.close();
    const t = e.target.closest("button"); if (!t) return;
    if (t.dataset.cat) { B.cat = t.dataset.cat; B.svc = null; renderBook(); }
    else if (t.dataset.svc) { B.svc = t.dataset.svc; B.date = B.time = null; renderBook(); }
    else if (t.dataset.d) { B.date = t.dataset.d; B.time = null; dlg.querySelectorAll("[data-d]").forEach((b) => b.setAttribute("aria-pressed", b === t)); renderTimes(true); renderBook2(); }
    else if (t.dataset.t && t.closest(".times")) { B.time = t.dataset.t; renderTimes(); renderBook2(); }
  });
  const renderBook2 = () => { $("#bookNext").disabled = !(B.date && B.time); $("#bookSum").textContent = `${svc(B.svc).name}${B.time ? " · " + fmt12(B.time) : ""}`; };
  const keepTyped = () => { if ($("#fn")) Object.assign(B, { name: $("#fn").value.trim(), phone: $("#ph").value.trim(), email: $("#em").value.trim(), notes: $("#nt").value.trim() }); };
  dlg.addEventListener("close", keepTyped);
  $("#bookBack").onclick = () => { keepTyped(); B.step = Math.max(1, B.step - 1); renderBook(); };
  let tapped = 0; // the second half of a double tap must not confirm the next step or close the confirmation
  $("#bookNext").onclick = () => {
    if (Date.now() - tapped < 450) return;
    if (B.done) return dlg.close();
    if (B.step === 3) {
      keepTyped();
      const okName = !!B.name, okPhone = B.phone.replace(/\D/g, "").length >= 10;
      $('[data-e="fn"]').textContent = okName ? "" : "Please enter your name";
      $('[data-e="ph"]').textContent = okPhone ? "" : "Enter a 10-digit mobile number";
      $("#fn").setAttribute("aria-invalid", !okName); $("#ph").setAttribute("aria-invalid", !okPhone);
      if (!okName || !okPhone) return (okName ? $("#ph") : $("#fn")).focus();
    }
    if (B.step === 4) {
      const a = book({ service: B.svc, date: B.date, start: B.time, client: B.name, phone: B.phone, email: B.email, notes: B.notes, source: "web" });
      if (!a) { B.step = 2; B.time = null; renderBook(); return toast("That time was just taken. Pick another."); }
      B.done = a; tapped = Date.now(); renderBook(); return toast("New booking added to the Omni-App calendar");
    }
    B.step++; tapped = Date.now(); renderBook();
  };
  document.addEventListener("click", (e) => {
    const b = e.target.closest("[data-book]"); if (b) { e.preventDefault(); openBook(b.dataset.book); }
    const c = e.target.closest("[data-call]"); if (c) openCall();
  });

  /* ---------- call demo ---------- */
  const cd = $("#callDlg"), chat = $("#chat"), orb = $("#orb");
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  let call = null, rec = null, active = false, muted = false, t0 = 0, tick = null, speaking = false, ended = false;
  const setState = (txt, cls) => { $("#callState").textContent = txt; orb.className = "orb big " + (cls || "idle"); };
  const addMsg = (who, text, live) => { let el = live && chat.querySelector(".live"); if (!el) { el = document.createElement("div"); chat.append(el); } el.className = "msg " + who + (live ? " live" : ""); el.textContent = text; chat.scrollTop = chat.scrollHeight; return el; };

  /* Voice: rank the browser's neural voices first. Edge ships Microsoft "Online (Natural)" voices,
     Safari has Enhanced/Premium voices, Chrome has Google voices. Robotic legacy voices come last. */
  let VOICE = null;
  const RANK = [/ava.*natural|ava.*online/i, /emma.*natural|emma.*online/i, /jenny.*natural|jenny.*online/i, /aria.*natural|aria.*online/i,
    /(online|natural).*english|english.*(online|natural)/i, /(premium|enhanced)/i, /google us english/i, /samantha/i, /google uk english female/i];
  const BAD = /zira|david|mark|hazel|george|espeak|fred|albert|bad news|bells|boing|bubbles|cellos|whisper|zarvox|trinoids|organ|jester|superstar/i;
  function pickVoice() {
    if (VOICE) return VOICE;
    const all = speechSynthesis.getVoices().filter((x) => /^en(-|_|$)/i.test(x.lang) && !BAD.test(x.name));
    for (const r of RANK) { const v = all.find((x) => r.test(x.name) && /en-us/i.test(x.lang)) || all.find((x) => r.test(x.name)); if (v) return (VOICE = v); }
    return (VOICE = all.find((x) => /en-us/i.test(x.lang)) || all[0] || null);
  }
  const voicesReady = new Promise((res) => {
    if (!("speechSynthesis" in window)) return res();
    if (speechSynthesis.getVoices().length) return res();
    speechSynthesis.addEventListener("voiceschanged", () => res(), { once: true });
    setTimeout(res, 1500);
  });
  /* Neural voice from /api/tts (Workers AI). Each sentence is fetched while the previous one plays.
     If the endpoint fails, the browser voice takes over for the rest of the call. */
  let neural = true, audio = null;
  const ttsFetch = (t) => fetch("api/tts", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ text: t }) })
    .then((r) => { if (!r.ok) throw new Error("tts " + r.status); return r.blob(); });
  function stopVoice() { if (audio) { audio.pause(); audio = null; } if ("speechSynthesis" in window) speechSynthesis.cancel(); }
  function speak(text, cb) {
    stopVoice(); speaking = true; setState("Speaking", "speak");
    // Spoken form only (business.js "say": {"Written": "Spoken"}). The chat bubble keeps the real spelling.
    const spoken = Object.entries(BIZ.say || {}).reduce((t, [w, v]) => t.replace(new RegExp("\\b" + w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "\\b", "gi"), v), text);
    const parts = spoken.length <= 380 ? [spoken] : (spoken.match(/[^.!?]+[.!?]*/g) || [spoken]).map((x) => x.trim()).filter(Boolean);
    const done = () => { clearInterval(barge); if (!speaking) return; speaking = false; cb && cb(); };
    // Barge-in: if the caller talks over the assistant, stop and listen.
    let loudMs = 0; const barge = setInterval(() => {
      if (!speaking) return clearInterval(barge);
      if (!meter || muted) return;
      loudMs = level() > 0.05 ? loudMs + 50 : 0;
      if (loudMs >= 350) { clearInterval(barge); speaking = false; stopVoice(); listen(); }
    }, 50);
    if (!neural) return speakBrowser(parts, done);
    let i = 0, pending = ttsFetch(parts[0]);
    const playNext = () => {
      if (!speaking) return;
      if (i >= parts.length) return done();
      const cur = pending; i++;
      pending = i < parts.length ? ttsFetch(parts[i]) : null;
      cur.then((blob) => {
        if (!speaking) return;
        const src = URL.createObjectURL(blob); audio = new Audio(src);
        audio.onended = () => { URL.revokeObjectURL(src); playNext(); };
        audio.onerror = () => { neural = false; speakBrowser(parts.slice(i - 1), done); };
        return audio.play();
      }).catch(() => { neural = false; speakBrowser(parts.slice(i - 1), done); });
    };
    playNext();
  }
  function speakBrowser(parts, done) {
    if (!("speechSynthesis" in window)) return done();
    voicesReady.then(() => {
      let i = 0;
      const nextPart = () => {
        if (i >= parts.length || !speaking) return done();
        const u = new SpeechSynthesisUtterance(parts[i++]); const v = pickVoice();
        if (v) { u.voice = v; u.lang = v.lang; }
        u.rate = v && /natural|online|premium|enhanced/i.test(v.name) ? 1.0 : 0.97; u.pitch = 1.0;
        u.onend = nextPart; u.onerror = done;
        speechSynthesis.speak(u);
      };
      nextPart();
    });
  }
  /* Ears: the mic is recorded in the page and each utterance is sent to /api/stt (Deepgram Nova-3 on
     Workers AI, with the business name boosted). A small level meter finds where the caller stops talking.
     If recording or the endpoint fails, the browser's own recognizer takes over. */
  const MR = window.MediaRecorder && navigator.mediaDevices && navigator.mediaDevices.getUserMedia;
  let serverEars = !!MR, mic = null, actx = null, meter = null, recMR = null, vadTimer = null;
  async function openMic() {
    if (mic) return true;
    try {
      mic = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 } });
      actx = new (window.AudioContext || window.webkitAudioContext)();
      const src = actx.createMediaStreamSource(mic); meter = actx.createAnalyser(); meter.fftSize = 1024; src.connect(meter);
      return true;
    } catch (e) {
      if (e && (e.name === "NotAllowedError" || e.name === "SecurityError")) micBlocked(); else serverEars = false;
      return false;
    }
  }
  function closeMic() { stopRec(); if (mic) mic.getTracks().forEach((t) => t.stop()); mic = null; if (actx) actx.close().catch(() => {}); actx = meter = null; }
  function stopRec(discard) { clearInterval(vadTimer); vadTimer = null; if (recMR) { recMR.discard = !!discard; if (recMR.state !== "inactive") recMR.stop(); } recMR = null; }
  function micBlocked() { muted = true; $("#callNote").textContent = "Mic blocked, so type your side below. Everything else works the same."; setState("Your turn: type below", "idle"); }
  const level = () => { const d = new Float32Array(meter.fftSize); meter.getFloatTimeDomainData(d); let s = 0; for (const v of d) s += v * v; return Math.sqrt(s / d.length); };
  async function listenServer() {
    if (!(await openMic())) return serverEars ? undefined : listenBrowser();
    if (!active || ended || speaking || muted) return;
    if (actx.state === "suspended") actx.resume().catch(() => {});
    const type = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg;codecs=opus"].find((t) => MediaRecorder.isTypeSupported(t)) || "";
    const r = new MediaRecorder(mic, type ? { mimeType: type } : undefined), chunks = [];
    recMR = r;
    r.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    let floor = 0.004, heard = 0, quiet = 0, t = 0;
    r.onstop = () => {
      if (r.discard || !heard) { if (!r.discard && active && !speaking && !muted && !ended) setTimeout(listen, 150); return; }
      const blob = new Blob(chunks, { type: r.mimeType || type || "audio/webm" });
      setState("Thinking", "speak"); addMsg("caller", "...", true);
      fetch("api/stt", { method: "POST", headers: { "content-type": blob.type }, body: blob })
        .then((x) => { if (!x.ok) throw new Error("stt " + x.status); return x.json(); })
        .then((j) => { const l = chat.querySelector(".live"); if (l) l.remove(); const txt = (j.text || "").trim(); if (txt) handle(txt); else listen(); })
        .catch(() => { const l = chat.querySelector(".live"); if (l) l.remove(); serverEars = false; closeMic(); listen(); });
    };
    r.start(250);
    // Calibrate to the room for the first 300 ms, then: speech = level well above the floor.
    vadTimer = setInterval(() => {
      if (!meter) return;
      const v = level(); t += 50;
      if (t <= 300) { floor = Math.max(floor, v); return; }
      const loud = v > Math.max(0.012, floor * 2.5);
      if (loud) { heard += 50; quiet = 0; } else if (heard >= 150) quiet += 50;
      if (heard >= 150 && quiet >= 700) stopRec();          // caller finished a sentence
      else if (t >= 15000 && heard) stopRec();               // long turn: send what we have
      else if (!heard && t >= 10000) stopRec();              // silence: restart quietly
    }, 50);
  }
  function listen() {
    if (!active || ended || speaking) return;
    setState("Listening", "listen");
    if (muted) return setState("Your turn: type below", "idle");
    if (serverEars) return listenServer();
    listenBrowser();
  }
  function listenBrowser() {
    if (!SR || muted) return setState("Your turn: type below", "idle");
    try {
      rec = new SR(); rec.lang = "en-US"; rec.interimResults = true; rec.continuous = false;
      rec.onresult = (e) => { const r = e.results[e.results.length - 1]; const txt = r[0].transcript; if (r.isFinal) { const l = chat.querySelector(".live"); if (l) l.remove(); handle(txt); } else addMsg("caller", txt, true); };
      rec.onerror = (e) => { if (e.error === "not-allowed" || e.error === "service-not-allowed") micBlocked(); };
      rec.onend = () => { if (active && !speaking && !muted && !ended) setTimeout(listen, 250); };
      rec.start();
    } catch (e) { setState("Your turn: type below", "idle"); }
  }
  function aiSay(text) { addMsg("ai", text); speak(text, () => { if (ended) return finish(); listen(); }); }
  function handle(text) {
    if (!text.trim() || !active) return;
    if (rec) try { rec.abort(); } catch (e) {}
    stopRec(true);
    addMsg("caller", text); setState("Thinking", "speak"); call.reply(text);
  }
  function startCall() {
    chat.innerHTML = ""; ended = false; active = true; muted = false; t0 = Date.now();
    call = ODCall({ onAI: (t) => aiSay(t), onEnd: () => { ended = true; } });
    $("#callStart").hidden = true; $("#callEnd").hidden = false; $("#micBtn").hidden = !(SR || MR); $("#micBtn").textContent = "Mute mic";
    $("#callNote").textContent = (SR || MR) ? "Speak naturally, or type below. Allow the mic when your browser asks." : "Voice input needs Chrome or Edge. Type your side below and the assistant will still speak.";
    tick = setInterval(() => { const s = Math.floor((Date.now() - t0) / 1000); $("#callTimer").textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; }, 500);
    setState("Connecting", "idle"); setTimeout(() => call.open(), 600);
  }
  function finish() {
    if (!active) return; active = false;
    clearInterval(tick); try { rec && rec.abort(); } catch (e) {} closeMic(); speaking = false; stopVoice();
    call.finish(Math.max(1, Math.round((Date.now() - t0) / 1000)));
    setState("Call ended", "idle"); $("#callEnd").hidden = true; $("#micBtn").hidden = true; $("#callStart").hidden = false; $("#callStart").textContent = "Call again";
    $("#callNote").textContent = "Logged in the Omni-App call log, with transcript and outcome.";
    toast("Call saved to the Omni-App call log");
  }
  function openCall() { if (!cd.open) { chat.innerHTML = ""; $("#callStart").hidden = false; $("#callStart").textContent = "Start call"; $("#callEnd").hidden = $("#micBtn").hidden = true; $("#callTimer").textContent = "0:00"; $("#callNote").textContent = "A live demo. The assistant books real slots on the demo calendar."; setState("Ready", "idle"); cd.showModal(); } }
  $("#callNotice").textContent = OD.notice; // beside the Start button, before any sound is sent
  $("#callStart").onclick = startCall;
  $("#callEnd").onclick = () => { ended = true; call.reply("goodbye"); };
  $("#micBtn").onclick = () => { muted = !muted; $("#micBtn").textContent = muted ? "Unmute mic" : "Mute mic"; if (muted) { try { rec && rec.abort(); } catch (e) {} stopRec(true); setState("Your turn: type below", "idle"); } else listen(); };
  $("#sayForm").onsubmit = (e) => { e.preventDefault(); const i = $("#sayInput"); if (!active) return; if (speaking) { speaking = false; stopVoice(); } handle(i.value); i.value = ""; };
  cd.addEventListener("click", (e) => { if (e.target.closest("[data-close]") || e.target === cd) cd.close(); });
  cd.addEventListener("close", () => { if (active) { ended = true; finish(); } speaking = false; stopVoice(); });
  OD.openBook = openBook; OD.openCall = openCall;
})();
