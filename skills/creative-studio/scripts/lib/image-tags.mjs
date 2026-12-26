// The hidden "made with AI" tag inside a picture file (IPTC DigitalSourceType, stored as XMP). Viewers never see it; shops
// and ad platforms read it, and Google Merchant Center requires it. Redrawing or resizing a picture throws it away, so every
// script here that saves a picture puts it back. PNG and JPEG, no dependencies.
import fs from "node:fs";
import { crc32 } from "node:zlib";

const VOCAB = "http://cv.iptc.org/newscodes/digitalsourcetype/";
export const WHOLLY_AI = "trainedAlgorithmicMedia", PART_AI = "compositeSynthetic";
export const AMAZON_PERFORMER = "contains-synthetic-performer";
const PNG_KEY = Buffer.from("XML:com.adobe.xmp\0"), JPG_KEY = Buffer.from("http://ns.adobe.com/xap/1.0/\0");
const isPng = (b) => b.length > 8 && b.readUInt32BE(0) === 0x89504e47, isJpg = (b) => b[0] === 0xff && b[1] === 0xd8;

function* pngChunks(b) { for (let i = 8; i + 12 <= b.length; ) { const n = b.readUInt32BE(i); yield { type: b.toString("latin1", i + 4, i + 8), start: i, end: i + 12 + n, data: b.subarray(i + 8, i + 8 + n) }; i += 12 + n; } }
function* jpgSegments(b) { for (let i = 2; i + 4 <= b.length && b[i] === 0xff && b[i + 1] !== 0xda; ) { const n = b.readUInt16BE(i + 2); yield { marker: b[i + 1], start: i, end: i + 2 + n, data: b.subarray(i + 4, i + 2 + n) }; i += 2 + n; } }

const xmpSpot = (b) => (isPng(b) ? [...pngChunks(b)].find((c) => c.type === "iTXt" && c.data.subarray(0, PNG_KEY.length).equals(PNG_KEY)) : isJpg(b) ? [...jpgSegments(b)].find((s) => s.marker === 0xe1 && s.data.subarray(0, JPG_KEY.length).equals(JPG_KEY)) : null);
const xmpText = (b, s) => (!s ? "" : (isPng(b) ? s.data.subarray(s.data.indexOf(0, PNG_KEY.length + 2) + 2) : s.data.subarray(JPG_KEY.length)).toString("utf8"));
/** Signed Content Credentials break if the file is changed at all, so a file that has them is left alone. */
export const hasCredentials = (b) => (isPng(b) ? [...pngChunks(b)].some((c) => c.type === "caBX") : isJpg(b) ? [...jpgSegments(b)].some((s) => s.marker === 0xeb && s.data.includes("jumb")) : false);

/** { ai: "trainedAlgorithmicMedia"|"compositeSynthetic"|null, keywords, credentials } */
export function readTag(file) {
  const b = Buffer.isBuffer(file) ? file : fs.readFileSync(file), x = xmpText(b, xmpSpot(b));
  return { ai: new RegExp(`digitalsourcetype/(${WHOLLY_AI}|${PART_AI}|compositeWithTrainedAlgorithmicMedia)`).exec(x)?.[1] || null, keywords: [...x.matchAll(/<rdf:li[^>]*>([^<]+)<\/rdf:li>/g)].map((m) => m[1]), credentials: hasCredentials(b) };
}
const description = (type, keywords) => `<rdf:Description rdf:about="" xmlns:Iptc4xmpExt="http://iptc.org/std/Iptc4xmpExt/2008-02-29/" xmlns:dc="http://purl.org/dc/elements/1.1/"><Iptc4xmpExt:DigitalSourceType>${VOCAB}${type}</Iptc4xmpExt:DigitalSourceType>${keywords.length ? `<dc:subject><rdf:Bag>${keywords.map((k) => `<rdf:li>${k}</rdf:li>`).join("")}</rdf:Bag></dc:subject>` : ""}</rdf:Description>`;

/** The same picture with the tag in it. Pixels are untouched. Returns the input unchanged if it can't or needn't be tagged. */
export function withTag(b, type, { keywords = [] } = {}) {
  if (!isPng(b) && !isJpg(b)) return b;
  if (hasCredentials(b)) return b;
  const spot = xmpSpot(b), had = readTag(b), keep = [...new Set([...had.keywords, ...keywords])].filter((k) => /^[\w -]+$/.test(k));
  let x = xmpText(b, spot);
  if (x.includes("</rdf:RDF>")) {
    x = x.replace(/<Iptc4xmpExt:DigitalSourceType>[^<]*<\/Iptc4xmpExt:DigitalSourceType>|Iptc4xmpExt:DigitalSourceType="[^"]*"/g, "").replace(keep.length ? /<dc:subject>[\s\S]*?<\/dc:subject>/g : /$^/, "").replace("</rdf:RDF>", `${description(type, keep)}</rdf:RDF>`);
  } else x = `<?xpacket begin="\uFEFF" id="W5M0MpCehiHzreSzNTczkc9d"?><x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">${description(type, keep)}</rdf:RDF></x:xmpmeta><?xpacket end="w"?>`;
  const text = Buffer.from(x, "utf8"), bare = spot ? Buffer.concat([b.subarray(0, spot.start), b.subarray(spot.end)]) : b;
  if (isPng(b)) {
    const body = Buffer.concat([Buffer.from("iTXt"), PNG_KEY, Buffer.from([0, 0, 0, 0]), text]), len = Buffer.alloc(4), crc = Buffer.alloc(4);
    len.writeUInt32BE(body.length - 4); crc.writeUInt32BE(crc32(body) >>> 0);
    const at = [...pngChunks(bare)][0].end; return Buffer.concat([bare.subarray(0, at), len, body, crc, bare.subarray(at)]);
  }
  if (text.length + JPG_KEY.length + 2 > 65535) return b;
  const first = [...jpgSegments(bare)][0], at = first?.marker === 0xe0 ? first.end : 2, head = Buffer.from([0xff, 0xe1, 0, 0]);
  head.writeUInt16BE(text.length + JPG_KEY.length + 2, 2);
  return Buffer.concat([bare.subarray(0, at), head, JPG_KEY, text, bare.subarray(at)]);
}
export function tagFile(file, type = WHOLLY_AI, { out = file, keywords } = {}) {
  const b = fs.readFileSync(file), t = withTag(b, type, { keywords }); fs.writeFileSync(out, t);
  return readTag(t);
}
