function digits(amount: number) {
  return Math.abs(amount - Math.round(amount)) < 0.001 ? 0 : 2;
}

export function formatMoney(currency: string | null | undefined, value: string | number | null | undefined): string {
  const amount = Number(value ?? 0);
  if (!Number.isFinite(amount)) return '—';
  const code = currency && /^[A-Z]{3}$/.test(currency) ? currency : null;
  const fraction = digits(amount);
  if (code === 'INR') {
    return new Intl.NumberFormat('en-IN', {
      style: 'currency',
      currency: 'INR',
      minimumFractionDigits: fraction,
      maximumFractionDigits: fraction
    }).format(amount);
  }
  if (code) {
    try {
      return new Intl.NumberFormat(undefined, {
        style: 'currency',
        currency: code,
        minimumFractionDigits: fraction,
        maximumFractionDigits: fraction
      }).format(amount);
    } catch {
      return `${code} ${amount.toLocaleString(undefined, { minimumFractionDigits: fraction, maximumFractionDigits: fraction })}`;
    }
  }
  return amount.toLocaleString('en-IN', { minimumFractionDigits: fraction, maximumFractionDigits: fraction });
}
