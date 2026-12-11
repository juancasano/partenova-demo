<?php

namespace App\Http\Requests;

use Illuminate\Foundation\Http\FormRequest;

class SendDocumentEmailRequest extends FormRequest
{
    public function rules(): array
    {
        return [
            'recipient' => ['required', 'email', 'max:255'],
            'revision' => ['required', 'string', 'regex:/\A[a-f0-9]{64}\z/'],
            'request_id' => ['required', 'uuid'],
            'confirmed_legacy_pdf' => ['sometimes', 'boolean'],
            'send_another' => ['sometimes', 'boolean'],
        ];
    }

    public function attributes(): array
    {
        return ['recipient' => 'correo del destinatario'];
    }
}
