/* Omni demo data layer (localStorage). One store feeds the client site, the booking funnel, the voice
   receptionist and the Omni-App. No backend: everything here is demo data, seeded from business.js
   (window.BIZ), so no business fact is written twice. */
(function () {
  const B = window.BIZ;
  if (!B) throw new Error("business.js must load before store.js");
  const KEY = `omni-demo-${B.slug}-v1`;
  const CHAIRS = B.resources, CATS = B.categories, SERVICES = B.services, EXTRAS = B.extras || [];
  const OPEN = B.hours.open, CLOSE = B.hours.close, CLOSED = new Set(B.hours.closedDays || []);
  const NOUN = B.resourceNoun || "chair";

  const pad = (n) => String(n).padStart(2, "0");
  const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
  const toMin = (t) => { const [h, m] = t.split(":").map(Number); return h * 60 + m; };
  const fromMin = (m) => `${pad(Math.floor(m / 60))}:${pad(m % 60)}`;
  const fmt12 = (t) => { let [h, m] = t.split(":").map(Number); const ap = h >= 12 ? "pm" : "am"; h = h % 12 || 12; return `${h}${m ? ":" + pad(m) : ""}${ap}`; };
  const isClosed = (date) => CLOSED.has(new Date(date + "T12:00:00").getDay());
  const svc = (id) => SERVICES.find((s) => s.id === id);
  const typeOf = (cat) => (CATS[cat] && CATS[cat].uses) || cat;
  const chairsOf = (type) => CHAIRS.filter((c) => c.type === type);
  /* What the receptionist must always say. The opening line comes first on every call and no business can remove it: it
     says this is an AI and that the call is transcribed, before the microphone opens. One entry per language the kit
     speaks; the tests check each one. */
  const TRUTH = {
    en: {
      notice: `Hi, I'm the AI assistant for ${B.name}. This call is transcribed by our service provider.`,
      ask: "How can I help you today?",
      isAsking: /\b(are|r) (you|u) (just |actually |really |even |like )*(real|live|human)\b(?! (time|estate))|\b((are|r|is) (you|u|this|that)|(am i|i'm|im|i am) (talking|speaking|chatting) (to|with)|you('re| are| sound like| seem like)) (just |actually |really |even |like )*(a |an |the )?((real|live|actual) )*(human|person|robot|bot|chatbot|ai|a i|a\.i\.?|machine|computer|recording|voicemail|answering machine)\b(?! shop)/i,
      aiAnswer: "I'm an AI assistant, not a person. I can book you in and answer questions, or take a message so someone on the team calls you back. What would you like?",
      asksRecording: /\b(record(ed|ing)?|transcrib(ed|ing)|transcript|taped)\b/i,
      recordingAnswer: "Yes. Our service provider turns this call into text, and it's kept in the call log. You can end the call at any time. Is there anything I can help with?",
    },
  };
  const truth = TRUTH[B.lang || "en"] || TRUTH.en;
  const greeting = () => `${truth.notice} ${B.greeting || truth.ask}`;
  /** The fixed, true answer to "are you a real person?" and "is this recorded?", or null. No model is asked. */
  const straightAnswer = (said) => { const t = String(said || "").replace(/\u2019/g, "'"); return truth.isAsking.test(t) ? truth.aiAnswer : truth.asksRecording.test(t) ? truth.recordingAnswer : null; };
  const nextOpen = (d) => { let x = new Date(d); for (let i = 0; i < 7 && isClosed(iso(x)); i++) x = addDays(x, 1); return x; };

  /* Seed: a believable, clearly sample day. Appointments are laid out per station from the real menu;
     sample calls are built from the same facts the receptionist uses, so they can never contradict them. */
  function seed() {
    const names = B.sampleClients && B.sampleClients.length ? B.sampleClients : ["Ana R.", "Mia T.", "Jordan K.", "Priya G."];
    const appts = [], quota = [4, 3, 2, 1];
    // Nobody is in two chairs at once.
    const free = (date, m, mins) => { const busy = new Set(appts.filter((a) => a.date === date && toMin(a.start) < m + mins && toMin(a.start) + a.mins > m).map((a) => a.client)); return names.map((_, i) => names[(n + i) % names.length]).find((x) => !busy.has(x)) || "Walk-in"; };
    let day = nextOpen(new Date()), n = 0;
    for (let k = 0; k < quota.length; k++) {
      const date = iso(day);
      CHAIRS.forEach((c, ci) => {
        const menu = SERVICES.filter((s) => typeOf(s.cat) === c.type);
        if (!menu.length) return;
        let m = OPEN * 60 + ((ci + k) % 2) * 30;
        for (let j = 0; j < quota[k]; j++) {
          const s = menu[(j + ci + k) % menu.length];
          if (m + s.mins > CLOSE * 60) break;
          appts.push({ id: "a" + n, date, chair: c.id, service: s.id, start: fromMin(m), mins: s.mins, client: free(date, m, s.mins), source: ["voice", "web", "walk-in"][n % 3], status: "confirmed" });
          n++; m += s.mins + 30 * ((j + ci) % 3);
        }
      });
      day = nextOpen(addDays(day, 1));
    }
    const now = Date.now(), s0 = SERVICES[0], hi = greeting();
    const name0 = names[0].split(" ")[0], name1 = (names[1] || names[0]).split(" ")[0];
    const wd = nextOpen(addDays(new Date(), 2)).toLocaleDateString("en-US", { weekday: "long" });
    const calls = [
      { id: "c1", at: now - 14 * 60e3, from: "(555) 010-0147", name: names[0], secs: 94, outcome: "Booked", summary: `${s0.name} booked for later this week.`,
        transcript: [["ai", hi], ["caller", `Hi, can I book a ${s0.name.toLowerCase()} this week?`], ["ai", `We can. It takes about ${s0.mins} minutes. What day works best?`], ["caller", `${wd} morning if you have it.`], ["ai", `I have 10am on ${wd}. Can I get your first name?`], ["caller", name0 + "."], ["ai", `You're booked, ${name0}. ${wd} at 10am. See you then.`]] },
      { id: "c2", at: now - 95 * 60e3, from: "(555) 010-0132", name: "Unknown", secs: 38, outcome: "Answered", summary: "Asked about opening hours.",
        transcript: [["ai", hi], ["caller", "What are your hours?"], ["ai", `We're open ${B.hours.spoken}. Want me to find you a time?`], ["caller", "Not yet, thanks."], ["ai", "Anytime. Have a lovely day."]] },
      { id: "c3", at: now - 3 * 3600e3, from: "(555) 010-0166", name: "Unknown", secs: 26, outcome: "Message taken", summary: `Wants to speak with ${B.owner} about a group booking. Callback requested.`,
        transcript: [["ai", hi], ["caller", `I'd like to talk to ${B.owner} about a group booking.`], ["ai", `Happy to pass that on. I'll flag it for ${B.owner} and someone will call you back. Can I get your name?`], ["caller", name1 + "."], ["ai", `Thank you, ${name1}. Someone will call you back.`]] },
      { id: "c4", at: now - 26 * 3600e3, from: "(555) 010-0108", name: "Unknown", secs: 31, outcome: "Answered", summary: "Asked for directions and parking.",
        transcript: [["ai", hi], ["caller", "Where are you, and is there parking?"], ["ai", `We're at ${B.address.spoken}. ${B.parking}`], ["caller", "Perfect, thanks."]] },
    ];
    return { appts, calls, seededOn: iso(new Date()) };
  }

  let state = null;
  function load() {
    if (state) return state;
    try { state = JSON.parse(localStorage.getItem(KEY)); } catch (e) { state = null; }
    if (!state || state.seededOn !== iso(new Date())) state = seed();
    return state;
  }
  function save() { try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (e) { /* private mode: keep in memory */ } window.dispatchEvent(new CustomEvent("od:change")); }

  const overlaps = (a, b) => a.start < b.end && b.start < a.end;
  function busy(chairId, date, startMin, endMin, ignoreId) {
    return load().appts.some((x) => x.chair === chairId && x.date === date && x.id !== ignoreId && x.status !== "cancelled" &&
      overlaps({ start: startMin, end: endMin }, { start: toMin(x.start), end: toMin(x.start) + x.mins }));
  }
  function chairFor(serviceId, date, start) {
    const s = svc(serviceId), a = toMin(start);
    return chairsOf(typeOf(s.cat)).find((c) => !busy(c.id, date, a, a + s.mins));
  }
  function slots(serviceId, date) {
    const s = svc(serviceId);
    if (!s || isClosed(date)) return [];
    const out = [], nowMin = date === iso(new Date()) ? new Date().getHours() * 60 + new Date().getMinutes() + 30 : -1;
    for (let m = OPEN * 60; m + s.mins <= CLOSE * 60; m += 30) {
      if (m < nowMin) continue;
      if (chairFor(serviceId, date, fromMin(m))) out.push(fromMin(m));
    }
    return out;
  }
  function book({ service, date, start, client, phone, email, notes, source }) {
    if (!svc(service) || isClosed(date)) return null;
    const chair = chairFor(service, date, start);
    if (!chair) return null;
    const a = { id: "a" + Date.now() + Math.floor(Math.random() * 99), date, chair: chair.id, service, start, mins: svc(service).mins, client: client || "Guest", phone, email, notes, source: source || "web", status: "confirmed", fresh: true };
    load().appts.push(a); save(); return a;
  }
  function logCall(c) { load().calls.unshift(Object.assign({ id: "c" + Date.now(), at: Date.now() }, c)); save(); }
  function reset() { state = seed(); save(); }

  window.OD = { B, NOUN, CHAIRS, CATS, SERVICES, EXTRAS, OPEN, CLOSE, iso, addDays, toMin, fromMin, fmt12, isClosed, svc, typeOf, chairsOf, greeting, notice: truth.notice, straightAnswer, languages: Object.keys(TRUTH), load, save, slots, book, chairFor, logCall, reset };
})();
