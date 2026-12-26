/* Omni-App lite: the owner's side of the same store. Today, the station calendar, the call log and the
   voice receptionist page. Toggled over the client site by the bottom switch (the "reversible" demo).
   Hooks the reel and tests rely on: #omni, #swOmni/#swSite, #oNav [data-tab], #oMain [data-day="1"],
   ".blk fresh" on a just-booked block, and the #omni hash. Markup for the shell lives in index.html;
   everything inside #oMain and #oDrawer is rendered here. */
(function () {
  const { B, NOUN, CHAIRS, CATS, SERVICES, svc, load, iso, addDays, toMin, fromMin, fmt12, OPEN, CLOSE, isClosed } = OD;
  const $ = (s, r = document) => r.querySelector(s);
  const omni = $("#omni"), main = $("#oMain"), drawer = $("#oDrawer"), nav = $("#oNav");
  let tab = "home", day = iso(new Date()), callFilter = "all", opener = null;
  const ROW = 48; // px per 30 min
  const Noun = NOUN.charAt(0).toUpperCase() + NOUN.slice(1);
  const Nouns = Noun + (CHAIRS.length === 1 ? "" : "s"), nouns = NOUN + (CHAIRS.length === 1 ? "" : "s");
  const SHORT = B.short || B.name;
  const TONE = Object.fromEntries(Object.keys(CATS).map((k, i) => [k, "t" + (i % 4)]));
  const OUT = { Booked: "g", Answered: "", "Message taken": "a", Abandoned: "r" };
  const SRC = { voice: ["Voice AI", "v"], web: ["Website", ""], "walk-in": ["Walk-in", "a"] };
  const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const ago = (t) => { const m = Math.round((Date.now() - t) / 60000); return m < 1 ? "just now" : m < 60 ? m + " min ago" : m < 1440 ? Math.round(m / 60) + " h ago" : Math.round(m / 1440) + " d ago"; };
  const dur = (s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
  const dLabel = (d, o = { weekday: "long", month: "short", day: "numeric" }) => new Date(d + "T12:00:00").toLocaleDateString("en-US", o);
  const station = (id) => CHAIRS.find((c) => c.id === id) || { name: id, staff: "" };
  const src = (a) => SRC[a.source] || SRC.web;
  const nowMin = () => { const n = new Date(); return n.getHours() * 60 + n.getMinutes(); };
  const live = (list) => list.filter((a) => a.status !== "cancelled");
  const onDay = (s, d) => live(s.appts).filter((a) => a.date === d).sort((a, b) => a.start.localeCompare(b.start) || String(a.chair).localeCompare(String(b.chair), undefined, { numeric: true }));
  const bookedAt = (a) => { const m = /^a(\d{13})/.exec(a.id); return m ? +m[1] : 0; };
  const caller = (c) => (c.name && c.name !== "Unknown" ? c.name : c.from || "Unknown caller");
  const nextOpenDay = (d) => { let x = new Date(d + "T12:00:00"); for (let i = 0; i < 8 && isClosed(iso(x)); i++) x = addDays(x, 1); return iso(x); };

  /* Icons: one stroke family (24px grid, 1.75 stroke, round caps), drawn for this kit. */
  const P = {
    home: '<path d="M4 11.5 12 5l8 6.5"/><path d="M6 10v9h12v-9"/><path d="M10 19v-5h4v5"/>',
    cal: '<rect x="4" y="5.5" width="16" height="14" rx="2.5"/><path d="M4 10h16M8.5 3.5v4M15.5 3.5v4"/>',
    calls: '<path d="M6.6 4.5h2.6l1.4 3.6-1.9 1.3a10 10 0 0 0 5.9 5.9l1.3-1.9 3.6 1.4v2.6a1.6 1.6 0 0 1-1.7 1.6A15 15 0 0 1 5 6.2a1.6 1.6 0 0 1 1.6-1.7Z"/>',
    voice: '<path d="M4 12h1.5M8 8.5v7M12 5v14M16 8.5v7M19.5 12H20"/>',
    sun: '<circle cx="12" cy="12" r="3.6"/><path d="M12 3v1.8M12 19.2V21M3 12h1.8M19.2 12H21M5.6 5.6l1.3 1.3M17.1 17.1l1.3 1.3M5.6 18.4l1.3-1.3M17.1 6.9l1.3-1.3"/>',
    moon: '<path d="M19 14.6A7.5 7.5 0 0 1 9.4 5a7.5 7.5 0 1 0 9.6 9.6Z"/>',
    left: '<path d="m14.5 6-6 6 6 6"/>', right: '<path d="m9.5 6 6 6-6 6"/>',
    x: '<path d="M6.5 6.5l11 11M17.5 6.5l-11 11"/>',
    arrow: '<path d="M5 12h13M13 7l5 5-5 5"/>',
    reset: '<path d="M5 12a7 7 0 1 0 2.1-5"/><path d="M5 4.5V8h3.5"/>',
    spark: '<path d="M12 4.5 13.6 10l5.4 2-5.4 2L12 19.5 10.4 14 5 12l5.4-2Z"/>',
    plus: '<path d="M12 5.5v13M5.5 12h13"/>',
    msg: '<path d="M5 6.5h14v9.5H10l-4 3v-3H5Z"/>',
  };
  const ico = (k, c = "o-i") => `<svg class="${c}" viewBox="0 0 24 24" aria-hidden="true" focusable="false">${P[k]}</svg>`;
  const chip = (cls, text) => `<span class="o-chip ${cls}">${esc(text)}</span>`;

  /* Accent fill + text that always hold 4.5:1. brand.css picks the better of ink or white for --on-accent, but a
     mid-tone accent (a bright blue, say) can fail with both; nudge the fill until one of them passes. */
  (function fillPair() {
    const cs = getComputedStyle(document.documentElement), hex = (v) => (/^#[0-9a-f]{6}$/i.test(v.trim()) ? v.trim() : null);
    const a = hex(cs.getPropertyValue("--accent")), ink = hex(cs.getPropertyValue("--ink")) || "#111111";
    if (!a) return;
    const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
    const mix = (h, to, t) => "#" + rgb(h).map((v, i) => Math.round(v + (rgb(to)[i] - v) * t).toString(16).padStart(2, "0")).join("");
    const lum = (h) => { const c = rgb(h).map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
    const cr = (x, y) => { const p = lum(x), q = lum(y); return (Math.max(p, q) + 0.05) / (Math.min(p, q) + 0.05); };
    let f = a;
    const towardInk = cr(a, ink) >= cr(a, "#ffffff");
    for (let i = 0; i < 24; i++) {
      if (cr(f, ink) >= 4.5 && towardInk) return set(f, ink);
      if (cr(f, "#ffffff") >= 4.5 && !towardInk) return set(f, "#ffffff");
      f = mix(f, towardInk ? "#ffffff" : "#000000", 0.05);
    }
    function set(fill, on) { omni.style.setProperty("--o-fill", fill); omni.style.setProperty("--o-on-fill", on); }
  })();

  /* Theme: the owner's choice wins, then the device setting. */
  const TKEY = "omni-app-theme";
  const setTheme = (t) => { omni.dataset.theme = t; try { localStorage.setItem(TKEY, t); } catch (e) {} paintThemeButtons(); };
  const paintThemeButtons = () => omni.querySelectorAll("[data-theme-toggle]").forEach((b) => {
    const dark = omni.dataset.theme === "dark";
    b.innerHTML = ico(dark ? "sun" : "moon") + (b.dataset.themeToggle === "label" ? `<span>${dark ? "Light" : "Dark"} mode</span>` : "");
    b.setAttribute("aria-label", dark ? "Switch to light mode" : "Switch to dark mode");
  });
  let stored = null; try { stored = localStorage.getItem(TKEY); } catch (e) {}
  omni.dataset.theme = stored === "dark" || stored === "light" ? stored : matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";

  /* Shell upgrades: icons and short labels on the nav, owner card and theme switch in the rail foot, a scrim. */
  const NAVI = { home: ["home", "Today"], cal: ["cal", "Calendar"], calls: ["calls", "Calls"], voice: ["voice", "Voice"] };
  nav.querySelectorAll("button[data-tab]").forEach((b) => {
    const [k, short] = NAVI[b.dataset.tab] || ["home", b.textContent];
    b.innerHTML = `${ico(k)}<span class="o-nl">${esc(b.textContent.trim())}</span><span class="o-ns" aria-hidden="true">${short}</span><em class="o-badge" hidden></em>`;
  });
  const foot = $(".o-foot", omni);
  if (foot) foot.insertAdjacentHTML("afterbegin", `<div class="o-owner"><span class="o-av" aria-hidden="true">${esc((B.owner || SHORT).charAt(0))}</span><span><b>${esc(B.owner || SHORT)}</b><small>Owner</small></span></div><button class="o-ghost" type="button" data-theme-toggle="label"></button>`);
  omni.insertAdjacentHTML("beforeend", '<div class="o-scrim" data-x hidden></div>');
  const scrim = $(".o-scrim", omni);
  drawer.setAttribute("role", "dialog"); drawer.setAttribute("aria-modal", "false"); drawer.setAttribute("aria-labelledby", "oDrawerTitle");

  const mhead = () => `<div class="o-mhead"><i class="crest-sm" aria-hidden="true"></i><b>${esc(SHORT)}</b>
    <button class="o-icon" type="button" data-reset aria-label="Reset demo data">${ico("reset")}</button><button class="o-icon" type="button" data-theme-toggle></button></div>`;
  const head = (title, sub, actions = "") => `${mhead()}<header class="o-head"><div><h1>${title}</h1>${sub ? `<p class="o-sub">${sub}</p>` : ""}</div>${actions ? `<div class="o-actions">${actions}</div>` : ""}</header>`;

  /* ---- Today ---------------------------------------------------------------------------------------- */
  function occupancy(appts) {
    const n = (CLOSE - OPEN) * 2;
    return Array.from({ length: n }, (_, i) => {
      const a = OPEN * 60 + i * 30, b = a + 30;
      const busy = new Set(appts.filter((x) => toMin(x.start) < b && toMin(x.start) + x.mins > a).map((x) => x.chair)).size;
      return { at: a, busy };
    });
  }
  function glance(d, appts, isToday) {
    const occ = occupancy(appts), peak = occ.reduce((m, x) => (x.busy > m.busy ? x : m), occ[0]), nm = nowMin();
    const bars = occ.map((x) => {
      const past = isToday && x.at + 30 <= nm, cur = isToday && x.at <= nm && nm < x.at + 30;
      return `<i class="${past ? "past" : ""}${cur ? " now" : ""}" style="--v:${(x.busy / CHAIRS.length).toFixed(3)}"></i>`;
    }).join("");
    const ticks = occ.map((x, i) => (i % 4 === 0 ? `<span style="grid-column:${i + 1}">${fmt12(fromMin(x.at))}</span>` : "")).join("");
    const label = peak.busy ? `Busiest at ${fmt12(fromMin(peak.at))}, ${peak.busy} of ${CHAIRS.length} ${nouns} booked` : `No ${nouns} booked yet`;
    return `<section class="o-panel o-glance" aria-labelledby="gT"><div class="o-ph"><h2 id="gT">${isToday ? `${Nouns} booked today` : `${Nouns} booked ${dLabel(d, { weekday: "long" })}`}</h2><span class="o-meta">${label}</span></div>
      <div class="o-occ" role="img" aria-label="${esc(label)}" style="--n:${occ.length}">${bars}</div><div class="o-ticks" style="--n:${occ.length}" aria-hidden="true">${ticks}</div></section>`;
  }
  function schedule(d, appts, isToday) {
    const nm = nowMin();
    const state = (a) => (!isToday ? "" : toMin(a.start) + a.mins <= nm ? "done" : toMin(a.start) <= nm ? "now" : "");
    let list = isToday ? appts.filter((a) => state(a) !== "done") : appts;
    const done = appts.length - list.length;
    let note = "";
    if (!appts.length) {
      return `<section class="o-panel" aria-labelledby="sT"><div class="o-ph"><h2 id="sT">Schedule</h2></div>
        <div class="o-empty">${ico("cal", "o-i lg")}<p><b>No bookings ${isToday ? "yet today" : "on this day"}.</b> Bookings from your site land here the moment they are made.</p>
        <button class="o-btn" type="button" data-gosite>${ico("plus")}Book a test appointment</button></div></section>`;
    }
    if (!list.length) { note = `<p class="o-done">${ico("spark")}All ${appts.length} appointments are done for today.</p>`; list = []; }
    const rows = list.slice(0, 7).map((a, i, arr) => {
      const st = state(a), same = i > 0 && arr[i - 1].start === a.start;
      return `<li class="${st}"><time>${same ? "" : fmt12(a.start)}</time><button type="button" class="o-row" data-appt="${esc(a.id)}">
        <span class="o-dot ${TONE[svc(a.service).cat]}" aria-hidden="true"></span><span class="o-rt"><b>${esc(a.client)}</b><small>${esc(svc(a.service).name)} · ${esc(station(a.chair).name)}</small></span>
        ${st === "now" ? chip("g", "In progress") : chip(src(a)[1], src(a)[0])}</button></li>`;
    }).join("");
    const more = list.length > 7 ? list.length - 7 : 0;
    return `<section class="o-panel" aria-labelledby="sT"><div class="o-ph"><h2 id="sT">${isToday ? "Up next" : "Schedule"}</h2><span class="o-meta">${done ? `${done} done · ` : ""}${list.length} to go</span></div>
      ${note}${rows ? `<ol class="o-sched">${rows}</ol>` : ""}
      <button type="button" class="o-more" data-goto="${d}">${more ? `${more} more in the calendar` : "Open the calendar"}${ico("arrow")}</button></section>`;
  }
  const callRow = (c) => `<li><button type="button" class="o-row" data-callid="${esc(c.id)}"><span class="o-av sm" aria-hidden="true">${ico(c.outcome === "Message taken" ? "msg" : "calls")}</span>
    <span class="o-rt"><b>${esc(caller(c))}</b><small>${esc(c.summary)}</small></span><span class="o-rr">${chip(OUT[c.outcome] || "", c.outcome)}<small>${ago(c.at)}</small></span></button></li>`;

  function home() {
    const s = load(), t = iso(new Date()), closed = isClosed(t), focus = closed ? nextOpenDay(t) : t;
    const today = onDay(s, t), fd = closed ? onDay(s, focus) : today, nm = nowMin();
    const upcoming = live(s.appts).filter((a) => a.date >= t);
    const voice = upcoming.filter((a) => a.source === "voice").length;
    const cap = CHAIRS.length * (CLOSE - OPEN) * 60, used = today.reduce((n, a) => n + a.mins, 0), pct = closed ? 0 : Math.round((used / cap) * 100);
    const doneN = today.filter((a) => toMin(a.start) + a.mins <= nm).length, msgs = s.calls.filter((c) => c.outcome === "Message taken").length;
    const fresh = live(s.appts).filter((a) => a.fresh).sort((a, b) => bookedAt(b) - bookedAt(a))[0];
    const h = new Date().getHours(), hello = h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening";
    const freshCard = fresh ? `<section class="o-new" aria-label="New booking">${ico("spark", "o-i lg")}<div><b>${esc(fresh.client)} booked ${esc(svc(fresh.service).name)}</b>
      <span>${dLabel(fresh.date, { weekday: "short", month: "short", day: "numeric" })} at ${fmt12(fresh.start)} · ${esc(station(fresh.chair).name)} · from the ${fresh.source === "voice" ? "voice assistant" : "website"}${bookedAt(fresh) ? ` · ${ago(bookedAt(fresh))}` : ""}</span></div>
      <button class="o-btn pri" type="button" data-goto="${fresh.date}" data-focus="${esc(fresh.id)}">See it in the calendar${ico("arrow")}</button></section>` : "";
    const stat = (label, value, sub, extra = "") => `<div class="o-stat"><dt>${label}</dt><dd><b>${value}</b>${extra}<small>${sub}</small></dd></div>`;
    return `${head(`${hello}, ${esc(B.owner || SHORT)}`, closed ? `${dLabel(t)} · closed today, next open ${dLabel(focus, { weekday: "long" })}` : dLabel(t),
      `<button class="o-btn" type="button" data-goto="${focus}">${ico("cal")}Open calendar</button>`)}
    ${freshCard}
    <dl class="o-stats">
      ${stat("Appointments today", closed ? "0" : today.length, closed ? "Closed today" : `${doneN} done · ${today.length - doneN} to go`)}
      ${stat(`${Noun} utilisation`, closed ? "0%" : pct + "%", `${CHAIRS.length} ${nouns}, ${fmt12(fromMin(OPEN * 60))} to ${fmt12(fromMin(CLOSE * 60))}`, `<span class="o-meter" style="--v:${pct / 100}"></span>`)}
      ${stat("Calls answered", s.calls.length, `0 missed${msgs ? ` · ${msgs} message${msgs > 1 ? "s" : ""} to return` : ""}`)}
      ${stat("Booked by voice AI", voice, `of ${upcoming.length} upcoming`)}
    </dl>
    ${glance(focus, fd, !closed)}
    <div class="o-cols">${schedule(focus, fd, !closed)}
      <section class="o-panel" aria-labelledby="cT"><div class="o-ph"><h2 id="cT">Recent calls</h2><span class="o-meta">Answered by the front desk assistant</span></div>
        ${s.calls.length ? `<ul class="o-list">${s.calls.slice(0, 4).map(callRow).join("")}</ul><button type="button" class="o-more" data-tabgo="calls">All calls${ico("arrow")}</button>` : `<div class="o-empty"><p>No calls yet.</p></div>`}</section></div>`;
  }

  /* ---- Calendar ------------------------------------------------------------------------------------- */
  function cal() {
    const s = load(), appts = onDay(s, day), rows = (CLOSE - OPEN) * 2, t = iso(new Date()), closed = isClosed(day);
    const base = new Date(day + "T12:00:00"), mon = addDays(base, -((base.getDay() + 6) % 7));
    const week = Array.from({ length: 7 }, (_, i) => {
      const d = iso(addDays(mon, i)), n = onDay(s, d).length, c = isClosed(d);
      return `<button type="button" class="${d === day ? "on" : ""}${d === t ? " today" : ""}${c ? " closed" : ""}" data-goto="${d}" aria-pressed="${d === day}" aria-label="${dLabel(d)}${c ? ", closed" : `, ${n} booked`}">
        <small>${dLabel(d, { weekday: "short" })}</small><b>${dLabel(d, { day: "numeric" })}</b><span>${c ? "Closed" : n}</span></button>`;
    }).join("");
    const nm = nowMin(), showNow = day === t && nm >= OPEN * 60 && nm < CLOSE * 60, nowTop = ((nm - OPEN * 60) / 30) * ROW;
    const times = Array.from({ length: rows }, (_, i) => `<div class="gt">${i % 2 === 0 ? fmt12(fromMin(OPEN * 60 + i * 30)) : ""}</div>`).join("");
    const cols = CHAIRS.map((c) => `<div class="gc">${showNow ? `<i class="o-nowline" style="top:${nowTop}px"></i>` : ""}${appts.filter((a) => a.chair === c.id).map((a) => {
      const top = ((toMin(a.start) - OPEN * 60) / 30) * ROW + 2, h = (a.mins / 30) * ROW - 4, sv = svc(a.service);
      return `<button type="button" class="blk ${TONE[sv.cat]} ${a.fresh ? "fresh" : ""} ${a.mins <= 30 ? "short" : ""}" style="top:${top}px;height:${h}px" data-appt="${esc(a.id)}" aria-label="${esc(a.client)}, ${esc(sv.name)}, ${fmt12(a.start)}, ${esc(c.name)}">
        <b>${esc(a.client)}</b><span>${esc(sv.name)}</span><small>${fmt12(a.start)}${a.source === "voice" ? " · AI" : ""}</small>${a.fresh ? '<em class="o-newtag">New</em>' : ""}</button>`;
    }).join("")}</div>`).join("");
    return `${head(`${Noun} calendar`, `${appts.length} booked on ${dLabel(day, { weekday: "long" })} across ${CHAIRS.length} ${nouns}`)}
      <div class="o-week" role="group" aria-label="This week">${week}</div>
      <div class="cal-bar"><div class="o-seg" role="group" aria-label="Change day"><button type="button" class="o-icon" data-day="-1" aria-label="Previous day">${ico("left")}</button><button type="button" data-day="0">Today</button><button type="button" class="o-icon" data-day="1" aria-label="Next day">${ico("right")}</button></div>
        <b class="o-date">${dLabel(day)}</b>
        <span class="o-legend">${Object.entries(CATS).map(([k, c]) => `<span><i class="o-dot ${TONE[k]}"></i>${esc(c.label)}</span>`).join("")}</span></div>
      <div class="o-cal${closed ? " is-closed" : ""}" style="--cols:${CHAIRS.length};--rows:${rows};--row:${ROW}px" tabindex="0" aria-label="${Noun} schedule for ${dLabel(day)}">
        <div class="o-chd"><div class="gh corner"></div>${CHAIRS.map((c) => `<div class="gh">${esc(c.name)}${c.staff ? `<small>${esc(c.staff)}</small>` : ""}</div>`).join("")}</div>
        <div class="o-cbd"><div class="o-times">${times}${showNow ? `<span class="o-nowtag" style="top:${nowTop}px" aria-label="Now">${fmt12(fromMin(nm)).replace(/[ap]m$/, "")}</span>` : ""}</div>${cols}</div>
        ${closed ? `<p class="o-closed">Closed on ${dLabel(day, { weekday: "long" })}s</p>` : ""}</div>`;
  }

  /* ---- Calls ---------------------------------------------------------------------------------------- */
  function calls() {
    const s = load(), F = { all: "All", Booked: "Booked", "Message taken": "Messages", Answered: "Answered" };
    const list = callFilter === "all" ? s.calls : s.calls.filter((c) => c.outcome === callFilter);
    const count = (k) => (k === "all" ? s.calls.length : s.calls.filter((c) => c.outcome === k).length);
    const rows = list.map((c) => `<li><button type="button" class="o-crow" data-callid="${esc(c.id)}">
      <span class="o-cname"><b>${esc(caller(c))}</b><small>${c.name && c.name !== "Unknown" ? esc(c.from) : "Unknown caller"}</small></span>
      <span class="o-cout">${chip(OUT[c.outcome] || "", c.outcome)}${c.demo ? chip("v", "Live demo") : ""}</span>
      <span class="o-csum">${esc(c.summary)}</span><span class="o-clen">${dur(c.secs)}</span><span class="o-cwhen">${ago(c.at)}</span></button></li>`).join("");
    return `${head("Call log", "Every call the front desk assistant answered. Open one for the transcript.")}
      <div class="o-seg o-filter" role="group" aria-label="Filter calls">${Object.entries(F).map(([k, l]) => `<button type="button" data-cf="${esc(k)}" aria-pressed="${callFilter === k}">${l}<span>${count(k)}</span></button>`).join("")}</div>
      <section class="o-panel flush" aria-label="Calls"><div class="o-chead" aria-hidden="true"><span>Caller</span><span>Outcome</span><span>Summary</span><span>Length</span><span>When</span></div>
      ${rows ? `<ul class="o-calls">${rows}</ul>` : `<div class="o-empty"><p>No ${esc(F[callFilter].toLowerCase())} calls yet.</p></div>`}</section>`;
  }

  /* ---- Voice receptionist --------------------------------------------------------------------------- */
  function voice() {
    const s = load(), n = s.calls.length, bv = live(s.appts).filter((a) => a.source === "voice").length;
    const ex = SERVICES.find((x) => x.mins <= 60) || SERVICES[0], first = CHAIRS.find((c) => c.type === OD.typeOf(ex.cat)) || CHAIRS[0];
    const exn = esc(ex.name.toLowerCase());
    return `${head("Voice receptionist", `The front desk assistant, answering for ${esc(SHORT)}.`)}
    <div class="vr"><div>
      <h2>Never miss a call, even mid-appointment.</h2>
      <p>The AI assistant says what it is, then helps. It books the ${NOUN}, quotes prices and hours, and passes anything personal to ${esc(B.owner)}.</p>
      <button class="btn btn-accent btn-lg" data-call>Try it live, say it out loud</button>
      <p class="fine">Or type. Try: "I'd like a ${exn} tomorrow afternoon."</p></div>
      <div class="phone" aria-label="Sample call, illustrative"><div class="phone-top"><span class="dot"></span>${esc(SHORT)} front desk <small>sample call</small></div>
      <div class="convo"><p class="b ai">${esc(OD.greeting())}</p><p class="b me">Do you have a ${exn} tomorrow afternoon?</p><p class="b ai">I have 1pm, 1:30 or 2pm. Which works?</p><p class="b me">1:30 please. It's Dana.</p><p class="b ai">You're all set, Dana. ${esc(ex.name)} tomorrow at 1:30.</p>
      <div class="booked"><b>Booked</b><span>${esc(first.name)} · tomorrow 1:30pm</span><small>Added to the ${NOUN} calendar</small></div></div></div></div>
    <dl class="o-stats two"><div class="o-stat"><dt>Calls handled in this demo</dt><dd><b>${n}</b><small>0 missed</small></dd></div><div class="o-stat"><dt>Booked by voice</dt><dd><b>${bv}</b><small>Straight onto the ${NOUN} calendar</small></dd></div></dl>
    <ul class="vr-notes"><li><h3>Books the ${NOUN}</h3><p>Bookings land on the ${NOUN} calendar as they happen.</p></li><li><h3>Answers the basics</h3><p>Prices, hours and services, from the same menu as the site.</p></li><li><h3>Hands off the personal</h3><p>Anything private goes to ${esc(B.owner)} as a message in the call log.</p></li></ul>`;
  }

  function render() {
    main.classList.toggle("is-cal", tab === "cal");
    main.innerHTML = tab === "home" ? home() : tab === "cal" ? cal() : tab === "voice" ? voice() : calls();
    const msgs = load().calls.filter((c) => c.outcome === "Message taken").length;
    nav.querySelectorAll("button[data-tab]").forEach((b) => {
      const on = b.dataset.tab === tab;
      b.classList.toggle("on", on); on ? b.setAttribute("aria-current", "page") : b.removeAttribute("aria-current");
      const badge = b.querySelector(".o-badge");
      if (badge) { badge.hidden = !(b.dataset.tab === "calls" && msgs); badge.textContent = msgs; badge.setAttribute("aria-label", `${msgs} message${msgs > 1 ? "s" : ""} to return`); }
    });
    paintThemeButtons();
  }
  function go(t, d, focusId) {
    tab = t; if (d) day = d; closeDrawer(false); render(); main.scrollTop = 0;
    if (t === "cal") requestAnimationFrame(() => {
      const el = (focusId && main.querySelector(`.blk[data-appt="${CSS.escape(focusId)}"]`)) || main.querySelector(".blk.fresh") || main.querySelector(".blk");
      const box = main.querySelector(".o-cal");
      if (el && box) box.scrollTo({ top: Math.max(0, el.offsetTop - 80), left: Math.max(0, el.parentElement.offsetLeft - 64), behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
    });
  }

  /* ---- Drawer --------------------------------------------------------------------------------------- */
  function open(title, html) {
    opener = document.activeElement;
    drawer.innerHTML = `<div class="o-grab" aria-hidden="true"></div><header class="o-dhead"><h2 id="oDrawerTitle">${title}</h2><button class="o-icon x" type="button" data-x aria-label="Close">${ico("x")}</button></header><div class="o-dbody">${html}</div>`;
    drawer.hidden = false; scrim.hidden = false;
    requestAnimationFrame(() => drawer.querySelector("[data-x]")?.focus({ preventScroll: true }));
  }
  function closeDrawer(restore = true) {
    if (drawer.hidden) return;
    drawer.hidden = true; scrim.hidden = true;
    if (restore && opener && document.contains(opener)) opener.focus({ preventScroll: true });
    opener = null;
  }
  function apptView(id) {
    const a = load().appts.find((x) => x.id === id); if (!a) return;
    const c = station(a.chair), sv = svc(a.service), end = fmt12(fromMin(toMin(a.start) + a.mins));
    const row = (k, v) => `<div><dt>${k}</dt><dd>${v}</dd></div>`;
    open(esc(a.client), `<p class="o-chips">${chip(src(a)[1], src(a)[0])}${chip(a.status === "cancelled" ? "r" : "g", a.status.charAt(0).toUpperCase() + a.status.slice(1))}${a.fresh ? chip("v", "New") : ""}</p>
      <dl class="o-dl">${row("Service", esc(sv.name))}${row("When", `${dLabel(a.date)}<br>${fmt12(a.start)} to ${end}`)}${row("Duration", `${a.mins} min`)}${row(Noun, `${esc(c.name)}${c.staff ? " · " + esc(c.staff) : ""}`)}${sv.price ? row("Price", esc(typeof sv.price === "number" ? "$" + sv.price : sv.price)) : ""}${a.phone ? row("Phone", esc(a.phone)) : ""}${a.email ? row("Email", esc(a.email)) : ""}${a.notes ? row("Notes", esc(a.notes)) : ""}</dl>
      ${a.status !== "cancelled" ? `<div class="o-dfoot">${a.phone ? `<a class="o-btn" href="tel:${esc(String(a.phone).replace(/[^\d+]/g, ""))}">${ico("calls")}Call ${esc(String(a.client).split(" ")[0])}</a>` : ""}<button class="o-btn danger" type="button" data-cancel="${esc(a.id)}">Cancel appointment</button></div>` : ""}`);
  }
  function callView(id) {
    const c = load().calls.find((x) => x.id === id); if (!c) return;
    const bars = Array.from({ length: 56 }, (_, i) => `<i style="--h:${(0.22 + Math.abs(Math.sin(i * 1.7 + c.secs)) * 0.78).toFixed(2)}"></i>`).join("");
    const who = { ai: "Assistant", caller: "Caller" };
    open(esc(caller(c)), `<p class="o-chips">${chip(OUT[c.outcome] || "", c.outcome)}${chip("", dur(c.secs))}${chip("", c.from)}<span class="o-meta">${ago(c.at)}</span></p>
      <div class="o-wave" aria-hidden="true">${bars}</div><p class="o-summary">${esc(c.summary)}</p>
      <h3 class="o-h3">Transcript</h3><div class="o-thread">${(c.transcript || []).map(([w, t]) => `<div class="bub ${w === "ai" ? "ai" : "caller"}"><small>${who[w] || "Caller"}</small>${esc(t)}</div>`).join("")}</div>`);
  }

  /* ---- Switch, events ------------------------------------------------------------------------------- */
  function show(on) {
    omni.hidden = !on; $("#swSite").classList.toggle("on", !on); $("#swOmni").classList.toggle("on", on);
    $("#swSite").setAttribute("aria-pressed", !on); $("#swOmni").setAttribute("aria-pressed", on);
    document.body.style.overflow = on ? "hidden" : ""; if (on) render(); else closeDrawer(false);
    history.replaceState(null, "", on ? "#omni" : location.pathname + location.search);
  }
  $("#swSite").onclick = () => show(false);
  $("#swOmni").onclick = () => show(true);
  nav.onclick = (e) => { const b = e.target.closest("button[data-tab]"); if (b) go(b.dataset.tab); };
  const reset = () => { OD.reset(); closeDrawer(false); render(); OD.toast("Demo data reset"); };
  omni.addEventListener("click", (e) => {
    const t = e.target;
    if (t.closest("[data-x]")) return closeDrawer();
    if (t.closest("[data-theme-toggle]")) return setTheme(omni.dataset.theme === "dark" ? "light" : "dark");
    if (t.closest("[data-reset]")) return reset();
    const d = t.closest("[data-day]"); if (d) { day = d.dataset.day === "0" ? iso(new Date()) : iso(addDays(new Date(day + "T12:00:00"), +d.dataset.day)); return render(); }
    const g = t.closest("[data-goto]"); if (g) return go("cal", g.dataset.goto, g.dataset.focus);
    const tg = t.closest("[data-tabgo]"); if (tg) return go(tg.dataset.tabgo);
    const f = t.closest("[data-cf]"); if (f) { callFilter = f.dataset.cf; return render(); }
    if (t.closest("[data-gosite]")) { show(false); return setTimeout(() => document.querySelector("[data-book]")?.click(), 60); }
    const a = t.closest("[data-appt]"); if (a) return apptView(a.dataset.appt);
    const c = t.closest("[data-callid]"); if (c) return callView(c.dataset.callid);
    const x = t.closest("[data-cancel]"); if (x) { const ap = load().appts.find((q) => q.id === x.dataset.cancel); if (ap) { ap.status = "cancelled"; OD.save(); } closeDrawer(false); OD.toast("Appointment cancelled"); }
  });
  $("#oReset").onclick = reset;
  window.addEventListener("od:change", () => { if (!omni.hidden) render(); });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !drawer.hidden) closeDrawer(); });
  if (location.hash === "#omni") show(true);
})();
