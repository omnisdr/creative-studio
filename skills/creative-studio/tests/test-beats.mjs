#!/usr/bin/env node
// Beats: right on music, and honest about talk, noise and silence. $0, offline. Only the last test needs ffmpeg.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import path from "node:path";
import { CORE, harness } from "./lib/harness.mjs";

const h = harness(CORE, { label: "beats" }), { t, TMP } = h, B = await h.imp("scripts/lib/beats.mjs"), R = 11025;
let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;
const song = (bpm, { sec = 20, off = 0.3, noise = 0.05 } = {}) => { const x = Float32Array.from({ length: R * sec }, (_, i) => rnd() * noise + 0.1 * Math.sin(2 * Math.PI * 220 * i / R)); for (let b = 0, at = off; at < sec; at = off + ++b * 60 / bpm) for (let i = 0; i < R * 0.12 && at * R + i < x.length; i++) x[Math.floor(at * R) + i] += 0.8 * Math.sin(2 * Math.PI * 60 * i / R) * Math.exp(-i / (R * 0.03)) + (i < 60 ? rnd() * 0.4 : 0); return x; };
const talk = () => { const x = new Float32Array(R * 15); for (let at = 0.1; at < 14; at += 0.12 + Math.abs(rnd()) * 0.5) { const n = (0.08 + Math.abs(rnd()) * 0.15) * R; for (let i = 0; i < n; i++) x[Math.floor(at * R) + i] += 0.4 * Math.sin(2 * Math.PI * 120 * i / R) * Math.sin(Math.PI * i / n); } return x; };

for (const bpm of [72, 100, 128, 174]) await t(`${bpm} beats a minute, each within a third of a frame`, () => {
  const r = B.findBeats(song(bpm)); assert.ok(r.steady); assert.ok(Math.abs(r.bpm - bpm) < 0.6, `heard ${r.bpm}`); for (const b of r.beats) { const k = (b - 0.3) * bpm / 60; assert.ok(Math.abs(k - Math.round(k)) * 60 / bpm < 0.011, `beat at ${b}`); }
});
await t("still right under a lot of noise", () => { const r = B.findBeats(song(118, { noise: 0.3 })); assert.ok(r.steady && Math.abs(r.bpm - 118) < 0.6); });
await t("noise, talk and silence have no beat to cut to", () => { for (let i = 0; i < 6; i++) { assert.equal(B.findBeats(Float32Array.from({ length: R * 15 }, () => rnd() * 0.3)).steady, false); assert.equal(B.findBeats(talk()).steady, false); } const q = B.findBeats(new Float32Array(R * 10)); assert.equal(q.steady, false); assert.deepEqual(q.beats, []); });
await t("a cut on the beat passes; one that misses says by how much", () => { const [a, b] = B.offBeat([1.01, 1.7], [0.5, 1, 1.5, 2]); assert.equal(a.on, true); assert.equal(b.on, false); assert.ok(Math.abs(b.off - 0.2) < 1e-6, JSON.stringify(b)); });
await t("the command reads a real file, and exits 3 when there is no beat", () => {
  const make = (n, e) => { const o = path.join(TMP, n); assert.equal(spawnSync("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", `aevalsrc='${e}':d=10:s=44100`, o]).status, 0); return h.node([path.join(CORE, "scripts/beats.mjs"), o]); };
  assert.match(make("a.wav", "0.8*sin(2*PI*70*t)*exp(-25*mod(t,0.5))").stdout, /^120 beats a minute|^1(19|20)\.?\d* beats/); const n = make("b.wav", "0.3*(random(0)*2-1)"); assert.equal(n.status, 3); assert.match(n.stdout, /No steady beat/);
}, { needs: "ffmpeg" });
h.done();
