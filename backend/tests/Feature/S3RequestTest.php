<?php

namespace Tests\Feature;

use App\Services\S3StorageService;
use GuzzleHttp\Promise\Create;
use GuzzleHttp\Psr7\Response;
use Illuminate\Support\Facades\Storage;
use Psr\Http\Message\RequestInterface;
use Tests\TestCase;

class S3RequestTest extends TestCase
{
    public function test_upload_omits_acl_for_bucket_owner_enforced(): void
    {
        $request = null;
        $config = [
            'driver' => 's3',
            'region' => 'eu-north-1',
            'bucket' => 'partepro-fixture',
            'key' => 'fixture',
            'secret' => 'fixture',
            'http_handler' => function (RequestInterface $sent) use (&$request) {
                $request = $sent;

                return Create::promiseFor(new Response(200));
            },
        ];
        config(['filesystems.disks.s3' => $config]);
        Storage::set('s3', Storage::build($config));

        app(S3StorageService::class)->put('fixture.pdf', '%PDF-', 'application/pdf');

        $this->assertSame('PUT', $request->getMethod());
        $this->assertFalse($request->hasHeader('x-amz-acl'));
        $this->assertSame('application/pdf', $request->getHeaderLine('Content-Type'));
    }
}
