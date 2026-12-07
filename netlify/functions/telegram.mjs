// Telegram intake for miku Pay Desk: customers message @MikuDesk_bot, the desk answers in their language.
// Same pipeline as the web desk (src/agent.mjs): intake -> extract -> match -> decide -> guard -> reply.
// Money decisions still wait for a person; this channel only adds intake and reply delivery.
import { loadData, handle } from "../../src/agent.mjs";
import { runForWs } from "../../src/api.mjs";
import { getJSON, setJSON } from "../../src/store.mjs";

const TOKEN = process.env.TELEGRAM_BOT_TOKEN;
const SECRET = process.env.TELEGRAM_WEBHOOK_SECRET;
const API = "https://api.telegram.org";

const json = (o, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { "content-type": "application/json", "cache-control": "no-store" } });

const hits = new Map();
const limited = (id) => { const now = Date.now(), a = (hits.get(id) ?? []).filter((t) => now - t < 60000); a.push(now); hits.set(id, a); return a.length > 10; };

async function tg(method, body) {
  const r = await fetch(`${API}/bot${TOKEN}/${method}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!j.ok) throw new Error(`telegram ${method} failed: ${j.description ?? r.status}`);
  return j.result;
}

async function getFile(fileId) {
  const f = await tg("getFile", { file_id: fileId });
  const r = await fetch(`${API}/file/bot${TOKEN}/${f.file_path}`);
  if (!r.ok) throw new Error(`telegram file download failed: ${r.status}`);
  return Buffer.from(await r.arrayBuffer());
}

const send = (chatId, text) => tg("sendMessage", { chat_id: chatId, text });

const WELCOME = [
  "Namaste! This is miku Pay Desk.",
  "Send me a message about a failed or stuck payment: plain text, a voice note, or a photo of the receipt.",
  "I will find the payment, check the RBI refund timeline and answer in your language. A person approves anything that moves money.",
].join("\n");

export default async (req) => {
  if (req.method !== "POST") return json({ ok: true, hint: "Telegram webhook endpoint" });
  if (!TOKEN || !SECRET) return json({ error: "telegram not configured" }, 503);
  if (req.headers.get("x-telegram-bot-api-secret-token") !== SECRET) return json({ error: "unauthorized" }, 401);
  let update;
  try { update = await req.json(); } catch { return json({ error: "bad json" }, 400); }
  const msg = update.message ?? update.edited_message;
  if (!msg?.chat?.id) return json({ ok: true, skipped: "no message" });
  const chatId = msg.chat.id;
  if (limited(chatId)) { await send(chatId, "Too many messages. Try again in a minute.").catch(() => {}); return json({ ok: true, limited: true }); }
  try {
    let input;
    if (typeof msg.text === "string") {
      if (msg.text.startsWith("/start")) {
        const code = msg.text.split(/\s+/)[1] ?? "";
        const ws = /^[A-Za-z0-9]{6,16}$/.test(code) ? await getJSON(`ws/${code}`) : null;
        if (ws?.ledger) { await setJSON(`tg/${chatId}`, { ws: ws.id, at: new Date().toISOString() }); await send(chatId, `Namaste! You are connected to ${ws.name}.\nSend a message about a failed or stuck payment, a voice note, or a photo of the receipt. Include the amount, the date and the 12 digit UPI reference number if you have it. ${ws.name} checks it against their records and a person approves anything that moves money.`); return json({ ok: true, replied: "bound" }); }
        if (code) { await send(chatId, "This desk link is not valid or has no statement yet. Ask the shop for a new link."); return json({ ok: true, replied: "badcode" }); }
        await send(chatId, WELCOME); return json({ ok: true, replied: "welcome" });
      }
      input = { kind: "text", text: msg.text.slice(0, 20000) };
    } else if (msg.voice || msg.audio) {
      const vo = msg.voice ?? msg.audio;
      if ((vo.file_size ?? 0) > 4_000_000) { await send(chatId, "That voice note is too large. Keep it under 4 MB."); return json({ ok: true, rejected: "too large" }); }
      input = { kind: "voice", buffer: await getFile(vo.file_id), filename: msg.audio ? (msg.audio.file_name ?? "audio.mp3") : "voice.oga", language: "hi" };
    } else if (msg.photo?.length) {
      const p = msg.photo[msg.photo.length - 1];
      if ((p.file_size ?? 0) > 4_000_000) { await send(chatId, "That photo is too large. Keep it under 4 MB."); return json({ ok: true, rejected: "too large" }); }
      input = { kind: "image", buffer: await getFile(p.file_id), format: "jpg" };
    } else if (msg.document && /csv|text/.test(msg.document.mime_type ?? "")) {
      if ((msg.document.file_size ?? 0) > 1_000_000) { await send(chatId, "That file is too large. Keep it under 1 MB."); return json({ ok: true, rejected: "too large" }); }
      input = { kind: "csv", text: (await getFile(msg.document.file_id)).toString("utf8") };
    } else {
      await send(chatId, "Send text, a voice note, a photo of the receipt, or a bank export CSV.");
      return json({ ok: true, rejected: "unsupported" });
    }
    const bound = await getJSON(`tg/${chatId}`);
    const wsb = bound ? await getJSON(`ws/${bound.ws}`) : null;
    const result = wsb?.ledger && input.kind !== "csv" ? await runForWs(wsb, input, "telegram").then((r) => ({ ...r, decision: { action: r.action }, reply: { text: r.reply }, approval: { required: r.needs_approval }, _ws: true })) : await handle(input, await loadData());
    let out = result.reply.text;
    if (result.approval?.required) out += "\n\nA person on the team has been asked to approve this. You will hear from us.";
    console.log(JSON.stringify({ evt: "telegram_result", kind: input.kind, heard: String(result.input?.text ?? "").slice(0, 200), amount: result.fields?.amount ?? null, decision: result.decision?.action, trace: (result.trace ?? []).slice(0, 6).map((l) => String(l).slice(0, 110)) }));
    let delivered = true;
    try { await send(chatId, out); } catch (e) { delivered = false; console.log(JSON.stringify({ evt: "telegram_send_failed", msg: String(e.message).slice(0, 120) })); }
    return json({ ok: true, delivered, decision: result.decision.action, confidence: result.match?.confidence ?? null, reply_source: result.reply.source, trace: result.trace });
  } catch (e) {
    console.log(JSON.stringify({ evt: "telegram_error", msg: String(e.message).slice(0, 160) }));
    await send(chatId, "Sorry, something went wrong on our side. Please try again.").catch(() => {});
    return json({ ok: false }, 200);
  }
};
