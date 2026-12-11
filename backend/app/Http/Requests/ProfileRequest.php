<?php

namespace App\Http\Requests;

use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Rule;

class ProfileRequest extends FormRequest
{
    public function rules(): array
    {
        return [
            'business_name' => ['nullable', 'string', 'max:255'],
            'tax_id' => ['nullable', 'string', 'max:32'],
            'address' => ['nullable', 'string', 'max:255'],
            'phone' => ['nullable', 'string', 'max:32'],
            'email' => ['nullable', 'email', 'max:255'],
            'default_tax_rate' => ['sometimes', 'required', 'integer', Rule::in([0, 4, 10, 21])],
            'default_irpf_rate' => ['sometimes', 'required', 'integer', 'between:0,30'],
            'legal_footer' => ['nullable', 'string', 'max:10000'],
        ];
    }
}
