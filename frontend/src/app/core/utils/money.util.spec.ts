import { describe, expect, it } from 'vitest';
import {
  calculateDocumentTotals,
  calculateLineAmounts,
  centsToEditableEuros,
  eurosToCents,
  formatCentsToEuro,
  parseEurosToCents,
} from './money.util';

describe('money.util', () => {
  it('convierte coma decimal española a céntimos enteros', () => {
    expect(parseEurosToCents('12,50')).toBe(1250);
    expect(parseEurosToCents('12,5')).toBe(1250);
    expect(parseEurosToCents(' 12,50 € ')).toBe(1250);
    expect(eurosToCents('12,50')).toBe(1250);
  });

  it('soporta punto decimal, miles españoles y números exactos', () => {
    expect(parseEurosToCents('12.50')).toBe(1250);
    expect(parseEurosToCents('1.250,50')).toBe(125050);
    expect(parseEurosToCents('1,250.50')).toBe(125050);
    expect(parseEurosToCents(19.99)).toBe(1999);
    expect(parseEurosToCents('1,005')).toBe(101);
    expect(parseEurosToCents('0,00')).toBe(0);
    expect(parseEurosToCents('-0,00')).toBe(0);
  });

  it('interpreta los grupos españoles de miles en importes sin decimales', () => {
    expect(parseEurosToCents('1.000')).toBe(100000);
    expect(parseEurosToCents('1.250')).toBe(125000);
    expect(parseEurosToCents(' 1.234.567 € ')).toBe(123456700);
    expect(parseEurosToCents('-1.250')).toBe(-125000);
    expect(parseEurosToCents('0.005')).toBe(1);
    expect(parseEurosToCents(1.25)).toBe(125);
    expect(calculateLineAmounts('1.005', 100, 0).base_cents).toBe(101);
  });

  it('devuelve null ante cadenas vacías o inválidas y lanza error en eurosToCents', () => {
    expect(parseEurosToCents('')).toBeNull();
    expect(parseEurosToCents('   ')).toBeNull();
    expect(parseEurosToCents(null)).toBeNull();
    expect(parseEurosToCents(undefined)).toBeNull();
    expect(parseEurosToCents(Number.NaN)).toBeNull();
    expect(parseEurosToCents('abc')).toBeNull();
    expect(parseEurosToCents('12,34,56')).toBeNull();
    expect(parseEurosToCents('1.2.3,45')).toBeNull();
    expect(parseEurosToCents('12,3.45')).toBeNull();
    expect(parseEurosToCents('1.234.567,89')).toBe(123456789);
    expect(parseEurosToCents('1,234,567.89')).toBe(123456789);

    expect(() => eurosToCents('abc')).toThrowError(/Importe inválido/);
  });

  it('formatea céntimos enteros a euros es-ES y a formato editable', () => {
    const formatted = formatCentsToEuro(1250).replace(/\u00a0/g, ' ');
    expect(formatted).toBe('12,50 €');

    const zero = formatCentsToEuro(0).replace(/\u00a0/g, ' ');
    expect(zero).toBe('0,00 €');

    expect(centsToEditableEuros(1250)).toBe('12,50');
  });

  it('replica exactamente los cálculos HALF_UP en céntimos de QuoteCalculator', () => {
    // Coincide con DemoSeeder: 1.50 * 6500 (21 %) + 2.00 * 2450 (10 %), IRPF 7 %
    const line1 = calculateLineAmounts('1,50', 6500, 21);
    expect(line1).toEqual({ base_cents: 9750, tax_cents: 2048 });

    const totals = calculateDocumentTotals(
      [
        { quantity: '1,50', unit_price_cents: 6500, tax_rate: 21 },
        { quantity: 2, unit_price_cents: 2450, tax_rate: 10 },
      ],
      7,
    );

    expect(totals.subtotal_cents).toBe(14650);
    expect(totals.tax_cents).toBe(2538);
    expect(totals.irpf_cents).toBe(1026);
    expect(totals.total_cents).toBe(16162);
    expect(totals.tax_by_rate).toEqual({ 21: 2048, 10: 490 });
  });
});
