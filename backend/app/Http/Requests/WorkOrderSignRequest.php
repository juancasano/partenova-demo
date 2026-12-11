<?php

namespace App\Http\Requests;

use App\Services\ImageSanitizer;
use Illuminate\Validation\ValidationException;

class WorkOrderSignRequest extends OpenWorkOrderRequest
{
    protected function prepareForValidation(): void
    {
        if (! $this->has('signature') && $this->has('signature_base64')) {
            $this->merge(['signature' => $this->input('signature_base64')]);
        }
    }

    public function rules(): array
    {
        return [
            'signed_by_name' => ['required', 'string', 'max:255'],
            'signing_revision' => ['required', 'string', 'regex:/\A[a-f0-9]{64}\z/'],
            'signature' => $this->hasFile('signature')
                ? ['required', 'file', 'mimetypes:image/png', 'max:500']
                : ['required', 'string', 'max:682690'],
        ];
    }

    public function signatureBytes(): string
    {
        if ($this->hasFile('signature')) {
            return $this->file('signature')->getContent();
        }

        $payload = $this->validated('signature');
        $payload = str_starts_with($payload, 'data:image/png;base64,')
            ? substr($payload, strlen('data:image/png;base64,'))
            : $payload;
        $bytes = base64_decode($payload, true);

        if ($bytes === false || $bytes === '' || strlen($bytes) > ImageSanitizer::MAX_SIGNATURE_BYTES) {
            throw ValidationException::withMessages(['signature' => 'La firma debe ser un PNG válido de hasta 500 KB.']);
        }

        return $bytes;
    }
}
