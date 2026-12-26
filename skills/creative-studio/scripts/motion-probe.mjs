#!/usr/bin/env node
// motion-probe: measure every animation and transition a page runs, on load and per interaction, and
// (with --check) fail on motion-budget breaks. Run the same probe on a reference and on your rebuild so the
// numbers compare 1:1. Zero spend: local Chrome via playwright-core.
//
//   node scripts/motion-probe.mjs <url|file.html> [--steps steps.json] [--out motion.json] [--check] [--json]
//
// Per window it records: every Web Animation the engine creates (CSS transitions, CSS animations, WAAPI) with
// real timing and keyframes; a per-frame trace of watched elements (rect, opacity, transform) giving the actual
// curve, duration, overshoot and best-fit easing; and SVG attribute mutations (JS chart tweens such as Recharts
// never show up in getAnimations()). A second load under prefers-reduced-motion reports what still moves.
//
// steps.json: [{ "label", "watch": [css...], one action, "win"?: ms, "pair"?: "name", "phase"?: "enter"|"exit" }]
//   actions: "click": sel | "hover": sel | "press": key | "sweep": sel (pointer moves 40% → 60% across it)
//            "reveal": sel (scroll it into view, then watch the clock)
//            "scrub": sel (scroll it from entering to leaving; times are then thousandths of that pass, not ms)
// Budgets (--check): exits faster than their entrance (same "pair"); settle time is reported, not gated;
// SVG mutations per interaction ≤ --max-svg (200: catches per-frame chart redraws); reduced-motion load runs
// 0 spatial animations. Exit 1 when any budget fails.
import "./lib/help.mjs";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { openBrowser } from "./lib/browser.mjs";
import { isMain } from "./lib/args.mjs";

const INIT = () => {
	const desc = (el) => {
		if (!el || !el.tagName) return String(el);
		const cls = (el.getAttribute("class") || "").split(/\s+/).filter(Boolean).slice(0, 3).join(".");
		return el.tagName.toLowerCase() + (el.id ? "#" + el.id : "") + (cls ? "." + cls : "");
	};
	const seen = new WeakSet();
	const rec = { t0: 0, anims: [], frames: {}, svgMut: { n: 0, first: null, last: null }, running: false, sels: [] };
	const grab = (t) => {
		for (const a of document.getAnimations()) {
			if (seen.has(a)) continue;
			seen.add(a);
			const e = a.effect, ct = e?.getComputedTiming?.() || {}, tm = e?.getTiming?.() || {};
			let kf = [];
			try { kf = e.getKeyframes().map((k) => { const o = {}; for (const [p, v] of Object.entries(k)) if (!["computedOffset", "composite"].includes(p)) o[p] = typeof v === "string" ? v.slice(0, 90) : v; return o; }); } catch {}
			rec.anims.push({ at: Math.round(t - rec.t0), kind: a.constructor.name, name: a.animationName || a.transitionProperty || a.id || "",
				target: desc(e?.target) + (e?.pseudoElement || ""), duration: ct.duration, delay: tm.delay, easing: tm.easing, iterations: tm.iterations, keyframes: kf.slice(0, 4) });
		}
	};
	const sample = (t) => {
		for (const s of rec.sels) {
			const el = [...document.querySelectorAll(s)].find((x) => x.getClientRects().length) || null;
			const f = (rec.frames[s] ||= []);
			if (!el) { f.push({ t: Math.round(t - rec.t0), none: 1 }); continue; }
			const r = el.getBoundingClientRect(), c = getComputedStyle(el);
			f.push({ t: Math.round(t - rec.t0), x: +r.x.toFixed(1), y: +r.y.toFixed(1), w: +r.width.toFixed(1), h: +r.height.toFixed(1), o: +(+c.opacity).toFixed(3), tf: c.transform === "none" ? "" : c.transform, bg: c.backgroundColor });
		}
	};
	const loop = (t) => { if (!rec.running) return; grab(t); sample(t); requestAnimationFrame(loop); };
	const mo = new MutationObserver((ms) => {
		if (!rec.running) return;
		const t = Math.round(performance.now() - rec.t0);
		for (const m of ms) if (m.target instanceof SVGElement) { rec.svgMut.n++; rec.svgMut.first ??= t; rec.svgMut.last = t; }
	});
	// Times count from when the page received the pointer, click, key or scroll, not from when it was asked for: a busy computer
	// can take a tenth of a second to deliver one.
	let cue = null, wait = null;
	for (const type of ["pointerover", "click", "keydown"]) addEventListener(type, (e) => { if (wait && cue === null && wait.type === type && (!wait.on || e.composedPath().some((x) => x.matches?.(wait.on)))) cue = performance.now(); }, { capture: true, passive: true });
	const fromCue = (r) => {
		if (cue === null) return r; const d = Math.round(cue - rec.t0);
		for (const a of r.anims) a.at -= d; for (const f of Object.values(r.frames)) for (const p of f) p.t -= d;
		for (const k of ["first", "last"]) if (r.svgMut[k] !== null) r.svgMut[k] -= d; return r;
	};
	window.__mt = {
		cue() { cue = performance.now(); },
		start(sels = [], on = null) {
			cue = null; wait = on;
			rec.t0 = performance.now(); rec.anims = []; rec.frames = {}; rec.sels = sels; rec.svgMut = { n: 0, first: null, last: null };
			for (const a of document.getAnimations()) seen.add(a);
			rec.running = true; requestAnimationFrame(loop);
		},
		at(t) { rec.t0 = 0; sample(t); },
		hold() { rec.running = false; rec.frames = {}; },
		stop() { rec.running = false; return fromCue(JSON.parse(JSON.stringify(rec))); },
	};
	document.addEventListener("DOMContentLoaded", () => mo.observe(document.body, { subtree: true, attributes: true,
		attributeFilter: ["d", "x", "y", "width", "height", "transform", "points", "cx", "cy", "r", "stroke-dasharray", "stroke-dashoffset", "opacity", "style"] }));
	rec.running = true; requestAnimationFrame(loop);
};

// Fit the sampled curve of one channel to common easings (RMSE of normalised progress vs time).
const EASES = { linear: [0, 0, 1, 1], ease: [0.25, 0.1, 0.25, 1], "ease-out": [0, 0, 0.58, 1], "ease-in-out": [0.42, 0, 0.58, 1],
	"material (.4,0,.2,1)": [0.4, 0, 0.2, 1], "expo-out (.16,1,.3,1)": [0.16, 1, 0.3, 1], "quint-out (.22,1,.36,1)": [0.22, 1, 0.36, 1] };
const bez = ([x1, y1, x2, y2], x) => { let lo = 0, hi = 1, t = x; for (let i = 0; i < 30; i++) { t = (lo + hi) / 2; const bx = 3 * (1 - t) ** 2 * t * x1 + 3 * (1 - t) * t * t * x2 + t ** 3; bx < x ? (lo = t) : (hi = t); } return 3 * (1 - t) ** 2 * t * y1 + 3 * (1 - t) * t * t * y2 + t ** 3; };
export function analyseTrace(frames) {
	const out = {}, f = frames.filter((x) => !x.none);
	if (f.length < 2) return out;
	const tf = (s) => { const m = s && s.match(/matrix\(([^)]+)\)/); if (!m) return { sx: 1, r: 0, tx: 0, ty: 0 }; const v = m[1].split(",").map(Number); return { sx: Math.hypot(v[0], v[1]), r: Math.atan2(v[1], v[0]) * 180 / Math.PI, tx: v[4], ty: v[5] }; };
	let turn = 0; const spun = f.map((p, i) => { const r = tf(p.tf).r; if (i) { let d = r - tf(f[i - 1].tf).r; d -= 360 * Math.round(d / 360); turn += d; } else turn = r; return turn; }); // past 180° keep counting
	const ch = { x: f.map((p) => p.x), y: f.map((p) => p.y), w: f.map((p) => p.w), h: f.map((p) => p.h), o: f.map((p) => p.o), scale: f.map((p) => tf(p.tf).sx), turn: spun, tx: f.map((p) => tf(p.tf).tx), ty: f.map((p) => tf(p.tf).ty) };
	for (const [k, v] of Object.entries(ch)) {
		const a = v[0], b = v[v.length - 1], span = Math.abs(b - a), maxDev = Math.max(...v.map((x) => Math.abs(x - a)));
		if (maxDev < 0.5 && !(k === "o" && maxDev > 0.01) && !(k === "scale" && maxDev > 0.002)) continue;
		let s = 0; while (s < v.length - 1 && Math.abs(v[s + 1] - a) < 1e-3) s++;
		let e = v.length - 1; while (e > s && Math.abs(v[e - 1] - b) < 1e-3) e--;
		const t0 = f[s].t, dur = f[e].t - t0;
		let stall = 0; for (let i = 0; i <= s; i++) stall += Math.max(0, f[i].t - Math.max(0, i ? f[i - 1].t : 0) - 17); // the computer drew nothing: not the page waiting
		const over = span > 0 ? Math.max(0, ...v.map((x) => ((x - b) * Math.sign(b - a)) / span)) : 0;
		let fit = null;
		if (dur > 40 && span > 0) for (const [n, cp] of Object.entries(EASES)) {
			let err = 0, c = 0;
			for (let i = s; i <= e; i++) { err += ((v[i] - a) / (b - a) - bez(cp, (f[i].t - t0) / dur)) ** 2; c++; }
			const r = Math.sqrt(err / c); if (!fit || r < fit.rmse) fit = { ease: n, rmse: +r.toFixed(3) };
		}
		out[k] = { from: +a.toFixed(3), to: +b.toFixed(3), startMs: t0, stallMs: stall, durMs: dur, edgeMs: e > s ? [f[s + 1].t - t0, f[e].t - f[e - 1].t] : [0, 0], overshoot: +over.toFixed(3), fit,
			// The shape itself at 21 even points, so two recordings can be compared without guessing an easing name.
			curve: dur > 0 && span > 0 ? Array.from({ length: 21 }, (_, k) => { const at = t0 + dur * k / 20; let i = s; while (i < e && f[i + 1].t < at) i++; const p = f[i], q = f[Math.min(i + 1, e)], g = q.t > p.t ? Math.min(1, Math.max(0, (at - p.t) / (q.t - p.t))) : 0; return +(((v[i] + (v[Math.min(i + 1, e)] - v[i]) * g) - a) / (b - a)).toFixed(3); }) : null };
	}
	const bgs = [...new Set(f.map((p) => p.bg))];
	if (bgs.length > 1) out.bg = { from: bgs[0], to: bgs.at(-1), steps: bgs.length, settleMs: f.find((p) => p.bg === bgs.at(-1)).t };
	return out;
}
// A page that is being scrolled moves every box, so there only the element's own changes count.
const settleMs = (traces, scrolled) => Math.max(0, ...Object.values(traces).flatMap((t) => Object.entries(t).filter(([k]) => !(scrolled && (k === "x" || k === "y"))).map(([, c]) => (c.durMs ?? 0))));

export function checkBudgets(result, { maxSvg = 200 } = {}) {
	const fails = [], pairs = {};
	for (const [label, s] of Object.entries(result.steps)) {
		if (s.error) { fails.push(`${label}: step failed (${s.error})`); continue; }
		if (s.svgMut > maxSvg) fails.push(`${label}: ${s.svgMut} SVG mutations (> ${maxSvg}; redrawing charts per frame?)`);
		if (s.pair && s.phase) (pairs[s.pair] ||= {})[s.phase] = { label, ms: s.settleMs };
	}
	for (const [n, p] of Object.entries(pairs)) if (p.enter && p.exit && p.exit.ms >= p.enter.ms && p.enter.ms > 0)
		fails.push(`${n}: exit ${p.exit.label} (${p.exit.ms}ms) must be faster than enter ${p.enter.label} (${p.enter.ms}ms)`);
	if (result.reduced.spatial > 0) fails.push(`reduced motion: ${result.reduced.spatial} spatial animations still run on load`);
	return fails;
}

async function act(pg, st) {
	if (st.click) await pg.locator(st.click).first().click();
	else if (st.hover) await pg.locator(st.hover).first().hover();
	else if (st.press) await pg.keyboard.press(st.press);
	else if (st.reveal) await pg.locator(st.reveal).first().evaluate((e) => { window.__mt.cue(); scrollTo({ top: scrollY + e.getBoundingClientRect().top - innerHeight * 0.6, behavior: "instant" }); });
	else if (st.scrub) {
		await pg.evaluate(() => window.__mt.hold());
		const [a, b] = await pg.locator(st.scrub).first().evaluate((e) => { const r = e.getBoundingClientRect(), t = r.top + scrollY; return [Math.max(0, t - innerHeight), Math.min(document.documentElement.scrollHeight - innerHeight, t + r.height)]; });
		for (let k = 0; k <= 40; k++) { await pg.evaluate((y) => scrollTo({ top: y, behavior: "instant" }), a + (b - a) * k / 40); await pg.waitForTimeout(k ? 90 : 700); await pg.evaluate((t) => window.__mt.at(t), k * 25); }
	}
	else if (st.sweep) { const b = await pg.locator(st.sweep).first().boundingBox(); const y = b.y + b.height / 2; await pg.mouse.move(b.x + b.width * 0.4, y); await pg.mouse.move(b.x + b.width * 0.6, y, { steps: 6 }); }
}

export async function probe(target, { steps = [], width = 1440, height = 900, slowBy = 0 } = {}) { // slowBy: for tests
	const url = /^(https?|file):/.test(target) ? target : pathToFileURL(path.resolve(target.split("?")[0])).href + (target.includes("?") ? "?" + target.split("?")[1] : "");
	const browser = await openBrowser();
	try {
		const run = async (reducedMotion) => {
			const ctx = await browser.newContext({ viewport: { width, height }, reducedMotion });
			await ctx.addInitScript(INIT);
			const pg = await ctx.newPage();
			const errors = [];
			pg.on("pageerror", (e) => errors.push(String(e)));
			await pg.goto(url, { waitUntil: "load", timeout: 60000 });
			await pg.waitForTimeout(3000);
			return { ctx, pg, errors, load: await pg.evaluate(() => window.__mt.stop()) };
		};
		const main = await run("no-preference");
		const result = { url, measuredAt: new Date().toISOString(), viewport: { width, height },
			load: { anims: main.load.anims.length, svgMut: main.load.svgMut.n, svgSpanMs: main.load.svgMut.last, detail: main.load.anims }, steps: {} };
		for (const st of steps) {
			try {
				await main.pg.evaluate(([s, on]) => window.__mt.start(s, on), [st.watch || [], st.hover ? { type: "pointerover", on: st.hover } : st.click ? { type: "click", on: st.click } : st.press ? { type: "keydown" } : null]);
				if (slowBy) await main.pg.waitForTimeout(slowBy);
				await act(main.pg, st);
				await main.pg.waitForTimeout(st.win || 700);
				const r = await main.pg.evaluate(() => window.__mt.stop());
				const traces = Object.fromEntries(Object.entries(r.frames).map(([s, fr]) => [s, analyseTrace(fr)]));
				result.steps[st.label] = { pair: st.pair, phase: st.phase, ...(st.scrub ? { by: "scroll" } : st.reveal ? { by: "reveal" } : {}), anims: r.anims.length, svgMut: r.svgMut.n, settleMs: settleMs(traces, st.scrub || st.reveal), traces, detail: r.anims };
			} catch (e) { result.steps[st.label] = { error: String(e).split("\n")[0].slice(0, 160) }; }
			await main.pg.waitForTimeout(250);
		}
		const red = await run("reduce");
		const sp = /transform|translate|scale|rotate|width|height|inset|left|top|stroke-dash/;
		result.reduced = { anims: red.load.anims.length, spatial: red.load.anims.filter((a) => a.iterations !== Infinity && sp.test(JSON.stringify(a.keyframes))).length, svgMut: red.load.svgMut.n };
		result.pageErrors = [...main.errors, ...red.errors];
		return result;
	} finally { await browser.close(); }
}

if (isMain(import.meta.url)) {
	const a = process.argv.slice(2), opt = (n, d) => { const i = a.indexOf(n); return i >= 0 ? a[i + 1] : d; };
	const target = a.find((x, i) => !x.startsWith("--") && !a[i - 1]?.match(/^--(steps|out|max-svg|width|height)$/));
	if (!target) { console.error("usage: motion-probe.mjs <url|file.html> [--steps steps.json] [--out motion.json] [--check] [--json]"); process.exit(2); }
	const steps = opt("--steps") ? JSON.parse(fs.readFileSync(opt("--steps"), "utf8")) : [];
	const result = await probe(target, { steps, width: +opt("--width", 1440), height: +opt("--height", 900) }).catch((e) => { console.error(`✖ ${e.message.split("\n")[0]}`); process.exit(1); });
	const fails = a.includes("--check") ? checkBudgets(result, { maxSvg: +opt("--max-svg", 200) }) : [];
	if (result.pageErrors.length) fails.push(...result.pageErrors.map((e) => `page error: ${e.slice(0, 160)}`));
	if (opt("--out")) fs.writeFileSync(opt("--out"), JSON.stringify(result, null, 1));
	if (a.includes("--json")) console.log(JSON.stringify({ ok: !fails.length, fails, load: { anims: result.load.anims, svgMut: result.load.svgMut }, reduced: result.reduced,
		steps: Object.fromEntries(Object.entries(result.steps).map(([k, s]) => [k, s.error ? { error: s.error } : { anims: s.anims, svgMut: s.svgMut, settleMs: s.settleMs }])) }, null, 1));
	else {
		console.log(`load: ${result.load.anims} animations, ${result.load.svgMut} SVG mutations · reduced motion: ${result.reduced.anims} animations (${result.reduced.spatial} spatial)`);
		for (const [k, s] of Object.entries(result.steps)) {
			if (s.error) { console.log(`  ${k.padEnd(22)} ERROR ${s.error}`); continue; }
			const ch = Object.values(s.traces).flatMap((t) => Object.entries(t)).filter(([n, c]) => c.durMs).sort((x, y) => y[1].durMs - x[1].durMs)[0];
			console.log(`  ${k.padEnd(22)} ${String(s.settleMs).padStart(4)}ms  anims ${String(s.anims).padStart(3)}  svg ${String(s.svgMut).padStart(4)}${ch ? `  ${ch[0]} ${ch[1].fit ? ch[1].fit.ease : ""}${ch[1].overshoot ? ` overshoot ${ch[1].overshoot}` : ""}` : ""}`);
		}
		for (const f of fails) console.log("FAIL", f);
	}
	process.exit(fails.length ? 1 : 0);
}
