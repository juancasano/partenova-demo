<?php

namespace App\Services;

use App\Mail\DocumentPdf;
use App\Models\Quote;
use App\Models\WorkOrder;
use Illuminate\Http\Exceptions\HttpResponseException;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Mail;
use League\Flysystem\UnableToReadFile;
use Symfony\Component\Mailer\Exception\TransportExceptionInterface;

class DocumentEmailService
{
    public function __construct(private S3StorageService $storage) {}

    public static function revision(?string $pdfKey): ?string
    {
        return $pdfKey === null || ! self::enabled() ? null : hash('sha256', $pdfKey);
    }

    public static function review(Quote|WorkOrder $document): ?array
    {
        if (self::revision($document->pdf_s3_key) === null) {
            return null;
        }

        $snapshot = $document->pdf_client_snapshot;
        $client = $document->client;
        $sameIdentity = $snapshot !== null
            && $snapshot['id'] === $client->id
            && $snapshot['name'] === $client->name
            && $snapshot['tax_id'] === $client->tax_id;

        return [
            'documented_client' => $snapshot,
            'suggested_recipient' => $sameIdentity ? $client->email : ($snapshot['email'] ?? null),
            'stale' => $document instanceof Quote && ! $document->pdfIsHistorical()
                && (! $sameIdentity || $document->pdfIsStale()),
        ];
    }

    /** @param array{recipient: string, revision: string, request_id: string, confirmed_legacy_pdf?: bool, send_another?: bool} $data */
    public function send(Quote|WorkOrder $document, array $data): void
    {
        if (! self::enabled()) {
            $this->fail(503, 'DOCUMENT_EMAIL_NOT_ATTEMPTED', 'El envío por correo no está disponible.');
        }

        $target = 'document-email:'.hash('sha256', json_encode([
            $document::class, $document->getKey(), $document->user_id, $data['revision'], strtolower($data['recipient']),
        ], JSON_THROW_ON_ERROR));
        $receipt = $target.':'.$data['request_id'];

        $sent = Cache::lock($target.':lock', 120)->get(function () use ($target, $receipt, $document, $data): bool {
            $status = Cache::get($receipt);
            if ($status === 'sent') {
                return true;
            }
            if ($status === 'attempted' || (Cache::has($target) && ! ($data['send_another'] ?? false))) {
                $this->fail(409, 'DOCUMENT_EMAIL_UNCERTAIN',
                    'No se pudo confirmar el envío anterior. Comprueba si el destinatario lo recibió antes de repetirlo.');
            }

            $pdf = $this->readPdf($document, $data['revision'], $data['confirmed_legacy_pdf'] ?? false);
            $label = $document instanceof Quote ? 'Presupuesto' : 'Parte firmado';
            $expires = now()->addDay();
            if (! Cache::put($receipt, 'attempted', $expires) || ! Cache::put($target, true, $expires)) {
                Cache::forget($receipt);
                $this->fail(503, 'DOCUMENT_EMAIL_NOT_ATTEMPTED', 'No se pudo preparar el envío.');
            }

            try {
                $document->loadMissing('user.businessProfile');
                $replyTo = $document->user->businessProfile?->email ?: $document->user->email;
                Mail::to($data['recipient'])->send(new DocumentPdf($label, $document->number, $pdf, $replyTo));
            } catch (TransportExceptionInterface $exception) {
                report($exception);
                $this->fail(503, 'DOCUMENT_EMAIL_UNCERTAIN', 'El servidor de correo no pudo confirmar el envío.');
            }

            if (Cache::put($receipt, 'sent', now()->addDay())) {
                Cache::forget($target);
            }

            return true;
        });

        if (! $sent) {
            $this->fail(409, 'DOCUMENT_EMAIL_IN_PROGRESS', 'Este envío está en curso. Espera unos segundos antes de reintentar.');
        }
    }

    private function readPdf(Quote|WorkOrder $document, string $revision, bool $confirmedLegacyPdf): string
    {
        try {
            return DB::transaction(function () use ($document, $revision, $confirmedLegacyPdf): string {
                $current = $document->newQuery()->lockForUpdate()->findOrFail($document->id);
                abort_if($current instanceof WorkOrder && $current->status !== WorkOrder::SIGNED, 409, 'Firma el parte antes de enviarlo.');

                $key = $current->pdf_s3_key;
                if ($key === null) {
                    $this->fail(404, 'DOCUMENT_PDF_MISSING', 'El documento todavía no tiene PDF.');
                }
                abort_unless(hash_equals(hash('sha256', $key), $revision), 409,
                    'El PDF ha cambiado. Vuelve a abrir el documento para revisar el PDF actual.');

                $current->load(['client' => fn ($client) => $client->sharedLock()]);
                if ($current instanceof Quote) {
                    $current->load(['user.businessProfile' => fn ($profile) => $profile->sharedLock()]);
                }
                $review = self::review($current);
                if ($review['stale']) {
                    $this->fail(409, 'QUOTE_PDF_STALE',
                        'Los datos del PDF han cambiado o el archivo es anterior a su registro. Regenera y revisa el PDF antes de enviarlo.');
                }
                abort_unless($review['documented_client'] !== null || $confirmedLegacyPdf, 409,
                    'Abre el PDF histórico y confirma a quién corresponde antes de enviarlo.');

                $pdf = $this->storage->get($key);
                if (! str_starts_with($pdf, '%PDF-')) {
                    $this->fail(503, 'DOCUMENT_EMAIL_NOT_ATTEMPTED', 'El PDF no está disponible para adjuntarlo.');
                }

                return $pdf;
            });
        } catch (UnableToReadFile $exception) {
            report($exception);
            $this->fail(503, 'DOCUMENT_EMAIL_NOT_ATTEMPTED', 'El PDF no está disponible para adjuntarlo.');
        }
    }

    private function fail(int $status, string $code, string $message): never
    {
        throw new HttpResponseException(response()->json(compact('message', 'code'), $status));
    }

    private static function enabled(): bool
    {
        return (bool) config('partepro.document_email_enabled') && config('mail.default') === 'smtp';
    }
}
