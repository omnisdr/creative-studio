// Add photos to a brief from the phone. Each photo is shrunk to 1600 px on the long side (JPEG) before it uploads,
// so a 12 MP camera shot goes up as a few hundred KB.
const input = document.getElementById("files"), msg = document.getElementById("msg");
const id = msg.dataset.id, max = Number(msg.dataset.max);
let have = Number(msg.dataset.have);
const say = (t, kind) => { msg.textContent = t; if (kind) msg.dataset.kind = kind; else delete msg.dataset.kind; };

async function shrink(file) {
  const bmp = await createImageBitmap(file, { imageOrientation: "from-image" });
  const scale = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
  const c = document.createElement("canvas");
  c.width = Math.round(bmp.width * scale); c.height = Math.round(bmp.height * scale);
  c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height);
  bmp.close?.();
  return new Promise((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error("couldn't read that photo"))), "image/jpeg", 0.85));
}

input?.addEventListener("change", async () => {
  const files = [...input.files].slice(0, Math.max(0, max - have));
  if (!files.length) { say(`That's ${max} photos already, the most one brief takes.`, "bad"); return; }
  input.disabled = true;
  let done = 0;
  for (const f of files) {
    say(`Uploading ${done + 1} of ${files.length}…`);
    try {
      const body = await shrink(f);
      const r = await fetch(`/_inbox/photo/${encodeURIComponent(id)}`, { method: "POST", headers: { "content-type": "image/jpeg" }, body, credentials: "same-origin" });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) { say(j.error || "That photo didn't upload. Try again.", "bad"); break; }
      have = j.n; done++;
    } catch (e) { say(`One photo couldn't be read (${e.message}). Try a different one.`, "bad"); break; }
  }
  if (done) say(`${have} photo${have > 1 ? "s" : ""} added. They go to your reviewer with the brief.`, "ok");
  input.value = ""; input.disabled = have >= max;
});
