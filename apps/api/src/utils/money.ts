export type LineMoney = {
  subtotalCents: bigint;
  discountCents: bigint;
  taxCents: bigint;
  totalCents: bigint;
  subtotal: string;
  discount: string;
  tax: string;
  total: string;
};

function scaled(value: string, scale: number): bigint {
  const match = /^(\d+)(?:\.(\d+))?$/.exec(String(value).trim());
  if (!match) {
    throw new Error('Amount is not a decimal number');
  }
  const fraction = match[2] ?? '';
  let amount = BigInt(match[1] + fraction.slice(0, scale).padEnd(scale, '0'));
  if (fraction.length > scale && fraction[scale] >= '5') amount += 1n;
  return amount;
}

function roundDiv(numerator: bigint, denominator: bigint): bigint {
  return (numerator + denominator / 2n) / denominator;
}

export function formatCents(cents: bigint): string {
  const negative = cents < 0n;
  const absolute = negative ? -cents : cents;
  const whole = absolute / 100n;
  const fraction = (absolute % 100n).toString().padStart(2, '0');
  return `${negative ? '-' : ''}${whole.toString()}.${fraction}`;
}

export function quoteLineAmounts(quantity: string, rate: string, discountPct: string, taxRate: string): LineMoney {
  const subtotalCents = roundDiv(scaled(quantity, 3) * scaled(rate, 2), 1000n);
  let discountCents = roundDiv(subtotalCents * scaled(discountPct, 2), 10000n);
  if (discountCents > subtotalCents) discountCents = subtotalCents;
  const taxableCents = subtotalCents - discountCents;
  const taxCents = roundDiv(taxableCents * scaled(taxRate, 3), 100000n);
  const totalCents = taxableCents + taxCents;
  return {
    subtotalCents,
    discountCents,
    taxCents,
    totalCents,
    subtotal: formatCents(subtotalCents),
    discount: formatCents(discountCents),
    tax: formatCents(taxCents),
    total: formatCents(totalCents)
  };
}

export function sumQuoteLines(lines: Array<Pick<LineMoney, 'subtotalCents' | 'discountCents' | 'taxCents' | 'totalCents'>>) {
  const subtotalCents = lines.reduce((sum, line) => sum + line.subtotalCents, 0n);
  const discountCents = lines.reduce((sum, line) => sum + line.discountCents, 0n);
  const taxCents = lines.reduce((sum, line) => sum + line.taxCents, 0n);
  const totalCents = lines.reduce((sum, line) => sum + line.totalCents, 0n);
  return {
    subtotal: formatCents(subtotalCents),
    discount: formatCents(discountCents),
    tax: formatCents(taxCents),
    total: formatCents(totalCents)
  };
}
