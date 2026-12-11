<?php

use App\Services\S3StorageService;
use Illuminate\Support\Facades\DB;
use Illuminate\Foundation\Inspiring;
use Illuminate\Support\Facades\Artisan;

Artisan::command('partepro:clean-storage', function (S3StorageService $storage) {
    foreach (DB::table('pending_s3_deletions')->lazyById() as $row) {
        $storage->finishDeletion($row->id);
    }
});

Artisan::command('inspire', function () {
    $this->comment(Inspiring::quote());
})->purpose('Display an inspiring quote');
