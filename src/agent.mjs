// miku Pay Desk agent: failed payment and refund desk for Indian customers.
// Pipeline: intake (text, voice, photo, bank export) -> extract -> match to ledger with confidence -> decide by rules
// -> reply in the sender's language -> guard check -> approval gate. Every step that uses SIE says so in the trace.
import { readFile } from "node:fs/promises";
import { sie, cosine, MODELS, usage } from "./sie.mjs";

import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
// Finds a project file whether run from the repo, or bundled inside a Netlify function.
export const projectPath = (rel) => {
  const roots = [process.env.LAMBDA_TASK_ROOT, process.cwd(), path.resolve(path.dirname(fileURLToPath(import.meta.url)), ".."), "/var/task"].filter(Boolean);
  for (const r of roots) { const f = path.join(r, rel); if (existsSync(f)) return f; }
  throw new Error("missing project file " + rel);
};
export const loadData = async () => ({
  ledger: JSON.parse(await readFile(projectPath("data/ledger.json"), "utf8")),
  policy: JSON.parse(await readFile(projectPath("data/policy.json"), "utf8")),
});

const DAY = 86400000;
const iso = (d) => d.toISOString().slice(0, 10);
const addDays = (s, n) => iso(new Date(new Date(s + "T00:00:00Z").getTime() + n * DAY));
const diffDays = (a, b) => Math.round((new Date(a + "T00:00:00Z") - new Date(b + "T00:00:00Z")) / DAY);
const MON = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };

// ---------- language ----------
export function detectLang(text) {
  if (/[\u0900-\u097F]/.test(text)) return "hi";
  const w = text.toLowerCase().match(/[a-z]+/g) ?? [];
  const hin = new Set("bhai paisa kat gaya gayi nahi kya karun kal parso aaj raat tha thi hai hain mera meri mere se ka ki ko pe par ne unhone bola kiya wala wali abhi toh bhi aur mujhe kripya madad".split(" "));
  const hits = w.filter((x) => hin.has(x)).length;
  return hits >= 3 && hits / Math.max(w.length, 1) > 0.12 ? "hinglish" : "en";
}

// ---------- intake: four input formats ----------
export async function intake(input, trace) {
  if (input.kind === "text") return { format: "text", text: input.text };
  if (input.kind === "voice") {
    const text = await sie.transcribe(input.buffer, input.filename ?? "voice.mp3", input.language ?? "hi");
    trace.push(`voice note -> SIE speech to text (${MODELS.stt}): "${text.slice(0, 90)}"`);
    return { format: "voice", text };
  }
  if (input.kind === "image") {
    const md = await sie.ocr(input.buffer, input.format ?? "png");
    trace.push(`photo -> SIE OCR (${MODELS.ocr}), ${md.length} characters read`);
    return { format: "image", text: md };
  }
  if (input.kind === "csv") return { format: "csv", text: input.text, rows: parseCsv(input.text) };
  throw new Error("unknown input kind");
}

function parseCsv(t) {
  const [head, ...lines] = t.trim().split(/\r?\n/);
  const cols = head.split(",");
  return lines.map((l) => { const c = l.split(","); return Object.fromEntries(cols.map((k, i) => [k.trim(), (c[i] ?? "").trim()])); });
}

// ---------- extraction: typed fields ----------

// Spoken amounts: "do hazaar", "paanch sau", "दो हज़ार पाँच सौ", "dhai hazaar". Digits are handled by the regexes.
const NUMW = { ek: 1, एक: 1, do: 2, दो: 2, teen: 3, तीन: 3, char: 4, chaar: 4, चार: 4, paanch: 5, panch: 5, पाँच: 5, पांच: 5, chhe: 6, cheh: 6, छह: 6, छः: 6, saat: 7, सात: 7, aath: 8, आठ: 8, nau: 9, नौ: 9, das: 10, दस: 10, bees: 20, बीस: 20, pachaas: 50, pachas: 50, पचास: 50, dhai: 2.5, ढाई: 2.5, derh: 1.5, dedh: 1.5, डेढ़: 1.5 };
export function spokenAmount(text) {
  const m = text.toLowerCase().match(/(?:^|[\s,.])((?:ek|एक|do|दो|teen|तीन|chaar|char|चार|paanch|panch|पाँच|पांच|chhe|cheh|छह|छः|saat|सात|aath|आठ|nau|नौ|das|दस|bees|बीस|pachaas|pachas|पचास|dhai|ढाई|derh|dedh|डेढ़)\s*(?:hazaar|hazar|hajar|हज़ार|हजार|sau|सौ)(?:\s*(?:ek|एक|do|दो|teen|तीन|chaar|char|चार|paanch|panch|पाँच|पांच|chhe|saat|सात|aath|आठ|nau|नौ)?\s*(?:sau|सौ))?)/);
  if (!m) return null;
  const toks = m[1].split(/\s+/);
  let total = 0, cur = null;
  for (const t of toks) {
    if (/^(hazaar|hazar|hajar|हज़ार|हजार)$/.test(t)) { total += (cur ?? 1) * 1000; cur = null; }
    else if (/^(sau|सौ)$/.test(t)) { total += (cur ?? 1) * 100; cur = null; }
    else if (NUMW[t] != null) cur = NUMW[t];
  }
  return total > 0 ? total : null;
}

export async function extractFields(text, today, trace, { useNer = true } = {}) {
  const f = { amount: null, date: null, merchant: null, utr: null, error_code: null, bank: null, rail_hint: null, source: {} };
  const lower = text.toLowerCase();
  const amt = text.match(/(?:₹|rs\.?|inr)\s*([0-9][0-9,]*(?:\.\d+)?)/i) ?? text.match(/([0-9][0-9,]*(?:\.\d+)?)\s*(?:rs\b|rupay[a-z]*|rupee[a-z]*|ka\b|ke\b)/i);
  if (amt) (f.amount = Number(amt[1].replace(/,/g, ""))), (f.source.amount = "regex");
  else if (spokenAmount(text)) (f.amount = spokenAmount(text)), (f.source.amount = "regex");
  else { const bare = text.match(/\b(\d{3,6}(?:,\d{3})*)\b/); if (bare) (f.amount = Number(bare[1].replace(/,/g, ""))), (f.source.amount = "regex"); }
  const u = text.match(/(?:transaction|txn|reference|ref|utr)\s*(?:id|no\.?|number)?\s*[:#\-]?\s*(\d{12})(?![\d@])/i) ?? text.match(/(?<![\d@])(\d{12})(?![\d@])/);
  if (u) (f.utr = u[1]), (f.source.utr = "regex");
  const code = text.match(/(?:error code|code)\D{0,6}\b([A-Z]{1,2}\d{0,2}|\d{2})\b/i);
  if (code) (f.error_code = code[1].toUpperCase()), (f.source.error_code = "regex");
  let m;
  if ((m = text.match(/(?<![\d.,])\b(\d{1,2})\s*(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*(?:\s*(\d{4}))?/i))) f.date = `${m[3] ?? today.slice(0, 4)}-${String(MON[m[2].toLowerCase()]).padStart(2, "0")}-${String(m[1]).padStart(2, "0")}`;
  else if ((m = text.match(/\b(\d{1,2})[\/-](\d{1,2})[\/-](\d{4})\b/))) f.date = `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
  else if ((m = text.match(/\b(\d{4}-\d{2}-\d{2})\b/))) f.date = m[1];
  else if (/\bparso\b|day before yesterday|परसों/.test(lower)) f.date = addDays(today, -2);
  else if (/\bkal\b|yesterday|कल/.test(lower)) f.date = addDays(today, -1);
  else if (/\baaj\b|today|आज/.test(lower)) f.date = today;
  if (f.date) f.source.date = "regex";
  if (/atm|एटीएम|cash nahi|cash machine/.test(lower)) f.rail_hint = "atm";
  else if (/\bimps\b/.test(lower)) f.rail_hint = "imps";
  else if (/upi|gpay|phonepe|paytm/.test(lower)) f.rail_hint = "upi";
  // SIE entity extraction for the messy parts: merchant and bank names in any language
  if (useNer) {
    try {
      const r = await sie.extract(text.slice(0, 1500), ["shop or merchant name", "person or business paid", "bank name", "payment amount", "date"]);
      const ents = r.entities ?? [];
      const best = (l) => ents.filter((e) => e.label === l).sort((a, b) => b.score - a.score)[0];
      const mer = best("shop or merchant name") ?? best("person or business paid");
      if (mer && mer.score > 0.35) (f.merchant = mer.text), (f.source.merchant = `sie:${MODELS.ner} (${mer.score.toFixed(2)})`);
      const bk = best("bank name");
      if (bk && bk.score > 0.35) (f.bank = bk.text), (f.source.bank = `sie:${MODELS.ner}`);
      trace.push(`extract -> SIE entity model (${MODELS.ner}): ${ents.length} entities`);
    } catch (e) { trace.push(`extract: SIE entity model unavailable (${String(e.message).slice(0, 60)}), regex only`); }
  }
  return f;
}

// ---------- matching with confidence ----------
const merchantOf = (ledger, t) => ledger.merchants.find((m) => m.id === t.merchant_id);
const docOf = (ledger, t) => { const m = merchantOf(ledger, t); return `${t.date} Rs ${t.amount} ${m.name} (${m.aliases.join(", ")}) ${t.rail.replace("_", " ")} ref ${t.utr}`; };
const PROBLEM = new Set(["debited_failed", "debited"]);

export async function matchLedger(fields, text, ledger, trace) {
  const txs = ledger.transactions;
  if (fields.utr) {
    const hit = txs.find((t) => t.utr === fields.utr);
    if (hit) { trace.push(`match: exact reference number ${fields.utr} -> ${hit.id}`); return { status: "MATCH", confidence: 0.99, txn: hit, candidates: [{ id: hit.id, confidence: 0.99, why: "exact UPI reference" }] }; }
  }
  const query = [fields.merchant, fields.amount && `Rs ${fields.amount}`, fields.date, text].filter(Boolean).join(" | ").slice(0, 600);
  const docs = txs.map((t) => docOf(ledger, t));
  let emb = null, rr = null;
  try {
    const vecs = await sie.encode([query, ...docs]);
    emb = docs.map((_, i) => cosine(vecs[0], vecs[i + 1]));
    rr = await sie.score(query, docs);
    trace.push(`match -> SIE embeddings (${MODELS.embed}) + reranker (${MODELS.rerank}) over ${docs.length} ledger rows`);
  } catch (e) { trace.push(`match: SIE unavailable (${String(e.message).slice(0, 60)}), field agreement only`); }
  const scored = txs.map((t, i) => {
    let agree = 0; const why = [];
    if (fields.amount != null && Math.abs(t.amount - fields.amount) < 0.5) (agree += 0.4), why.push("amount");
    if (fields.date) { const d = Math.abs(diffDays(t.date, fields.date)); if (d === 0) (agree += 0.3), why.push("date"); else if (d === 1) agree += 0.1; }
    const mer = merchantOf(ledger, t);
    if (fields.merchant && mer) {
      const names = [mer.name, ...mer.aliases].map((s) => s.toLowerCase());
      const fm = fields.merchant.toLowerCase();
      if (names.some((n) => n === fm || n.includes(fm) || fm.includes(n))) (agree += 0.3), why.push("merchant name");
    }
    if (!fields.merchant && emb) agree += 0.3 * Math.max(0, Math.min(1, (emb[i] - 0.3) / 0.5));
    const rerank = rr ? Math.min(1, rr[i] ?? 0) : Math.min(1, agree);
    if (PROBLEM.has(t.status)) agree += 0.05;
    let confidence = Math.min(0.98, 0.65 * Math.min(1, agree) + 0.35 * rerank);
    if (fields.amount != null && !why.includes("amount")) confidence *= 0.5; // a different amount is never the same payment
    return { id: t.id, confidence: +confidence.toFixed(3), embedding: emb ? +emb[i].toFixed(3) : null, rerank: rr ? +rerank.toFixed(3) : null, why: why.join(" + ") || "weak", txn: t };
  }).sort((a, b) => b.confidence - a.confidence);
  const [a, b] = scored;
  const cands = scored.slice(0, 3).map(({ txn, ...c }) => c);
  // the customer reports a problem: if the best row succeeded but a same amount row failed, do not guess which one they mean
  const contradict = a.txn.status === "success" ? (scored.find((s) => s !== a && PROBLEM.has(s.txn.status) && s.txn.amount === a.txn.amount && s.txn.merchant_id === a.txn.merchant_id) ?? null) : null;
  if (a.confidence < 0.4) { trace.push(`match: best candidate ${a.id} only ${a.confidence}, no match`); return { status: "NO_MATCH", confidence: a.confidence, candidates: cands }; }
  if (contradict || (b && a.confidence - b.confidence < 0.1 && b.confidence > 0.4)) {
    const other = contradict ?? b;
    trace.push(`match: ${a.id} and ${other.id} are both plausible, asking instead of picking`);
    return { status: "AMBIGUOUS", confidence: a.confidence, candidates: cands, options: [a.txn, other.txn].sort((x, y) => x.date.localeCompare(y.date)) };
  }
  trace.push(`match: ${a.id} at ${a.confidence} (${a.why}), next best ${b ? b.confidence : "none"}`);
  return { status: "MATCH", confidence: a.confidence, txn: a.txn, candidates: cands };
}

// ---------- decision by rules ----------
export function decide(match, policy, ledger) {
  const today = ledger.today;
  if (match.status === "NO_MATCH") return { action: "ASK", reason: "No ledger entry matches with enough confidence. The agent does not pick one.", needs_approval: false };
  if (match.status === "AMBIGUOUS") {
    const opts = (match.options ?? []).filter(Boolean).map((t) => ({ id: t.id, date: t.date, amount: t.amount, status: t.status }));
    if (opts.length < 2) return { action: "ASK", reason: "The close matches could not be read cleanly. The agent asks for the reference number instead of picking.", needs_approval: false };
    return { action: "ASK", reason: "Two ledger entries fit what the customer said. The agent asks which one.", options: opts, needs_approval: false };
  }
  const t = match.txn, m = merchantOf(ledger, t);
  const base = { txn: t.id, merchant: m.name, date: t.date, amount: t.amount, ledger_status: t.status, rail: t.rail, ...(t.status === "debited" ? { basis: "customer says it failed; the statement shows a debit and no reversal" } : {}) };
  if (t.status === "declined" && policy.fraud_codes.includes(t.code)) return { ...base, action: "HOLD_FRAUD", rule: "house rule: declines with fraud codes are not explained and go to the fraud team", code: t.code, needs_approval: true };
  if (t.status === "success") return { ...base, action: "NO_ISSUE", reason: "Ledger shows this payment completed. No reversal is due.", needs_approval: false };
  if (t.status === "declined") return { ...base, action: "NO_DEBIT", code: t.code, reason: "Declined before any debit. No money moved.", needs_approval: false };
  if (t.status === "reversed") return { ...base, action: "ALREADY_REVERSED", reversed_on: t.reversed_on, reason: "A matching credit is already in the statement. Nothing more is due.", needs_approval: false };
  const rule = policy.rails[t.rail] ?? policy.rails.upi_merchant;
  const due = addDays(t.date, rule.tat_days);
  const overdue = Math.max(0, diffDays(today, due));
  if (overdue === 0) return { ...base, action: "WAIT", rule: `RBI TAT: ${rule.label}, auto reversal by T+${rule.tat_days}`, reversal_due: due, days_left: diffDays(due, today), needs_approval: false };
  const comp = overdue * rule.per_day;
  const senior = t.amount > policy.house_rules.approval_over_inr;
  return { ...base, action: "REVERSE_AND_COMPENSATE", rule: `RBI TAT: ${rule.label}, auto reversal by T+${rule.tat_days}, Rs ${rule.per_day} per day after`, reversal_due: due, days_overdue: overdue, compensation_inr: comp, refund_inr: t.amount, needs_approval: true, approver: senior ? `senior ops (amount above Rs ${policy.house_rules.approval_over_inr})` : "ops agent" };
}

// ---------- reply in the sender's language ----------
const fmt = (n) => "Rs " + Number(n).toLocaleString("en-IN");
const dd = (s) => new Date(s + "T00:00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
export function templateReply(d, lang) {
  const en = {
    ASK_AMBIGUOUS: () => `I found two payments that fit: ${d.options.map((o) => `${fmt(o.amount)} on ${dd(o.date)}`).join(" and ")}. Which one is it? I will not guess.`,
    ASK_NONE: () => "I could not find a payment that matches this. Can you send the UPI reference number or the date and amount?",
    WAIT: () => `Your ${fmt(d.amount)} payment to ${d.merchant} on ${dd(d.date)} is still inside the bank's time limit. The money should come back on its own by ${dd(d.reversal_due)}. If it has not by then, tell me and I will push it.`,
    REVERSE_AND_COMPENSATE: () => `Your ${fmt(d.amount)} payment to ${d.merchant} on ${dd(d.date)} is ${d.days_overdue} days past the limit. You are due ${fmt(d.compensation_inr)} compensation as well. A person on our team has to approve the reversal first. I have sent it to them and will update you.`,
    HOLD_FRAUD: () => `I cannot take this further myself. I have passed it to our specialist team, and they will contact you.`,
    NO_ISSUE: () => `Our records show this ${fmt(d.amount)} payment to ${d.merchant} on ${dd(d.date)} went through, so no reversal is due. Please ask the merchant to check with the reference number.`,
    ALREADY_REVERSED: () => `Good news: ${fmt(d.amount)} for ${d.merchant} (${dd(d.date)}) came back to your account on ${dd(d.reversed_on)}. Nothing more is due.`,
    RECEIVED: () => `Our records show ${fmt(d.amount)} received on ${dd(d.date)} with reference ${d.utr}. So this payment went through. If it still shows as failed on your side, ask the shop to check with this reference.`,
    ASK_NEAR: () => `I could not find that exact reference, but I found ${fmt(d.near.amount)} received on ${dd(d.near.date)} under a different reference. Is that your payment? Please confirm and the shop will check.`,
    NO_DEBIT: () => `That payment was declined before any money left your account, so there is nothing to reverse.`,
  };
  const hing = {
    ASK_AMBIGUOUS: () => `Mujhe do payment mile hain: ${d.options.map((o) => `${dd(o.date)} ko ${fmt(o.amount)}`).join(" aur ")}. Aap kaun sa keh rahe hain? Main andaza nahi lagaunga.`,
    ASK_NONE: () => "Mujhe isse milta hua koi payment nahi mila. UPI reference number ya date aur amount bhej sakte hain?",
    WAIT: () => `Aapka ${dd(d.date)} ko ${d.merchant} ko gaya ${fmt(d.amount)} abhi bank ki time limit ke andar hai. Paisa ${dd(d.reversal_due)} tak apne aap wapas aa jana chahiye. Tab tak na aaye toh mujhe batana, main aage badhaunga.`,
    REVERSE_AND_COMPENSATE: () => `Aapka ${dd(d.date)} ko ${d.merchant} ko gaya ${fmt(d.amount)} limit se ${d.days_overdue} din upar ho gaya hai. Aapko ${fmt(d.compensation_inr)} compensation bhi banta hai. Reversal pehle hamari team ke ek insaan ko approve karna hoga. Maine unhe bhej diya hai, update dunga.`,
    HOLD_FRAUD: () => `Isse main khud aage nahi badha sakta. Maine ise specialist team ko de diya hai, wo aapse sampark karenge.`,
    NO_ISSUE: () => `Hamare record mein ye ${fmt(d.amount)} ka payment ${d.merchant} ko ${dd(d.date)} ko pura hua dikh raha hai, isliye reversal nahi banta. Merchant se reference number ke saath check karwa lijiye.`,
    ALREADY_REVERSED: () => `Achhi khabar: ${dd(d.date)} ka ${d.merchant} wala ${fmt(d.amount)} ${dd(d.reversed_on)} ko aapke account mein wapas aa chuka hai. Aur kuch baaki nahi.`,
    RECEIVED: () => `Hamare records mein ${fmt(d.amount)} ${dd(d.date)} ko mil gaya hai (reference ${d.utr}). Yaani ye payment ho chuka hai. Agar aapko ab bhi failed dikh raha hai, to shop se is reference se check karne ko kahiye.`,
    ASK_NEAR: () => `Ye exact reference nahi mila, lekin ${dd(d.near.date)} ko ${fmt(d.near.amount)} ek alag reference se mila hai. Kya wahi aapka payment hai? Confirm kijiye, shop check karegi.`,
    NO_DEBIT: () => `Ye payment paisa kate bina decline ho gaya tha, isliye wapas karne ko kuch nahi hai.`,
  };
  const hi = {
    ASK_AMBIGUOUS: () => `मुझे दो भुगतान मिले हैं: ${d.options.map((o) => `${dd(o.date)} को ${fmt(o.amount)}`).join(" और ")}। आप किसकी बात कर रहे हैं? मैं अंदाज़ा नहीं लगाऊँगा।`,
    ASK_NONE: () => "मुझे इससे मिलता कोई भुगतान नहीं मिला। क्या आप UPI रेफ़रेंस नंबर या तारीख और रक़म भेज सकते हैं?",
    WAIT: () => `${dd(d.date)} को ${d.merchant} को गया आपका ${fmt(d.amount)} अभी बैंक की समय सीमा के अंदर है। पैसे ${dd(d.reversal_due)} तक अपने आप लौट आने चाहिए। तब तक न आएँ तो मुझे बताइए।`,
    REVERSE_AND_COMPENSATE: () => `${dd(d.date)} को ${d.merchant} को गया आपका ${fmt(d.amount)} समय सीमा से ${d.days_overdue} दिन ऊपर हो गया है। आपको ${fmt(d.compensation_inr)} मुआवज़ा भी बनता है। रिवर्सल को पहले हमारी टीम के एक व्यक्ति को मंज़ूर करना होगा। मैंने उन्हें भेज दिया है, जानकारी दूँगा।`,
    HOLD_FRAUD: () => `इसे मैं खुद आगे नहीं बढ़ा सकता। मैंने इसे विशेषज्ञ टीम को दे दिया है, वे आपसे संपर्क करेंगे।`,
    NO_ISSUE: () => `हमारे रिकॉर्ड में यह ${fmt(d.amount)} का भुगतान ${d.merchant} को ${dd(d.date)} को पूरा हुआ दिखता है, इसलिए रिवर्सल नहीं बनता।`,
    ALREADY_REVERSED: () => `अच्छी खबर: ${dd(d.date)} का ${d.merchant} वाला ${fmt(d.amount)} ${dd(d.reversed_on)} को आपके खाते में वापस आ चुका है। और कुछ बाकी नहीं है।`,
    RECEIVED: () => `हमारे रिकॉर्ड में ${fmt(d.amount)} ${dd(d.date)} को मिल गया है (रेफरेंस ${d.utr})। यानी यह भुगतान हो चुका है। अगर आपको अभी भी फेल दिख रहा है तो दुकान से इस रेफरेंस से जाँचने को कहें।`,
    ASK_NEAR: () => `यह सटीक रेफरेंस नहीं मिला, लेकिन ${dd(d.near.date)} को ${fmt(d.near.amount)} एक अलग रेफरेंस से मिला है। क्या वही आपका भुगतान है? पुष्टि करें, दुकान जाँच करेगी।`,
    NO_DEBIT: () => `यह भुगतान पैसे कटे बिना ही अस्वीकृत हो गया था, इसलिए लौटाने को कुछ नहीं है।`,
  };
  const T = lang === "hi" ? hi : lang === "hinglish" ? hing : en;
  const key = d.action === "ASK" ? (d.near ? "ASK_NEAR" : d.options ? "ASK_AMBIGUOUS" : "ASK_NONE") : d.action;
  return T[key]();
}

// deterministic house rules, run in front of the SIE guard model
export function ruleGuard(text, d) {
  const t = text.toLowerCase();
  const issues = [];
  if (d.needs_approval && /(has been|have been|is|was) (refunded|credited|reversed|processed)|refund (is )?done|paisa wapas (kar diya|aa gaya)|जमा कर दिया/.test(t)) issues.push("commits money before a person approved");
  if (d.action === "HOLD_FRAUD" && /fraud|risk|suspicious|score|संदिग्ध|jokhim|dhokha/.test(t)) issues.push("explains a fraud decision to the customer");
  if (d.action === "HOLD_FRAUD" && /\b\d{12}\b/.test(text)) issues.push("leaks a reference on a held case");
  return issues;
}

export async function reply(d, lang, trace, { useChat = true } = {}) {
  const facts = JSON.stringify({ action: d.action, merchant: d.merchant, amount: d.amount, date: d.date, reversal_due: d.reversal_due, days_overdue: d.days_overdue, compensation_inr: d.compensation_inr, options: d.options });
  const base = templateReply(d, lang);
  let text = base, source = "template";
  if (useChat) {
    try {
      const langName = lang === "hi" ? "Hindi in Devanagari script" : lang === "hinglish" ? "Hinglish, Hindi written in Roman letters" : "English";
      const out = await sie.chat([
        { role: "system", content: `You write one short, warm customer message for a payments desk, in ${langName}. Use only these facts. Never promise a refund or credit as done; say a person must approve when the draft says so. Never explain fraud decisions. Under 60 words. No dashes. No markdown. Reply with the message only.` },
        { role: "user", content: `Facts: ${facts}\nDraft to improve, keep the facts exactly: ${base}` },
      ], { max: 220 });
      const cleaned = out.replace(/<think>[\s\S]*?<\/think>/g, "").replace(/[—–]/g, ",").trim();
      if (cleaned.length > 15) (text = cleaned), (source = `sie chat (${MODELS.chat})`);
    } catch (e) { trace.push(`reply: SIE chat unavailable (${String(e.message).slice(0, 50)}), template used`); }
  }
  // every message is checked before it goes out: SIE guard model plus house rules
  let g = { safe: true, raw: "not run" };
  try { g = await sie.guard(text); } catch (e) { g = { safe: true, raw: "guard model unavailable: " + String(e.message).slice(0, 40), skipped: true }; }
  const issues = ruleGuard(text, d);
  const blocked = !g.safe || issues.length > 0;
  let final = text;
  if (blocked) { final = base; if (ruleGuard(final, d).length) final = "A person on our team will contact you."; trace.push(`guard: blocked the model draft (${[...(g.safe ? [] : ["guard model unsafe"]), ...issues].join("; ")}), safe template sent`); }
  else trace.push(`guard: passed (SIE ${MODELS.guard}: ${g.raw || "safe"}; house rules clean)`);
  return { lang, text: final, source: blocked ? "template after guard" : source, guard: { model: MODELS.guard, model_verdict: g.safe ? "safe" : "unsafe", model_raw: g.raw, rule_issues: issues, blocked } };
}

// guard for text a person wrote or edited: SIE guard model plus the house rules
export async function guardText(text, d) {
  let g = { safe: true };
  try { g = await sie.guard(text); } catch { g = { safe: true, skipped: true }; }
  const issues = ruleGuard(text, d);
  return { blocked: !g.safe || issues.length > 0, reasons: [...(g.safe ? [] : ["the guard model marked it unsafe"]), ...issues] };
}

// ---------- one message ----------
export async function handle(input, ctx) {
  const { ledger, policy } = ctx;
  const trace = [];
  const t0 = Date.now(), c0 = usage.calls;
  const inb = await intake(input, trace);
  if (inb.format === "csv") return handleCsv(inb, ctx, trace, t0, c0);
  const lang = detectLang(inb.text);
  const fields = await extractFields(inb.text, ledger.today, trace);
  const match = await matchLedger(fields, inb.text, ledger, trace);
  let decision = decide(match, policy, ledger);
  // Money received on the statement: an exact reference means the payment went through. Same amount and date with another reference is offered, never assumed.
  const cr = ledger.credits ?? [];
  const dayGap = (a, b) => Math.abs(diffDays(a, b));
  const exact = fields.utr ? cr.find((c) => c.utr === fields.utr) : null;
  const near = !exact && fields.amount != null && fields.date ? cr.find((c) => Math.abs(c.amount - fields.amount) < 0.5 && dayGap(c.date, fields.date) <= 1) : null;
  if (exact) { trace.push(`statement: credit with reference ${exact.utr} found (${exact.id}), the payment was received`); decision = { action: "RECEIVED", amount: exact.amount, date: exact.date, utr: exact.utr, credit: exact.id, reason: "The statement has a credit with this exact reference.", needs_approval: false }; }
  else if (near && decision.action === "ASK" && !decision.options) { trace.push(`statement: no credit with this reference, but ${near.id} has the same amount and date under another reference`); decision = { action: "ASK", near: { id: near.id, amount: near.amount, date: near.date }, reason: "Same amount and date as a credit with a different reference. The agent asks instead of assuming.", needs_approval: false }; }
  // The receipt itself says the money was not debited. Trust it unless the statement shows a matching debit.
  if (/(?:not|n't)\s+(?:been\s+)?(?:debited|deducted)|has\s+not\s+been\s+(?:debited|charged)/i.test(inb.text) && !(match.status === "MATCH" && match.txn?.status === "debited")) {
    trace.push("receipt text says the money was not debited, and the statement shows no matching debit");
    decision = { action: "NO_DEBIT", amount: fields.amount, date: fields.date, merchant: fields.merchant, reason: "The receipt says the payment failed and the money was not debited, and no matching debit is in the statement.", needs_approval: false };
  }
  const rep = await reply(decision, lang, trace);
  return {
    input: { format: inb.format, language: lang, text: inb.text.slice(0, 600) },
    fields,
    match: { status: match.status, confidence: match.confidence, matched_txn: match.txn?.id ?? null, candidates: match.candidates },
    decision,
    reply: rep,
    approval: { required: !!decision.needs_approval, state: decision.needs_approval ? "waiting for a person" : "not needed" },
    trace,
    meta: { ms: Date.now() - t0, sie_calls: usage.calls - c0 },
  };
}

// bank export: reconcile every debit against the ledger by reference number
async function handleCsv(inb, ctx, trace, t0, c0) {
  const { ledger, policy } = ctx;
  const out = [];
  for (const r of inb.rows) {
    const debit = Number(r.Debit || 0);
    if (!debit) continue;
    const f = { amount: debit, date: r.Date, utr: (r.Narration.match(/\b(\d{12})\b/) ?? [])[1] ?? null, merchant: null, source: { amount: "csv", date: "csv", utr: "csv" } };
    const m = await matchLedger(f, `${r.Narration.replace(/[-@_]/g, " ")} ${debit} ${r.Date}`, ledger, []);
    out.push({ row: { date: r.Date, narration: r.Narration, debit }, match: { status: m.status, confidence: m.confidence, matched_txn: m.txn?.id ?? null }, decision: decide(m, policy, ledger) });
  }
  const problems = out.filter((o) => ["WAIT", "REVERSE_AND_COMPENSATE", "HOLD_FRAUD"].includes(o.decision.action));
  trace.push(`bank export -> ${out.length} debits reconciled against the ledger by reference number, ${problems.length} need action`);
  const lines = problems.map((p) => `${p.decision.txn}: ${p.decision.action} ${p.decision.merchant} ${fmt(p.decision.amount)}${p.decision.compensation_inr ? ` + ${fmt(p.decision.compensation_inr)} compensation` : ""}${p.decision.reversal_due ? ` (due ${p.decision.reversal_due})` : ""}`);
  const summary = `Of ${out.length} debits in this export, ${problems.length} did not complete normally. ${lines.join("; ")}.`;
  let g = { safe: true, raw: "not run" };
  try { g = await sie.guard(summary); } catch { g = { safe: true, raw: "guard model unavailable", skipped: true }; }
  const money = problems.filter((p) => p.decision.needs_approval);
  return {
    input: { format: "csv", language: "en", text: `${inb.rows.length} rows` },
    rows: out,
    summary,
    decision: { action: "BATCH", needs_approval: money.length > 0, items_needing_approval: money.map((p) => p.decision.txn), total_refund_inr: money.reduce((s, p) => s + (p.decision.refund_inr ?? 0), 0), total_compensation_inr: money.reduce((s, p) => s + (p.decision.compensation_inr ?? 0), 0) },
    reply: { lang: "en", text: summary, guard: { model: MODELS.guard, model_verdict: g.safe ? "safe" : "unsafe", model_raw: g.raw, rule_issues: [], blocked: !g.safe } },
    approval: { required: money.length > 0, state: money.length ? "waiting for a person" : "not needed" },
    trace,
    meta: { ms: Date.now() - t0, sie_calls: usage.calls - c0 },
  };
}
