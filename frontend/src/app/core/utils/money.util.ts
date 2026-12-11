import type { TaxRate } from '../models';

const EURO_FORMATTER = new Intl.NumberFormat('es-ES', {
  style: 'currency',
  currency: 'EUR',
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

export interface LineAmounts {
  base_cents: number;
  tax_cents: number;
}

export interface DocumentTotals {
  subtotal_cents: number;
  tax_cents: number;
  irpf_cents: number;
  total_cents: number;
  tax_by_rate: Record<number, number>;
}

/**
 * Convierte euros en céntimos. En texto, los grupos de miles con punto siguen el formato español.
 * Devuelve `null` si la entrada está vacía o no representa un importe válido.
 */
export function parseEurosToCents(value: number | string | null | undefined): number | null {
  return parseAmountToHundredths(value, true);
}

function parseAmountToHundredths(
  value: number | string | null | undefined,
  allowWholeThousands: boolean,
): number | null {
  if (value === null || value === undefined) {
    return null;
  }

  if (typeof value === 'number') {
    if (!Number.isFinite(value)) {
      return null;
    }
    return parseNormalizedStringToCents(String(value));
  }

  const cleaned = value
    .trim()
    .replace(/\s*€\s*/gu, '')
    .replace(/\s+/g, '');

  if (cleaned === '') {
    return null;
  }

  const normalized = normalizeDecimalSeparators(cleaned, allowWholeThousands);
  if (normalized === null) {
    return null;
  }

  return parseNormalizedStringToCents(normalized);
}

/**
 * Convierte un importe en euros (número o texto en formato español) a céntimos enteros.
 * Lanza error si el valor no es numérico.
 */
export function eurosToCents(value: number | string): number {
  const cents = parseEurosToCents(value);
  if (cents === null) {
    throw new Error(`Importe inválido en euros: "${String(value)}"`);
  }
  return cents;
}

/**
 * Formatea un entero en céntimos como moneda española (`12,50 €`).
 */
export function formatCentsToEuro(cents: number | null | undefined): string {
  const safeCents = typeof cents === 'number' && Number.isFinite(cents) ? Math.round(cents) : 0;
  return EURO_FORMATTER.format(safeCents / 100);
}

/**
 * Convierte céntimos enteros a texto editable con coma decimal (`12,50`).
 */
export function centsToEditableEuros(cents: number | null | undefined): string {
  const safeCents = typeof cents === 'number' && Number.isFinite(cents) ? Math.round(cents) : 0;
  return (safeCents / 100).toFixed(2).replace('.', ',');
}

/**
 * Calcula base e IVA de una línea con redondeo HALF_UP en enteros idéntico a `QuoteCalculator`.
 */
export function calculateLineAmounts(
  quantity: number | string,
  unitPriceCents: number,
  taxRate: TaxRate | number,
): LineAmounts {
  const quantityHundredths = parseQuantityToHundredths(quantity);
  const safePrice = Math.max(0, Math.round(unitPriceCents || 0));
  const safeRate = Math.max(0, Math.round(taxRate || 0));

  const baseCents = roundHundredths(quantityHundredths, safePrice);
  const taxCents = roundHundredths(baseCents, safeRate);

  return {
    base_cents: baseCents,
    tax_cents: taxCents,
  };
}

/**
 * Calcula subtotal, IVA desglosado, IRPF y total en céntimos enteros igual que el backend.
 */
export function calculateDocumentTotals(
  items: ReadonlyArray<{
    quantity: number | string;
    unit_price_cents: number;
    tax_rate: TaxRate | number;
  }>,
  irpfRate: number,
): DocumentTotals {
  let subtotal = 0;
  let tax = 0;
  const taxByRate: Record<number, number> = {};

  for (const item of items) {
    const line = calculateLineAmounts(item.quantity, item.unit_price_cents, item.tax_rate);
    subtotal += line.base_cents;
    tax += line.tax_cents;
    taxByRate[item.tax_rate] = (taxByRate[item.tax_rate] ?? 0) + line.tax_cents;
  }

  const safeIrpfRate = Math.max(0, Math.min(30, Math.round(irpfRate || 0)));
  const irpf = roundHundredths(subtotal, safeIrpfRate);

  return {
    subtotal_cents: subtotal,
    tax_cents: tax,
    irpf_cents: irpf,
    total_cents: subtotal + tax - irpf,
    tax_by_rate: taxByRate,
  };
}

function roundHundredths(left: number, right: number): number {
  return Number((BigInt(left) * BigInt(right) + 50n) / 100n);
}

function parseQuantityToHundredths(quantity: number | string): number {
  const centsLike = parseAmountToHundredths(quantity, false);
  if (centsLike === null || centsLike < 0) {
    return 0;
  }
  return centsLike;
}

function normalizeDecimalSeparators(raw: string, allowWholeThousands: boolean): string | null {
  const hasDot = raw.includes('.');
  const hasComma = raw.includes(',');

  if (hasDot && hasComma) {
    const lastDot = raw.lastIndexOf('.');
    const lastComma = raw.lastIndexOf(',');
    if (lastComma > lastDot) {
      return /^[+-]?\d{1,3}(?:\.\d{3})+,\d+$/.test(raw)
        ? raw.replace(/\./g, '').replace(',', '.')
        : null;
    }
    return /^[+-]?\d{1,3}(?:,\d{3})+\.\d+$/.test(raw) ? raw.replace(/,/g, '') : null;
  }

  if (hasComma) {
    const firstComma = raw.indexOf(',');
    if (firstComma !== raw.lastIndexOf(',')) {
      return null;
    }
    return raw.replace(',', '.');
  }

  if (hasDot) {
    if (allowWholeThousands && /^[+-]?[1-9]\d{0,2}(?:\.\d{3})+$/.test(raw)) {
      return raw.replace(/\./g, '');
    }
    const firstDot = raw.indexOf('.');
    if (firstDot !== raw.lastIndexOf('.')) {
      return null;
    }
  }

  return raw;
}

function parseNormalizedStringToCents(normalized: string): number | null {
  const match = /^([+-])?(\d+)(?:\.(\d+))?$/.exec(normalized);
  if (!match) {
    return null;
  }

  const sign = match[1] === '-' ? -1 : 1;
  const whole = Number(match[2]);
  const fractional = match[3] ?? '';
  const padded = fractional.padEnd(3, '0');
  const twoDigits = Number(padded.slice(0, 2));
  const roundDigit = Number(padded[2]);
  const centsMagnitude = whole * 100 + twoDigits + (roundDigit >= 5 ? 1 : 0);

  if (!Number.isSafeInteger(centsMagnitude)) {
    return null;
  }

  const result = sign * centsMagnitude;
  return result === 0 ? 0 : result;
}
