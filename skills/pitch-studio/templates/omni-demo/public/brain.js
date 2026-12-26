/* LLM receptionist. Same interface as the rules engine (open, reply, finish), so the call UI is unchanged.
   The model runs in the Worker (/api/chat) and answers as JSON {say, check, book, message, end}.
   Availability checks and bookings run here against the demo calendar, so it can only offer and book real
   open slots. If the brain is unreachable, the rules engine (rules.js) takes over mid-call. */
(function () {
  const { SERVICES, svc, slots, book, fmt12, iso, addDays, isClosed, logCall, CHAIRS, greeting, straightAnswer } = OD;
  const Rules = window.ODRules;
  const wd = (d) => new Date(d + "T12:00:00").toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" });

  function Call(ui) {
    const msgs = [], transcript = [], facts = [];
    const S = { booked: null, message: null, name: null, topics: new Set() };
    let fallback = null, busy = false;
    const say = (text) => { transcript.push(["ai", text]); msgs.push({ role: "assistant", content: text }); ui.onAI(text); };

    function context() {
      const today = new Date(), days = [];
      for (let i = 0; i < 7; i++) { const d = iso(addDays(today, i)); days.push(`${d} = ${i === 0 ? "today, " : i === 1 ? "tomorrow, " : ""}${wd(d)}${isClosed(d) ? " (closed)" : ""}`); }
      return "SERVICES (id: name, minutes, price):\n" + SERVICES.map((s) => `${s.id}: ${s.name}, ${s.mins} min, $${s.price}`).join("\n") +
        "\n\nCALENDAR:\n" + days.join("\n") + "\nNow: " + today.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" }) +
        "\n\nAVAILABILITY:\n" + (facts.length ? facts.slice(-8).join("\n") : "none checked yet") +
        (S.booked ? `\n\nALREADY BOOKED this call: ${svc(S.booked.service).name} ${S.booked.date} ${S.booked.start} for ${S.booked.client}.` : "");
    }
    function check(c) {
      if (!c || !svc(c.service)) return;
      const ds = c.date ? [c.date] : [0, 1, 2, 3, 4, 5, 6].map((i) => iso(addDays(new Date(), i)));
      for (const d of ds) {
        const l = slots(c.service, d);
        facts.push(`${c.service} on ${d}: ${l.length ? l.slice(0, 12).map((t) => `${fmt12(t)} (${t})`).join(", ") : "no openings"}`);
      }
    }
    async function think(depth, note) {
      const send = note ? msgs.concat({ role: "user", content: note }) : msgs;
      const r = await fetch("api/chat", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ messages: send, context: context() }) });
      if (!r.ok) throw new Error("brain " + r.status);
      const j = await r.json();
      if (j.check && !j.book && depth < 2) { S.topics.add("booking"); check(j.check); return think(depth + 1, note); }
      if (j.book && !S.booked) {
        const b = j.book, ok = svc(b.service) && slots(b.service, b.date).includes(b.time);
        const a = ok && book({ service: b.service, date: b.date, start: b.time, client: b.name || "Guest", source: "voice" });
        if (a) { S.booked = a; S.name = b.name; S.topics.add("booking"); }
        else if (depth < 2) { check({ service: b.service, date: b.date }); return think(depth + 1, "(system note: that slot is not open. Apologise briefly and offer the closest times from AVAILABILITY.)"); }
      }
      if (j.message) { S.message = j.message; S.name = S.name || j.message.name; S.topics.add("callback"); }
      return j;
    }
    const open = () => say(greeting());
    async function reply(raw) {
      if (fallback) return fallback.reply(raw);
      transcript.push(["caller", raw]); msgs.push({ role: "user", content: raw });
      const fixed = straightAnswer(raw); if (fixed && !busy) return say(fixed);
      if (busy) return;
      busy = true;
      try {
        const j = await think(0);
        if (j.end) ui.onEnd();
        say(j.say || (S.booked ? `You're booked, ${S.name || "thank you"}. Anything else?` : "Sorry, could you say that again?"));
      } catch (e) {
        fallback = Rules(ui); fallback.reply(raw); // brain down: same UI, rules engine
      } finally { busy = false; }
    }
    function finish(secs) {
      if (fallback) return fallback.finish(secs);
      const outcome = S.booked ? "Booked" : S.message ? "Message taken" : transcript.length > 2 ? "Answered" : "Abandoned";
      const summary = S.booked ? `${svc(S.booked.service).name} booked for ${S.booked.date} at ${fmt12(S.booked.start)}, ${CHAIRS.find((c) => c.id === S.booked.chair).name}.`
        : S.message ? `Message for the team: ${S.message.note || "call back"} (${S.message.phone || "no number"}).`
        : S.topics.size ? "Asked about " + [...S.topics].join(", ") + "." : "Short call, no request captured.";
      logCall({ from: "Website demo", name: S.name || "Web visitor", secs, outcome, summary, transcript, demo: true });
    }
    return { open, reply, finish };
  }
  window.ODCall = Call;
})();
