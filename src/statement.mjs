// Turns a real bank statement export (CSV) into the ledger the desk matches against.
// A bank statement does not say whether a payment "failed". It shows debits and credits.
// So each debit gets one of two states: "reversed" (a matching credit came back) or "debited" (no reversal seen).
// A customer claim then decides whether a "debited" row is treated as a failed payment.

export function parseCsv(text) {
  const rows = []; let row = [], cur = "", q = false;
  const t = text.replace(/^\uFEFF/, "");
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (q) { if (c === '"' && t[i + 1] === '"') (cur += '"'), i++; else if (c === '"') q = false; else cur += c; }
    else if (c === '"') q = true;
    else if (c === "," || c === ";" || c === "\t") (row.push(cur), (cur = ""));
    else if (c === "\n" || c === "\r") { if (c === "\r" && t[i + 1] === "\n") i++; row.push(cur); cur = ""; if (row.some((x) => x.trim())) rows.push(row); row = []; }
    else cur += c;
  }
  row.push(cur); if (row.some((x) => x.trim())) rows.push(row);
  return rows;
}

const MON = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
export function parseDate(s) {
  s = String(s).trim(); let m;
  if ((m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/))) return `${m[1]}-${m[2].padStart(2, "0")}-${m[3].padStart(2, "0")}`;
  if ((m = s.match(/^(\d{1,2})[\/\-. ](\d{1,2})[\/\-. ](\d{2,4})/))) { const y = m[3].length === 2 ? "20" + m[3] : m[3]; return `${y}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`; }
  if ((m = s.match(/^(\d{1,2})[\/\-. ]([A-Za-z]{3})[a-z]*[\/\-. ,]*(\d{2,4})/))) { const y = m[3].length === 2 ? "20" + m[3] : m[3]; const mo = MON[m[2].toLowerCase()]; if (mo) return `${y}-${String(mo).padStart(2, "0")}-${m[1].padStart(2, "0")}`; }
  return null;
}
const num = (s) => { const v = String(s ?? "").replace(/[₹,\s]|rs\.?/gi, "").replace(/\(([\d.]+)\)/, "-$1"); const n = parseFloat(v); return Number.isFinite(n) ? n : 0; };

function findCols(head) {
  const h = head.map((x) => x.toLowerCase().replace(/[^a-z ]/g, "").trim());
  const idx = (...ws) => h.findIndex((x) => ws.some((w) => x.includes(w)));
  return {
    date: idx("transaction date", "txn date", "value date", "date"),
    narr: idx("narration", "description", "particulars", "remarks", "details"),
    debit: idx("withdrawal", "debit", "dr amount", "paid out"),
    credit: idx("deposit", "credit", "cr amount", "paid in"),
    amount: idx("amount"),
    drcr: idx("dr cr", "drcr", "type"),
    ref: idx("chq ref", "reference", "ref no", "utr"),
  };
}

function railOf(n) {
  const u = n.toUpperCase();
  if (/\bATM\b|\bNWD\b|\bCASH WDL|\bEAW\b/.test(u)) return "atm";
  if (/\bIMPS\b/.test(u)) return "imps";
  return /\bUPI\b/.test(u) ? "upi_merchant" : "imps";
}
function cleanName(n) {
  const parts = n.split(/[-\/]/).map((s) => s.trim());
  let name = parts.find((p, i) => i > 0 && /[A-Za-z]{3}/.test(p) && !/@/.test(p) && !/^\d+$/.test(p) && !/^(PAYMENT|UPI|IMPS|NEFT|REV|REVERSAL|REFUND)/i.test(p)) ?? parts[0];
  if (/^ATM|NWD/i.test(n)) name = "ATM " + (n.replace(/^(ATM|NWD)[\s\-\/]*(WDL|CASH)?[\s\-\/]*/i, "").slice(0, 28).trim() || "withdrawal");
  return name.replace(/\s+/g, " ").trim().replace(/\b([A-Za-z])([A-Za-z]*)/g, (_, a, b) => a.toUpperCase() + b.toLowerCase()).slice(0, 40) || "Unknown";
}

export function statementToLedger(text, { today } = {}) {
  const rows = parseCsv(text);
  let hi = rows.findIndex((r) => { const c = findCols(r); return c.date >= 0 && c.narr >= 0 && (c.debit >= 0 || c.amount >= 0); });
  if (hi < 0) throw new Error("Could not find the Date, Narration and Debit columns. Check this is a bank statement export in CSV.");
  const c = findCols(rows[hi]);
  const entries = [];
  for (const r of rows.slice(hi + 1)) {
    const date = parseDate(r[c.date] ?? ""); if (!date) continue;
    const narr = (r[c.narr] ?? "").trim(); if (!narr) continue;
    let debit = 0, credit = 0;
    if (c.debit >= 0 || c.credit >= 0) { debit = c.debit >= 0 ? num(r[c.debit]) : 0; credit = c.credit >= 0 ? num(r[c.credit]) : 0; }
    else { const a = num(r[c.amount]); const t = (r[c.drcr] ?? "").toLowerCase(); if (/cr/.test(t) || a < 0 && false) credit = Math.abs(a); else debit = Math.abs(a); }
    if (!debit && !credit) continue;
    const utr = (narr.match(/\b(\d{12})\b/) ?? (c.ref >= 0 ? String(r[c.ref] ?? "").match(/\b(\d{9,16})\b/) : null) ?? [])[1] ?? null;
    entries.push({ date, narr, debit, credit, utr });
  }
  if (!entries.length) throw new Error("No transactions found in this file.");
  const merchants = [], mid = new Map(), txs = [];
  const credits = entries.filter((e) => e.credit);
  let k = 0;
  for (const e of entries) {
    if (!e.debit) continue;
    const name = cleanName(e.narr), key = name.toLowerCase();
    if (!mid.has(key)) { const id = "M-" + String(mid.size + 1).padStart(2, "0"); mid.set(key, id); const alias = [key, key.replace(/\s/g, ""), ...(e.narr.match(/[\w.]+@[\w]+/) ?? []).map((v) => v.toLowerCase())]; merchants.push({ id, name, aliases: [...new Set(alias)] }); }
    const rev = credits.find((cr) => cr.date >= e.date && Math.abs(cr.credit - e.debit) < 0.5 && ((e.utr && cr.narr.includes(e.utr)) || /\b(REV|REVERSAL|REFUND|RETURN|FAILED)/i.test(cr.narr)));
    k++;
    txs.push({ id: "T-" + String(k).padStart(4, "0"), date: e.date, rail: railOf(e.narr), amount: e.debit, merchant_id: mid.get(key), utr: e.utr ?? "", bank: "", status: rev ? "reversed" : "debited", reversed_on: rev?.date ?? null, note: e.narr.slice(0, 80) });
  }
  const creditRows = entries.filter((e) => e.credit).map((e, i) => ({ id: "C-" + String(i + 1).padStart(4, "0"), date: e.date, amount: e.credit, utr: e.utr ?? "", note: e.narr.slice(0, 120) }));
  const last = entries.map((e) => e.date).sort().pop();
  return { customer: { id: "WS", name: "Account holder" }, today: today ?? last, note: "Built from an uploaded bank statement.", merchants, transactions: txs, credits: creditRows, stats: { rows: entries.length, debits: txs.length, reversed: txs.filter((t) => t.status === "reversed").length } };
}
