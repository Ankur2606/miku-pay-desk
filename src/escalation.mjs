// A ready to send complaint to the bank, built from the case facts and the RBI timeline. No model writes this: it is a template with the numbers filled in.
const fmt = (n) => "Rs " + Number(n).toLocaleString("en-IN");
export function escalationLetter(c, ws) {
  const d = c.decision;
  if (d.action !== "REVERSE_AND_COMPENSATE") return null;
  const rail = d.rail === "atm" ? "ATM cash withdrawal" : d.rail === "imps" ? "IMPS transfer" : "UPI payment";
  return {
    subject: `Failed ${rail} of ${fmt(d.amount)} on ${d.date}: reversal and compensation under RBI TAT rules`,
    body: [
      "To the Nodal Officer / Grievance Redressal Officer,",
      "",
      `On ${d.date}, ${fmt(d.amount)} was debited from my account for a ${rail} to ${d.merchant}${c.fields?.utr ? ` (reference ${c.fields.utr})` : ""}. The transaction did not complete and the amount has not been returned.`,
      "",
      `Under RBI circular RBI/2019-20/67 (20 Sep 2019) on harmonisation of turnaround time for failed transactions, the amount was due back by ${d.reversal_due}. It is now ${d.days_overdue} day(s) late. The circular provides Rs 100 per day of delay as compensation, which comes to ${fmt(d.compensation_inr)}.`,
      "",
      `Please reverse ${fmt(d.refund_inr)} and credit ${fmt(d.compensation_inr)} compensation, and confirm in writing. If this is not resolved within 30 days I will take it to the RBI Ombudsman.`,
      "",
      `Regards,`,
      `${ws?.name ?? "Account holder"}`,
    ].join("\n"),
    note: "Check the details and send from your own email. RBI rules apply to banks and system participants; merchants are not bound by them.",
  };
}
