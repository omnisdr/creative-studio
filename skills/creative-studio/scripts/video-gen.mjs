#!/usr/bin/env node
// Real AI video. Google by default; Higgsfield, fal or your own provider when you have a key for it.
//
// One clip
//   node video-gen.mjs make   --prompt "…" --out creative/<job>/clips/open.mp4 --people none [--seconds 8] [--shape 9:16] [--size 720p]
//                             [--first a.png] [--last b.png] [--ref c.png …] [--draft] [--provider google] [--model …] [--options '{…}']
//   node video-gen.mjs change --clip open.mp4 --prompt "Make it dusk" --out open-dusk.mp4 --people none
//   node video-gen.mjs extend --clip open.mp4 --prompt "She sits down" --out open-long.mp4 --seconds 6 --people invented
//   node video-gen.mjs price  (same options as make)       what it would cost. Free
// A film (creative/<job>/shots.json; see workflows/09-ai-video.md)
//   node video-gen.mjs plan  shots.json [--retakes 1] [--no-drafts]    check every shot and price the whole film. Free
//   node video-gen.mjs draft shots.json [--only s1,s2]                 cheap takes to choose from
//   node video-gen.mjs sheet shots.json                                one picture of every take. Free
//   node video-gen.mjs pick  shots.json s1 2 [--from 0.5] [--to 5]     keep take 2 of s1. Free
//   node video-gen.mjs final shots.json [--only s1]                    full quality, kept shots only
// Also free
//   node video-gen.mjs resume <clip>.mp4.ticket.json      collect a clip that was still being made
//   node video-gen.mjs frame  clip.mp4 --out last.png [--at 2.5]
//   node video-gen.mjs providers
//
// PAID: make, change, extend, draft and final. They need an approved estimate or a budget (spend.mjs).
import { readArgs, run } from "./lib/args.mjs";
import { estimate, estimateText, jobOf } from "./lib/spend.mjs";
import { makeShots, pick, priceShots, readShots, sheet } from "./lib/shots.mjs";
import { makeVideo, priced, providers, request, resume } from "./lib/video.mjs";
import { frame } from "./lib/video/files.mjs";

const FLAGS = ["draft", "speech", "cuts", "words", "no-drafts"];
const one = (a, extra = {}) => ({ prompt: a.prompt, out: a.out, seconds: a.seconds, size: a.size, shape: a.shape, draft: a.draft, first: a.first, last: a.last, refs: a.ref, provider: a.provider, model: a.model, options: a.options ? JSON.parse(a.options) : undefined, people: a.people, consent: a.consent, speech: a.speech, cuts: a.cuts, words: a.words, job: a.job, maxUsd: a["max-cost"], capEachUsd: a["most-each"], ...extra });
const say = (o) => console.log(JSON.stringify(o, null, 2));
const showPrice = (est) => { console.log(estimateText(est)); console.log(`\nestimate ${est.id}\nShow this to the user. When they say yes: node spend.mjs approve ${est.id} --words "<what they said>"`); };

run(async (argv) => {
  const [cmd, ...rest] = argv, a = readArgs(rest, { flags: FLAGS }), file = a._[0], only = a.only ? String(a.only).split(",") : undefined;
  if (cmd === "make") return say(await makeVideo(one(a)));
  if (cmd === "change") return say(await makeVideo(one(a, { change: a.clip })));
  if (cmd === "extend") return say(await makeVideo(one(a, { extend: a.clip })));
  if (cmd === "price" && a.clip) throw new Error("To price work on a clip you have, name it with --change <clip> or --extend <clip>.");
  if (cmd === "price") { const q = request(one(a, { change: a.change, extend: a.extend })); return showPrice(estimate(a.job || jobOf([a.out]), [await priced(q)])); }
  if (cmd === "plan") return showPrice(await priceShots(readShots(file), { retakes: Number(a.retakes ?? 1), drafts: !a["no-drafts"] }));
  if (cmd === "draft" || cmd === "final") { const made = await makeShots(file, { pass: cmd, only, onDone: (m) => console.error(`  ${m.shot}: ${m.out} ($${m.usd.toFixed(3)})`) }); return say({ ok: true, made, next: cmd === "draft" ? `node video-gen.mjs sheet ${file}, show it, then pick.` : "Watch every final from start to end. With Google a final is a new take of the same shot, not the draft made sharper." }); }
  if (cmd === "sheet") return say(sheet(file, a.out));
  if (cmd === "pick") return say(pick(file, a._[1], a._[2], { from: a.from, to: a.to }));
  if (cmd === "resume") return say(await resume(file));
  if (cmd === "frame") return say({ out: frame(file, a.out, a.at ?? "last") });
  if (cmd === "providers") return say(providers());
  throw new Error("Use one of: make, change, extend, price, plan, draft, sheet, pick, final, resume, frame, providers. The top of this file shows each one.");
});
