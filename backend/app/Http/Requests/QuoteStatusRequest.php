<?php

namespace App\Http\Requests;

use App\Enums\QuoteStatus;
use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Rule;

class QuoteStatusRequest extends FormRequest
{
    public function rules(): array
    {
        return [
            'status' => ['required', Rule::enum(QuoteStatus::class)],
            'acceptance_revision' => ['bail', 'required_if:status,accepted', 'nullable', 'string', 'regex:/\A[a-f0-9]{64}\z/'],
        ];
    }

    public function messages(): array
    {
        return [
            'acceptance_revision.required_if' => 'Abre el presupuesto con la versión actualizada de ParteNova para aceptarlo.',
        ];
    }
}
