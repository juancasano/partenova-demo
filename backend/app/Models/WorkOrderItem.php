<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Model;

#[Fillable(['description', 'quantity', 'unit_price_cents', 'tax_rate', 'position'])]
class WorkOrderItem extends Model
{
    public $timestamps = false;

    protected function casts(): array
    {
        return [
            'quantity' => 'decimal:2',
            'unit_price_cents' => 'integer',
            'tax_rate' => 'integer',
            'position' => 'integer',
        ];
    }
}
