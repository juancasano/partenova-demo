<?php

namespace App\Http\Requests;

use App\Services\QuoteCalculator;
use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Rule;

class QuoteRequest extends FormRequest
{
    public function rules(): array
    {
        return [
            'client_id' => ['required', 'integer', Rule::exists('clients', 'id')],
            'issue_date' => ['bail', 'required', 'date_format:Y-m-d', 'after_or_equal:2000-01-01', 'before_or_equal:2100-12-31'],
            'valid_until' => ['nullable', 'date_format:Y-m-d', 'after_or_equal:issue_date'],
            'notes' => ['nullable', 'string', 'max:10000'],
            'irpf_rate' => ['nullable', 'integer', 'between:0,30'],
            'items' => ['required', 'array', 'list', 'max:200'],
            'items.*' => ['required', 'array'],
            'items.*.description' => ['required', 'string', 'max:10000'],
            'items.*.quantity' => ['required', 'numeric', 'decimal:0,2', 'between:0.01,99999999.99'],
            'items.*.unit_price_cents' => ['required', 'integer', 'between:0,'.QuoteCalculator::MAX_CENTS],
            'items.*.tax_rate' => ['required', 'integer', Rule::in([0, 4, 10, 21])],
            'items.*.position' => ['sometimes', 'integer', 'between:0,4294967295'],
        ];
    }
}
