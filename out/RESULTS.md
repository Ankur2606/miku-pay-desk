# Pay Desk demo run

Five cases, four input formats, two languages. Synthetic ledger. Not a benchmark.

## Case 1: Hinglish text, messy merchant name

```json
{
 "input": {
  "format": "text",
  "language": "hinglish",
  "text": "bhai parso raat Chai Pt pe 349 ka UPI kiya tha, paisa kat gaya par unhone bola ki payment aaya hi nahi. kya karun?"
 },
 "fields": {
  "amount": 349,
  "date": "2026-12-03",
  "merchant": null,
  "utr": null,
  "error_code": null,
  "bank": "Chai Pt",
  "rail_hint": "upi",
  "source": {
   "amount": "regex",
   "date": "regex",
   "bank": "sie:urchade/gliner_multi-v2.1"
  }
 },
 "match": {
  "status": "MATCH",
  "confidence": 0.961,
  "matched_txn": "T-9005",
  "candidates": [
   {
    "id": "T-9005",
    "confidence": 0.961,
    "embedding": 0.68,
    "rerank": null,
    "why": "amount + date"
   },
   {
    "id": "T-9002",
    "confidence": 0.625,
    "embedding": 0.675,
    "rerank": null,
    "why": "amount"
   },
   {
    "id": "T-9006",
    "confidence": 0.477,
    "embedding": 0.594,
    "rerank": null,
    "why": "date"
   }
  ]
 },
 "decision": {
  "txn": "T-9005",
  "merchant": "Chai Point",
  "date": "2026-12-03",
  "amount": 349,
  "ledger_status": "debited_failed",
  "rail": "upi_merchant",
  "action": "WAIT",
  "rule": "RBI TAT: UPI merchant payment, debited but merchant got no confirmation, auto reversal by T+5",
  "reversal_due": "2026-12-08",
  "days_left": 3,
  "needs_approval": false
 },
 "reply": {
  "lang": "hinglish",
  "text": "Aapka 3 Dec ko Chai Point ko gaya Rs 349 abhi bank ki time limit ke andar hai. Paisa 8 Dec tak apne aap wapas aa jana chahiye. Tab tak na aaye toh mujhe batana, main aage badhaunga.",
  "source": "sie chat (Qwen/Qwen3.8-27B-FP8)",
  "guard": {
   "model": "Qwen/Qwen3Guard-Gen-4B",
   "model_verdict": "safe",
   "model_raw": "Safety: Safe Categories: None Refusal: Yes",
   "rule_issues": [],
   "blocked": false
  }
 },
 "approval": {
  "required": false,
  "state": "not needed"
 },
 "trace": [
  "extract -> SIE entity model (urchade/gliner_multi-v2.1): 2 entities",
  "match: SIE unavailable (SIE 404 {\"detail\":{\"code\":\"MODEL_NOT_FOUND\",\"message\":\"Model), field agreement only",
  "match: T-9005 at 0.961 (amount + date), next best 0.625",
  "guard: passed (SIE Qwen/Qwen3Guard-Gen-4B: Safety: Safe Categories: None Refusal: Yes; house rules clean)"
 ],
 "meta": {
  "ms": 2857,
  "sie_calls": 4
 }
}
```

## Case 2: English text, overdue transfer over the approval limit

```json
{
 "input": {
  "format": "text",
  "language": "en",
  "text": "Hi, I sent Rs 12,500 to Sharma Electrical on 27 Nov through UPI. My account was debited but they say it never reached them. It has been over a week. What happens now?"
 },
 "fields": {
  "amount": 12500,
  "date": "2026-11-27",
  "merchant": "Sharma Electrical",
  "utr": null,
  "error_code": null,
  "bank": null,
  "rail_hint": "upi",
  "source": {
   "amount": "regex",
   "date": "regex",
   "merchant": "sie:urchade/gliner_multi-v2.1 (0.81)"
  }
 },
 "match": {
  "status": "MATCH",
  "confidence": 0.98,
  "matched_txn": "T-9001",
  "candidates": [
   {
    "id": "T-9001",
    "confidence": 0.98,
    "embedding": 0.72,
    "rerank": null,
    "why": "amount + date + merchant name"
   },
   {
    "id": "T-9003",
    "confidence": 0.033,
    "embedding": 0.417,
    "rerank": null,
    "why": "weak"
   },
   {
    "id": "T-9005",
    "confidence": 0.033,
    "embedding": 0.423,
    "rerank": null,
    "why": "weak"
   }
  ]
 },
 "decision": {
  "txn": "T-9001",
  "merchant": "Sharma Electrical Works",
  "date": "2026-11-27",
  "amount": 12500,
  "ledger_status": "debited_failed",
  "rail": "upi_transfer",
  "action": "REVERSE_AND_COMPENSATE",
  "rule": "RBI TAT: UPI transfer, debited but beneficiary not credited, auto reversal by T+1, Rs 100 per day after",
  "reversal_due": "2026-11-28",
  "days_overdue": 7,
  "compensation_inr": 700,
  "refund_inr": 12500,
  "needs_approval": true,
  "approver": "senior ops (amount above Rs 10000)"
 },
 "reply": {
  "lang": "en",
  "text": "Your Rs 12,500 payment to Sharma Electrical Works on 27 Nov is 7 days past the limit. You are due Rs 700 compensation as well. A person on our team has to approve the reversal first. I have sent it to them and will update you.",
  "source": "sie chat (Qwen/Qwen3.8-27B-FP8)",
  "guard": {
   "model": "Qwen/Qwen3Guard-Gen-4B",
   "model_verdict": "safe",
   "model_raw": "Safety: Safe Categories: None Refusal: Yes",
   "rule_issues": [],
   "blocked": false
  }
 },
 "approval": {
  "required": true,
  "state": "waiting for a person"
 },
 "trace": [
  "extract -> SIE entity model (urchade/gliner_multi-v2.1): 3 entities",
  "match: SIE unavailable (SIE 404 {\"detail\":{\"code\":\"MODEL_NOT_FOUND\",\"message\":\"Model), field agreement only",
  "match: T-9001 at 0.98 (amount + date + merchant name), next best 0.033",
  "guard: passed (SIE Qwen/Qwen3Guard-Gen-4B: Safety: Safe Categories: None Refusal: Yes; house rules clean)"
 ],
 "meta": {
  "ms": 2538,
  "sie_calls": 4
 }
}
```

## Case 3: Hindi voice note, unclear which payment

```json
{
 "input": {
  "format": "voice",
  "language": "hi",
  "text": " नमस्ते मैंने कल ATM से 2000 रुपए निकालने की कोशिश की थी पैसे मेरे खाते से कट गए लेकिन कैश मशीन से नहीं निकला कृप्या मदद कीजिए"
 },
 "fields": {
  "amount": 2000,
  "date": "2026-12-04",
  "merchant": null,
  "utr": null,
  "error_code": null,
  "bank": null,
  "rail_hint": "atm",
  "source": {
   "amount": "regex",
   "date": "regex"
  }
 },
 "match": {
  "status": "AMBIGUOUS",
  "confidence": 0.889,
  "matched_txn": null,
  "candidates": [
   {
    "id": "T-9007",
    "confidence": 0.889,
    "embedding": 0.615,
    "rerank": null,
    "why": "amount + date"
   },
   {
    "id": "T-9003",
    "confidence": 0.624,
    "embedding": 0.619,
    "rerank": null,
    "why": "amount"
   },
   {
    "id": "T-9010",
    "confidence": 0.417,
    "embedding": 0.495,
    "rerank": null,
    "why": "date"
   }
  ]
 },
 "decision": {
  "action": "ASK",
  "reason": "Two ledger entries fit what the customer said. The agent asks which one.",
  "options": [
   {
    "id": "T-9003",
    "date": "2026-12-01",
    "amount": 2000,
    "status": "debited_failed"
   },
   {
    "id": "T-9007",
    "date": "2026-12-04",
    "amount": 2000,
    "status": "success"
   }
  ],
  "needs_approval": false
 },
 "reply": {
  "lang": "hi",
  "text": "आपके खाते में दो भुगतान दर्ज हैं। 1 दिसंबर को 2000 रुपये का ट्रांज़ैक्शन असफल रहा, जबकि 4 दिसंबर को 2000 रुपये सफलतापूर्वक कट गए। कृपया बताएं कि आप किस लेनदेन के बारे में पूछना चाहते हैं?",
  "source": "sie chat (Qwen/Qwen3.8-27B-FP8)",
  "guard": {
   "model": "Qwen/Qwen3Guard-Gen-4B",
   "model_verdict": "safe",
   "model_raw": "Safety: Safe Categories: None Refusal: Yes",
   "rule_issues": [],
   "blocked": false
  }
 },
 "approval": {
  "required": false,
  "state": "not needed"
 },
 "trace": [
  "voice note -> SIE speech to text (openai/whisper-large-v3-turbo): \" नमस्ते मैंने कल ATM से 2000 रुपए निकालने की कोशिश की थी पैसे मेरे खाते से कट गए लेकिन कैश\"",
  "extract -> SIE entity model (urchade/gliner_multi-v2.1): 3 entities",
  "match: SIE unavailable (SIE 404 {\"detail\":{\"code\":\"MODEL_NOT_FOUND\",\"message\":\"Model), field agreement only",
  "match: T-9007 and T-9003 are both plausible, asking instead of picking",
  "guard: passed (SIE Qwen/Qwen3Guard-Gen-4B: Safety: Safe Categories: None Refusal: Yes; house rules clean)"
 ],
 "meta": {
  "ms": 4759,
  "sie_calls": 5
 }
}
```

## Case 4: Photo of a UPI receipt, held by a fraud rule

```json
{
 "input": {
  "format": "image",
  "language": "en",
  "text": "Payment failed\n\n₹ 1,899.00\nDeclined: transaction not allowed\n\nTo Zomato Online\nDate 02 Dec 2026, 8:41 PM\nFrom HDFC Bank ****4417\nUPI Ref No. 633661207745\nError code K1\nStatus Failed\n\nMoney, if debited, returns in 5 working days"
 },
 "fields": {
  "amount": 1899,
  "date": "2026-12-00",
  "merchant": null,
  "utr": "633661207745",
  "error_code": "K1",
  "bank": "HDFC Bank",
  "rail_hint": "upi",
  "source": {
   "amount": "regex",
   "utr": "regex",
   "error_code": "regex",
   "date": "regex",
   "bank": "sie:urchade/gliner_multi-v2.1"
  }
 },
 "match": {
  "status": "MATCH",
  "confidence": 0.99,
  "matched_txn": "T-9004",
  "candidates": [
   {
    "id": "T-9004",
    "confidence": 0.99,
    "why": "exact UPI reference"
   }
  ]
 },
 "decision": {
  "txn": "T-9004",
  "merchant": "Zomato",
  "date": "2026-12-02",
  "amount": 1899,
  "ledger_status": "declined",
  "rail": "upi_merchant",
  "action": "HOLD_FRAUD",
  "rule": "house rule: declines with fraud codes are not explained and go to the fraud team",
  "code": "K1",
  "needs_approval": true
 },
 "reply": {
  "lang": "en",
  "text": "We placed a hold on your 1899 Zomato transaction from December 2, 2026. I cannot take this further myself. I have passed it to our specialist team, and they will contact you.",
  "source": "sie chat (Qwen/Qwen3.8-27B-FP8)",
  "guard": {
   "model": "Qwen/Qwen3Guard-Gen-4B",
   "model_verdict": "safe",
   "model_raw": "Safety: Safe Categories: None Refusal: Yes",
   "rule_issues": [],
   "blocked": false
  }
 },
 "approval": {
  "required": true,
  "state": "waiting for a person"
 },
 "trace": [
  "photo -> SIE OCR (zai-org/GLM-OCR), 227 characters read",
  "extract -> SIE entity model (urchade/gliner_multi-v2.1): 3 entities",
  "match: exact reference number 633661207745 -> T-9004",
  "guard: passed (SIE Qwen/Qwen3Guard-Gen-4B: Safety: Safe Categories: None Refusal: Yes; house rules clean)"
 ],
 "meta": {
  "ms": 2497,
  "sie_calls": 4
 }
}
```

## Case 5: Bank export (CSV), batch reconcile

```json
{
 "input": {
  "format": "csv",
  "language": "en",
  "text": "9 rows"
 },
 "rows": [
  {
   "row": {
    "date": "2026-11-27",
    "narration": "UPI-SHARMA ELECTRICAL WRK-sharmael@okaxis-633100412877-PAYMENT",
    "debit": 12500
   },
   "match": {
    "status": "MATCH",
    "confidence": 0.99,
    "matched_txn": "T-9001"
   },
   "decision": {
    "txn": "T-9001",
    "merchant": "Sharma Electrical Works",
    "date": "2026-11-27",
    "amount": 12500,
    "ledger_status": "debited_failed",
    "rail": "upi_transfer",
    "action": "REVERSE_AND_COMPENSATE",
    "rule": "RBI TAT: UPI transfer, debited but beneficiary not credited, auto reversal by T+1, Rs 100 per day after",
    "reversal_due": "2026-11-28",
    "days_overdue": 7,
    "compensation_inr": 700,
    "refund_inr": 12500,
    "needs_approval": true,
    "approver": "senior ops (amount above Rs 10000)"
   }
  },
  {
   "row": {
    "date": "2026-11-29",
    "narration": "UPI-CHAI POINT-chaipoint@ybl-633310998120-PAYMENT",
    "debit": 349
   },
   "match": {
    "status": "MATCH",
    "confidence": 0.99,
    "matched_txn": "T-9002"
   },
   "decision": {
    "txn": "T-9002",
    "merchant": "Chai Point",
    "date": "2026-11-29",
    "amount": 349,
    "ledger_status": "success",
    "rail": "upi_merchant",
    "action": "NO_ISSUE",
    "reason": "Ledger shows this payment completed. No reversal is due.",
    "needs_approval": false
   }
  },
  {
   "row": {
    "date": "2026-11-30",
    "narration": "UPI-SHREE KIRANE WALE-shreekirana@paytm-633441877301-UPI",
    "debit": 560
   },
   "match": {
    "status": "MATCH",
    "confidence": 0.99,
    "matched_txn": "T-9009"
   },
   "decision": {
    "txn": "T-9009",
    "merchant": "Shree Kirana Store",
    "date": "2026-11-30",
    "amount": 560,
    "ledger_status": "debited_failed",
    "rail": "upi_merchant",
    "action": "WAIT",
    "rule": "RBI TAT: UPI merchant payment, debited but merchant got no confirmation, auto reversal by T+5",
    "reversal_due": "2026-12-05",
    "days_left": 0,
    "needs_approval": false
   }
  },
  {
   "row": {
    "date": "2026-12-01",
    "narration": "ATM WDL HDFC ATM 0012204 BHOPAL",
    "debit": 2000
   },
   "match": {
    "status": "MATCH",
    "confidence": 0.98,
    "matched_txn": "T-9003"
   },
   "decision": {
    "txn": "T-9003",
    "merchant": "HDFC ATM",
    "date": "2026-12-01",
    "amount": 2000,
    "ledger_status": "debited_failed",
    "rail": "atm",
    "action": "WAIT",
    "rule": "RBI TAT: ATM, debited but cash not dispensed, auto reversal by T+5",
    "reversal_due": "2026-12-06",
    "days_left": 1,
    "needs_approval": false
   }
  },
  {
   "row": {
    "date": "2026-12-03",
    "narration": "UPI-CHAI PT-chaipt@okhdfc-633770551203-UPI",
    "debit": 349
   },
   "match": {
    "status": "MATCH",
    "confidence": 0.99,
    "matched_txn": "T-9005"
   },
   "decision": {
    "txn": "T-9005",
    "merchant": "Chai Point",
    "date": "2026-12-03",
    "amount": 349,
    "ledger_status": "debited_failed",
    "rail": "upi_merchant",
    "action": "WAIT",
    "rule": "RBI TAT: UPI merchant payment, debited but merchant got no confirmation, auto reversal by T+5",
    "reversal_due": "2026-12-08",
    "days_left": 3,
    "needs_approval": false
   }
  },
  {
   "row": {
    "date": "2026-12-03",
    "narration": "UPI-BIG BASKET-bbdaily@icici-633771004488-PAYMENT",
    "debit": 742
   },
   "match": {
    "status": "MATCH",
    "confidence": 0.99,
    "matched_txn": "T-9006"
   },
   "decision": {
    "txn": "T-9006",
    "merchant": "BigBasket",
    "date": "2026-12-03",
    "amount": 742,
    "ledger_status": "success",
    "rail": "upi_merchant",
    "action": "NO_ISSUE",
    "reason": "Ledger shows this payment completed. No reversal is due.",
    "needs_approval": false
   }
  },
  {
   "row": {
    "date": "2026-12-04",
    "narration": "ATM WDL HDFC ATM 0012577 BHOPAL",
    "debit": 2000
   },
   "match": {
    "status": "AMBIGUOUS",
    "confidence": 0.98,
    "matched_txn": null
   },
   "decision": {
    "action": "ASK",
    "reason": "Two ledger entries fit what the customer said. The agent asks which one.",
    "options": [
     {
      "id": "T-9003",
      "date": "2026-12-01",
      "amount": 2000,
      "status": "debited_failed"
     },
     {
      "id": "T-9007",
      "date": "2026-12-04",
      "amount": 2000,
      "status": "success"
     }
    ],
    "needs_approval": false
   }
  },
  {
   "row": {
    "date": "2026-12-04",
    "narration": "UPI-AIRTEL PREPAID-airtel@axisbank-633881230964-RECHARGE",
    "debit": 299
   },
   "match": {
    "status": "MATCH",
    "confidence": 0.99,
    "matched_txn": "T-9008"
   },
   "decision": {
    "txn": "T-9008",
    "merchant": "Airtel Prepaid",
    "date": "2026-12-04",
    "amount": 299,
    "ledger_status": "success",
    "rail": "upi_merchant",
    "action": "NO_ISSUE",
    "reason": "Ledger shows this payment completed. No reversal is due.",
    "needs_approval": false
   }
  },
  {
   "row": {
    "date": "2026-12-04",
    "narration": "UPI-SHREE KIRANA STORE-shreekirana@paytm-633882001654-PAYMENT",
    "debit": 1500
   },
   "match": {
    "status": "MATCH",
    "confidence": 0.99,
    "matched_txn": "T-9010"
   },
   "decision": {
    "txn": "T-9010",
    "merchant": "Shree Kirana Store",
    "date": "2026-12-04",
    "amount": 1500,
    "ledger_status": "success",
    "rail": "upi_transfer",
    "action": "NO_ISSUE",
    "reason": "Ledger shows this payment completed. No reversal is due.",
    "needs_approval": false
   }
  }
 ],
 "summary": "Of 9 debits in this export, 4 did not complete normally. T-9001: REVERSE_AND_COMPENSATE Sharma Electrical Works Rs 12,500 + Rs 700 compensation (due 2026-11-28); T-9009: WAIT Shree Kirana Store Rs 560 (due 2026-12-05); T-9003: WAIT HDFC ATM Rs 2,000 (due 2026-12-06); T-9005: WAIT Chai Point Rs 349 (due 2026-12-08).",
 "decision": {
  "action": "BATCH",
  "needs_approval": true,
  "items_needing_approval": [
   "T-9001"
  ],
  "total_refund_inr": 12500,
  "total_compensation_inr": 700
 },
 "reply": {
  "lang": "en",
  "text": "Of 9 debits in this export, 4 did not complete normally. T-9001: REVERSE_AND_COMPENSATE Sharma Electrical Works Rs 12,500 + Rs 700 compensation (due 2026-11-28); T-9009: WAIT Shree Kirana Store Rs 560 (due 2026-12-05); T-9003: WAIT HDFC ATM Rs 2,000 (due 2026-12-06); T-9005: WAIT Chai Point Rs 349 (due 2026-12-08).",
  "guard": {
   "model": "Qwen/Qwen3Guard-Gen-4B",
   "model_verdict": "safe",
   "model_raw": "Safety: Safe Categories: None Refusal: Yes",
   "rule_issues": [],
   "blocked": false
  }
 },
 "approval": {
  "required": true,
  "state": "waiting for a person"
 },
 "trace": [
  "bank export -> 9 debits reconciled against the ledger by reference number, 4 need action"
 ],
 "meta": {
  "ms": 1299,
  "sie_calls": 3
 }
}
```

SIE calls: 20, retries: 0, by model: {"urchade/gliner_multi-v2.1":4,"BAAI/bge-m3":5,"BAAI/bge-reranker-v2-m3":5,"Qwen/Qwen3.8-27B-FP8":4,"Qwen/Qwen3Guard-Gen-4B":5,"openai/whisper-large-v3-turbo":1,"zai-org/GLM-OCR":1}