// Splits one verified payment across several fee invoices. Pure function so it can be unit tested.
export interface AllocationFee {
  id: string;
  balance: number; // amount still owed on the invoice
}

const round2 = (n: number) => Math.round(n * 100) / 100;

/**
 * @param fees             invoices to pay, in the order money should be applied
 * @param verifiedAmount   amount Flutterwave confirmed for the whole transaction
 * @param alreadyApplied   amount from this same transaction already recorded (retries)
 * Any money left after every balance is covered goes on the last invoice as an overpayment,
 * which the database records with a "refund or credit required" note. Nothing is ever lost or double-counted.
 */
export function allocatePayment(
  fees: AllocationFee[],
  verifiedAmount: number,
  alreadyApplied = 0
): Array<{ feeId: string; amount: number }> {
  let remaining = round2(verifiedAmount - alreadyApplied);
  if (fees.length === 0 || remaining <= 0) return [];

  const result: Array<{ feeId: string; amount: number }> = [];
  for (const fee of fees) {
    if (remaining <= 0) break;
    const amount = round2(Math.min(Math.max(0, fee.balance), remaining));
    if (amount > 0) {
      result.push({ feeId: fee.id, amount });
      remaining = round2(remaining - amount);
    }
  }

  if (remaining > 0) {
    if (result.length > 0) result[result.length - 1].amount = round2(result[result.length - 1].amount + remaining);
    else result.push({ feeId: fees[fees.length - 1].id, amount: remaining });
  }
  return result;
}
