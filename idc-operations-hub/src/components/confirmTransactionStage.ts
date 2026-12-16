// Keep financial confirmations consistent between the tracker and manual overrides.
export function confirmTransactionStage(status: string): boolean {
  if (status === "payment-received") {
    return window.confirm(
      "Confirm that the client payment has actually reached the expected account. Creating a QuickBooks invoice is not payment confirmation.",
    );
  }
  if (status === "loans-cleared") {
    return window.confirm(
      "Confirm that all bank loans tied to this transaction have been cleared.",
    );
  }
  return true;
}
