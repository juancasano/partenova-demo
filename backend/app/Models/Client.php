<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Model;

#[Fillable(['name', 'tax_id', 'phone', 'email', 'address', 'notes'])]
class Client extends Model {}
