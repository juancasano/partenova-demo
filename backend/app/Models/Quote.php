<?php

namespace App\Models;

use App\Enums\QuoteStatus;
use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Database\Eloquent\Relations\HasOne;

#[Fillable([
    'client_id', 'number', 'status', 'issue_date', 'valid_until', 'notes',
    'subtotal_cents', 'tax_cents', 'irpf_rate', 'irpf_cents', 'total_cents',
])]
class Quote extends Model
{
    protected $attributes = ['status' => 'draft', 'irpf_rate' => 0, 'irpf_cents' => 0];

    public function items(): HasMany
    {
        return $this->hasMany(QuoteItem::class)->orderBy('position')->orderBy('id');
    }

    public function client(): BelongsTo
    {
        return $this->belongsTo(Client::class);
    }

    public function workOrder(): HasOne
    {
        return $this->hasOne(WorkOrder::class);
    }

    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }

    public function pdfDirectory(): string
    {
        return "users/{$this->user_id}/quotes/{$this->id}";
    }

    public function pdfContextRevision(): string
    {
        $this->loadMissing(['client', 'user.businessProfile']);
        $profile = $this->user->businessProfile;

        return hash('sha256', json_encode([
            $this->client->only(['id', 'name', 'tax_id', 'address', 'phone', 'email']),
            [
                $profile?->business_name ?? $this->user->name,
                $profile?->tax_id,
                $profile?->address,
                $profile?->phone,
                $profile?->email,
                $profile?->legal_footer,
                $profile?->logo_s3_key,
            ],
        ], JSON_THROW_ON_ERROR));
    }

    public function pdfIsStale(): bool
    {
        return $this->pdf_s3_key !== null
            && ! $this->pdfIsHistorical()
            && ($this->pdf_context_revision === null
                || ! hash_equals($this->pdf_context_revision, $this->pdfContextRevision()));
    }

    public function pdfIsHistorical(): bool
    {
        return $this->status === QuoteStatus::Rejected
            || $this->loadMissing('workOrder:id,quote_id')->workOrder !== null;
    }

    public function acceptanceRevision(): string
    {
        $this->loadMissing('items');

        return hash('sha256', json_encode([
            $this->only([
                'id', 'client_id', 'number', 'status', 'issue_date', 'valid_until', 'notes',
                'subtotal_cents', 'tax_cents', 'irpf_rate', 'irpf_cents', 'total_cents',
            ]),
            $this->items->map->only([
                'id', 'description', 'quantity', 'unit_price_cents', 'tax_rate', 'position',
            ])->all(),
        ], JSON_THROW_ON_ERROR));
    }

    protected function casts(): array
    {
        return [
            'status' => QuoteStatus::class,
            'issue_date' => 'date',
            'valid_until' => 'date',
            'subtotal_cents' => 'integer',
            'tax_cents' => 'integer',
            'irpf_rate' => 'integer',
            'irpf_cents' => 'integer',
            'total_cents' => 'integer',
            'pdf_client_snapshot' => 'array',
        ];
    }
}
