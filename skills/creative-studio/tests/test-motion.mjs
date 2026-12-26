#!/usr/bin/env node
// Motion match: a true copy passes, and every planted difference is named with what to change. $0, offline.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { CORE, harness } from "./lib/harness.mjs";

const h = harness(CORE, { label: "motion" }), { t, TMP } = h, f = (n) => path.join(TMP, n), M = await h.imp("scripts/motion-match.mjs"), P = await h.imp("scripts/motion-probe.mjs");
const CLI = path.join(CORE, "scripts/motion-match.mjs"), ease = (k) => 1 - (1 - k) ** 3;
/** A recording as the probe would trace it: items that rise and fade, one after another. */
const film = ({ ms = 600, gap = 120, up = 40, curve = ease, start = 100, items = 3, fade = true, by } = {}) => ({ measuredAt: String(Math.random()), steps: { appear: { by, traces: Object.fromEntries(Array.from({ length: items }, (_, i) => [`.i${i}`, P.analyseTrace(Array.from({ length: 125 }, (_, n) => { const at = n * 16, k = Math.min(1, Math.max(0, (at - start - i * gap) / ms)), v = curve(k); return { t: at, x: 0, y: 100 + up * (1 - v), w: 50, h: 20, o: fade ? +v.toFixed(3) : 1, tf: k < 1 ? `matrix(1, 0, 0, 1, 0, ${up * (1 - v)})` : "", bg: "red" }; }))])) } } });

console.log("\n# comparing");
await t("a copy inside every limit passes", () => assert.deepEqual(M.compare(film(), film({ ms: 640, gap: 130, up: 42, start: 130 })), []));
for (const [what, change, words, fix] of [
  ["too slow", { ms: 900 }, /takes the wrong time/, /Set the length to 6\d\d|Set the length to 5\d\d/], ["late", { start: 300 }, /starts at the wrong moment/, /by -?(19|20)\d ms/], ["bunched together", { gap: 20 }, /gap between item 1 and 2/, /Stagger them by 1[12]\d ms/],
  ["too far", { up: 80 }, /wrong distance/, /Move it 40 px/], ["the wrong way", { up: -40 }, /goes the other way/, /Swap/], ["linear", { curve: (k) => k }, /different feel/, /Use /], ["not fading", { fade: false }, /no fade/, /Animate it from 0 to 1/], ["one short", { items: 2 }, /nothing watched/, /same position/],
]) await t(`names a rebuild that is ${what}`, () => { const d = M.compare(film(), film(change)); assert.ok(d.some((x) => words.test(x.what) && fix.test(x.fix)), JSON.stringify(d, null, 1)); });
await t("extra movement and a missing step are named; a step the original couldn't run is not held against the copy", () => {
  assert.match(M.compare(film({ fade: false }), film())[0].what, /has fade the original doesn't/); const gone = film(); gone.steps = {}; assert.match(M.compare(film(), gone)[0].what, /not measured/); const r = film(); r.steps.appear = { error: "x" }; assert.deepEqual(M.compare(r, gone), []);
});
await t("a slow computer's coarse recording of the same short hover is a match; another easing is still named", () => {
  // 200 ms seen only every 33 ms, the first frame landing at a different moment each time.
  const hover = (curve, first, easing) => ({ steps: { point: { detail: [{ easing }], traces: { ".b": P.analyseTrace(Array.from({ length: 20 }, (_, n) => { const at = first + n * 33, v = curve(Math.min(1, Math.max(0, (at - 100) / 200))); return { t: at, x: 0, y: 100 - 6 * v, w: 50, h: 20, o: 1, tf: v ? `matrix(1, 0, 0, 1, 0, ${-6 * v})` : "", bg: "red" }; })) } } } });
  const all = [0, 6, 12, 18, 24, 30], a = all.map((p) => hover(ease, p, "ease-out")); assert.ok(a.some((x) => M.feel(a[0].steps.point.traces[".b"].ty, x.steps.point.traces[".b"].ty, true) > M.TOLERANCE.curve), "the recordings do differ");
  for (const x of a) for (const y of a) assert.deepEqual(M.compare(x, y), []);
  for (const p of all) assert.match(M.compare(a[0], hover((k) => k, p, "linear"))[0]?.what || "", /different feel/);
});
await t("a computer that froze before the movement is not held against the copy; a real wait still is", () => {
  const seen = (start, skip) => ({ steps: { r: { by: "reveal", traces: { ".r": P.analyseTrace(Array.from({ length: 80 }, (_, n) => n * 16).filter((at) => !skip || at < skip[0] || at >= skip[1]).map((at) => ({ t: at, x: 0, y: 0, w: 9, h: 9, o: +ease(Math.min(1, Math.max(0, (at - start) / 600))).toFixed(3), tf: "", bg: "red" }))) } } } });
  assert.deepEqual(M.compare(seen(16), seen(144, [16, 144])), []); assert.deepEqual(M.compare(seen(144, [16, 144]), seen(16)), []);
  assert.match(M.compare(seen(16), seen(144))[0]?.what || "", /wrong moment/); assert.match(M.compare(seen(16), seen(320, [16, 144]))[0]?.what || "", /wrong moment/);
});
await t("a spin past half a turn is a turn, not a change of size", () => {
  const tr = P.analyseTrace(Array.from({ length: 60 }, (_, n) => { const a = Math.min(1, n / 50) * Math.PI * 1.5; return { t: n * 16, x: 0, y: 0, w: 9, h: 9, o: 1, tf: `matrix(${Math.cos(a)}, ${Math.sin(a)}, ${-Math.sin(a)}, ${Math.cos(a)}, 0, 0)`, bg: "red" }; })); assert.ok(Math.abs(tr.turn.to - 270) < 1); assert.equal(tr.scale, undefined);
});
await t("a distance is told apart as fixed, a share of the height, a share of the width, or neither", () => {
  const at = (fn) => ({ computer: fn(1440, 900), taller: fn(1440, 1300), wider: fn(1920, 900), phone: fn(390, 844) }); assert.equal(M.rule(at(() => ({ x: 0, y: 40 }))), "40 px at every size"); assert.equal(M.rule(at((w, hh) => ({ x: 0, y: hh * 0.2 }))), "20% of the window's height"); assert.equal(M.rule(at((w) => ({ x: w * 0.5, y: 0 }))), "50% of the window's width"); assert.match(M.rule(at((w) => ({ x: 0, y: w < 500 ? 10 : 90 }))), /differs by size/); assert.equal(M.rule({ computer: { x: 0, y: 40 } }), null);
});
await t("five rounds, then it stops and says so; comparing the same recording twice is one round", () => {
  fs.mkdirSync(f("ref")); fs.mkdirSync(f("b")); fs.writeFileSync(f("ref/motion.json"), JSON.stringify(film())); let r; const go = () => h.node([CLI, "compare", f("ref"), f("b")]), rec = (o) => fs.writeFileSync(f("b/motion.json"), JSON.stringify(film(o)));
  rec({ ms: 900 }); r = go(); assert.equal(r.status, 1); assert.match(r.stdout, /Round 1 of 5/); assert.match(go().stdout, /Round 1 of 5/); for (let i = 2; i <= 5; i++) { rec({ ms: 900 }); r = go(); } assert.equal(r.status, 3, r.stdout); assert.match(r.stdout, /Stop here/); rec(); assert.equal(go().status, 0);
});

console.log("\n# finding what drives it");
let web = true; try { (await h.imp("scripts/lib/browser.mjs")).loadPlaywright(); } catch { web = false; h.skip("finding and recording", "playwright-core isn't installed"); }
if (web) {
  const page = (ms = 600, far = 40) => `<!doctype html><style>body{margin:0;font:16px Arial}section{min-height:100vh}.r{opacity:0;transform:translateY(${far}px);transition:opacity ${ms}ms ease-out,transform ${ms}ms ease-out}.in .r{opacity:1;transform:none}.r:nth-child(2){transition-delay:120ms}.b{display:inline-block;padding:14px;transition:transform .2s}.b:hover{transform:translateY(-6px)}@keyframes s{to{transform:rotate(1turn)}}#spin{width:40px;height:40px;animation:s 3s linear infinite}.hold{min-height:200vh}.pin{position:sticky;top:0;height:60px}#m[hidden]{display:none}</style><section><a class="b" href="#">Order</a><button aria-expanded="false" onclick="m.hidden=!m.hidden">Menu</button><div id="m" hidden>Rye</div><div id="spin"></div></section><section id="hero"><div id="px">slow</div></section><section class="hold"><div class="pin">pinned</div></section><section class="g"><p class="r">One</p><p class="r">Two</p></section><section></section><script>new IntersectionObserver((l)=>l.forEach((x)=>x.isIntersecting&&x.target.classList.add("in")),{threshold:.2}).observe(document.querySelector(".g"));const h=document.getElementById("hero"),p=document.getElementById("px"),f=()=>{const r=h.getBoundingClientRect(),k=Math.min(1,Math.max(0,(innerHeight-r.top)/(innerHeight+r.height)));p.style.transform="translateY("+-k*innerHeight*.2+"px)"};addEventListener("scroll",f);f()</script>`;
  fs.writeFileSync(f("a.html"), page()); fs.writeFileSync(f("b.html"), page(1000, 70)); let found;
  await t("tells apart scroll, clock, pointer, press, pinned and endless", async () => {
    found = await M.find(f("a.html"), { sizes: ["computer"] }); const by = (re) => found.effects.filter((e) => re.test(e.on)).map((e) => e.by); assert.deepEqual(by(/#px/), ["follows the scroll"]); assert.deepEqual(by(/\.r/), ["starts when scrolled to", "starts when scrolled to"]); assert.deepEqual(by(/\.pin/), ["stays pinned"]); assert.deepEqual(by(/spin/), ["runs by itself"], JSON.stringify(found.effects)); assert.deepEqual(by(/^a\.b/), ["pointing"]); assert.ok(by(/^button/).includes("pressing"));
  });
  await t("a slow computer that delivers the pointer, click or key late doesn't make the movement look late", async () => {
    fs.writeFileSync(f("late.html"), "<!doctype html><style>.b{width:200px;height:60px;transition:transform .2s ease-out}#two:hover,.on{transform:translateY(-20px)}</style><button class=b id=one>One</button><button class=b id=two>Two</button><button class=b id=three>Three</button><script>three.onclick=()=>three.classList.add('on');addEventListener('keydown',()=>one.classList.add('on'))</script>");
    const steps = [{ label: "key", press: "a", watch: ["#one"] }, { label: "hover", hover: "#two", watch: ["#two"] }, { label: "click", click: "#three", watch: ["#three"] }];
    for (const slowBy of [0, 250]) for (const [label, s] of Object.entries((await P.probe(f("late.html"), { steps, slowBy })).steps)) {
      assert.ok(!s.error, s.error); const at = Object.values(s.traces)[0].ty.startMs; assert.ok(at > -60 && at < 110, `${label}, ${slowBy} ms late: starts at ${at} ms`);
    }
  });
  await t("the steps it writes measure a true copy as a match and a slower, longer one as different", async () => {
    const rec = (p, o) => M.record(p, { steps: found.steps, out: f(o) }), a = await rec(f("a.html"), "ra"), same = await rec(f("a.html"), "rs"), b = await rec(f("b.html"), "rb"); assert.ok(Object.values(a.steps).every((s) => !s.error), JSON.stringify(a.steps).slice(0, 400)); assert.deepEqual(M.compare(a, same), []);
    const d = M.compare(a, b); assert.ok(d.some((x) => /wrong time/.test(x.what)) && d.some((x) => /wrong distance/.test(x.what)), JSON.stringify(d)); assert.ok(!d.some((x) => /^(scroll|point)/.test(x.step)), JSON.stringify(d.filter((x) => !x.step.startsWith("appear")))); for (const p of ["computer.png", "phone.png"]) assert.ok(fs.statSync(f(`ra/${p}`)).size > 1000);
  });
}
h.done();
