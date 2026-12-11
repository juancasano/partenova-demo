<?php

namespace App\Http\Resources;

use App\Services\S3StorageService;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

class BusinessProfileResource extends JsonResource
{
    public function toArray(Request $request): array
    {
        return [
            'business_name' => $this->business_name,
            'tax_id' => $this->tax_id,
            'address' => $this->address,
            'phone' => $this->phone,
            'email' => $this->email,
            'default_tax_rate' => (int) $this->default_tax_rate,
            'default_irpf_rate' => (int) $this->default_irpf_rate,
            'legal_footer' => $this->legal_footer,
            'logo_url' => $this->logo_s3_key === null
                ? null
                : app(S3StorageService::class)->temporaryUrl($this->logo_s3_key),
        ];
    }
}
