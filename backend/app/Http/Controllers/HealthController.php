<?php

namespace App\Http\Controllers;

use Illuminate\Http\JsonResponse;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use Throwable;

class HealthController extends Controller
{
    public function __invoke(): JsonResponse
    {
        $db = 'ok';
        $s3 = 'ok';

        try {
            DB::selectOne('SELECT 1');
        } catch (Throwable $exception) {
            report($exception);
            $db = 'error';
        }

        try {
            Storage::disk('s3')->getClient()->headBucket([
                'Bucket' => config('filesystems.disks.s3.bucket'),
            ]);
        } catch (Throwable $exception) {
            report($exception);
            $s3 = 'error';
        }

        $healthy = $db === 'ok' && $s3 === 'ok';

        return response()->json([
            'status' => $healthy ? 'ok' : 'error',
            'db' => $db,
            's3' => $s3,
        ], $healthy ? 200 : 503);
    }
}
