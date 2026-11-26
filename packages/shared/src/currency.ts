export const CURRENCY_CONFIG = {
  code: 'INR',
  symbol: '₹',
  locale: 'en-IN',
  minimumFractionDigits: 2,
  maximumFractionDigits: 2
} as const;

export function formatCurrency(amount: number): string {
  return formatMoney(CURRENCY_CONFIG.code, amount);
}

const LEGACY_ORGANIZATION_CURRENCY = 'AED';

export function formatMoney(currency: string | null | undefined, value: string | number | null | undefined): string {
  const amount = Number(value ?? 0);
  if (!Number.isFinite(amount)) return '—';
  const supplied = currency && /^[A-Z]{3}$/.test(currency) ? currency : CURRENCY_CONFIG.code;
  const code = supplied === LEGACY_ORGANIZATION_CURRENCY ? CURRENCY_CONFIG.code : supplied;
  if (code === CURRENCY_CONFIG.code) {
    return new Intl.NumberFormat(CURRENCY_CONFIG.locale, {
      style: 'currency',
      currency: CURRENCY_CONFIG.code,
      minimumFractionDigits: CURRENCY_CONFIG.minimumFractionDigits,
      maximumFractionDigits: CURRENCY_CONFIG.maximumFractionDigits
    }).format(amount);
  }
  try {
    return new Intl.NumberFormat(undefined, {
      style: 'currency',
      currency: code,
      minimumFractionDigits: 2,
      maximumFractionDigits: 2
    }).format(amount);
  } catch {
    return `${code} ${amount.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  }
}
