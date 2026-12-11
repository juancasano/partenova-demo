<?php

namespace Tests\Feature;

use App\Models\Client;
use App\Models\User;
use App\Models\WorkOrder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Storage;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

class WorkOrderTest extends TestCase
{
    use RefreshDatabase;

    public function test_a_quote_can_only_be_converted_when_accepted_and_only_once(): void
    {
        $this->travelTo(Carbon::parse('2026-12-31 23:10', 'UTC'));
        Storage::fake('s3');
        $user = User::factory()->create();
        $client = $user->clients()->create(['name' => 'Comunidad Bosc']);
        Sanctum::actingAs($user);
        config(['partepro.enforce_plan_limits' => true, 'partepro.free_work_orders_per_month' => 1]);

        $quoteData = [
            'client_id' => $client->id,
            'issue_date' => now()->toDateString(),
            'irpf_rate' => 7,
            'items' => $this->payload($client)['items'],
        ];
        $quote = $this->postJson('/api/v1/quotes', $quoteData)->assertCreated()->json('data');
        $quotePath = '/api/v1/quotes/'.$quote['id'];
        $convertPath = $quotePath.'/convert-to-work-order';

        $this->postJson($convertPath)->assertUnprocessable()->assertJsonValidationErrors('quote');
        $this->patchJson($quotePath.'/status', [
            'status' => 'accepted',
            'acceptance_revision' => $quote['acceptance_revision'],
        ])->assertOk();

        $part = $this->postJson($convertPath)->assertCreated()
            ->assertJsonPath('data.number', 'PAR-2027-0001')
            ->assertJsonPath('data.work_date', '2027-01-01')
            ->assertJsonPath('data.client_id', $client->id)
            ->assertJsonPath('data.quote_id', $quote['id'])
            ->assertJsonPath('data.status', 'open')
            ->assertJsonPath('data.irpf_rate', $quote['irpf_rate'])
            ->assertJsonPath('data.total_cents', $quote['total_cents'])
            ->assertJsonPath('data.items.0.description', $quote['items'][0]['description'])
            ->json('data');

        $this->postJson($convertPath)->assertConflict()->assertJsonPath('work_order_id', $part['id']);
        $this->getJson($quotePath)->assertOk()->assertJsonPath('data.work_order_id', $part['id']);
        $this->getJson('/api/v1/quotes')->assertOk()->assertJsonPath('data.0.work_order_id', $part['id']);
        $this->putJson($quotePath, $quoteData)->assertConflict();
        $this->deleteJson($quotePath)->assertConflict();
        $this->assertSame(1, WorkOrder::query()->where('quote_id', $quote['id'])->count());

        $this->postJson('/api/v1/work-orders', $this->payload($client))
            ->assertForbidden()->assertJsonPath('code', 'PLAN_LIMIT_REACHED');
        $this->deleteJson('/api/v1/work-orders/'.$part['id'])->assertOk();
        $this->postJson($convertPath)->assertForbidden()->assertJsonPath('code', 'PLAN_LIMIT_REACHED');
        $this->getJson('/api/v1/dashboard/summary')->assertOk()
            ->assertJsonPath('data.plan_usage.work_orders.used', 1)
            ->assertJsonPath('data.plan_usage.quotes.used', 1);

        Sanctum::actingAs(User::factory()->create());
        $this->postJson($convertPath)->assertForbidden();
    }

    public function test_open_orders_can_be_updated_and_removed_with_their_photos(): void
    {
        $disk = Storage::fake('s3');
        $user = User::factory()->create();
        $client = $user->clients()->create(['name' => 'Comunidad Bosc']);
        Sanctum::actingAs($user);

        $payload = $this->payload($client);
        $id = $this->postJson('/api/v1/work-orders', $payload + ['total_cents' => 1])->assertCreated()
            ->assertJsonPath('data.total_cents', 1288)->json('data.id');
        $path = "/api/v1/work-orders/{$id}";

        $payload['summary'] = 'Mantenimiento de la instalación';
        $this->putJson($path, $payload)->assertOk()->assertJsonPath('data.summary', $payload['summary']);
        $this->getJson('/api/v1/work-orders?status=open&search=instalaci%C3%B3n&client_id='.$client->id)
            ->assertOk()->assertJsonPath('meta.total', 1)->assertJsonPath('data.0.id', $id);
        $this->getJson('/api/v1/dashboard/summary')->assertOk()->assertJsonPath('data.work_orders_by_status.open', 1);
        $this->deleteJson('/api/v1/clients/'.$client->id)->assertConflict();

        $this->post($path.'/photos', ['photo' => UploadedFile::fake()->image('foto.png'), 'phase' => 'before'])
            ->assertCreated();
        $key = WorkOrder::query()->findOrFail($id)->photos()->firstOrFail()->s3_key;
        $disk->assertExists($key);

        $this->deleteJson($path)->assertOk();
        $disk->assertMissing($key);
        $this->getJson($path)->assertNotFound();
        $this->deleteJson('/api/v1/clients/'.$client->id)->assertOk();
    }

    public function test_photo_and_signature_validation_and_signed_order_immutability(): void
    {
        $disk = Storage::fake('s3');
        $user = User::factory()->create();
        $client = $user->clients()->create(['name' => 'Estudio Mar']);
        Sanctum::actingAs($user);
        $id = $this->postJson('/api/v1/work-orders', $this->payload($client))->assertCreated()->json('data.id');
        $path = "/api/v1/work-orders/{$id}";
        $order = WorkOrder::query()->findOrFail($id);

        $this->postJson($path.'/pdf')->assertConflict();
        $this->post($path.'/photos', ['photo' => UploadedFile::fake()->create('falsa.png', 1, 'text/plain'), 'phase' => 'before'])
            ->assertUnprocessable()->assertJsonValidationErrors('photo');
        $this->post($path.'/photos', ['photo' => UploadedFile::fake()->image('grande.png')->size(5121), 'phase' => 'before'])
            ->assertUnprocessable()->assertJsonValidationErrors('photo');
        $this->post($path.'/photos', ['photo' => UploadedFile::fake()->image('foto.png'), 'phase' => 'unknown'])
            ->assertUnprocessable()->assertJsonValidationErrors('phase');

        $before = $this->post($path.'/photos', [
            'photo' => UploadedFile::fake()->image('antes.png', 2000, 100),
            'phase' => 'before',
            'caption' => 'Estado inicial',
        ])->assertCreated()->assertJsonPath('data.mime_type', 'image/jpeg')->json('data');

        $beforeKey = $order->photos()->findOrFail($before['id'])->s3_key;
        $this->assertStringStartsWith('http://localhost:4566/', $before['url']);
        $dimensions = getimagesizefromstring($disk->get($beforeKey));
        $this->assertSame([1600, 80, IMAGETYPE_JPEG], array_slice($dimensions, 0, 3));

        $during = $this->post($path.'/photos', ['photo' => UploadedFile::fake()->image('durante.png'), 'phase' => 'during'])
            ->assertCreated()->json('data');
        $duringKey = $order->photos()->findOrFail($during['id'])->s3_key;
        $this->deleteJson($path.'/photos/'.$during['id'])->assertOk();
        $disk->assertMissing($duringKey);

        $this->assertSame(12, config('partepro.max_work_order_photos'));
        config(['partepro.max_work_order_photos' => 1]);
        $this->post($path.'/photos', ['photo' => UploadedFile::fake()->image('despues.png'), 'phase' => 'after'])
            ->assertUnprocessable()->assertJsonValidationErrors('photo');

        $revision = $this->getJson($path)->assertOk()->json('data.signing_revision');
        $this->postJson($path.'/sign', [
            'signed_by_name' => 'Aina Soler',
            'signing_revision' => $revision,
            'signature' => '%%%%',
        ])
            ->assertUnprocessable()->assertJsonValidationErrors('signature');
        $this->postJson($path.'/sign', [
            'signed_by_name' => 'Aina Soler',
            'signing_revision' => $revision,
            'signature' => base64_encode(UploadedFile::fake()->image('firma.jpg')->getContent()),
        ])->assertUnprocessable()->assertJsonValidationErrors('signature');

        $signed = $this->postJson($path.'/sign', [
            'signed_by_name' => 'Aina Soler',
            'signing_revision' => $revision,
            'signature' => 'data:image/png;base64,'.base64_encode(UploadedFile::fake()->image('firma.png')->getContent()),
        ])->assertOk()->assertJsonPath('data.status', 'signed')
            ->assertJsonPath('data.signed_by_name', 'Aina Soler')->json('data');

        $this->assertNotNull($signed['signed_at']);
        $this->assertStringStartsWith('http://localhost:4566/', $signed['signature_url']);
        $signatureKey = $order->refresh()->signature_s3_key;
        $disk->assertExists($signatureKey);

        $this->putJson($path, [])->assertConflict();
        $this->deleteJson($path)->assertConflict();
        $this->postJson($path.'/photos')->assertConflict();
        $this->deleteJson($path.'/photos/'.$before['id'])->assertConflict();
        $this->postJson($path.'/sign')->assertConflict();
        $this->getJson($path)->assertOk()->assertJsonCount(1, 'data.photos')
            ->assertJsonPath('data.signed_by_name', 'Aina Soler');
        $this->getJson('/api/v1/dashboard/summary')->assertOk()->assertJsonPath('data.work_orders_by_status.signed', 1);
        $disk->assertExists($beforeKey);

        $this->postJson($path.'/pdf')->assertOk()->assertJsonPath('expires_in', 600);
        $oldPdf = $order->refresh()->pdf_s3_key;
        $pdf = $disk->get($oldPdf);
        $this->assertStringStartsWith('%PDF-', $pdf);
        $this->assertGreaterThanOrEqual(2, preg_match_all('/\/Subtype\s*\/Image/', $pdf));

        $this->postJson($path.'/pdf')->assertOk();
        $this->getJson($path.'/pdf')->assertOk()->assertJsonPath('expires_in', 600);
        $this->assertSame($oldPdf, $order->refresh()->pdf_s3_key);
        $this->assertSame($pdf, $disk->get($oldPdf));
        $disk->assertExists($order->refresh()->pdf_s3_key);
        $disk->assertExists($signatureKey);
        $disk->assertExists($beforeKey);
    }

    public function test_foreign_orders_and_assets_return_403(): void
    {
        $owner = User::factory()->create();
        $client = $owner->clients()->create(['name' => 'Cliente del titular']);
        Sanctum::actingAs($owner);
        $id = $this->postJson('/api/v1/work-orders', $this->payload($client))->assertCreated()->json('data.id');
        $path = "/api/v1/work-orders/{$id}";

        Sanctum::actingAs(User::factory()->create());
        $this->getJson('/api/v1/work-orders')->assertOk()->assertJsonCount(0, 'data');
        $this->getJson($path)->assertForbidden();
        $this->putJson($path, [])->assertForbidden();
        $this->deleteJson($path)->assertForbidden();
        $this->postJson($path.'/photos')->assertForbidden();
        $this->deleteJson($path.'/photos/1')->assertForbidden();
        $this->postJson($path.'/sign')->assertForbidden();
        $this->getJson($path.'/pdf')->assertForbidden();
        $this->postJson($path.'/pdf')->assertForbidden();
        $this->postJson('/api/v1/work-orders', $this->payload($client))->assertForbidden();
    }

    public function test_signing_rejects_a_revision_with_stale_data_or_photos(): void
    {
        $disk = Storage::fake('s3');
        $user = User::factory()->create();
        $client = $user->clients()->create(['name' => 'Cliente de prueba']);
        Sanctum::actingAs($user);
        $payload = $this->payload($client);
        $id = $this->postJson('/api/v1/work-orders', $payload)->assertCreated()->json('data.id');
        $path = "/api/v1/work-orders/{$id}";
        $first = $this->getJson($path)->assertOk()->json('data.signing_revision');

        $payload['items'][0]['unit_price_cents'] = 2000;
        $this->putJson($path, $payload)->assertOk();
        $signature = [
            'signed_by_name' => 'Persona de prueba',
            'signature' => base64_encode(UploadedFile::fake()->image('firma.png')->getContent()),
        ];
        $this->postJson($path.'/sign', $signature + ['signing_revision' => $first])
            ->assertConflict()->assertJsonPath('code', 'WORK_ORDER_REVISION_MISMATCH');
        $second = $this->getJson($path)->assertOk()->json('data.signing_revision');
        $this->assertNotSame($first, $second);
        $this->postJson($path.'/sign', $signature)->assertUnprocessable()
            ->assertJsonValidationErrors('signing_revision');

        $photoId = $this->post($path.'/photos', [
            'phase' => 'after',
            'photo' => UploadedFile::fake()->image('foto.png'),
        ])->assertCreated()->json('data.id');
        $this->postJson($path.'/sign', $signature + ['signing_revision' => $second])
            ->assertConflict()->assertJsonPath('code', 'WORK_ORDER_REVISION_MISMATCH');
        $third = $this->getJson($path)->assertOk()->json('data.signing_revision');
        $this->assertNotSame($second, $third);
        $this->deleteJson($path.'/photos/'.$photoId)->assertOk();
        $this->postJson($path.'/sign', $signature + ['signing_revision' => $third])
            ->assertConflict()->assertJsonPath('code', 'WORK_ORDER_REVISION_MISMATCH');

        $client->update(['name' => 'Cliente actualizado']);
        $this->postJson($path.'/sign', $signature + ['signing_revision' => $second])
            ->assertConflict()->assertJsonPath('code', 'WORK_ORDER_REVISION_MISMATCH');
        $this->assertSame([], $disk->allFiles());
        $current = $this->getJson($path)->assertOk()->assertJsonPath('data.status', 'open')
            ->json('data.signing_revision');
        $this->postJson($path.'/sign', $signature + ['signing_revision' => $current])
            ->assertOk()->assertJsonPath('data.status', 'signed')
            ->assertJsonPath('data.items.0.unit_price_cents', 2000)
            ->assertJsonPath('data.has_pdf', true);
    }

    public function test_signing_revision_covers_the_issuer_footer_and_logo(): void
    {
        $disk = Storage::fake('s3');
        $user = User::factory()->create(['name' => 'Nombre alternativo']);
        $client = $user->clients()->create(['name' => 'Cliente de prueba']);
        Sanctum::actingAs($user);
        $id = $this->postJson('/api/v1/work-orders', $this->payload($client))->assertCreated()->json('data.id');
        $path = "/api/v1/work-orders/{$id}";
        $signature = [
            'signed_by_name' => 'Persona de prueba',
            'signature' => base64_encode(UploadedFile::fake()->image('firma.png')->getContent()),
        ];

        $revision = $this->getJson($path)->assertOk()
            ->assertJsonPath('data.signing_issuer.name', 'Nombre alternativo')->json('data.signing_revision');
        $this->putJson('/api/v1/profile', ['business_name' => 'Taller actualizado'])->assertOk();
        $this->postJson($path.'/sign', $signature + ['signing_revision' => $revision])
            ->assertConflict()->assertJsonPath('code', 'WORK_ORDER_REVISION_MISMATCH');
        $revision = $this->getJson($path)->assertOk()->assertJsonPath('data.status', 'open')
            ->assertJsonPath('data.signing_issuer.name', 'Taller actualizado')->json('data.signing_revision');

        $this->putJson('/api/v1/profile', ['legal_footer' => 'Condiciones revisadas'])->assertOk();
        $this->postJson($path.'/sign', $signature + ['signing_revision' => $revision])->assertConflict();
        $revision = $this->getJson($path)->assertOk()->assertJsonPath('data.status', 'open')
            ->assertJsonPath('data.signing_issuer.legal_footer', 'Condiciones revisadas')->json('data.signing_revision');

        $this->post('/api/v1/profile/logo', ['logo' => UploadedFile::fake()->image('logo.png')])->assertOk();
        $this->postJson($path.'/sign', $signature + ['signing_revision' => $revision])->assertConflict();
        $preview = $this->getJson($path)->assertOk()->assertJsonPath('data.status', 'open')->json('data');
        $this->assertNotEmpty($preview['signing_issuer']['logo_url']);

        $this->postJson($path.'/sign', $signature + ['signing_revision' => $preview['signing_revision']])
            ->assertOk()->assertJsonPath('data.status', 'signed')->assertJsonPath('data.has_pdf', true);
        $key = \App\Models\WorkOrder::findOrFail($id)->pdf_s3_key;
        $hash = hash('sha256', $disk->get($key));
        $this->putJson('/api/v1/profile', ['legal_footer' => 'Cambio posterior'])->assertOk();
        $this->postJson($path.'/pdf')->assertOk();
        $this->assertSame($hash, hash('sha256', $disk->get($key)));
    }

    public function test_signing_with_a_missing_photo_leaves_the_work_order_open(): void
    {
        $disk = Storage::fake('s3');
        $user = User::factory()->create();
        $client = $user->clients()->create(['name' => 'Cliente de prueba']);
        Sanctum::actingAs($user);

        $id = $this->postJson('/api/v1/work-orders', $this->payload($client))->assertCreated()->json('data.id');
        $path = "/api/v1/work-orders/{$id}";
        $order = WorkOrder::query()->findOrFail($id);
        $photoKey = $order->storageDirectory().'/photos/ausente.jpg';
        $photo = UploadedFile::fake()->image('foto.jpg')->getContent();
        $order->photos()->create([
            'phase' => 'before',
            's3_key' => $photoKey,
            'mime_type' => 'image/jpeg',
            'size_bytes' => strlen($photo),
        ]);
        $revision = $this->getJson($path)->assertOk()->json('data.signing_revision');
        $signature = [
            'signed_by_name' => 'Persona de prueba',
            'signature' => base64_encode(UploadedFile::fake()->image('firma.png')->getContent()),
            'signing_revision' => $revision,
        ];

        $this->postJson($path.'/sign', $signature)->assertServiceUnavailable()
            ->assertJsonPath('message', 'No se pudo generar el PDF porque uno de los archivos del documento no está disponible.');
        $this->assertSame(WorkOrder::OPEN, $order->refresh()->status);
        $this->assertNull($order->signature_s3_key);
        $this->assertNull($order->pdf_s3_key);
        $this->assertSame([], $disk->allFiles());

        $disk->put($photoKey, $photo);
        $this->postJson($path.'/sign', $signature)->assertOk()
            ->assertJsonPath('data.status', 'signed')->assertJsonPath('data.has_pdf', true);
    }

    public function test_multipart_signatures_and_the_free_plan_limit(): void
    {
        Storage::fake('s3');
        $user = User::factory()->create();
        $client = $user->clients()->create(['name' => 'Cliente de prueba']);
        Sanctum::actingAs($user);
        config(['partepro.enforce_plan_limits' => true, 'partepro.free_work_orders_per_month' => 1]);

        $order = $this->postJson('/api/v1/work-orders', $this->payload($client))->assertCreated()->json('data');
        $this->postJson('/api/v1/work-orders', $this->payload($client))
            ->assertForbidden()->assertJsonPath('code', 'PLAN_LIMIT_REACHED');

        $this->post("/api/v1/work-orders/{$order['id']}/sign", [
            'signed_by_name' => 'Mar Soler',
            'signing_revision' => $order['signing_revision'],
            'signature' => UploadedFile::fake()->image('firma.png'),
        ])->assertOk()->assertJsonPath('data.status', 'signed');
    }

    private function payload(Client $client): array
    {
        return [
            'client_id' => $client->id,
            'work_date' => now()->toDateString(),
            'irpf_rate' => 7,
            'items' => [[
                'description' => 'Revisión de instalación',
                'quantity' => '1.25',
                'unit_price_cents' => 1001,
                'tax_rate' => 10,
            ]],
        ];
    }
}
