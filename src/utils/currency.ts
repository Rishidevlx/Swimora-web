/**
 * INR currency formatting utilities.
 * Always formats using Indian numbering grouping (en-IN) and preserves paise when present.
 */

const INR_FORMATTER = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  minimumFractionDigits: 0,
  maximumFractionDigits: 2,
});

/**
 * Formats a verified INR amount with optional billing unit (e.g. "per month", "per session").
 * Returns `null` when the amount is unknown (`null` / `undefined` / non-finite) so callers
 * never invent a ₹0 default.
 */
export function formatInrCurrency(
  amountInr: number | null | undefined,
  unit?: string | null
): string | null {
  if (amountInr === null || amountInr === undefined || !Number.isFinite(amountInr)) {
    return null;
  }
  const formatted = INR_FORMATTER.format(amountInr);
  const trimmedUnit = unit?.trim();
  return trimmedUnit ? `${formatted} ${trimmedUnit}` : formatted;
}
