/* Tells the person who made this preview that someone looked at it: opened, how far down, tried the booking or the call.
   No cookies, no names, no recordings, nothing typed. Counts only after a real tap, key or scroll, so email scanners and
   link previews don't count. A browser that opened the page once with #team at the end is never counted. */
(function () {
  try { if (location.hash === "#team") localStorage.setItem("hub-team", "1"); if (localStorage.getItem("hub-team")) return; } catch (e) { /* storage off: count as a visitor */ }
  var opened = false, sent = 0, once = {};
  function post(o) { try { navigator.sendBeacon("api/seen", JSON.stringify(o)); } catch (e) { /* offline */ } }
  function depth() {
    var h = document.documentElement.scrollHeight, d = Math.min(100, Math.round(((scrollY + innerHeight) / h) * 100)), step = d >= 95 ? 100 : Math.floor(d / 25) * 25;
    if (opened && step > sent) { sent = step; post({ depth: step }); }
  }
  function real(e) {
    if (!e.isTrusted) return;
    if (!opened) { opened = true; post({ open: 1 }); depth(); }
    var t = e.type === "click" && e.target.closest ? e.target.closest("[data-book],#callStart") : null, k = t && (t.id === "callStart" ? "call" : "book");
    if (k && !once[k]) { once[k] = 1; var o = {}; o[k] = 1; post(o); }
  }
  ["pointerdown", "wheel", "touchmove", "keydown", "click"].forEach(function (n) { addEventListener(n, real, { passive: true, capture: true }); });
  addEventListener("scroll", depth, { passive: true });
})();
