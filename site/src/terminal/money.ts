/** "5" -> 500, "0.5" -> 50, "5.25" -> 525. Returns null for anything else (0, negatives, 3+ decimals, text). */
export function dollarsToCents(text: string): number | null {
  const m = /^(\d+)(?:\.(\d{1,2}))?$/.exec(text.trim());
  if (!m) return null;
  const cents = Number(m[1]) * 100 + Number((m[2] ?? '').padEnd(2, '0'));
  if (!Number.isSafeInteger(cents) || cents <= 0) return null;
  return cents;
}

export const formatCents = (n: number): string => '$' + (n / 100).toFixed(2);
