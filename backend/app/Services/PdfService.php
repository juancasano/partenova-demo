<?php

namespace App\Services;

use App\Models\Quote;
use App\Models\WorkOrder;
use App\Models\WorkOrderPhoto;
use Barryvdh\DomPDF\Facade\Pdf;
use Illuminate\Http\Exceptions\HttpResponseException;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use League\Flysystem\UnableToReadFile;
use Throwable;

class PdfService
{
    public function __construct(
        private S3StorageService $storage,
        private QuoteCalculator $calculator,
    ) {}

    public function store(Quote|WorkOrder $document, ?array $issuer = null): string
    {
        $directory = $document->pdfDirectory();
        $newKey = $directory.'/'.Str::uuid().'.pdf';
        $attemptedUpload = false;

        try {
            DB::transaction(function () use ($document, $directory, $issuer, &$newKey, &$attemptedUpload): void {
                $current = $document->newQuery()->lockForUpdate()->findOrFail($document->id);
                $previousPdf = $current->pdf_s3_key;
                if ($previousPdf !== null && ($current instanceof WorkOrder || $current->pdfIsHistorical())) {
                    $newKey = $previousPdf;

                    return;
                }

                $current->load(['client' => fn ($client) => $client->sharedLock()]);
                if ($current instanceof Quote) {
                    $current->load(['user.businessProfile' => fn ($profile) => $profile->sharedLock()]);
                }
                $contents = $current instanceof Quote ? $this->quote($current) : $this->workOrder($current, $issuer ?? $current->signingIssuer());

                $this->storage->deleteOtherObjects($directory, $previousPdf);
                $attemptedUpload = true;
                $this->storage->put($newKey, $contents, 'application/pdf');
                $attributes = [
                    'pdf_s3_key' => $newKey,
                    'pdf_client_snapshot' => $current->client->only(['id', 'name', 'tax_id', 'email']),
                ];
                if ($current instanceof Quote) {
                    $attributes['pdf_context_revision'] = $current->pdfContextRevision();
                }
                $current->forceFill($attributes)->save();

                $this->storage->queueDeletion($previousPdf);
            });
        } catch (Throwable $exception) {
            if ($attemptedUpload) {
                rescue(fn () => $this->storage->delete($newKey));
            }

            throw $exception;
        }

        return $newKey;
    }

    public function download(Quote|WorkOrder $document): array
    {
        if ($document instanceof Quote && $document->pdfIsStale()) {
            throw new HttpResponseException(response()->json([
                'message' => 'Los datos del PDF han cambiado o el archivo es anterior a su registro. Regenera el PDF antes de usarlo.',
                'code' => 'QUOTE_PDF_STALE',
            ], 409));
        }

        $key = $document->pdf_s3_key;

        return [
            'url' => $this->storage->temporaryUrl($key),
            'expires_in' => 600,
            'email_revision' => DocumentEmailService::revision($key),
            'email_review' => DocumentEmailService::review($document),
        ];
    }

    private function quote(Quote $quote): string
    {
        $quote->loadMissing('user.businessProfile');
        $profile = $quote->user->businessProfile;
        $logo = $profile?->logo_s3_key === null ? null : $this->asset($profile->logo_s3_key, 'image/png');

        return $this->render('pdf.quote', compact('quote', 'profile', 'logo') + $this->documentData($quote));
    }

    private function workOrder(WorkOrder $order, array $issuer): string
    {
        abort_unless($order->status === WorkOrder::SIGNED, 409, 'El parte debe estar firmado para generar su PDF.');

        $order->loadMissing('photos');
        $phases = array_keys(WorkOrderPhoto::PHASES);
        $photos = $order->photos
            ->sortBy(fn (WorkOrderPhoto $photo) => array_search($photo->phase, $phases, true))
            ->map(fn (WorkOrderPhoto $photo): array => [
                'label' => WorkOrderPhoto::PHASES[$photo->phase],
                'caption' => $photo->caption,
                'image' => $this->asset($photo->s3_key, $photo->mime_type),
            ])->values();

        return $this->render('pdf.work-order', [
            'order' => $order,
            'issuer' => $issuer,
            'logo' => $issuer['logo_s3_key'] === null ? null : $this->asset($issuer['logo_s3_key'], 'image/png'),
            'photos' => $photos,
            'signature' => $this->asset($order->signature_s3_key, 'image/png'),
        ] + $this->documentData($order));
    }

    private function documentData(Quote|WorkOrder $document): array
    {
        $document->loadMissing(['client', 'items']);

        $lines = [];
        $taxByRate = [];

        foreach ($document->items as $item) {
            $amounts = $this->calculator->line($item->quantity, $item->unit_price_cents, $item->tax_rate);
            $lines[] = ['item' => $item, 'base_cents' => $amounts['base_cents']];
            $taxByRate[$item->tax_rate] = ($taxByRate[$item->tax_rate] ?? 0) + $amounts['tax_cents'];
        }

        krsort($taxByRate);

        return compact('document', 'lines', 'taxByRate');
    }

    private function asset(string $key, string $mime): string
    {
        try {
            $contents = $this->storage->get($key);
        } catch (UnableToReadFile $exception) {
            report($exception);
            abort(503, 'No se pudo generar el PDF porque uno de los archivos del documento no está disponible.');
        }

        return "data:{$mime};base64,".base64_encode($contents);
    }

    private function render(string $view, array $data): string
    {
        return Pdf::loadView($view, $data)
            ->setPaper('a4')
            ->setOption([
                'defaultFont' => 'DejaVu Sans',
                'isRemoteEnabled' => false,
                'isPhpEnabled' => false,
                'isJavascriptEnabled' => false,
                'isFontSubsettingEnabled' => true,
            ])
            ->output();
    }
}
