// Runs the five demo cases through the agent and writes out/*.json plus out/RESULTS.md.
// Needs SIE_API_KEY in the environment. Not a benchmark: five hand written cases against a synthetic ledger.
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { loadData, handle } from "../src/agent.mjs";
import { usage } from "../src/sie.mjs";

const ctx = await loadData();
const c = (f) => new URL("../cases/" + f, import.meta.url);
const cases = [
  { id: 1, title: "Hinglish text, messy merchant name", input: async () => ({ kind: "text", text: (await readFile(c("case1_text_hinglish.txt"), "utf8")).trim() }) },
  { id: 2, title: "English text, overdue transfer over the approval limit", input: async () => ({ kind: "text", text: (await readFile(c("case2_text_english.txt"), "utf8")).trim() }) },
  { id: 3, title: "Hindi voice note, unclear which payment", input: async () => ({ kind: "voice", buffer: await readFile(c("case3_voice_hi.mp3")), filename: "case3_voice_hi.mp3", language: "hi" }) },
  { id: 4, title: "Photo of a UPI receipt, held by a fraud rule", input: async () => ({ kind: "image", buffer: await readFile(c("case4_upi_receipt.png")), format: "png" }) },
  { id: 5, title: "Bank export (CSV), batch reconcile", input: async () => ({ kind: "csv", text: await readFile(c("case5_bank_export.csv"), "utf8") }) },
];
const only = process.argv[2] ? Number(process.argv[2]) : null;
await mkdir(new URL("../out/", import.meta.url), { recursive: true });
const md = ["# Pay Desk demo run", "", "Five cases, four input formats, two languages. Synthetic ledger. Not a benchmark.", ""];
for (const k of cases) {
  if (only && k.id !== only) continue;
  let res;
  try { res = await handle(await k.input(), ctx); } catch (e) { res = { error: String(e.message) }; }
  await writeFile(new URL(`../out/case${k.id}.json`, import.meta.url), JSON.stringify(res, null, 1));
  console.log(`\n=== case ${k.id}: ${k.title}`);
  console.log(res.error ? "ERROR " + res.error : `${res.input.format}/${res.input.language} -> ${res.decision.action}${res.match ? " (" + res.match.status + " " + res.match.confidence + ")" : ""}\nreply: ${res.reply.text}\nguard: ${res.reply.guard.model_verdict} blocked=${res.reply.guard.blocked}\napproval: ${res.approval.state}`);
  md.push(`## Case ${k.id}: ${k.title}`, "", "```json", JSON.stringify(res, null, 1), "```", "");
}
md.push(`SIE calls: ${usage.calls}, retries: ${usage.retries}, by model: ${JSON.stringify(usage.byModel)}`);
if (!only) await writeFile(new URL("../out/RESULTS.md", import.meta.url), md.join("\n"));
console.log("\nSIE usage", JSON.stringify(usage));
