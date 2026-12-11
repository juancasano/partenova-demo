<?php

namespace App\Http\Resources;

use App\Models\WorkOrder;
use App\Services\DocumentEmailService;
use App\Services\S3StorageService;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;
use Illuminate\Support\Arr;

class WorkOrderResource extends JsonResource
{
    public function toArray(Request $request): array
    {
        $issuer = $this->relationLoaded('photos') && $this->status === WorkOrder::OPEN
            ? $this->signingIssuer()
            : null;

        return [
            'id' => $this->id,
            'client_id' => $this->client_id,
            'client' => new ClientResource($this->whenLoaded('client')),
            'quote_id' => $this->quote_id,
            'number' => $this->number,
            'status' => $this->status,
            'work_date' => $this->work_date->toDateString(),
            'summary' => $this->summary,
            'subtotal_cents' => $this->subtotal_cents,
            'tax_cents' => $this->tax_cents,
            'irpf_rate' => $this->irpf_rate,
            'irpf_cents' => $this->irpf_cents,
            'total_cents' => $this->total_cents,
            'signed_by_name' => $this->signed_by_name,
            'signed_at' => $this->signed_at?->toISOString(),
            'signing_revision' => $this->when($issuer !== null, fn () => $this->signingRevision($issuer)),
            'signing_issuer' => $this->when($issuer !== null, fn () => Arr::except($issuer, 'logo_s3_key') + [
                'logo_url' => $issuer['logo_s3_key'] === null
                    ? null
                    : app(S3StorageService::class)->temporaryUrl($issuer['logo_s3_key']),
            ]),
            'signature_url' => $this->whenLoaded('photos', fn () => $this->signature_s3_key === null
                ? null
                : app(S3StorageService::class)->temporaryUrl($this->signature_s3_key)),
            'has_pdf' => $this->pdf_s3_key !== null,
            'email_revision' => DocumentEmailService::revision($this->pdf_s3_key),
            'email_review' => $this->whenLoaded('client', fn () => DocumentEmailService::review($this->resource)),
            'items' => QuoteItemResource::collection($this->whenLoaded('items')),
            'photos' => WorkOrderPhotoResource::collection($this->whenLoaded('photos')),
        ];
    }
}
