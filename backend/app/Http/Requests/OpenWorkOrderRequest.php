<?php

namespace App\Http\Requests;

use App\Models\WorkOrder;
use Illuminate\Foundation\Http\FormRequest;

abstract class OpenWorkOrderRequest extends FormRequest
{
    public function authorize(): bool
    {
        $order = $this->route('workOrder');

        if ($order instanceof WorkOrder) {
            $order->ensureOpen();
        }

        return true;
    }
}
