// The ECB's daily euro reference rates
// (https://www.ecb.europa.eu/stats/eurofxref/eurofxref-daily.xml): free,
// no key, about 30 currencies, published around 16:00 CET on working days.

export type Rates = {
  // The day they are for
  date: string;
  // Units of each currency one euro buys; EUR is 1
  perEur: Record<string, number>;
};

// The XML is one flat list of <Cube currency='USD' rate='1.0957'/> under
// <Cube time='2026-11-27'>: read with two patterns rather than an XML
// library. Anything else (an error page, a changed format) is null.
export function parseEcb(xml: string): Rates | null {
  const date = /<Cube\s+time=['"](\d{4}-\d{2}-\d{2})['"]/.exec(xml)?.[1];
  if (!date) return null;
  const perEur: Record<string, number> = { EUR: 1 };
  for (const m of xml.matchAll(
    /<Cube\s+currency=['"]([A-Z]{3})['"]\s+rate=['"]([0-9.]+)['"]/g,
  )) {
    const rate = Number(m[2]);
    if (Number.isFinite(rate) && rate > 0) perEur[m[1]] = rate;
  }
  // A list without the main currencies is not the one we expect
  if (!perEur.USD || !perEur.GBP) return null;
  return { date, perEur };
}
