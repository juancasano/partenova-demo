<!DOCTYPE html>
<html lang="es">
<head>
    <meta charset="utf-8">
    <title>Parte de trabajo {{ $order->number }}</title>
    <style>
        @page { margin: 36px 40px; }
        body { margin: 0; font: 9.5pt 'DejaVu Sans', sans-serif; color: #202938; }
        h1, h2, h3, p { margin: 0; }
        h1 { font-size: 22pt; color: #183153; }
        h2 { color: #183153; font-size: 12pt; margin: 0 0 7px; }
        h3 { color: #183153; font-size: 9pt; margin: 0 0 4px; }
        table { width: 100%; table-layout: fixed; border-collapse: collapse; }
        td, th { vertical-align: top; overflow-wrap: break-word; word-wrap: break-word; }
        .header td { padding-bottom: 11px; border-bottom: 2px solid #183153; }
        .header img { max-width: 130px; max-height: 45px; }
        .right, .number { text-align: right; }
        .meta { color: #414d5e; line-height: 1.5; padding-top: 5px; }
        .parties { margin: 12px 0; background: #f2f5fa; }
        .parties td { padding: 9px; width: 50%; }
        .party-name { font-weight: bold; }
        .summary { margin: 9px 0 12px; }
        .paragraph { white-space: pre-wrap; overflow-wrap: break-word; }
        .line-table thead { display: table-header-group; }
        .line-table th { padding: 6px; text-align: left; color: white; background: #183153; }
        .line-table td { padding: 6px; border-bottom: 1px solid #d6dde6; }
        .line-table .number { text-align: right; }
        .totals { margin: 9px 0 0 auto; width: 56%; page-break-inside: avoid; }
        .totals td { padding: 3px 7px; }
        .grand-total { background: #e8eef6; color: #183153; font-size: 11pt; font-weight: bold; }
        .photos { margin-top: 13px; }
        .photo-grid tr, .signature { page-break-inside: avoid; }
        .photo-grid td { width: 50%; padding: 5px; text-align: center; border: 1px solid #d6dde6; }
        .photo-grid td.empty { border: 0; }
        .photo-grid img { max-width: 225px; max-height: 100px; }
        .photo-grid p { font-size: 8.5pt; padding-top: 3px; }
        .signature { margin-top: 13px; padding: 8px; border: 1px solid #d6dde6; }
        .signature td { width: 50%; padding: 4px; vertical-align: middle; }
        .signature img { max-width: 215px; max-height: 65px; }
        .legal { margin-top: 11px; padding-top: 6px; border-top: 1px solid #d6dde6; color: #414d5e; font-size: 8pt; }
    </style>
</head>
<body>
    <table class="header">
        <tr>
            <td>
                <h1>Parte de trabajo</h1>
                <p class="meta">{{ $order->number }} · Firmado</p>
            </td>
            <td class="right">
                @if ($logo)
                    <img src="{{ $logo }}" alt="Logotipo">
                @endif
                <p class="meta">Fecha del trabajo {{ $order->work_date->format('d/m/Y') }}</p>
            </td>
        </tr>
    </table>

    <table class="parties">
        <tr>
            <td>
                <h2>Profesional</h2>
                <p class="party-name">{{ $issuer['name'] }}</p>
                @foreach ([$issuer['tax_id'], $issuer['address'], $issuer['phone'], $issuer['email']] as $value)
                    @if ($value)
                        <p>{{ $value }}</p>
                    @endif
                @endforeach
            </td>
            <td>
                <h2>Cliente</h2>
                <p class="party-name">{{ $order->client->name }}</p>
                @foreach ([$order->client->tax_id, $order->client->address, $order->client->phone, $order->client->email] as $value)
                    @if ($value)
                        <p>{{ $value }}</p>
                    @endif
                @endforeach
            </td>
        </tr>
    </table>

    @if ($order->summary)
        <div class="summary">
            <h2>Trabajo realizado</h2>
            <p class="paragraph">{{ $order->summary }}</p>
        </div>
    @endif

    @include('pdf.partials.financial-lines')

    @if ($photos->isNotEmpty())
        <div class="photos">
            <h2>Fotos del trabajo</h2>
            <table class="photo-grid">
                @foreach ($photos->chunk(2) as $pair)
                    <tr>
                        @foreach ($pair as $photo)
                            <td>
                                <h3>{{ $photo['label'] }}</h3>
                                <img src="{{ $photo['image'] }}" alt="{{ $photo['label'] }}">
                                @if ($photo['caption'])
                                    <p>{{ $photo['caption'] }}</p>
                                @endif
                            </td>
                        @endforeach
                        @if ($pair->count() === 1)
                            <td class="empty"></td>
                        @endif
                    </tr>
                @endforeach
            </table>
        </div>
    @endif

    <div class="signature">
        <h2>Firma del cliente</h2>
        <table>
            <tr>
                <td>
                    <p class="party-name">{{ $order->signed_by_name }}</p>
                    <p class="meta">{{ $order->signed_at->copy()->timezone(config('app.display_timezone', 'Europe/Madrid'))->format('d/m/Y H:i T') }}</p>
                </td>
                <td class="right"><img src="{{ $signature }}" alt="Firma del cliente"></td>
            </tr>
        </table>
    </div>

    @if ($issuer['legal_footer'])
        <p class="legal paragraph">{{ $issuer['legal_footer'] }}</p>
    @endif
</body>
</html>
