/* Rules receptionist: the offline fallback brain. A small slot-filling dialogue engine that books real
   open slots on the demo calendar. brain.js (the LLM) hands the call to this engine if /api/chat fails,
   and every fact it speaks comes from business.js. Interface: Call(ui) -> { open, reply, finish }. */
(function () {
  const { B, SERVICES, CATS, EXTRAS, svc, slots, book, fmt12, iso, addDays, toMin, fromMin, logCall, CHAIRS, OPEN, greeting, straightAnswer } = OD;
  const DAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
  const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const OWNER = new RegExp(`\\b(human|real person|someone|manager|owner|speak to|talk to${B.owner ? "|" + esc(B.owner.toLowerCase()) : ""})\\b`);
  const dayName = (d) => new Date(d + "T12:00:00").toLocaleDateString("en-US", { weekday: "long" });
  const nice = (d) => { if (d === iso(new Date())) return "today"; if (d === iso(addDays(new Date(), 1))) return "tomorrow"; return dayName(d); };
  const words = (n) => `${n} dollars`;
  const catNames = Object.values(CATS).map((c) => c.label.toLowerCase());
  const list = (a) => (a.length > 1 ? a.slice(0, -1).join(", ") + " and " + a.slice(-1) : a[0] || "");

  // Whole words only: "instead" is not about tea and "brown" is not a brow.
  const heard = (t, k) => new RegExp(`(^|\\s)${esc(String(k).toLowerCase())}(s|es|ing|ed)?(?=\\s|$)`).test(t);
  function parseService(t) {
    let best = null, len = 0;
    for (const s of SERVICES) for (const k of s.kw || []) if (heard(t, k) && k.length > len) { best = s; len = k.length; }
    if (!best) for (const [k, c] of Object.entries(CATS)) if (heard(t, c.label)) return SERVICES.find((s) => s.cat === k) || null;
    return best;
  }
  function parseDate(t) {
    const today = new Date();
    if (/\btoday\b|\bright now\b|\basap\b/.test(t)) return iso(today);
    if (/\btomorrow\b/.test(t)) return iso(addDays(today, 1));
    if (/weekend/.test(t)) { let d = today; while (d.getDay() !== 6) d = addDays(d, 1); return iso(d); }
    for (let i = 0; i < 7; i++) if (t.includes(DAYS[i])) { let d = today; while (d.getDay() !== i) d = addDays(d, 1); return iso(d); }
    return null;
  }
  const hour = (h) => (h < OPEN && h + 12 <= 23 ? h + 12 : h);
  function parseTime(t) {
    let m = t.match(/\b(\d{1,2})(?::(\d{2}))?\s*(a\.?m\.?|p\.?m\.?)/);
    if (m) { let h = +m[1] % 12; if (/p/.test(m[3])) h += 12; return fromMin(h * 60 + (+m[2] || 0)); }
    m = t.match(/\b(?:at|around|about)\s+(\d{1,2})(?::(\d{2}))?\b/);
    if (m) return fromMin(hour(+m[1]) * 60 + (+m[2] || 0));
    if (/afternoon/.test(t)) return "afternoon";
    if (/\bnoon\b|lunch/.test(t)) return "12:00";
    if (/morning/.test(t)) return "morning";
    if (/evening|after work|late/.test(t)) return "evening";
    return null;
  }
  const cap1 = (s) => s.charAt(0).toUpperCase() + s.slice(1);
  const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1).toLowerCase();
  const parseName = (raw) => { const m = raw.match(/(?:my name is|this is|it's|it is|i'm|i am|name's|call me)\s+([a-z][a-z'-]+)/i); return m ? cap(m[1]) : null; };

  function Call(ui) {
    const S = { svc: null, date: null, time: null, name: null, booked: null, topics: new Set(), asked: null };
    const transcript = [];
    const say = (text) => { transcript.push(["ai", text]); ui.onAI(text); return text; };
    const open = () => say(greeting());

    function pickTime(pref) {
      const l = slots(S.svc.id, S.date);
      if (!l.length) return { list: l };
      const ok = (t) => { const h = toMin(t) / 60; return pref === "morning" ? h < 12 : pref === "afternoon" ? h >= 12 && h < 16.5 : pref === "evening" ? h >= 16 : true; };
      const f = l.filter(ok);
      return { list: f.length ? f : l, matched: f.length > 0 };
    }
    function next() {
      if (!S.svc) { S.asked = "svc"; return `Of course. What are you looking for? ${cap(list(catNames))}?`; }
      if (!S.date) { S.asked = "date"; return `Great, ${S.svc.name.toLowerCase()} takes about ${S.svc.mins} minutes. What day works for you?`; }
      if (!S.time || ["morning", "afternoon", "evening"].includes(S.time)) {
        const r = pickTime(S.time);
        if (!r.list.length) { const d = S.date; S.date = null; S.asked = "date"; return OD.isClosed(d) ? `We're closed on ${dayName(d)}s. Which other day works for you?` : `I'm full ${nice(d)} for that. Want to try another day?`; }
        const offer = r.list.slice(0, 3).map(fmt12);
        S.asked = "time"; S.offer = r.list;
        const pre = S.time && !r.matched ? "Nothing open then, but " : "";
        const when = nice(S.date);
        return `${pre}${when === "today" ? "Today" : cap(when)} I have ${offer.slice(0, -1).join(", ")}${offer.length > 1 ? " or " : ""}${offer.slice(-1)}. Which works?`;
      }
      if (!slots(S.svc.id, S.date).includes(S.time)) {
        const want = toMin(S.time), r = pickTime(null);
        const near = r.list.slice().sort((a, b) => Math.abs(toMin(a) - want) - Math.abs(toMin(b) - want)).slice(0, 2);
        S.time = null; S.asked = "time"; S.offer = near;
        return near.length ? `That time is taken. The closest I have is ${near.map(fmt12).join(" or ")}. Does one of those work?` : "That day is full. Want another day?";
      }
      if (!S.name) { S.asked = "name"; return "Perfect. Can I get your first name for the booking?"; }
      const a = book({ service: S.svc.id, date: S.date, start: S.time, client: S.name, source: "voice" });
      if (!a) { S.time = null; return "Sorry, that slot just went. Let me find you another time."; }
      S.booked = a; S.asked = null;
      return `You're all set, ${S.name}. ${S.svc.name} ${nice(S.date)} at ${fmt12(S.time)}. Anything else I can help with?`;
    }

    function reply(raw) {
      transcript.push(["caller", raw]);
      const t = raw.toLowerCase().replace(/[.,!?]/g, " ").replace(/\s+/g, " ").trim();
      if (!t) return say("Sorry, I didn't catch that. Could you say it again?");
      const fixed = straightAnswer(raw); if (fixed) return say(fixed);
      if (/\b(bye|goodbye|that's all|that is all|no thanks|nothing else|i'm good|im good)\b/.test(t) && (S.booked || !S.asked)) {
        ui.onEnd(); return say(`Thank you for calling ${B.short || B.name}. Have a lovely day.`);
      }
      if (S.booked && /^(yes|yeah|yep|sure|ok|okay|great|perfect|thanks|thank you|please|yes please)( please| thanks| thank you)*$/.test(t)) return say("Of course. What else can I help with?");
      if (OWNER.test(t) && !/appointment/.test(t) && !S.callback) {
        S.topics.add("callback"); S.callback = true;
        return say("Of course. I'll flag this for the team and someone will call you back. What's your name and the best number?");
      }
      if (S.callback && S.asked !== "name") { S.callback = false; S.message = raw; S.asked = null; return say("Got it, I've passed that along. Anything else?"); }

      // Slot extraction runs every turn, so a caller can say everything in one breath.
      const s = parseService(t); if (s && (!S.svc || /change|instead|actually/.test(t) || S.asked === "svc")) S.svc = s;
      const d = parseDate(t); if (d) S.date = d;
      const tm = parseTime(t); if (tm) S.time = tm;
      const nm = parseName(raw) || (S.asked === "name" && !S.booked ? cap(t.split(" ").filter((w) => !/^(it's|its|is|my|name|um|uh|yes|sure)$/.test(w)).slice(-1)[0] || "") : null);
      if (nm && !S.booked) S.name = nm;
      if (S.asked === "time" && S.offer && !tm) {
        const ord = /first|earliest/.test(t) ? 0 : /second/.test(t) ? 1 : /third|last/.test(t) ? 2 : -1;
        if (ord >= 0 && S.offer[ord]) S.time = S.offer[ord];
        else if (/\b(yes|yeah|sure|that works|ok|okay|sounds good|perfect)\b/.test(t)) S.time = S.offer[0];
        else { const n = t.match(/\b(\d{1,2})\b/); if (n) S.time = fromMin(hour(+n[1]) * 60); }
      }
      const wantsBook = /book|appointment|schedule|come in|reserve|available|availability|opening|see someone|need a|want a|looking for|i'd like|i would like/.test(t) || S.svc || S.asked;

      if (/\b(hours|open|close|closing|sunday|monday|tuesday|wednesday|thursday|friday|saturday)\b/.test(t) && !wantsBook) { S.topics.add("hours"); return say(`We're open ${B.hours.spoken}. Want me to find you a time?`); }
      if (/\b(where|address|located|location|parking|directions|find you)\b/.test(t)) { S.topics.add("location"); return say(`We're at ${B.address.spoken}. ${B.parking || ""}`.trim()); }
      if (/\b(discount|half price|half off|cheaper|deal|deals|coupon|for free|percent off)\b/.test(t)) { S.topics.add("pricing"); return say("I can only give the prices on our menu. If you'd like to ask about an offer, I can have someone from the team call you back."); }
      if (/\b(how much|price|prices|cost|pricing|rate)\b/.test(t) && !S.asked) {
        S.topics.add("pricing");
        const q = s || S.svc; if (q) return say(`${q.name} starts at ${words(q.price)} and takes about ${q.mins} minutes. Want me to book it?`);
        const about = (t.match(/\b(?:how much (?:is|are|for|does)|(?:price|prices|cost|rate|rates) (?:of|for|on))\s+(?:an? |the |your |some )*(.+)$/) || [])[1] || "";
        if (about && !/^(it|that|this|everything|services?|things?|you|appointments?)\b/.test(about)) return say(`I don't see that on our menu, so I can't give you a price for it. We do ${list(catNames)}. Or I can take a message so the team can answer. Which would you like?`);
        const low = SERVICES.slice().sort((a, b) => a.price - b.price).slice(0, 3);
        return say(`It depends on the service. ${cap1(list(low.map((x) => `${x.name.toLowerCase()} starts at ${words(x.price)}`)))}. Which one are you interested in?`);
      }
      if (/\b(services|menu|offer|what do you do|what do you have)\b/.test(t) && !S.svc) { S.topics.add("menu"); return say(`We do ${list(catNames.concat(EXTRAS.map((x) => x.name.toLowerCase())))}. What would you like to book?`); }
      if (/\b(cancel|reschedule|move my)\b/.test(t)) { S.topics.add("change"); return say("I can help with that. What name is the appointment under, and which day was it?"); }
      for (const x of EXTRAS) if ((x.kw || []).some((k) => heard(t, k))) { S.topics.add(x.id); return say(`${x.spoken || `Yes, ${x.name.toLowerCase()} is ${words(x.price)}.`} Anything else?`); }
      if (/\b(walk in|walk-in|walkin|without an appointment)\b/.test(t) && B.walkIns) return say(`${B.walkIns} Want me to grab you a time?`);
      if (/\b(hi|hello|hey)\b/.test(t) && !wantsBook) return say("Hi there! Are you looking to book, or do you have a question?");
      if (/\b(thank)/.test(t) && S.booked) return say("My pleasure. Anything else?");
      if (wantsBook || S.svc) { S.topics.add("booking"); return say(next()); }
      if (/\b(yes|yeah|sure|please)\b/.test(t)) { S.topics.add("booking"); return say(next()); }
      return say("I can book appointments, share prices and hours, or take a message for the team. What would you like?");
    }

    function finish(secs) {
      const outcome = S.booked ? "Booked" : S.callback || S.message ? "Message taken" : transcript.length > 2 ? "Answered" : "Abandoned";
      const summary = S.booked ? `${S.svc.name} booked for ${nice(S.booked.date)} at ${fmt12(S.booked.start)}, ${CHAIRS.find((c) => c.id === S.booked.chair).name}.`
        : S.message ? `Message for the team: ${S.message}`
        : S.topics.size ? "Asked about " + [...S.topics].join(", ") + "." : "Short call, no request captured.";
      logCall({ from: "Website demo", name: S.name || "Web visitor", secs, outcome, summary, transcript, demo: true });
    }
    return { open, reply, finish };
  }
  window.ODRules = Call;
  window.ODCall = Call;
})();
