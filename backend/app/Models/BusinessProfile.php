<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Model;

#[Fillable([
    'business_name', 'tax_id', 'address', 'phone', 'email',
    'default_tax_rate', 'default_irpf_rate', 'legal_footer',
])]
class BusinessProfile extends Model
{
    protected $attributes = ['default_tax_rate' => 21, 'default_irpf_rate' => 0];
}
