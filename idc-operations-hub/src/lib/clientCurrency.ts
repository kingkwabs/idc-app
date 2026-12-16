// The USD editor leaves the quote currency unset. A non-USD quote cannot establish the PO currency.
export function clientCurrencies(value?: string | null) {
  const code = value ? value.trim().toUpperCase() : "USD";
  return {
    quote: /^[A-Z]{3}$/.test(code) ? code : null,
    po: code === "USD" ? code : null,
  };
}

export function formatAmountWithCurrency(value: number, currency: string | null) {
  const amount = value.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  if (!currency) return `${amount} (currency unconfirmed)`;
  return `${currency} ${amount}`;
}
