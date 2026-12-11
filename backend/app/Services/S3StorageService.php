<?php

namespace App\Services;

use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;

class S3StorageService
{
    public function put(string $key, mixed $contents, string $contentType): void
    {
        $disk = Storage::disk('s3');

        if (! $disk instanceof \Illuminate\Filesystem\AwsS3V3Adapter) {
            $disk->put($key, $contents, ['ContentType' => $contentType]);

            return;
        }

        $disk->getClient()->putObject([
            'Bucket' => config('filesystems.disks.s3.bucket'),
            'Key' => $key,
            'Body' => $contents,
            'ContentType' => $contentType,
        ]);
    }

    public function delete(string $key): void
    {
        Storage::disk('s3')->delete($key);
    }

    public function deleteDirectory(string $directory): void
    {
        Storage::disk('s3')->deleteDirectory($directory);
    }

    public function queueDeletion(?string $path, bool $directory = false): void
    {
        if ($path === null) {
            return;
        }

        $id = DB::table('pending_s3_deletions')->insertGetId(compact('path', 'directory'));
        DB::afterCommit(fn () => rescue(fn () => $this->finishDeletion($id)));
    }

    public function finishDeletion(int $id): void
    {
        $row = DB::table('pending_s3_deletions')->find($id);
        if ($row === null) {
            return;
        }

        if ($row->directory) {
            $this->deleteDirectory($row->path);
        } else {
            $this->delete($row->path);
        }

        DB::table('pending_s3_deletions')->where('id', $id)->delete();
    }

    public function get(string $key): string
    {
        return Storage::disk('s3')->get($key);
    }

    public function deleteOtherObjects(string $directory, ?string $keep): void
    {
        $disk = Storage::disk('s3');

        // El llamador mantiene el bloqueo del registro al limpiar restos de otros intentos.
        foreach ($disk->files($directory) as $key) {
            if ($key !== $keep) {
                $disk->delete($key);
            }
        }
    }

    public function temporaryUrl(string $key): string
    {
        $endpoint = config('filesystems.s3_public_endpoint');
        $disk = $endpoint
            ? Storage::build(array_replace(config('filesystems.disks.s3'), ['endpoint' => $endpoint]))
            : Storage::disk('s3');

        return $disk->temporaryUrl($key, now()->addMinutes(10));
    }
}
