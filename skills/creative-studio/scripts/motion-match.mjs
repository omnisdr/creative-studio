#!/usr/bin/env node
// Make a rebuilt page move like the one it learns from, and prove it with numbers. Free, runs on this machine.
//
//   node motion-match.mjs find <address> [--out ref]            what moves, and what makes it move
//   node motion-match.mjs record <address> --steps s.json --out <folder>     measure it, and photograph the whole page
//   node motion-match.mjs compare <ref folder> <build folder>   what still differs; five rounds, then stop and say so
//
// "find" tries four window sizes, because one size shows one sample of the rule: something that moves 180 px may really
// move a fifth of the window. It writes steps.json to start from. Copy that file for the rebuild, keep every label, and
// change the selectors to the rebuild's own, in the same order.
//
// A match means: timing within 0.08 s, the gap between items within 0.04 s, distance within 10%, and a curve that is at
// most 0.05 off. It measures movement only; colours, words and pictures are meant to be the client's own.
//
// Exit codes: 0 matches, 1 still differs (or could not run), 3 five rounds used.
import "./lib/help.mjs";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { openBrowser } from "./lib/browser.mjs";
import { clear } from "./lib/page-lint.mjs";
import { probe } from "./motion-probe.mjs";
import { isMain } from "./lib/args.mjs";

export const TOLERANCE = { ms: 80, gap: 40, travel: 0.1, curve: 0.05, pass: 50 };
const ROUNDS = 5, SIZES = { computer: [1440, 900], taller: [1440, 1300], wider: [1920, 900], phone: [390, 844] };
const address = (t) => (/^(https?|file):/.test(t) ? t : pathToFileURL(path.resolve(t)).href);

// ── compare ──
const NAMES = { tx: "sideways movement", ty: "up-and-down movement", x: "sideways movement", y: "up-and-down movement", scale: "growing or shrinking", w: "width", h: "height", o: "fade", turn: "turning" };
/** The channels worth comparing: a moved element also changes its box, and a scrolled page moves everything. */
function telling(trace, by) {
	const c = Object.entries(trace || {}).filter(([k, v]) => k !== "bg" && v.durMs > 0), has = (k) => c.some(([n]) => n === k);
	return Object.fromEntries(c.filter(([k]) => !(by && (k === "x" || k === "y")) && !(k === "x" && (has("tx") || has("scale"))) && !(k === "y" && (has("ty") || has("scale"))) && !((k === "w" || k === "h") && (has("scale") || has("turn"))) && !((k === "x" || k === "y") && has("turn"))));
}
const near = (n) => Math.round(n / 10) * 10, // a recording is only as fine as one frame
	travel = (c) => Math.abs(c.to - c.from);
/** How far apart two movements feel. A movement began somewhere in the frame after the last still one, and ended somewhere in
 *  the frame before the first still one. On a slow computer that is a large part of a short movement, so each end may slide
 *  by what isn't known, and no more. `exact` is for scrolling, where nothing depends on the clock. */
export function feel(x, y, exact = false) {
	const n = x.curve.length - 1, at = (u) => { const p = Math.min(1, Math.max(0, u)) * n, i = Math.min(n - 1, Math.floor(p)); return y.curve[i] + (y.curve[i + 1] - y.curve[i]) * (p - i); };
	const part = (c, i) => (exact ? 0 : Math.min(0.2, (c.edgeMs?.[i] || 0) / c.durMs)), slide = (low, high) => (low || high ? [0, 1, 2, 3, 4].map((k) => low + (high - low) * k / 4).concat(0) : [0]);
	let best = Infinity;
	for (const a of slide(-part(x, 0), part(y, 0))) for (const b of slide(-part(y, 1), part(x, 1))) best = Math.min(best, Math.sqrt(x.curve.reduce((sum, v, j) => sum + (v - at(a + (1 + b - a) * j / n)) ** 2, 0) / (n + 1)));
	return best;
}
/** What a coarse recording can't tell about when a movement began or ended, beyond the one frame every recording misses. */
const loose = (c, i) => Math.min(60, Math.max(0, (c.edgeMs?.[i] || 0) - 17));
/** How much of a later start is only the computer drawing nothing for a moment. A page that really waits keeps drawing. */
const froze = (x, y) => Math.min(250, (x.startMs > y.startMs ? x : y).stallMs || 0);
/** The easings the page itself names for a step, to settle what a coarse recording can't. */
const named = (s) => [...new Set((s.detail || []).flatMap((a) => [a.easing, ...(a.keyframes || []).map((k) => k.easing)]).filter((e) => e && e !== "linear"))].sort().join(" ");
/** Pure: every way the rebuild's movement differs from the original's, in words. */
export function compare(ref, build, tol = TOLERANCE) {
	const out = [], say = (step, what, was, is, fix) => out.push({ step, what, was, is, fix });
	for (const [label, r] of Object.entries(ref.steps)) {
		const b = build.steps[label]; if (r.error) continue;
		if (!b) { say(label, "not measured in the rebuild", "", "", "Add this step to the rebuild's steps file."); continue; } if (b.error) { say(label, "the step failed in the rebuild", "", b.error, "Fix the selector or the control."); continue; }
		const R = Object.entries(r.traces), B = Object.entries(b.traces), scrub = r.by === "scroll", unit = scrub ? "‰ of the scroll" : "ms", limit = scrub ? tol.pass : tol.ms, starts = [[], []], rough = [];
		R.forEach(([sel, rt], i) => {
			const who = `${label} › ${sel}`; if (!B[i]) { say(who, "nothing watched in its place", "", "", "List the rebuild's element at the same position in watch."); return; }
			const a = telling(rt, r.by), c = telling(B[i][1], b.by), lead = Object.keys(a).sort((p, q) => a[q].durMs - a[p].durMs)[0]; if (lead && c[lead]) { starts[0].push(a[lead].startMs); starts[1].push(c[lead].startMs); rough.push(scrub ? 0 : Math.max(loose(a[lead], 0), loose(c[lead], 0))); }
			for (const [k, x] of Object.entries(a)) {
				const y = c[k], name = NAMES[k]; if (!y) { say(who, `no ${name}`, `${x.from} → ${x.to}`, "still", `Animate it from ${x.from} to ${x.to} over ${near(x.durMs)} ${unit}.`); continue; }
				const early = scrub ? 0 : Math.max(loose(x, 0), loose(y, 0)), late = scrub ? 0 : Math.max(loose(x, 1), loose(y, 1));
				if (Math.abs(x.startMs - y.startMs) > limit + early + (scrub ? 0 : froze(x, y)) && !(starts[0].length > 1 && k === lead)) say(who, `${name} starts at the wrong moment`, `${x.startMs} ${unit}`, `${y.startMs} ${unit}`, `Change the delay by ${near(x.startMs - y.startMs)} ${unit}.`);
				if (Math.abs(x.durMs - y.durMs) > limit + early + late) say(who, `${name} takes the wrong time`, `${x.durMs} ${unit}`, `${y.durMs} ${unit}`, `Set the length to ${near(x.durMs)} ${unit}.`);
				const d = travel(x), e = travel(y), slack = Math.max(d * tol.travel, k === "o" ? 0.05 : k === "scale" ? 0.005 : 2); if (Math.abs(d - e) > slack) say(who, `${name} goes the wrong distance`, `${+d.toFixed(3)}`, `${+e.toFixed(3)}`, `Move it ${+d.toFixed(3)}${k === "o" || k === "scale" ? "" : k === "turn" ? "°" : " px"}.`);
				if (d && e && Math.sign(x.to - x.from) !== Math.sign(y.to - y.from)) say(who, `${name} goes the other way`, `${x.from} → ${x.to}`, `${y.from} → ${y.to}`, "Swap the direction.");
				else if (x.curve && y.curve) { const raw = feel(x, y, true), off = !scrub && raw > tol.curve && named(r) === named(b) ? feel(x, y) : raw; if (off > tol.curve) say(who, `${name} has a different feel`, x.fit?.rmse < 0.03 ? x.fit.ease : "its own curve", `${y.fit?.rmse < 0.03 ? y.fit.ease : "its own curve"}, ${off.toFixed(2)} off`, x.fit?.rmse < 0.03 ? `Use ${x.fit.ease}${x.overshoot > 0.02 ? ` with ${Math.round(x.overshoot * 100)}% overshoot` : ""}.` : x.overshoot > 0.02 ? `Use a spring that overshoots ${Math.round(x.overshoot * 100)}%.` : `Use linear(${x.curve.filter((_, j) => j % 2 === 0).join(", ")}).`); }
			}
			for (const k of Object.keys(c)) if (!a[k]) say(who, `has ${NAMES[k]} the original doesn't`, "still", `${c[k].from} → ${c[k].to}`, "Take it out.");
		});
		for (let i = 1; i < starts[0].length; i++) { const g = starts[0][i] - starts[0][i - 1], n = starts[1][i] - starts[1][i - 1]; if (Math.abs(g - n) > (scrub ? tol.pass : tol.gap + Math.max(rough[i], rough[i - 1]))) { say(label, `the gap between item ${i} and ${i + 1} is off`, `${g} ${unit}`, `${n} ${unit}`, `Stagger them by ${near(g)} ${unit}.`); break; } }
	}
	return out;
}

// ── find ──
function eyes() {
	const pick = (e) => {
		if (e.id && document.querySelectorAll("#" + CSS.escape(e.id)).length === 1) return "#" + CSS.escape(e.id);
		let s = ""; for (let x = e; x && x !== document.body; x = x.parentElement) { const c = [...x.classList].filter((k) => !/\d{4,}|:|\[/.test(k)).slice(0, 2).map((k) => "." + CSS.escape(k)).join(""), one = x.tagName.toLowerCase() + c, same = [...(x.parentElement?.children || [])].filter((y) => y.tagName === x.tagName); s = one + (same.length > 1 ? `:nth-of-type(${same.indexOf(x) + 1})` : "") + (s ? " > " + s : ""); if (document.querySelectorAll(s).length === 1) return s; }
		return s;
	};
	const look = (e) => { const c = getComputedStyle(e), m = c.transform === "none" ? [1, 0, 0, 1, 0, 0] : /\(([^)]+)/.exec(c.transform)[1].split(",").map(Number); return { o: +(+c.opacity).toFixed(2), x: Math.round((m[12] ?? m[4]) + (parseFloat(c.translate) || 0)), y: Math.round((m[13] ?? m[5]) + (parseFloat(c.translate.split(" ")[1]) || 0)), s: +Math.hypot(m[0], m[1]).toFixed(2), r: Math.round(Math.atan2(m[1], m[0]) * 180 / Math.PI), clip: c.clipPath, f: c.filter, c: c.backgroundColor + c.color + c.boxShadow + c.borderColor + c.textDecorationLine }; };
	window.__mm = { pick, all: [...document.querySelectorAll("body *")].filter((e) => !/^(SCRIPT|STYLE|BR)$/.test(e.tagName)).slice(0, 2500), snap: () => window.__mm.all.map((e) => (e.getClientRects().length ? look(e) : null)), tops: () => window.__mm.all.map((e) => (e.getClientRects().length ? Math.round(e.getBoundingClientRect().top) : null)) };
}
const differ = (a, b, colour = false) => !!a !== !!b || (a && (Math.abs(a.o - b.o) > 0.02 || Math.abs(a.x - b.x) > 1 || Math.abs(a.y - b.y) > 1 || Math.abs(a.s - b.s) > 0.005 || a.r !== b.r || a.clip !== b.clip || a.f !== b.f || (colour && a.c !== b.c)));
/** One window size: what follows the scroll, what the scroll starts, what stays pinned, and what never stops. */
async function sizeUp(page) {
	const snap = () => page.evaluate(() => window.__mm.snap()), pause = (n) => page.waitForTimeout(n);
	const rest = await snap(); await pause(350); const rest2 = await snap(), self = new Set(rest.map((a, i) => (differ(a, rest2[i]) ? i : -1))), seen = [], tops = [], [H, vh] = await page.evaluate(() => [document.documentElement.scrollHeight, innerHeight]);
	const ys = []; for (let y = 0; y <= H - vh + 1 && ys.length < 40; y += vh / 4) ys.push(y); for (const y of ys) { await page.evaluate((v) => scrollTo({ top: v, behavior: "instant" }), y); await pause(500); let s = await snap(); for (let k = 0; k < 4; k++) { await pause(250); const n = await snap(); if (!n.some((v, i) => !self.has(i) && differ(v, s[i]))) break; s = n; } seen.push(s); tops.push(await page.evaluate(() => window.__mm.tops())); }
	await page.evaluate(() => scrollTo({ top: 0, behavior: "instant" })); await pause(1200); const back = await snap(), out = {}, names = await page.evaluate(() => window.__mm.all.map((e) => window.__mm.pick(e)));
	const parents = await page.evaluate(() => window.__mm.all.map((e) => window.__mm.all.indexOf(e.parentElement)));
	names.forEach((sel, i) => {
		const v = seen.map((s) => s[i]).filter(Boolean); if (!v.length) return;
		const levels = []; for (const s of v) if (!levels.some((l) => !differ(l, s))) levels.push(s); const reach = { x: Math.max(...v.map((s) => s.x)) - Math.min(...v.map((s) => s.x)), y: Math.max(...v.map((s) => s.y)) - Math.min(...v.map((s) => s.y)) };
		if (self.has(i)) out[sel] = { by: "runs by itself" }; else if (levels.length >= 4) out[sel] = { by: "follows the scroll", reach }; else if (levels.length >= 2) out[sel] = { by: "starts when scrolled to", again: !differ(back[i], v[0]), reach, first: ys[seen.findIndex((s) => s[i] && differ(s[i], v[0]))] };
		let run = 0, best = 0; for (let k = 1; k < tops.length; k++) { run = tops[k][i] !== null && tops[k][i] === tops[k - 1][i] ? run + 1 : 0; best = Math.max(best, run); } if (best >= 2 && best < tops.length - 1 && !out[sel] && !(parents[i] >= 0 && tops.every((s, k) => !k || s[parents[i]] === tops[k - 1][parents[i]] || s[i] !== tops[k - 1][i]))) out[sel] = { by: "stays pinned", screens: +(best / 4).toFixed(2) };
	});
	return out;
}
/** Pure: is a distance fixed, or a share of the window? Needs at least three sizes to tell. */
export function rule(at) {
	for (const k of ["y", "x"]) {
		const v = Object.entries(at).filter(([, r]) => r && r[k] > 3).map(([n, r]) => ({ n, d: r[k], w: SIZES[n][0], h: SIZES[n][1] })); if (v.length < 3) continue;
		const even = (f) => { const a = v.map(f), m = a.reduce((x, y) => x + y, 0) / a.length; return Math.max(...a.map((x) => Math.abs(x - m) / m)) < 0.08 ? m : null; }, fixed = even((r) => r.d), high = even((r) => r.d / r.h), wide = even((r) => r.d / r.w);
		return fixed ? `${Math.round(fixed)} px at every size` : high ? `${Math.round(high * 100)}% of the window's height` : wide ? `${Math.round(wide * 100)}% of the window's width` : `differs by size: ${v.map((r) => `${r.d} px ${r.n}`).join(", ")}`;
	}
	return null;
}
export async function find(target, { sizes = Object.keys(SIZES) } = {}) {
	const b = await openBrowser(), found = {}; let first = null;
	try {
		for (const n of sizes) {
			const page = await b.newPage({ viewport: { width: SIZES[n][0], height: SIZES[n][1] } }); await page.goto(address(target), { waitUntil: "load", timeout: 60000 }); await page.waitForTimeout(2500); await page.evaluate(eyes);
			if (!first) { // pointing and pressing are only tried once, on the computer size
				first = {}; const here = page.url(), snap = () => page.evaluate(() => window.__mm.snap()), note = async (sel, a, b2, by) => { const hit = a.map((s, i) => (differ(s, b2[i], true) ? i : -1)).filter((i) => i >= 0); if (hit.length) first[`${by} ${sel}`] = { by, on: sel, moves: await page.evaluate((l) => l.slice(0, 4).map((i) => window.__mm.pick(window.__mm.all[i])), hit.filter((i) => differ(a[i], b2[i])).concat(hit).filter((v, i, l) => l.indexOf(v) === i)) }; };
				for (const [by, q] of [["pointing", "a[href],button,[role=button],[class*=card]"], ["pressing", "summary,button[aria-expanded],button[aria-haspopup],button[popovertarget],button[commandfor]"]]) {
					const sels = await page.evaluate((s) => window.__mm.all.filter((e) => e.matches(s) && !(e.form && e.type === "submit") && e.getClientRects().length && e.getBoundingClientRect().width > 10).slice(0, 16).map(window.__mm.pick), q);
					for (const s of sels) try { const l = page.locator(s).first(); await l.scrollIntoViewIfNeeded({ timeout: 800 }); await page.mouse.move(...(await l.evaluate(clear))); await page.waitForTimeout(350); const a = await snap(), a2 = (await page.waitForTimeout(200), await snap()); await (by === "pointing" ? l.hover({ timeout: 800 }) : l.click({ timeout: 800 })); await page.waitForTimeout(700); const after = await snap(); await note(s, a.map((v, i) => (differ(v, a2[i], true) ? after[i] : v)), after, by); if (by === "pressing") { await page.keyboard.press("Escape"); if (page.url() !== here) { await page.goto(here); await page.evaluate(eyes); } } } catch { /* covered or gone: nothing to learn */ }
				}
				await page.goto(here, { waitUntil: "load" }); await page.waitForTimeout(2500); await page.evaluate(eyes);
			}
			for (const [sel, v] of Object.entries(await sizeUp(page))) (found[sel] ||= {})[n] = v;
			await page.close();
		}
	} finally { await b.close(); }
	const effects = Object.entries(found).map(([sel, at]) => { const kinds = [...new Set(Object.values(at).map((v) => v.by))], missing = sizes.filter((n) => !at[n]); return { on: sel, by: kinds.length > 1 ? kinds.map((k) => `${k} (${Object.keys(at).filter((n) => at[n].by === k).join(", ")})`).join("; ") : kinds[0], kind: Object.values(at)[0].by, distance: rule(Object.fromEntries(Object.entries(at).map(([n, v]) => [n, v.reach]))), ...(missing.length ? { notOn: missing } : {}), ...(Object.values(at)[0].again !== undefined ? { again: Object.values(at)[0].again } : {}), ...(Object.values(at)[0].screens ? { screens: Object.values(at)[0].screens } : {}), first: at.computer?.first }; });
	effects.push(...Object.values(first || {})); const steps = [], groups = {};
	for (const e of effects) if (e.kind === "starts when scrolled to") (groups[e.first] ||= []).push(e.on);
	Object.values(groups).slice(0, 12).forEach((g, i) => steps.push({ label: `appear-${i + 1}`, reveal: g[0], watch: g.slice(0, 5), win: 1800 }));
	effects.filter((e) => e.kind === "follows the scroll").slice(0, 10).forEach((e, i) => steps.push({ label: `scroll-${i + 1}`, scrub: e.on, watch: [e.on] })); let n = 0;
	for (const e of effects.filter((x) => x.by === "pointing" || x.by === "pressing").slice(0, 14)) steps.push({ label: `${e.by === "pointing" ? "point" : "press"}-${++n}`, [e.by === "pointing" ? "hover" : "click"]: e.on, watch: e.moves, win: 900 });
	return { from: address(target), effects, steps };
}

export async function record(target, { steps, out }) {
	fs.mkdirSync(out, { recursive: true }); const r = await probe(address(target), { steps }); fs.writeFileSync(path.join(out, "motion.json"), JSON.stringify(r, null, 1));
	const b = await openBrowser(); try {
		for (const n of ["computer", "phone"]) { const p = await b.newPage({ viewport: { width: SIZES[n][0], height: SIZES[n][1] } }); await p.goto(address(target), { waitUntil: "load" }); for (let y = 0, k = 0, H = await p.evaluate(() => document.documentElement.scrollHeight); y < H && k < 40; y += SIZES[n][1] * 0.7, k++) { await p.evaluate((v) => scrollTo({ top: v, behavior: "instant" }), y); await p.waitForTimeout(250); } await p.evaluate(() => scrollTo({ top: 0, behavior: "instant" })); await p.waitForTimeout(900); await p.screenshot({ path: path.join(out, `${n}.png`), fullPage: true }); await p.close(); }
	} finally { await b.close(); }
	return r;
}

if (isMain(import.meta.url)) {
	const [cmd, ...a] = process.argv.slice(2), opt = (n) => { const i = a.indexOf(n); return i >= 0 ? a[i + 1] : null; }, pos = a.filter((v, i) => !v.startsWith("--") && !a[i - 1]?.startsWith("--")), use = () => { console.error("Use: motion-match.mjs find <address> [--out ref] | record <address> --steps s.json --out <folder> | compare <ref> <build>"); process.exit(1); };
	try {
		if (cmd === "find" && pos[0]) {
			const r = await find(pos[0]), out = opt("--out"); for (const e of r.effects) console.log(`${e.on}\n    ${e.by}${e.distance ? `, ${e.distance}` : ""}${e.screens ? ` for about ${e.screens} screens` : ""}${e.again === true ? ", and plays again" : e.again === false ? ", once" : ""}${e.moves ? `: ${e.moves.join(", ")}` : ""}${e.notOn ? ` · not on ${e.notOn.join(", ")}` : ""}`);
			if (!r.effects.length) console.log("Nothing moves on this page, as far as scrolling, pointing and menus show."); if (out) { fs.mkdirSync(out, { recursive: true }); fs.writeFileSync(path.join(out, "effects.json"), JSON.stringify(r.effects, null, 1)); fs.writeFileSync(path.join(out, "steps.json"), JSON.stringify(r.steps, null, 1)); console.log(`\nWrote ${path.join(out, "effects.json")} and ${path.join(out, "steps.json")}. Trim the steps to the moments that matter, then record.`); }
		} else if (cmd === "record" && pos[0] && opt("--steps") && opt("--out")) {
			const r = await record(pos[0], { steps: JSON.parse(fs.readFileSync(opt("--steps"), "utf8")), out: opt("--out") }), bad = Object.entries(r.steps).filter(([, s]) => s.error); for (const [k, s] of Object.entries(r.steps)) console.log(`${k.padEnd(18)} ${s.error ? `FAILED ${s.error}` : `${s.settleMs}${s.by === "scroll" ? "‰" : " ms"}`}`); console.log(`Saved the measurements and two full-page pictures in ${opt("--out")}.`); process.exit(bad.length ? 1 : 0);
		} else if (cmd === "compare" && pos[1]) {
			const load = (p) => JSON.parse(fs.readFileSync(fs.statSync(p).isDirectory() ? path.join(p, "motion.json") : p, "utf8")), ref = load(pos[0]), build = load(pos[1]), book = path.join(fs.statSync(pos[1]).isDirectory() ? pos[1] : path.dirname(pos[1]), "match.json"), rounds = fs.existsSync(book) ? JSON.parse(fs.readFileSync(book, "utf8")).rounds : [];
			const diffs = compare(ref, build); if (rounds.at(-1)?.measuredAt !== build.measuredAt) rounds.push({ round: rounds.length + 1, measuredAt: build.measuredAt, left: diffs.length }); fs.writeFileSync(book, JSON.stringify({ rounds, diffs }, null, 1));
			for (const d of diffs) console.log(`${d.step}: ${d.what}${d.was || d.is ? ` (should be ${d.was || "—"}, is ${d.is || "—"})` : ""}\n    ${d.fix}`); console.log(diffs.length ? `\nRound ${rounds.length} of ${ROUNDS}: ${diffs.length} ${diffs.length === 1 ? "thing differs" : "things differ"}.` : `\nMatches: every measured movement is inside the limits (round ${rounds.length}).`);
			if (diffs.length && rounds.length >= ROUNDS) { console.log("Five rounds used. Stop here, and show the person this list and the two sets of pictures."); process.exit(3); } process.exit(diffs.length ? 1 : 0);
		} else use();
	} catch (e) { console.error(e.message); process.exit(1); }
}
