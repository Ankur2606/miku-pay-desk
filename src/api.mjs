// The Pay Desk HTTP API. Pure functions of (Request) so it runs in a Netlify function and in tests.
import { createHash, randomBytes } from "node:crypto";
import { readFile } from "node:fs/promises";
import { handle, loadData, projectPath } from "./agent.mjs";
import { statementToLedger } from "./statement.mjs";
import { xlsToCsv } from "./xls.mjs";
import { escalationLetter } from "./escalation.mjs";
import { getJSON, setJSON, deleteJSON, list } from "./store.mjs";

const json = (o, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { "content-type": "application/json", "cache-control": "no-store" } });
const sha = (s) => createHash("sha256").update(s).digest("hex");
const rid = (n = 8) => randomBytes(n).toString("base64url").replace(/[-_]/g, "x").slice(0, n * 4 / 3 | 0 || n);
const todayIST = () => new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10);

const hits = new Map();
const limited = (ip, key, max) => { const k = ip + key, now = Date.now(), a = (hits.get(k) ?? []).filter((t) => now - t < 60000); a.push(now); hits.set(k, a); return a.length > max; };

async function auth(req, id) {
  const ws = await getJSON(`ws/${id}`);
  if (!ws) return null;
  const tok = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  return tok && sha(tok) === ws.token_hash ? ws : null;
}
const publicCase = (c) => ({ id: c.id, created: c.created, status: c.status, input: c.input, reply: c.reply_sent ?? c.result.reply.text, reply_lang: c.result.reply.lang, action: c.result.decision.action, needs_approval: c.result.approval.required });

export async function route(req) {
  const url = new URL(req.url);
  const p = url.pathname.replace(/^\/(\.netlify\/functions\/api|api)/, "").split("/").filter(Boolean);
  const ip = req.headers.get("x-nf-client-connection-ip") ?? "local";
  const m = req.method;
  try {
    // create a workspace
    if (m === "POST" && p[0] === "ws" && p.length === 1) {
      if (limited(ip, "mk", 5)) return json({ error: "Too many new workspaces. Try again in a minute." }, 429);
      const b = await req.json().catch(() => ({}));
      const id = rid(9), token = randomBytes(24).toString("base64url");
      // A new desk opens with the sample statement already loaded, so the first screen a stranger sees is a working desk.
      const sample = statementToLedger(await readFile(projectPath("public/sample-statement.csv"), "utf8"), { today: todayIST() });
      sample.note = "[SYNTHETIC] sample statement";
      const ws = { id, name: String(b.name || "My desk").slice(0, 60), token_hash: sha(token), created: new Date().toISOString(), ledger: sample };
      await setJSON(`ws/${id}`, ws);
      return json({ id, token, name: ws.name, sample: true });
    }
    // customer intake (public)
    if (m === "POST" && p[0] === "c" && p[1]) {
      if (limited(ip, "in", 8)) return json({ error: "Too many messages. Try again in a minute." }, 429);
      const ws = await getJSON(`ws/${p[1]}`);
      if (!ws) return json({ error: "This desk link is not valid." }, 404);
      if (!ws.ledger) return json({ error: "This desk has no statement loaded yet." }, 409);
      return json(await intake(req, ws, "customer"));
    }
    // customer case status (public, by secret case token)
    if (m === "GET" && p[0] === "case" && p[1]) {
      const c = await getJSON(`case/${p[1]}`);
      return c ? json(publicCase(c)) : json({ error: "not found" }, 404);
    }
    // everything under /ws/:id needs the workspace token
    if (p[0] === "ws" && p[1]) {
      const ws = await auth(req, p[1]);
      if (!ws) return json({ error: "Sign in again: wrong or missing desk key." }, 401);
      const sub = p[2];
      // Delete the whole desk: every saved message, every mirrored link, then the desk record.
      if (m === "DELETE" && !sub) {
        const keys = await list(`wscase/${ws.id}/`);
        for (const k of keys) { const c = await getJSON(k); if (c?.token) await deleteJSON(`case/${c.token}`); await deleteJSON(k); }
        await deleteJSON(`ws/${ws.id}`);
        return json({ ok: true, removed: keys.length });
      }
      if (m === "GET" && !sub) return json({ id: ws.id, name: ws.name, created: ws.created, has_ledger: !!ws.ledger, sample: !!ws.ledger?.note?.includes("SYNTHETIC"), stats: ws.ledger?.stats ?? null, today: ws.ledger?.today ?? null, merchants: ws.ledger?.merchants.length ?? 0 });
      if (m === "POST" && sub === "statement") {
        const b = await req.json();
        let csv = b.csv;
        if (typeof b.xls_base64 === "string") { const buf = Buffer.from(b.xls_base64, "base64"); if (!buf.length || buf.length > 3_000_000) return json({ error: "Send the statement under 3 MB." }, 400); try { csv = xlsToCsv(buf); } catch { return json({ error: "Could not read this spreadsheet. Export the statement again as XLS, XLSX or CSV." }, 400); } }
        if (typeof csv !== "string" || csv.length > 1_500_000) return json({ error: "Send the statement CSV as text, under 1.5 MB." }, 400);
        ws.ledger = statementToLedger(csv, { today: todayIST() });
        await setJSON(`ws/${ws.id}`, ws);
        return json({ ok: true, stats: ws.ledger.stats, today: ws.ledger.today });
      }
      if (m === "POST" && sub === "sample") {
        ws.ledger = statementToLedger(await readFile(projectPath("public/sample-statement.csv"), "utf8"), { today: todayIST() });
        ws.ledger.note = "[SYNTHETIC] sample statement";
        await setJSON(`ws/${ws.id}`, ws);
        return json({ ok: true, stats: ws.ledger.stats, today: ws.ledger.today });
      }
      if (m === "POST" && sub === "inbound") {
        if (!ws.ledger) return json({ error: "Load a statement first." }, 409);
        if (limited(ip, "ws-in", 20)) return json({ error: "Slow down a little." }, 429);
        return json(await intake(req, ws, "staff"));
      }
      if (m === "GET" && sub === "cases" && !p[3]) {
        const keys = await list(`wscase/${ws.id}/`);
        const cs = (await Promise.all(keys.map((k) => getJSON(k)))).filter(Boolean).sort((a, b) => b.created.localeCompare(a.created)).slice(0, 200);
        return json({ cases: cs.map((c) => ({ id: c.id, created: c.created, status: c.status, via: c.via, format: c.result.input.format, text: c.result.input.text.slice(0, 120), action: c.result.decision.action, merchant: c.result.decision.merchant ?? null, amount: c.result.decision.amount ?? null, confidence: c.result.match?.confidence ?? null })) });
      }
      if (sub === "cases" && p[3]) {
        const c = await getJSON(`wscase/${ws.id}/${p[3]}`);
        if (!c) return json({ error: "not found" }, 404);
        if (m === "GET") return json({ ...c, token: undefined, case_link: `/case/${c.token}`, escalation: escalationLetter(c.result, ws) });
        if (m === "POST" && p[4] === "decision") {
          const b = await req.json();
          if (!["approve", "reject", "resolve"].includes(b.action)) return json({ error: "action must be approve, reject or resolve" }, 400);
          if (c.status === "closed") return json({ error: "This case is already closed." }, 409);
          const edited = typeof b.reply === "string" && b.reply.trim() && b.reply.trim() !== c.result.reply.text;
          const { guardText } = await import("./agent.mjs");
          let sent = c.result.reply.text;
          if (edited) {
            const g = await guardText(b.reply.trim(), c.result.decision);
            if (g.blocked) return json({ error: "The guard blocked your edited reply: " + g.reasons.join(", ") + ". Change the wording." }, 422);
            sent = b.reply.trim();
          }
          c.audit.push({ at: new Date().toISOString(), by: "staff", action: b.action, note: String(b.note ?? "").slice(0, 300), edited_reply: edited });
          c.status = b.action === "reject" ? "rejected" : b.action === "approve" ? "approved" : "closed";
          if (b.action !== "reject") c.reply_sent = sent;
          await setJSON(`wscase/${ws.id}/${c.id}`, c); await setJSON(`case/${c.token}`, c);
          return json({ ok: true, status: c.status });
        }
      }
    }
    return json({ error: "not found" }, 404);
  } catch (e) {
    console.log(JSON.stringify({ evt: "api_error", msg: String(e.message).slice(0, 200) }));
    return json({ error: e.message?.startsWith("Could not find") || e.message?.startsWith("No transactions") ? e.message : "Something went wrong. Try again." }, e.message?.startsWith("Could not") ? 400 : 500);
  }
}

async function intake(req, ws, via) {
  const b = await req.json();
  let input;
  if (b.kind === "text") { if (typeof b.text !== "string" || !b.text.trim() || b.text.length > 4000) throw new Error("Write your message, up to 4000 characters."); input = { kind: "text", text: b.text.trim() }; }
  else if (b.kind === "voice" || b.kind === "image") {
    const buf = Buffer.from(String(b.base64 ?? ""), "base64");
    if (!buf.length || buf.length > 4_000_000) throw new Error("File missing or over 4 MB.");
    input = { kind: b.kind, buffer: buf, filename: String(b.filename ?? "upload").slice(0, 60), format: (b.format ?? "png").toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 5) || "png", language: b.language ?? "hi" };
  } else throw new Error("kind must be text, voice or image");
  return runForWs(ws, input, via);
}

// Run one customer input against a desk's own statement and save the case. Used by the web link and by Telegram.
export async function runForWs(ws, input, via) {
  const result = await handle(input, { ledger: { ...ws.ledger, today: todayIST() }, policy: (await loadData()).policy });
  const needs = result.approval.required;
  const c = { id: rid(6), token: randomBytes(18).toString("base64url"), ws: ws.id, created: new Date().toISOString(), via, status: needs ? "needs_approval" : "answered", input: { format: result.input.format, language: result.input.language, text: result.input.text }, result, audit: [{ at: new Date().toISOString(), by: "desk", action: "decided " + result.decision.action, note: result.trace.slice(-1)[0] ?? "" }] };
  await setJSON(`wscase/${ws.id}/${c.id}`, c); await setJSON(`case/${c.token}`, c);
  return { case_id: c.id, case_token: c.token, ...publicCase(c) };
}
