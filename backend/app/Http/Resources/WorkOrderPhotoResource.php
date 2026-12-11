<?php

namespace App\Http\Resources;

use App\Services\S3StorageService;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

class WorkOrderPhotoResource extends JsonResource
{
    public function toArray(Request $request): array
    {
        return [
            'id' => $this->id,
            'phase' => $this->phase,
            'caption' => $this->caption,
            'mime_type' => $this->mime_type,
            'size_bytes' => $this->size_bytes,
            'url' => app(S3StorageService::class)->temporaryUrl($this->s3_key),
        ];
    }
}
