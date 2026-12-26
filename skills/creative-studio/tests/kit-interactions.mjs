// premium-app kit interaction checks (Chrome, $0): board moves, bulk bar, row menu, skeletons, save bar,
// validation, file drop, typed-confirm modal, toast stack, plus overflow / 24px tap targets / page errors
// on every page at 1440 and 390. Usage: node tests/kit-interactions.mjs [--shots <dir>]  (exit 1 on any FAIL)
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { openBrowser } from "../scripts/lib/browser.mjs";
const HERE = path.dirname(fileURLToPath(import.meta.url));
const KIT = pathToFileURL(path.join(HERE, "../templates/premium-app")).href + "/";
const si = process.argv.indexOf("--shots"), OUT = si > 0 ? process.argv[si + 1] : null;
const browser = await openBrowser();
const res = [];
const ok = (name, cond, extra = "") => res.push(`${cond ? "PASS" : "FAIL"} ${name} ${extra}`);
async function page(url, vp = { width: 1440, height: 900 }) {
  const ctx = await browser.newContext({ viewport: vp });
  const p = await ctx.newPage();
  const errs = [];
  p.on("pageerror", (e) => errs.push(e.message));
  p.on("console", (m) => m.type() === "error" && errs.push(m.text()));
  await p.goto(KIT + url);
  await p.waitForTimeout(400);
  return { p, errs, ctx };
}
const count = (p, sel) => p.$$eval(sel, (l) => l.length);
// Pipeline
{
  const { p, errs, ctx } = await page("pipeline.html");
  const n0 = await p.$$eval(".lane[data-c], [data-board] .lane", (ls) => ls.map((l) => l.querySelector(".n").textContent));
  ok("board tally", n0.join(",") === "3,2,2,1", n0.join(","));
  await p.focus("#d1"); await p.keyboard.press("Alt+ArrowRight");
  const lane = await p.$eval("#d1", (c) => c.closest(".lane").querySelector("h2").textContent);
  const live = await p.$eval("[data-board-live]", (e) => e.textContent);
  ok("alt+arrow moves card", lane === "Waiting on you", lane + " | " + live);
  ok("focus kept after move", await p.evaluate(() => document.activeElement.id === "d1"));
  await p.dragAndDrop("#d2", "[data-board] .lane:nth-child(3) .cards");
  const lane2 = await p.$eval("#d2", (c) => c.closest(".lane").querySelector("h2").textContent);
  ok("drag moves card", lane2 === "Call booked", lane2);
  const n1 = await p.$$eval("[data-board] .lane", (ls) => ls.map((l) => l.querySelector(".n").textContent + "/" + l.querySelector(".sum").textContent));
  ok("tally updates", n1[0].startsWith("1/"), n1.join(" "));
  if (OUT) await p.screenshot({ path: OUT + "/pipeline-board-1440.png", fullPage: true });
  await p.click('[data-panels] [data-value="list"]');
  ok("list shown", (await p.isVisible("[data-panel=list]")) && !(await p.isVisible("[data-panel=board]")));
  ok("bulkbar hidden at 0", !(await p.isVisible("[data-bulkbar]")));
  await p.check("tbody tr:nth-child(1) input"); await p.check("tbody tr:nth-child(2) input");
  await p.waitForTimeout(300);
  ok("bulkbar shows count", (await p.isVisible("[data-bulkbar]")) && (await p.textContent("[data-bulk-count]")) === "2 selected");
  if (OUT) await p.screenshot({ path: OUT + "/pipeline-list-1440.png", fullPage: true });
  await p.click("[data-bulk-clear]"); await p.waitForTimeout(300);
  ok("bulk clear hides bar", !(await p.isVisible("[data-bulkbar]")));
  await p.click("tbody tr:nth-child(3) [popovertarget=row-menu]");
  await p.waitForTimeout(300);
  ok("row menu opens", await p.evaluate(() => document.getElementById("row-menu").matches(":popover-open")));
  const box = await p.$eval("#row-menu", (m) => { const r = m.getBoundingClientRect(); return [Math.round(r.x), Math.round(r.y)]; });
  const btn = await p.$eval("tbody tr:nth-child(3) [popovertarget=row-menu]", (m) => { const r = m.getBoundingClientRect(); return [Math.round(r.right), Math.round(r.bottom)]; });
  ok("row menu anchored near button", Math.abs(box[1] - btn[1]) < 12, `menu ${box} btn ${btn}`);
  await p.click('#row-menu [data-row-act="delete"]'); await p.waitForTimeout(300);
  ok("row removed + toast", (await count(p, "tbody tr")) === 3 && (await count(p, "#toast li")) >= 1);
  await p.click('[data-panels] [data-value="board"]');
  await p.click("[data-action=refresh]"); await p.waitForTimeout(200);
  ok("skeleton while busy", (await p.isVisible(".when-busy")) && !(await p.isVisible("[data-panel=board]")));
  await p.waitForTimeout(1400);
  ok("content back after busy", (await p.isVisible("[data-panel=board]")) && !(await p.isVisible(".when-busy")));
  ok("pipeline no errors", errs.length === 0, errs.join("; "));
  await ctx.close();
}
// Settings
{
  const { p, errs, ctx } = await page("settings.html");
  ok("savebar hidden initially", !(await p.isVisible("#savebar")));
  await p.fill("#f-name", "Relay Studio Co"); await p.waitForTimeout(300);
  ok("savebar on edit", await p.isVisible("#savebar"));
  await p.fill("#f-email", "not-an-email"); await p.focus("#f-name"); await p.waitForTimeout(100);
  ok("invalid on blur", (await p.getAttribute("#f-email", "aria-invalid")) === "true" && (await p.isVisible("#f-email ~ .err")));
  if (OUT) await p.screenshot({ path: OUT + "/settings-dirty-1440.png", fullPage: true });
  await p.click("#savebar [type=submit]"); await p.waitForTimeout(250);
  ok("submit blocked with error toast", (await p.isVisible("#savebar")) && (await p.$eval("#toast li", (l) => l.dataset.kind)) === "error");
  await p.fill("#f-email", "a@b.co"); await p.waitForTimeout(100);
  ok("invalid clears on fix", (await p.getAttribute("#f-email", "aria-invalid")) === null);
  await p.click("#savebar [type=submit]"); await p.waitForTimeout(400);
  ok("saved hides bar", !(await p.isVisible("#savebar")));
  ok("toast stack 2 items", (await count(p, "#toast li")) === 2);
  await p.check("[name=weekend]"); await p.waitForTimeout(200);
  await p.click("#savebar [type=reset]"); await p.waitForTimeout(300);
  ok("discard resets", !(await p.isVisible("#savebar")) && !(await p.isChecked("[name=weekend]")));
  await p.setInputFiles(".drop input", { name: "leads.csv", mimeType: "text/csv", buffer: Buffer.from("a,b\n1,2") });
  ok("drop lists file", (await p.textContent(".drop .files")).includes("leads.csv"));
  await p.click("[commandfor=confirm-del][command=show-modal]"); await p.waitForTimeout(350);
  ok("modal open", await p.evaluate(() => document.getElementById("confirm-del").open));
  ok("delete disabled", await p.isDisabled("#del-go"));
  await p.fill("#del-type", "Relay Studio");
  ok("delete enabled on exact phrase", await p.isEnabled("#del-go"));
  if (OUT) await p.screenshot({ path: OUT + "/settings-modal-1440.png" });
  await p.keyboard.press("Escape"); await p.waitForTimeout(300);
  ok("esc closes + resets", !(await p.evaluate(() => document.getElementById("confirm-del").open)) && (await p.isDisabled("#del-go")));
  ok("error toast persists", (await count(p, '#toast li[data-kind="error"]')) === 1);
  await p.click('#toast li[data-kind="error"] .x'); await p.waitForTimeout(400);
  ok("error toast dismissable", (await count(p, '#toast li[data-kind="error"]')) === 0);
  ok("settings no errors", errs.length === 0, errs.join("; "));
  await ctx.close();
}
const PAGES = ["components", "inbox", "calendar", "profile", "pipeline", "settings"];
for (const [u, n] of PAGES.flatMap((pg) => [[pg + ".html", pg], [pg + ".html?theme=dark&density=compact", pg + "-dark"]])) {
  for (const vp of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
    const { p, errs, ctx } = await page(u, vp);
    const ov = await p.evaluate(() => document.documentElement.scrollWidth > innerWidth);
    ok(`${n}@${vp.width} no overflow`, !ov);
    if (vp.width === 390) {
      const small = await p.$$eval("button, a, input, select, [tabindex='0']", (els) => els.filter((e) => { const r = e.getBoundingClientRect(); const cs = getComputedStyle(e); return r.width > 2 && r.height > 2 && cs.visibility !== "hidden" && (r.width < 24 || r.height < 24) && !e.closest(".sr-only") && !e.matches("input[type=file]") && !e.closest("[popover]:not(:popover-open)"); }).map((e) => (e.className || e.tagName) + ":" + (e.textContent || "").trim().slice(0, 12)).slice(0, 6));
      ok(`${n}@390 tap targets >=24`, small.length === 0, small.join(" | "));
    }
    ok(`${n}@${vp.width} no errors`, errs.length === 0, errs.join(";"));
    await p.screenshot({ path: `${OUT}/${n}-${vp.width}.png`, fullPage: vp.width === 390 });
    await ctx.close();
  }
}
await browser.close();
console.log(res.join("\n"));
const failed = res.filter((r) => r.startsWith("FAIL")).length;
console.log(failed + " failed of " + res.length);
process.exit(failed ? 1 : 0);
