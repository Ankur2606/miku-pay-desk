# Test data rule

Any test, demo, screenshot, recording or one off check uses synthetic data, or a statement that has been redacted first. A real merchant or customer statement never goes into a build, a local run, the live site or a scratch check.

## Why the rule is absolute

Loading a statement is not a private act inside the app. When a message is matched, the desk sends one line per debit to Superlinked SIE, built by `docOf` in `src/agent.mjs`:

```
2026-11-19 Rs 18127.4 Eq Trade 19NOV (eq trade 19nov) imps ref
```

That is the date, the amount, the merchant label the parser made from the narration, any UPI handle found in it, the rail and the reference number. The same lines go to the embeddings model and to the reranker. The customer message goes to the entity model, the reply model receives the merchant, amount and date as facts, and the guard model reads the reply.

Our own copy can be deleted: a desk can be deleted from Desk settings, which removes the statement, every message and every case link, and `DELETE /api/ws/:id` does the same from a script. What we cannot delete is what the inference API received. There is no deletion endpoint in the SIE API the app uses, and their retention is their policy, not ours. So treat every model call as permanent and outside our control.

## What to use instead

- `public/sample-statement.csv` for anything public: demos, videos, screenshots, judging.
- A redacted export for anything that has to look like a real statement: keep the Date, Narration, Withdrawal and Deposit columns, replace the account holder name, phone number and UPI handles, drop the account number and every balance column, and keep only the rows the case needs.
- Never point a test at a real bank export, even briefly, even on a laptop, even to check one bug.

## Where this was learned

On 7 December 2026 and again on 12 December 2026, real statement rows were loaded into test desks during a real data check. The desks and their cases were deleted on 12 December. The model calls those runs made cannot be recalled, and that is the reason for this rule.
