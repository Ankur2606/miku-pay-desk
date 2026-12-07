// Thin client for SIE Serverless (Superlinked Inference Engine). Key comes from env, never from the client.
// Docs: https://superlinked.com/docs/reference/api  (JSON wire format, Bearer auth, retry on 503 and 429)
const BASE = process.env.SIE_BASE_URL || "https://api.superlinked.com";

export const MODELS = {
  stt: process.env.SIE_STT_MODEL || "openai/whisper-large-v3-turbo",
  ocr: process.env.SIE_OCR_MODEL || "zai-org/GLM-OCR",
  ner: process.env.SIE_NER_MODEL || "urchade/gliner_multi-v2.1",
  embed: process.env.SIE_EMBED_MODEL || "BAAI/bge-m3",
  rerank: process.env.SIE_RERANK_MODEL || "Qwen/Qwen3-Reranker-0.6B",
  guard: process.env.SIE_GUARD_MODEL || "Qwen/Qwen3Guard-Gen-4B",
  chat: process.env.SIE_CHAT_MODEL || "Qwen/Qwen3.8-27B-FP8",
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const enc = (m) => m.split("/").map(encodeURIComponent).join("/");
export const usage = { calls: 0, retries: 0, byModel: {} };

async function http(path, { body, form, method = "POST", tries = 6, timeoutMs = 60000 } = {}) {
  const key = process.env.SIE_API_KEY;
  if (!key) throw new Error("SIE_API_KEY is not set");
  let last;
  for (let i = 0; i < tries; i++) {
    try {
      const r = await fetch(BASE + path, {
        method,
        headers: { authorization: `Bearer ${key}`, accept: "application/json", ...(form ? {} : { "content-type": "application/json" }) },
        body: form ?? (body ? JSON.stringify(body) : undefined),
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (r.status === 503 || r.status === 429) {
        // model is provisioning (scale to zero) or rate limited, request did not run: wait and resend
        usage.retries++;
        const ra = Number(r.headers.get("retry-after")) || 4;
        last = new Error(`SIE ${r.status}`);
        await sleep(Math.min(ra, 15) * 1000);
        continue;
      }
      const text = await r.text();
      if (!r.ok) throw new Error(`SIE ${r.status} ${text.slice(0, 200)}`);
      usage.calls++;
      return JSON.parse(text);
    } catch (e) {
      last = e;
      if (String(e.message).startsWith("SIE 4")) throw e;
      await sleep(1500);
    }
  }
  throw last ?? new Error("SIE request failed");
}

const note = (m) => { usage.byModel[m] = (usage.byModel[m] || 0) + 1; };

export const sie = {
  models: () => http("/v1/models", { method: "GET" }),

  async encode(texts, model = MODELS.embed) {
    note(model);
    const r = await http(`/v1/encode/${enc(model)}`, { body: { items: texts.map((text) => ({ text })), params: { output_types: ["dense"] } } });
    return r.items.map((it) => it.dense?.values ?? it.dense);
  },

  async score(query, items, model = MODELS.rerank) {
    note(model);
    const r = await http(`/v1/score/${enc(model)}`, { body: { query: { text: query }, items: items.map((text, i) => ({ id: String(i), text })) } });
    const out = new Array(items.length).fill(0);
    for (const s of r.scores) out[Number(s.item_id)] = s.score;
    return out;
  },

  // Entity extraction with free text labels (GLiNER) or classification (labels with classification_task)
  async extract(text, labels, { model = MODELS.ner, options } = {}) {
    note(model);
    const r = await http(`/v1/extract/${enc(model)}`, { body: { items: [{ text }], params: { labels, ...(options ? { options } : {}) } } });
    return r.items?.[0] ?? {};
  },

  async ocr(buf, format = "png", model = MODELS.ocr) {
    note(model);
    const r = await http(`/v1/extract/${enc(model)}`, { body: { items: [{ images: [{ data: Buffer.from(buf).toString("base64"), format }] }], params: { labels: [] } }, timeoutMs: 120000 });
    return r.items?.[0]?.entities?.[0]?.text ?? "";
  },

  async transcribe(buf, filename = "voice.mp3", language, model = MODELS.stt) {
    note(model);
    // SIE accepts .ogg, not .oga or .opus (Telegram voice notes are Ogg Opus)
    filename = String(filename).replace(/\.(oga|opus)$/i, ".ogg");
    const form = new FormData();
    form.append("file", new Blob([buf]), filename);
    form.append("model", model);
    if (language) form.append("language", language);
    form.append("response_format", "json");
    const r = await http("/v1/audio/transcriptions", { form, timeoutMs: 120000 });
    return r.text ?? "";
  },

  async chat(messages, { model = MODELS.chat, max = 400, temperature = 0.2 } = {}) {
    note(model);
    const r = await http("/v1/chat/completions", { body: { model, messages, max_completion_tokens: max, temperature }, timeoutMs: 90000 });
    return r.choices?.[0]?.message?.content ?? "";
  },

  // Guard model check. Returns { safe, label, raw }
  async guard(text, model = MODELS.guard) {
    note(model);
    const r = await http("/v1/chat/completions", { body: { model, messages: [{ role: "assistant", content: text }], max_completion_tokens: 64, temperature: 0 }, timeoutMs: 60000 });
    const raw = r.choices?.[0]?.message?.content ?? "";
    const safe = /safety:\s*safe/i.test(raw) || (!/unsafe|controversial/i.test(raw) && /safe/i.test(raw));
    return { safe, raw: raw.replace(/\s+/g, " ").slice(0, 120) };
  },
};

export const cosine = (a, b) => { let d = 0, x = 0, y = 0; for (let i = 0; i < a.length; i++) { d += a[i] * b[i]; x += a[i] * a[i]; y += b[i] * b[i]; } return d / (Math.sqrt(x) * Math.sqrt(y) || 1); };
