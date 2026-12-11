<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

#[Fillable([
    'client_id', 'quote_id', 'number', 'work_date', 'summary',
    'subtotal_cents', 'tax_cents', 'irpf_rate', 'irpf_cents', 'total_cents',
])]
class WorkOrder extends Model
{
    public const OPEN = 'open';

    public const SIGNED = 'signed';

    protected $attributes = ['status' => self::OPEN, 'irpf_rate' => 0, 'irpf_cents' => 0];

    public function items(): HasMany
    {
        return $this->hasMany(WorkOrderItem::class)->orderBy('position')->orderBy('id');
    }

    public function photos(): HasMany
    {
        return $this->hasMany(WorkOrderPhoto::class)->orderBy('id');
    }

    public function client(): BelongsTo
    {
        return $this->belongsTo(Client::class);
    }

    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }

    public function storageDirectory(): string
    {
        return "users/{$this->user_id}/work-orders/{$this->id}";
    }

    public function pdfDirectory(): string
    {
        return $this->storageDirectory().'/pdfs';
    }

    public function ensureOpen(): void
    {
        abort_unless($this->status === self::OPEN, 409, 'El parte firmado queda bloqueado para cambios.');
    }

    public function lockOpen(): self
    {
        $current = self::query()->lockForUpdate()->findOrFail($this->id);
        $current->ensureOpen();

        return $current;
    }

    public function signingIssuer(): array
    {
        $this->loadMissing('user.businessProfile');
        $profile = $this->user->businessProfile;

        return [
            'name' => $profile?->business_name ?? $this->user->name,
            'tax_id' => $profile?->tax_id,
            'address' => $profile?->address,
            'phone' => $profile?->phone,
            'email' => $profile?->email,
            'legal_footer' => $profile?->legal_footer,
            'logo_s3_key' => $profile?->logo_s3_key,
        ];
    }

    public function signingRevision(array $issuer): string
    {
        $this->loadMissing(['client', 'items', 'photos']);

        return hash('sha256', json_encode([
            $issuer,
            $this->only([
                'id', 'number', 'work_date', 'summary', 'quote_id', 'subtotal_cents', 'tax_cents',
                'irpf_rate', 'irpf_cents', 'total_cents',
            ]),
            $this->client->only(['id', 'name', 'tax_id', 'address', 'phone', 'email']),
            $this->items->map->only(['description', 'quantity', 'unit_price_cents', 'tax_rate', 'position'])->all(),
            $this->photos->map->only(['id', 'phase', 'caption', 's3_key', 'mime_type'])->all(),
        ], JSON_THROW_ON_ERROR));
    }

    protected function casts(): array
    {
        return [
            'work_date' => 'date',
            'signed_at' => 'datetime',
            'subtotal_cents' => 'integer',
            'tax_cents' => 'integer',
            'irpf_rate' => 'integer',
            'irpf_cents' => 'integer',
            'total_cents' => 'integer',
            'pdf_client_snapshot' => 'array',
        ];
    }
}
