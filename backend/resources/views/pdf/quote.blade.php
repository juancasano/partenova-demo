<!DOCTYPE html>
<html lang="es">
<head>
    <meta charset="utf-8">
    <title>Presupuesto {{ $quote->number }}</title>
    <style>
        @page { margin: 40px; }
        body { margin: 0; font: 10pt 'DejaVu Sans', sans-serif; color: #202938; }
        h1, h2, p { margin: 0; }
        h1 { font-size: 24pt; color: #183153; }
        h2 { font-size: 11pt; margin-bottom: 8px; }
        table { width: 100%; border-collapse: collapse; table-layout: fixed; }
        td, th { vertical-align: top; overflow-wrap: break-word; word-wrap: break-word; }
        .header td { padding-bottom: 17px; border-bottom: 2px solid #183153; }
        .header img { max-width: 145px; max-height: 60px; }
        .right { text-align: right; }
        .meta { color: #414d5e; line-height: 1.6; padding-top: 6px; }
        .parties { margin: 17px 0; background: #f2f5fa; }
        .parties td { padding: 12px; width: 50%; }
        .party-name { font-weight: bold; }
        .line-table thead { display: table-header-group; }
        .line-table th { padding: 8px 7px; text-align: left; color: #ffffff; background: #183153; }
        .line-table td { padding: 8px 7px; border-bottom: 1px solid #d6dde6; }
        .line-table .number, .number { text-align: right; }
        .totals { margin: 15px 0 0 auto; width: 56%; break-inside: avoid; page-break-inside: avoid; }
        .totals td { padding: 5px 8px; }
        .grand-total { background: #e8eef6; color: #183153; font-size: 12pt; font-weight: bold; }
        .notes, .legal { margin-top: 18px; }
        .legal { padding-top: 9px; border-top: 1px solid #d6dde6; color: #414d5e; font-size: 8pt; }
        .paragraph { white-space: pre-wrap; overflow-wrap: break-word; }
    </style>
</head>
<body>
    <table class="header">
        <tr>
            <td>
                <h1>Presupuesto</h1>
                <p class="meta">{{ $quote->number }} · {{ $quote->status->label() }}</p>
            </td>
            <td class="right">
                @if ($logo)
                    <img src="{{ $logo }}" alt="Logotipo">
                @endif
                <p class="meta">
                    Emisión {{ $quote->issue_date->format('d/m/Y') }}
                    @if ($quote->valid_until)
                        <br>Válido hasta {{ $quote->valid_until->format('d/m/Y') }}
                    @endif
                </p>
            </td>
        </tr>
    </table>

    <table class="parties">
        <tr>
            <td>
                <h2>Profesional</h2>
                <p class="party-name">{{ $profile?->business_name ?? $quote->user->name }}</p>
                @foreach ([$profile?->tax_id, $profile?->address, $profile?->phone, $profile?->email] as $value)
                    @if ($value)
                        <p>{{ $value }}</p>
                    @endif
                @endforeach
            </td>
            <td>
                <h2>Cliente</h2>
                <p class="party-name">{{ $quote->client->name }}</p>
                @foreach ([$quote->client->tax_id, $quote->client->address, $quote->client->phone, $quote->client->email] as $value)
                    @if ($value)
                        <p>{{ $value }}</p>
                    @endif
                @endforeach
            </td>
        </tr>
    </table>

    @include('pdf.partials.financial-lines')

    @if ($quote->notes)
        <div class="notes">
            <h2>Observaciones</h2>
            <p class="paragraph">{{ $quote->notes }}</p>
        </div>
    @endif
    @if ($profile?->legal_footer)
        <p class="legal paragraph">{{ $profile->legal_footer }}</p>
    @endif
</body>
</html>
