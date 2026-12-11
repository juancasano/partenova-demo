<?php

namespace App\Http\Requests;

use App\Models\WorkOrderPhoto;
use Illuminate\Validation\Rule;

class WorkOrderPhotoRequest extends OpenWorkOrderRequest
{
    public function rules(): array
    {
        return [
            'photo' => ['required', 'file', 'mimetypes:image/jpeg,image/png,image/webp', 'max:5120'],
            'phase' => ['required', Rule::in(array_keys(WorkOrderPhoto::PHASES))],
            'caption' => ['nullable', 'string', 'max:255'],
        ];
    }
}
