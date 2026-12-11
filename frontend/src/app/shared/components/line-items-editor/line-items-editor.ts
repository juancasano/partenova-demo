import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import type { QuoteItem, TaxRate, WorkOrderItem } from '../../../core/models';
import {
  calculateDocumentTotals,
  calculateLineAmounts,
  centsToEditableEuros,
  formatCentsToEuro,
  parseEurosToCents,
} from '../../../core/utils/money.util';

export interface EditableLineItem {
  description: string;
  quantityText: string;
  unitPriceText: string;
  tax_rate: TaxRate;
}

export function createEmptyLineItem(defaultTaxRate: TaxRate = 21): EditableLineItem {
  return {
    description: '',
    quantityText: '1',
    unitPriceText: '0,00',
    tax_rate: defaultTaxRate,
  };
}

export function fromApiLineItems(
  items: ReadonlyArray<QuoteItem | WorkOrderItem> | undefined,
): EditableLineItem[] {
  if (!items || items.length === 0) {
    return [];
  }

  return [...items]
    .sort((a, b) => a.position - b.position)
    .map((item) => ({
      description: item.description,
      quantityText: String(item.quantity).replace('.', ','),
      unitPriceText: centsToEditableEuros(item.unit_price_cents),
      tax_rate: item.tax_rate,
    }));
}

export function parseQuantityValue(raw: string): number | null {
  const normalized = raw.trim().replace(',', '.');
  if (!/^\d+(?:\.\d{1,2})?$/.test(normalized)) {
    return null;
  }
  const num = Number(normalized);
  if (!Number.isFinite(num) || num < 0.01) {
    return null;
  }
  return num;
}

export function toApiLineItems(rows: ReadonlyArray<EditableLineItem>): {
  items: QuoteItem[];
  error: string | null;
} {
  const result: QuoteItem[] = [];

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    const description = row.description.trim();
    if (description === '') {
      return { items: [], error: `La línea ${i + 1} necesita una descripción.` };
    }

    const quantity = parseQuantityValue(row.quantityText);
    if (quantity === null) {
      return {
        items: [],
        error: `La cantidad de la línea ${i + 1} debe ser mayor que 0 (máx. 2 decimales).`,
      };
    }

    const unitPriceCents = parseEurosToCents(row.unitPriceText);
    if (unitPriceCents === null || unitPriceCents < 0) {
      return {
        items: [],
        error: `El precio de la línea ${i + 1} no es un importe válido.`,
      };
    }

    result.push({
      description,
      quantity,
      unit_price_cents: unitPriceCents,
      tax_rate: Number(row.tax_rate) as TaxRate,
      position: i,
    });
  }

  return { items: result, error: null };
}

@Component({
  selector: 'app-line-items-editor',
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: `
    .lines-wrap {
      display: flex;
      flex-direction: column;
      gap: 0.75rem;
    }

    .line-card {
      border: 1px solid var(--border-subtle);
      border-radius: var(--radius-md);
      background: var(--bg-canvas);
      padding: 0.75rem;
      display: flex;
      flex-direction: column;
      gap: 0.625rem;
    }

    .line-metrics {
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: 0.5rem;
    }

    .line-example summary {
      width: fit-content;
      min-height: 44px;
      align-content: center;
      color: var(--accent-primary);
      cursor: pointer;
    }

    .line-foot {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 0.5rem;
      font-size: 0.85rem;
      color: var(--ink-secondary);
    }

    .totals-box {
      border-top: 1px solid var(--border-subtle);
      padding-top: 0.75rem;
      display: flex;
      flex-direction: column;
      gap: 0.35rem;
    }

    .total-row {
      display: flex;
      justify-content: space-between;
      font-size: 0.92rem;
    }

    .total-row--grand {
      font-size: 1.125rem;
      font-weight: 700;
      padding-top: 0.35rem;
      border-top: 1px dashed var(--border-strong);
    }
  `,
  template: `
    <div class="lines-wrap">
      <div class="page-header">
        <h2 style="margin: 0; font-size: 1.05rem;">Conceptos</h2>
        @if (!readonly()) {
          <button type="button" class="btn btn-ghost btn-sm" (click)="addRow()">
            + Añadir línea
          </button>
        }
      </div>

      @if (!readonly()) {
        <details class="line-example">
          <summary>Ver ejemplo</summary>
          <p class="item-card__meta">
            Mano de obra · 2 horas · 30 €/hora. Escribe 2 en «Cant.» y 30 en «Precio (€)» y elige el
            IVA.
          </p>
        </details>
      }

      @if (items().length === 0) {
        <p class="item-card__meta">Sin conceptos añadidos todavía.</p>
      }

      @for (row of items(); track $index; let idx = $index) {
        <div class="line-card">
          <div class="field">
            <label [attr.for]="'line-desc-' + idx">Descripción</label>
            <input
              [id]="'line-desc-' + idx"
              type="text"
              [value]="row.description"
              [disabled]="readonly()"
              (input)="updateField(idx, 'description', $any($event.target).value)"
              placeholder="Mano de obra o material"
            />
          </div>

          <div class="line-metrics">
            <div class="field">
              <label [attr.for]="'line-qty-' + idx">Cant.</label>
              <input
                [id]="'line-qty-' + idx"
                type="text"
                inputmode="decimal"
                [value]="row.quantityText"
                [disabled]="readonly()"
                (input)="updateField(idx, 'quantityText', $any($event.target).value)"
              />
            </div>

            <div class="field">
              <label [attr.for]="'line-price-' + idx">Precio (€)</label>
              <input
                [id]="'line-price-' + idx"
                type="text"
                inputmode="decimal"
                [value]="row.unitPriceText"
                [disabled]="readonly()"
                (input)="updateField(idx, 'unitPriceText', $any($event.target).value)"
              />
            </div>

            <div class="field">
              <label [attr.for]="'line-tax-' + idx">IVA</label>
              <select
                [id]="'line-tax-' + idx"
                [value]="row.tax_rate"
                [disabled]="readonly()"
                (change)="updateTax(idx, $any($event.target).value)"
              >
                <option value="21">21 %</option>
                <option value="10">10 %</option>
                <option value="4">4 %</option>
                <option value="0">0 %</option>
              </select>
            </div>
          </div>

          <div class="line-foot">
            <span class="tabular-nums">Base línea: {{ formatLineBase(row) }}</span>
            @if (!readonly() && (allowEmpty() || items().length > 1)) {
              <button type="button" class="btn btn-danger btn-sm" (click)="removeRow(idx)">
                Quitar
              </button>
            }
          </div>
        </div>
      }

      <div class="totals-box">
        <div class="total-row">
          <span>Subtotal</span>
          <strong class="tabular-nums">{{ formatEuro(totals().subtotal_cents) }}</strong>
        </div>
        <div class="total-row">
          <span>IVA</span>
          <strong class="tabular-nums">{{ formatEuro(totals().tax_cents) }}</strong>
        </div>
        @if (irpfRate() > 0) {
          <div class="total-row">
            <span>IRPF ({{ irpfRate() }} %)</span>
            <strong class="tabular-nums">-{{ formatEuro(totals().irpf_cents) }}</strong>
          </div>
        }
        <div class="total-row total-row--grand">
          <span>Total estimado</span>
          <span class="tabular-nums">{{ formatEuro(totals().total_cents) }}</span>
        </div>
      </div>
    </div>
  `,
})
export class LineItemsEditorComponent {
  readonly items = input.required<EditableLineItem[]>();
  readonly irpfRate = input<number>(0);
  readonly defaultTaxRate = input<TaxRate>(21);
  readonly readonly = input<boolean>(false);
  readonly allowEmpty = input<boolean>(false);

  readonly itemsChange = output<EditableLineItem[]>();

  protected readonly totals = computed(() => {
    const mapped = this.items().map((row) => ({
      quantity: parseQuantityValue(row.quantityText) ?? 0,
      unit_price_cents: Math.max(0, parseEurosToCents(row.unitPriceText) ?? 0),
      tax_rate: row.tax_rate,
    }));
    return calculateDocumentTotals(mapped, this.irpfRate());
  });

  protected formatEuro(cents: number): string {
    return formatCentsToEuro(cents);
  }

  protected formatLineBase(row: EditableLineItem): string {
    const qty = parseQuantityValue(row.quantityText) ?? 0;
    const price = Math.max(0, parseEurosToCents(row.unitPriceText) ?? 0);
    return formatCentsToEuro(calculateLineAmounts(qty, price, row.tax_rate).base_cents);
  }

  protected addRow(): void {
    this.itemsChange.emit([...this.items(), createEmptyLineItem(this.defaultTaxRate())]);
  }

  protected removeRow(index: number): void {
    this.itemsChange.emit(this.items().filter((_, idx) => idx !== index));
  }

  protected updateField(
    index: number,
    field: 'description' | 'quantityText' | 'unitPriceText',
    value: string,
  ): void {
    const next = this.items().map((item, idx) =>
      idx === index ? { ...item, [field]: value } : item,
    );
    this.itemsChange.emit(next);
  }

  protected updateTax(index: number, rawTax: string): void {
    const parsed = Number(rawTax) as TaxRate;
    const next = this.items().map((item, idx) =>
      idx === index ? { ...item, tax_rate: parsed } : item,
    );
    this.itemsChange.emit(next);
  }
}
