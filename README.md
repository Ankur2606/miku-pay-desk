# miku Pay Desk

**Workflow:** A customer says a UPI or ATM payment failed and asks where their money is. The desk finds the payment in the merchant's bank statement, checks the RBI timeline, decides, replies in the customer's language, and waits for a person before any money decision.
**Input:** Text (English, Hindi, Hinglish), a Hindi voice note, a photo of a UPI receipt, and a bank statement CSV. Four formats, three languages.
**Action:** Match the payment with a confidence score, apply the RBI refund rules, write a reply in the sender's language, run a guard model on it, and queue money cases for a person to approve with a ready complaint letter to the bank.
**Current walkthrough video (6 minutes 39 seconds):** [docs/miku-pay-desk-demo-7min.mp4](docs/miku-pay-desk-demo-7min.mp4). Recorded from the live build on 13 Dec 2026. It shows desk creation, customer intake, inbox delivery, and all five sample cases with the Superlinked trace. On 12 Dec, new desks were changed to open with the sample statement and intake flow ready, reversal matching was corrected to pair credits by amount and date, and desk deletion was added.
**Original submission walkthrough (4 minutes 56 seconds):** https://github.com/Ankur2606/miku-pay-desk/blob/main/docs/miku-pay-desk-walkthrough.mp4. This earlier recording covers the need, live site, Telegram bot on a real phone, and backend. It predates the 12 Dec fixes and is kept for reference, not as the current walkthrough. Older short clip: docs/miku-pay-desk-demo.mp4.
**Pitch deck:** docs/miku-pay-desk-deck.pdf (editable: docs/miku-pay-desk-deck.pptx). Every number in it has its source in the slide footer. This deck predates the 12 Dec onboarding and reversal-matching changes.
**Telegram bot on a real phone:** https://github.com/Ankur2606/miku-pay-desk/blob/main/docs/miku-pay-desk-telegram.mp4 (screen recording of @MikuDesk_bot: text, receipt photo, a spoken Hindi voice note and the bot reply)
**Proof:** `out/RESULTS.md` has real JSON for five cases, `npm test` runs 8 rule and parser tests, and the live product runs the same code: https://miku-pay-desk.netlify.app
**Known limits:** the ledger, merchant names and amounts are a synthetic sample ledger, and approvals do not move real money. Reading, matching and replies run for real on Superlinked SIE models. The demo page is at /try and has a Record button that records from the microphone. The Telegram bot (@MikuDesk_bot) runs the same pipeline. It was tested on a real phone on Dec 7 2026 for text, a receipt photo and a spoken Hindi voice note, and the recording is in docs/miku-pay-desk-telegram.mp4. It has not been used by any real merchant.

**Test data:** synthetic or redacted statements only, in every test, demo and recording. Loading a statement sends one line per debit to Superlinked SIE, and those model calls cannot be recalled afterwards. See [docs/TESTING-DATA.md](docs/TESTING-DATA.md).

Superlinked has permission to republish this project as an example.

## Use it

1. Open https://miku-pay-desk.netlify.app, press "Create my desk". No signup, no card. The desk opens with the sample statement already loaded and says so at the top, so you can send a message and see a verdict within seconds.
2. Load your own statement whenever you like, from the setup card or from Desk settings: a CSV with Date, Narration, Withdrawal and Deposit columns, any bank, or an ICICI style XLS. That replaces the sample.
3. Share the customer link (`/c/<desk id>`). Customers type, record or upload a voice note, or send a receipt photo.
4. Cases land in your inbox. Non money cases (wait, ask, no match, already reversed) are answered at once. Money cases (refund due, fraud hold) wait for you. You see the evidence, the RBI maths, the match confidence, edit the reply (the guard checks your edit too), then approve or reject. Every step is in a log.
5. The customer's case page shows the reply and updates when you decide.

A bank statement does not say whether a payment "failed". The desk reads it as debits and credits. A credit that matches a debit on amount and date, within ten days and on or after it, counts as the reversal even when the bank writes it as a plain credit with no reversal word; a shared UTR or a reversal word makes the pair stronger, and one credit can only reverse one debit. A debit with no such credit, that the customer says failed, is checked against the RBI turnaround time, and the case says the basis is the customer's claim. That is a real limit, written into every such case.

## What it does with the five demo cases (the original sample set)

| # | Input | What the desk does |
|---|-------|--------------------|
| 1 | Hinglish text, merchant spelled "Chai Pt" | Messy match to Chai Point, 96% confidence. Still inside the RBI window, so **WAIT**, due 8 Dec. Replies in Hinglish. |
| 2 | English text, Rs 12,500 to Sharma Electrical | 7 days overdue. **REVERSE_AND_COMPENSATE**, Rs 700. Over the Rs 10,000 house limit, so it waits for a person. |
| 3 | Hindi voice note, "ATM cut Rs 2000, no cash" | Two Rs 2,000 debits fit. Match is ambiguous, so it **ASKS** which one instead of guessing. Replies in Hindi. |
| 4 | Photo of a UPI receipt with error code K1 | OCR reads the receipt. K1 is a fraud code, so **HOLD_FRAUD** and a person takes over. |
| 5 | Bank export, 9 debits | Finds the 4 stuck debits and gives one decision each. |

A payment that is not in the ledger returns `NO_MATCH` and the desk asks for the UPI reference, date and amount. Checked by hand with a made up cafe payment, not part of the five saved cases.

## How it uses SIE (Superlinked Inference Engine)

Every model call goes through one SIE client, `src/sie.mjs`, with one API key kept server side.

| Step | SIE model |
|------|-----------|
| Voice note to text | `openai/whisper-large-v3-turbo` |
| Receipt photo to text | `zai-org/GLM-OCR` |
| Pull out amount, merchant, date, UTR | `urchade/gliner_multi-v2.1` |
| Match to the ledger | `BAAI/bge-m3` embeddings, `Qwen/Qwen3-Reranker-0.6B` rerank, plus field agreement |
| Reply in the sender's language | `Qwen/Qwen3.8-27B-FP8` |
| Guard on every outgoing message | `Qwen/Qwen3Guard-Gen-4B`, plus house rules |

The decision itself is plain rules in `src/agent.mjs` over `data/policy.json`, not a model. A model never decides whether money moves.

## Rules the desk follows

- RBI turnaround times and Rs 100 a day compensation: [REAL] RBI/2019-20/67 (https://www.rbi.org.in/commonman/Upload/English/Notification/PDFs/CIRCULAR677EC931A7A65E4D99AA957D8E85BC0A2A.PDF).
- UPI response codes: [REAL] copied from HDFC SmartGateway docs, see `data/upi-response-codes-hdfc-smartgateway.md`.
- Anything over Rs 10,000, and every fraud code, needs a person. That limit is a [SYNTHETIC] house rule for the demo.
- If the match is unsure, it asks. It never guesses.
- Every reply passes the guard before it is shown. If blocked, a safe fixed text goes out instead.

## Closest existing product

The closest thing is the payment dispute and "my payment failed" flow inside UPI apps and bank apps, and the AI agents in help desk tools like Freshdesk or Zendesk. Those usually take one text channel and hand off to a ticket. This project differs in taking voice, photos and bank exports too, showing the match confidence, answering in the sender's language, and keeping the money step with a person. I did not test those products, so this is a description from public knowledge, not a comparison.

## Run it

```
export SIE_API_KEY=...        # your own SIE key
npm run cases                 # runs the five cases, writes out/
netlify dev                   # local UI at /
```

The key is read only from the environment, on the server (`netlify/functions/desk.mjs`). It is never sent to the browser.

## Built and Next

**Built:** desks with private keys, statement import for common bank CSV layouts, customer intake page, staff inbox with approve, edit, reject and an audit log, customer case page, complaint letter template, deleting a desk and everything on it, persistence in Netlify Blobs, rate limits, and the five sample cases on real SIE calls. The staff UI and customer page work on phone and desktop.

**Not built:** no live bank, Razorpay or UPI connection (statements are uploaded by hand), no WhatsApp or email channel yet (customers use the web link or the Telegram bot), no multi user accounts or roles (one private key per desk), no sending of the complaint letter (you copy it). Nothing moves real money: Approve records your decision and releases the reply. All UPI payments are treated as merchant payments (T+5); person to person UPI (T+1) is not told apart yet. The sample statement and sample cases are [SYNTHETIC]. No real customer has used it yet. In the five sample cases the voice note was generated with a text to speech tool and the receipt photo is a generated image. On Dec 7 the Telegram bot was tried on a real phone with a real voice note and a receipt photo, but real bank receipts at volume are untested. English, Hindi and Hinglish only. Five cases are a demo, not a benchmark. Eight unit tests cover the parser, rules, guard and language check; the web UI has no automated tests.

## License

Apache 2.0, see LICENSE.
