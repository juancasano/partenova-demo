<?php

namespace App\Http\Controllers;

use App\Http\Requests\WorkOrderPhotoRequest;
use App\Http\Requests\WorkOrderSignRequest;
use App\Http\Resources\WorkOrderPhotoResource;
use App\Http\Resources\WorkOrderResource;
use App\Models\WorkOrder;
use App\Models\WorkOrderPhoto;
use App\Services\ImageSanitizer;
use App\Services\PdfService;
use App\Services\S3StorageService;
use Illuminate\Http\Exceptions\HttpResponseException;
use Illuminate\Http\JsonResponse;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;
use Throwable;

class WorkOrderMediaController extends Controller
{
    public function __construct(
        private ImageSanitizer $images,
        private S3StorageService $storage,
    ) {}

    public function storePhoto(WorkOrderPhotoRequest $request, WorkOrder $workOrder): JsonResponse
    {
        $contents = $this->images->photoJpeg($request->file('photo'));
        $key = $workOrder->storageDirectory().'/photos/'.Str::uuid().'.jpg';
        $attemptedUpload = false;

        try {
            $photo = DB::transaction(function () use ($request, $workOrder, $contents, $key, &$attemptedUpload): WorkOrderPhoto {
                $current = $workOrder->lockOpen();
                $limit = (int) config('partepro.max_work_order_photos');

                if ($current->photos()->count() >= $limit) {
                    throw ValidationException::withMessages(['photo' => "El parte admite hasta {$limit} fotos."]);
                }

                $attemptedUpload = true;
                $this->storage->put($key, $contents, 'image/jpeg');

                return $current->photos()->create([
                    'phase' => $request->validated('phase'),
                    'caption' => $request->validated('caption'),
                    's3_key' => $key,
                    'mime_type' => 'image/jpeg',
                    'size_bytes' => strlen($contents),
                ]);
            });
        } catch (Throwable $exception) {
            if ($attemptedUpload) {
                rescue(fn () => $this->storage->delete($key));
            }

            throw $exception;
        }

        return (new WorkOrderPhotoResource($photo))->response()->setStatusCode(201);
    }

    public function deletePhoto(WorkOrder $workOrder, string $photoId): JsonResponse
    {
        DB::transaction(function () use ($workOrder, $photoId): void {
            $photo = $workOrder->lockOpen()->photos()->findOrFail($photoId);
            $photo->delete();
            $this->storage->queueDeletion($photo->s3_key);
        });

        return response()->json(['data' => ['message' => 'Foto eliminada.']]);
    }

    public function sign(WorkOrderSignRequest $request, WorkOrder $workOrder, PdfService $pdf): WorkOrderResource
    {
        $contents = $this->images->signaturePng($request->signatureBytes());
        $key = $workOrder->storageDirectory().'/signatures/'.Str::uuid().'.png';
        $attemptedUpload = false;

        try {
            $pdfKey = null;
            $current = DB::transaction(function () use ($request, $workOrder, $contents, $key, $pdf, &$pdfKey, &$attemptedUpload): WorkOrder {
                $current = $workOrder->lockOpen();
                $current->load([
                    'client' => fn ($client) => $client->sharedLock(),
                    'user' => fn ($user) => $user->sharedLock(),
                    'user.businessProfile' => fn ($profile) => $profile->sharedLock(),
                    'items',
                    'photos',
                ]);
                $issuer = $current->signingIssuer();

                if (! hash_equals($current->signingRevision($issuer), $request->validated('signing_revision'))) {
                    throw new HttpResponseException(response()->json([
                        'message' => 'El parte ha cambiado. Revisa la versión actualizada antes de firmar.',
                        'code' => 'WORK_ORDER_REVISION_MISMATCH',
                    ], 409));
                }

                $attemptedUpload = true;
                $this->storage->put($key, $contents, 'image/png');

                $current->forceFill([
                    'status' => WorkOrder::SIGNED,
                    'signature_s3_key' => $key,
                    'signed_by_name' => $request->validated('signed_by_name'),
                    'signed_at' => now(),
                ])->save();

                $pdfKey = $pdf->store($current, $issuer);

                return $current->refresh();
            });
        } catch (Throwable $exception) {
            if ($pdfKey !== null) {
                rescue(fn () => $this->storage->delete($pdfKey));
            }

            if ($attemptedUpload) {
                rescue(fn () => $this->storage->delete($key));
            }

            throw $exception;
        }

        return new WorkOrderResource($current->load(['client', 'items', 'photos']));
    }
}
