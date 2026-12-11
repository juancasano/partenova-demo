<?php

namespace App\Http\Resources;

use App\Services\DocumentEmailService;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

class QuoteResource extends JsonResource
{
    public function toArray(Request $request): array
    {
        return [
            'id' => $this->id,
            'client_id' => $this->client_id,
            'client' => new ClientResource($this->whenLoaded('client')),
            'number' => $this->number,
            'status' => $this->status->value,
            'issue_date' => $this->issue_date->toDateString(),
            'valid_until' => $this->valid_until?->toDateString(),
            'subtotal_cents' => $this->subtotal_cents,
            'tax_cents' => $this->tax_cents,
            'irpf_rate' => $this->irpf_rate,
            'irpf_cents' => $this->irpf_cents,
            'total_cents' => $this->total_cents,
            'notes' => $this->notes,
            'acceptance_revision' => $this->whenLoaded('items', fn () => $this->acceptanceRevision()),
            'has_pdf' => $this->pdf_s3_key !== null,
            'pdf_stale' => $this->whenLoaded('items', fn () => $this->resource->pdfIsStale()),
            'email_revision' => DocumentEmailService::revision($this->pdf_s3_key),
            'email_review' => $this->whenLoaded('client', fn () => DocumentEmailService::review($this->resource)),
            'work_order_id' => $this->workOrder?->id,
            'items' => QuoteItemResource::collection($this->whenLoaded('items')),
        ];
    }
}
