// Held out set for reversal pairing. Synthetic statements, written after the fix,
// so this is not the data the rule was tuned on. Run: node scripts/eval-reversals.mjs
import { statementToLedger } from "../src/statement.mjs";

const H = "Date,Narration,Withdrawal,Deposit";
const cases = [
  { id: "H1 same day plain credit, no reversal word", csv: [H,
      "12/11/26,EBA/EQ Trade 12NOV/20261112171443,4200.00,0.00",
      "12/11/26,EBA/EQ Margin 12NOV/20261112183704,0.00,4200.00"], reversed: 1 },
  { id: "H2 credit three days later, plain narration", csv: [H,
      "10/11/26,IMPS/ABC LTD/901234,1500.00,0.00",
      "13/11/26,BY TRANSFER CR,0.00,1500.00"], reversed: 1 },
  { id: "H3 same amount forty days later", csv: [H,
      "01/10/26,UPI/SOMEONE/111,900.00,0.00",
      "10/11/26,MISC CREDIT,0.00,900.00"], reversed: 0 },
  { id: "H4 two identical debits, one credit", csv: [H,
      "05/11/26,ATM WDL HDFC 0011,500.00,0.00",
      "05/11/26,ATM WDL HDFC 0012,500.00,0.00",
      "05/11/26,ATM CR ADJ,0.00,500.00"], reversed: 1 },
  { id: "H5 reversal word but amount differs", csv: [H,
      "20/11/26,UPI-Y-2211-PAYMENT,2000.00,0.00",
      "20/11/26,UPI-REV-Y-2211-REVERSAL,0.00,1999.00"], reversed: 0 },
  { id: "H6 shared UTR two days later", csv: [H,
      "02/12/26,UPI-MERCHANT/633661207745/PAYMENT,3400.00,0.00",
      "04/12/26,UPI-MERCHANT/633661207745/CR,0.00,3400.00"], reversed: 1 },
  { id: "H7 credit dated before the debit", csv: [H,
      "01/11/26,SALARY ADVANCE,0.00,750.00",
      "05/11/26,UPI-Z-4411-PAYMENT,750.00,0.00"], reversed: 0 },
  { id: "H8 amount match twelve days out", csv: [H,
      "01/11/26,UPI-W-7788-PAYMENT,800.00,0.00",
      "13/11/26,CREDIT,0.00,800.00"], reversed: 0 },
  { id: "H9 broker debit returned same day, real narration shape", csv: [H,
      "19/11/26,EBA/EQ Trade 19NOV/20261119171443,18127.40,0.00",
      "19/11/26,EBA/EQ Margin 19NOV/20261119183704,0.00,18127.40"], reversed: 1 },
];

let pass = 0, fail = 0;
for (const c of cases) {
  const l = statementToLedger(c.csv.join("\n"), { today: "2026-12-12" });
  const got = l.stats.reversed;
  const ok = got === c.reversed;
  ok ? pass++ : fail++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${c.id}  expected ${c.reversed} reversed, got ${got} of ${l.stats.debits} debits`);
}
console.log(`\n${pass} pass, ${fail} fail, ${cases.length} cases`);
process.exit(fail ? 1 : 0);
