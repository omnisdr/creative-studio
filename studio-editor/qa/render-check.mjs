// Render the sample once with the given worker count and report time + result. node qa/render-check.mjs [workers]
import { cpSync, mkdtempSync, statSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const proj = mkdtempSync(join(tmpdir(), 'studio-render-'));
cpSync(join(root, 'projects/sample'), proj, { recursive: true });
if (!existsSync(join(proj, 'lib/gsap.min.js'))) cpSync(join(root, 'node_modules/gsap/dist/gsap.min.js'), join(proj, 'lib/gsap.min.js'));
process.env.PRODUCER_HEADLESS_SHELL_PATH ||= 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const { createRenderJob, executeRenderJob } = await import('@hyperframes/producer');
const workers = process.argv[2] ? Number(process.argv[2]) : undefined;
const t0 = Date.now(); const out = join(proj, 'out.mp4');
const job = createRenderJob({ fps: 30, quality: 'draft', format: 'mp4', ...(workers ? { workers } : {}), logger: { info() {}, warn() {}, error: console.error, debug() {} } });
let last = '';
await executeRenderJob(job, proj, out, (j, m) => { if (m !== last) { last = m; } });
console.log(`workers=${workers ?? 'auto'} ok ${((Date.now() - t0) / 1000).toFixed(1)}s ${statSync(out).size} bytes`);
