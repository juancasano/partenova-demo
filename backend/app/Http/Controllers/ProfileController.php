<?php

namespace App\Http\Controllers;

use App\Http\Requests\LogoRequest;
use App\Http\Requests\ProfileRequest;
use App\Http\Resources\BusinessProfileResource;
use App\Models\BusinessProfile;
use App\Models\User;
use App\Services\ImageSanitizer;
use App\Services\S3StorageService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Throwable;

class ProfileController extends Controller
{
    public function show(Request $request): JsonResponse
    {
        return (new BusinessProfileResource($this->profile($request->user())))->response()->setStatusCode(200);
    }

    public function update(ProfileRequest $request): JsonResponse
    {
        $profile = $this->profile($request->user());
        $profile->update($request->validated());

        return (new BusinessProfileResource($profile->refresh()))->response()->setStatusCode(200);
    }

    public function uploadLogo(LogoRequest $request, ImageSanitizer $images, S3StorageService $storage): BusinessProfileResource
    {
        $contents = $images->logoPng($request->file('logo'));

        return $this->replaceLogo($this->profile($request->user()), $storage, $contents);
    }

    public function deleteLogo(Request $request, S3StorageService $storage): BusinessProfileResource
    {
        return $this->replaceLogo($this->profile($request->user()), $storage, null);
    }

    private function profile(User $user): BusinessProfile
    {
        return $user->businessProfile()->firstOrCreate();
    }

    private function replaceLogo(BusinessProfile $profile, S3StorageService $storage, ?string $contents): BusinessProfileResource
    {
        $directory = "users/{$profile->user_id}/logos";
        $newKey = $contents === null ? null : $directory.'/'.Str::uuid().'.png';

        try {
            $current = DB::transaction(function () use ($profile, $storage, $directory, $newKey, $contents): BusinessProfile {
                $current = BusinessProfile::query()->lockForUpdate()->findOrFail($profile->getKey());
                $previousKey = $current->logo_s3_key;
                $storage->deleteOtherObjects($directory, $previousKey);

                if ($newKey !== null) {
                    $storage->put($newKey, $contents, 'image/png');
                }

                $current->forceFill(['logo_s3_key' => $newKey])->save();

                $storage->queueDeletion($previousKey);

                return $current;
            });
        } catch (Throwable $exception) {
            if ($newKey !== null) {
                rescue(fn () => $storage->delete($newKey));
            }

            throw $exception;
        }

        return new BusinessProfileResource($current);
    }
}
