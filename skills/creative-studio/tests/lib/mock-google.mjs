// A stand-in for Google's API on this computer, so tests can follow a paid call from end to end for $0.
import http from "node:http";
import zlib from "node:zlib";

const crc = (b) => { let c, t = crc.t ||= Array.from({ length: 256 }, (_, n) => { c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; }), r = 0xffffffff; for (const x of b) r = t[(r ^ x) & 255] ^ (r >>> 8); return (r ^ 0xffffffff) >>> 0; };
const chunk = (type, data) => { const l = Buffer.alloc(4), b = Buffer.concat([Buffer.from(type), data]), c = Buffer.alloc(4); l.writeUInt32BE(data.length); c.writeUInt32BE(crc(b)); return Buffer.concat([l, b, c]); };
export function png(w = 8, h = 8, rgba = [200, 80, 40, 255]) {
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 6;
  const row = Buffer.concat([Buffer.from([0]), ...Array(w).fill(Buffer.from(rgba))]);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", zlib.deflateSync(Buffer.concat(Array(h).fill(row)))), chunk("IEND", Buffer.alloc(0))]);
}
export function wav(secs = 1, rate = 24000) {
  const n = Math.round(secs * rate) * 2, h = Buffer.alloc(44);
  h.write("RIFF", 0); h.writeUInt32LE(36 + n, 4); h.write("WAVEfmt ", 8); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22); h.writeUInt32LE(rate, 24); h.writeUInt32LE(rate * 2, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34); h.write("data", 36); h.writeUInt32LE(n, 40);
  const d = Buffer.alloc(n); for (let i = 0; i < n / 2; i++) d.writeInt16LE(Math.round(6000 * Math.sin(i / 12)), i * 2);
  return Buffer.concat([h, d]);
}

/** Starts the server. `on(req)` may return { status, json } or "hang" to replace the normal answer. */
export async function mockGoogle(on = () => null, { clip } = {}) {
  const seen = [];
  const srv = http.createServer((req, res) => {
    const parts = []; req.on("data", (c) => parts.push(c));
    req.on("end", () => {
      const raw = Buffer.concat(parts), body = (() => { try { return JSON.parse(raw); } catch { return raw; } })(), r = { url: req.url, method: req.method, headers: req.headers, body };
      seen.push(r);
      const send = (status, json, headers = {}) => { res.writeHead(status, { "content-type": "application/json", ...headers }); res.end(JSON.stringify(json)); };
      const own = on(r, seen.length, { base }); if (own === "hang") return req.socket.destroy();
      if (own?.raw) { res.writeHead(200); return res.end(own.raw); }
      if (own) return send(own.status || 200, own.json, own.headers);
      if (req.url.includes(":generateContent")) return send(200, { candidates: [{ content: { parts: [{ inlineData: { mimeType: "audio/wav", data: wav(2).toString("base64") } }] }, finishReason: "STOP" }] });
      if (clip && /\/files\/clip1:download/.test(req.url)) { res.writeHead(200); return res.end(clip); }
      if (/\/files\/clip1$/.test(req.url)) return send(200, { name: "files/clip1", state: seen.filter((x) => x.url === req.url).length > 1 ? "ACTIVE" : "PROCESSING" });
      if (req.url.endsWith("/interactions")) {
        const img = () => ({ type: "image", mime_type: "image/png", data: png().toString("base64") });
        const n = body.generation_config?.image_config?.task === "upscale" ? body.input.length : 1;
        if (/^lyria/.test(body.model)) return send(200, { id: "i", steps: [{ type: "model_output", content: [{ type: "audio", mime_type: "audio/mpeg", data: Buffer.from("ID3mock").toString("base64") }] }] });
        if (/transcribe/.test(body.model)) return send(200, { output_text: "Hello there", steps: [{ type: "model_output", content: [{ type: "text", text: "Hello there", annotations: [{ type: "word_info", text: "Hello", start_offset: "0.100s", end_offset: "0.400s" }, { type: "word_info", text: "there", start_offset: "0.500s", end_offset: "0.900s" }] }] }] });
        if (/omni/.test(body.model)) return send(200, { id: "vid_1", steps: [{ type: "thought", content: [] }, { type: "model_output", content: [{ type: "video", mime_type: "video/mp4", uri: "https://generativelanguage.googleapis.com/v1beta/files/clip1:download?alt=media" }] }] });
        return send(200, { id: "int_1", steps: [{ type: "model_output", content: Array.from({ length: n }, img) }], usage: { total_input_tokens: 100, total_output_tokens: 1130, total_thought_tokens: 40, output_tokens_by_modality: [{ modality: "image", tokens: 1120 }] } });
      }
      send(404, { error: { message: "no such thing" } });
    });
  });
  await new Promise((r) => srv.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${srv.address().port}`;
  return { base, seen, close: () => new Promise((r) => { srv.closeAllConnections(); srv.close(r); }) };
}
