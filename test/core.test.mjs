import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { statementToLedger, parseDate } from "../src/statement.mjs";
import { decide, ruleGuard, detectLang } from "../src/agent.mjs";

const policy = JSON.parse(await readFile(new URL("../data/policy.json", import.meta.url), "utf8"));
const csv = await readFile(new URL("../public/sample-statement.csv", import.meta.url), "utf8");

test("parses dates in common bank formats", () => {
  assert.equal(parseDate("27/11/26"), "2026-11-27");
  assert.equal(parseDate("2026-12-03"), "2026-12-03");
  assert.equal(parseDate("05 Dec 2026"), "2026-12-05");
});
test("statement: finds columns, handles quoted amounts, spots a reversal", () => {
  const l = statementToLedger(csv, { today: "2026-12-05" });
  assert.equal(l.stats.debits, 7);
  assert.equal(l.stats.reversed, 1);
  assert.equal(l.transactions.find((t) => t.utr === "633661207745").status, "reversed");
  assert.equal(l.transactions[0].amount, 12500);
});
test("statement: a plain same day credit reverses a debit with no reversal word", () => {
  const csv = ["Date,Narration,Withdrawal,Deposit",
    "19/11/26,EBA/EQ Trade 19NOV/20261119171443,18127.40,0.00",
    "19/11/26,EBA/EQ Margin 19NOV/20261119183704,0.00,18127.40"].join("\n");
  const l = statementToLedger(csv, { today: "2026-12-12" });
  assert.equal(l.stats.reversed, 1);
  assert.equal(l.transactions[0].status, "reversed");
  assert.equal(l.transactions[0].reversed_on, "2026-11-19");
});
test("statement: one credit reverses one debit, not two", () => {
  const csv = ["Date,Narration,Withdrawal,Deposit",
    "05/11/26,ATM WDL HDFC 0011,500.00,0.00",
    "05/11/26,ATM WDL HDFC 0012,500.00,0.00",
    "05/11/26,ATM CR ADJ,0.00,500.00"].join("\n");
  const l = statementToLedger(csv, { today: "2026-12-12" });
  assert.equal(l.stats.debits, 2);
  assert.equal(l.stats.reversed, 1);
});
test("statement: refuses a file with no recognisable columns", () => {
  assert.throws(() => statementToLedger("a,b\n1,2"), /Could not find/);
});
test("rules: a UPI debit 3 days past T+5 earns Rs 300 and needs a person above Rs 10,000", () => {
  const l = statementToLedger(csv, { today: "2026-12-05" });
  const t = l.transactions[0];
  const d = decide({ status: "MATCH", confidence: 0.9, txn: t }, policy, l);
  assert.equal(d.action, "REVERSE_AND_COMPENSATE");
  assert.equal(d.days_overdue, 3);
  assert.equal(d.compensation_inr, 300);
  assert.equal(d.needs_approval, true);
});
test("rules: inside the window the desk waits and needs no approval", () => {
  const l = statementToLedger(csv, { today: "2026-12-05" });
  const t = l.transactions.find((x) => x.date === "2026-12-03" && x.amount === 349);
  const d = decide({ status: "MATCH", confidence: 0.9, txn: t }, policy, l);
  assert.equal(d.action, "WAIT");
  assert.equal(d.needs_approval, false);
});
test("rules: ambiguous or no match asks instead of guessing", () => {
  const l = statementToLedger(csv, { today: "2026-12-05" });
  assert.equal(decide({ status: "NO_MATCH", confidence: 0.2 }, policy, l).action, "ASK");
});
test("guard: a reply may not claim a refund is done while a person has not approved", () => {
  assert.ok(ruleGuard("Your refund has been processed.", { action: "REVERSE_AND_COMPENSATE", needs_approval: true }).length > 0);
  assert.equal(ruleGuard("A person will confirm this.", { action: "REVERSE_AND_COMPENSATE", needs_approval: true }).length, 0);
});
test("language detection", () => {
  assert.equal(detectLang("bhai kal mera paisa kat gaya"), "hinglish");
  assert.equal(detectLang("मेरा पैसा कट गया"), "hi");
  assert.equal(detectLang("my payment failed yesterday"), "en");
});
