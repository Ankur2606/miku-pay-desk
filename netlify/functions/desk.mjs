import { readFile } from "node:fs/promises";
import { loadData, handle } from "../../src/agent.mjs";

const json = (o, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { "content-type": "application/json", "cache-control": "no-store" } });
const hits = new Map();
const limited = (ip) => { const now = Date.now(), a = (hits.get(ip) ?? []).filter((t) => now - t < 60000); a.push(now); hits.set(ip, a); return a.length > 10; };
const SAMPLES = {
  1: { kind: "text", file: "case1_text_hinglish.txt" },
  2: { kind: "text", file: "case2_text_english.txt" },
  3: { kind: "voice", file: "case3_voice_hi.mp3" },
  4: { kind: "image", file: "case4_upi_receipt.png", format: "png" },
  5: { kind: "csv", file: "case5_bank_export.csv" },
};

export default async (req) => {
  if (req.method !== "POST") return json({ ok: true, hint: "POST {sample:1..5} or {kind,text|base64}" });
  const ip = req.headers.get("x-nf-client-connection-ip") ?? "x";
  if (limited(ip)) return json({ error: "Too many requests. Try again in a minute." }, 429);
  try {
    const b = await req.json();
    const ctx = await loadData();
    let input;
    if (b.sample) {
      const s = SAMPLES[b.sample];
      if (!s) return json({ error: "unknown sample" }, 400);
      const f = new URL("../../cases/" + s.file, import.meta.url);
      input = s.kind === "text" || s.kind === "csv" ? { kind: s.kind, text: (await readFile(f, "utf8")).trim() } : { kind: s.kind, buffer: await readFile(f), filename: s.file, format: s.format, language: "hi" };
    } else if (b.kind === "text" || b.kind === "csv") {
      if (typeof b.text !== "string" || b.text.length > 20000) return json({ error: "text missing or too long" }, 400);
      input = { kind: b.kind, text: b.text };
    } else if (b.kind === "voice" || b.kind === "image") {
      const buf = Buffer.from(String(b.base64 ?? ""), "base64");
      if (!buf.length || buf.length > 4_000_000) return json({ error: "file missing or over 4 MB" }, 400);
      input = { kind: b.kind, buffer: buf, filename: String(b.filename ?? "upload").slice(0, 60), format: b.format ?? "png", language: b.language ?? "hi" };
    } else return json({ error: "unknown kind" }, 400);
    return json(await handle(input, ctx));
  } catch (e) {
    console.log(JSON.stringify({ evt: "desk_error", msg: String(e.message).slice(0, 160) }));
    return json({ error: "The desk could not finish this one. Try again." }, 502);
  }
};
