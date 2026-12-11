<?php

namespace Tests\Feature;

use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Exceptions;
use RuntimeException;
use Tests\TestCase;

class HealthTest extends TestCase
{
    public function test_health_checks_the_test_database_and_the_local_s3_bucket(): void
    {
        $this->assertSame('partepro_test', DB::connection()->getDatabaseName());

        $this->getJson('/api/v1/health')
            ->assertOk()
            ->assertExactJson(['status' => 'ok', 'db' => 'ok', 's3' => 'ok']);
    }

    public function test_health_reports_a_database_failure(): void
    {
        Exceptions::fake();
        DB::shouldReceive('selectOne')->once()->with('SELECT 1')
            ->andThrow(new RuntimeException('MariaDB no disponible'));

        $this->getJson('/api/v1/health')
            ->assertServiceUnavailable()
            ->assertExactJson(['status' => 'error', 'db' => 'error', 's3' => 'ok']);
    }

    public function test_health_reports_a_missing_s3_bucket(): void
    {
        Exceptions::fake();
        config(['filesystems.disks.s3.bucket' => 'partepro-health-test-nonexistent']);

        $this->getJson('/api/v1/health')
            ->assertServiceUnavailable()
            ->assertExactJson(['status' => 'error', 'db' => 'ok', 's3' => 'error']);
    }
}
