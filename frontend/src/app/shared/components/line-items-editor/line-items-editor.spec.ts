import { describe, expect, it } from 'vitest';
import { parseQuantityValue, toApiLineItems } from './line-items-editor';

describe('line-items-editor helpers', () => {
  it('normaliza cantidades decimales españolas y precios con coma', () => {
    expect(parseQuantityValue('1,50')).toBe(1.5);
    expect(parseQuantityValue('0')).toBeNull();

    const result = toApiLineItems([
      {
        description: 'Revisión de cuadro',
        quantityText: '1,50',
        unitPriceText: '65,00',
        tax_rate: 21,
      },
    ]);

    expect(result.error).toBeNull();
    expect(result.items).toEqual([
      {
        description: 'Revisión de cuadro',
        quantity: 1.5,
        unit_price_cents: 6500,
        tax_rate: 21,
        position: 0,
      },
    ]);
  });

  it('devuelve mensaje claro si falta descripción o el precio es inválido', () => {
    const emptyDesc = toApiLineItems([
      { description: '  ', quantityText: '1', unitPriceText: '10,00', tax_rate: 21 },
    ]);
    expect(emptyDesc.error).toContain('descripción');

    const badPrice = toApiLineItems([
      { description: 'Cableado', quantityText: '2', unitPriceText: 'abc', tax_rate: 21 },
    ]);
    expect(badPrice.error).toContain('importe válido');
  });

  it('envía el precio con punto de miles en céntimos enteros', () => {
    const result = toApiLineItems([
      { description: 'Cableado', quantityText: '2', unitPriceText: '1.250', tax_rate: 21 },
    ]);

    expect(result.error).toBeNull();
    expect(result.items[0]?.unit_price_cents).toBe(125000);
  });
});
