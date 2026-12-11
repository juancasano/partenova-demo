@php
    $euro = static fn (int $cents): string => number_format(intdiv($cents, 100), 0, ',', '.')
        .','.str_pad((string) ($cents % 100), 2, '0', STR_PAD_LEFT).' €';
@endphp

@if ($lines)
    <table class="line-table">
        <thead>
            <tr>
                <th style="width: 41%">Descripción</th>
                <th class="number" style="width: 12%">Cantidad</th>
                <th class="number" style="width: 18%">Precio unitario</th>
                <th class="number" style="width: 9%">IVA</th>
                <th class="number" style="width: 20%">Base</th>
            </tr>
        </thead>
        <tbody>
            @foreach ($lines as $line)
                <tr>
                    <td class="paragraph">{{ $line['item']->description }}</td>
                    <td class="number">{{ str_replace('.', ',', $line['item']->quantity) }}</td>
                    <td class="number">{{ $euro($line['item']->unit_price_cents) }}</td>
                    <td class="number">{{ $line['item']->tax_rate }} %</td>
                    <td class="number">{{ $euro($line['base_cents']) }}</td>
                </tr>
            @endforeach
        </tbody>
    </table>
@endif

<table class="totals">
    <tr><td>Base imponible</td><td class="number">{{ $euro($document->subtotal_cents) }}</td></tr>
    @foreach ($taxByRate as $rate => $tax)
        <tr><td>IVA {{ $rate }} %</td><td class="number">{{ $euro($tax) }}</td></tr>
    @endforeach
    @if ($document->irpf_rate > 0)
        <tr><td>Retención IRPF {{ $document->irpf_rate }} %</td><td class="number">−{{ $euro($document->irpf_cents) }}</td></tr>
    @endif
    <tr class="grand-total"><td>Total</td><td class="number">{{ $euro($document->total_cents) }}</td></tr>
</table>
