# miku Pay Desk

**Workflow:** A customer says a UPI or ATM payment failed and asks where their money is. The desk finds the payment, checks the RBI timeline, decides, replies, and waits for a person before money moves.
**Input:** Text (English, Hindi, Hinglish), a Hindi voice note, a photo of a UPI receipt, and a bank export (CSV). Four formats, three languages.
**Action:** Match the payment in the ledger with a confidence score, apply the refund rules, write a reply in the sender's language, run a guard model on it, and hold any money action for a person to approve.
**Proof:** `out/RESULTS.md` has the real JSON for all five demo cases. The live demo runs the same code: https://miku-pay-desk.netlify.app

Superlinked has permission to republish this project as an example.

Screens and a 30 second walkthrough of the five cases: `docs/demo.mp4`, `docs/screens/`. It is a slideshow of the live UI, not a screen recording with narration.

## What it does with the five demo cases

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
| Match to the ledger | `BAAI/bge-m3` embeddings, `BAAI/bge-reranker-v2-m3` rerank, plus field agreement |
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

**Built:** the five cases above run end to end on real SIE calls; the match, rules, reply, guard and approval gate; a web UI with a trace of every step; a rate limit on the public endpoint.

**Not built:** no real bank or UPI connection, and nothing moves real money, the Approve button is a demo. The ledger and all customer data are [SYNTHETIC]. The voice note was generated with a text to speech tool, not recorded by a person, and the receipt photo is a generated image. Real phone recordings and real receipts are untested. English, Hindi and Hinglish only. Five cases are a demo, not a benchmark. No tests beyond the case runner yet.

## License

Apache 2.0, see LICENSE.
