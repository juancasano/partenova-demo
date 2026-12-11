<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Model;

#[Fillable(['phase', 'caption', 's3_key', 'mime_type', 'size_bytes'])]
class WorkOrderPhoto extends Model
{
    public const PHASES = [
        'before' => 'Antes',
        'during' => 'Durante',
        'after' => 'Después',
    ];

    protected function casts(): array
    {
        return ['size_bytes' => 'integer'];
    }
}
