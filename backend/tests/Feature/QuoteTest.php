<?php

namespace Tests\Feature;

use App\Models\Client;
use App\Models\Quote;
use App\Models\User;
use App\Services\QuoteCalculator;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Storage;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

class QuoteTest extends TestCase
{
    use RefreshDatabase;

    public function test_quotes_are_numbered_per_account_and_year(): void
    {
        $this->travelTo(Carbon::parse('2026-12-31 12:00'));
        $owner = User::factory()->create();
        $client = $owner->clients()->create(['name' => 'Gremio Sierra']);
        Sanctum::actingAs($owner);

        $this->postJson('/api/v1/quotes', $this->payload($client))
            ->assertCreated()->assertJsonPath('data.number', 'PRE-2026-0001');
        $this->postJson('/api/v1/quotes', $this->payload($client))
            ->assertCreated()->assertJsonPath('data.number', 'PRE-2026-0002');

        $other = User::factory()->create();
        $otherClient = $other->clients()->create(['name' => 'Otro taller']);
        Sanctum::actingAs($other);
        $this->postJson('/api/v1/quotes', $this->payload($otherClient))
            ->assertCreated()->assertJsonPath('data.number', 'PRE-2026-0001');

        $this->travelTo(Carbon::parse('2027-01-01 12:00'));
        Sanctum::actingAs($owner);
        $this->postJson('/api/v1/quotes', $this->payload($client))
            ->assertCreated()->assertJsonPath('data.number', 'PRE-2027-0001');
        $this->postJson('/api/v1/quotes', array_replace($this->payload($client), ['issue_date' => '2026-12-30']))
            ->assertCreated()->assertJsonPath('data.number', 'PRE-2026-0003');
    }

    public function test_rejected_quote_content_is_read_only_and_non_accepting_revision_can_be_null(): void
    {
        Storage::fake('s3');
        $owner = User::factory()->create();
        $client = $owner->clients()->create(['name' => 'Cliente de prueba']);
        Sanctum::actingAs($owner);

        $payload = $this->payload($client);
        $id = $this->postJson('/api/v1/quotes', $payload)->assertCreated()->json('data.id');
        $path = "/api/v1/quotes/{$id}";
        $this->patchJson($path.'/status', ['status' => 'accepted', 'acceptance_revision' => null])
            ->assertUnprocessable()->assertJsonValidationErrors('acceptance_revision');
        $this->patchJson($path.'/status', ['status' => 'sent', 'acceptance_revision' => null])
            ->assertOk()->assertJsonPath('data.status', 'sent');
        $this->patchJson($path.'/status', ['status' => 'rejected'])
            ->assertOk()->assertJsonPath('data.status', 'rejected');
        $this->putJson($path, array_replace($payload, ['notes' => 'Cambio posterior']))->assertConflict();
        $this->getJson($path)->assertOk()
            ->assertJsonPath('data.status', 'rejected')
            ->assertJsonPath('data.notes', $payload['notes'] ?? null);
        $this->postJson($path.'/pdf')->assertOk();
        $this->getJson($path)->assertOk()->assertJsonPath('data.has_pdf', true);
    }

    public function test_quote_api_calculates_validates_filters_and_updates_the_dashboard(): void
    {
        $this->travelTo(Carbon::parse('2026-11-15 12:00'));
        $owner = User::factory()->create();
        $client = $owner->clients()->create(['name' => 'Reformas Llevant']);
        Sanctum::actingAs($owner);

        $payload = $this->payload($client);
        $quote = $this->postJson('/api/v1/quotes', $payload + ['total_cents' => 1])
            ->assertCreated()
            ->assertJsonPath('data.subtotal_cents', 1251)
            ->assertJsonPath('data.tax_cents', 125)
            ->assertJsonPath('data.irpf_cents', 88)
            ->assertJsonPath('data.total_cents', 1288)
            ->assertJsonPath('data.status', 'draft')
            ->assertJsonPath('data.items.0.quantity', 1.25)
            ->json('data');

        $path = '/api/v1/quotes/'.$quote['id'];
        $this->getJson($path)->assertOk()->assertJsonPath('data.client.id', $client->id);
        $this->patchJson($path.'/status', ['status' => 'sent'])->assertOk();
        $draft = $this->patchJson($path.'/status', ['status' => 'draft'])->assertOk()->json('data');
        $accepted = $this->patchJson($path.'/status', [
            'status' => 'accepted',
            'acceptance_revision' => $draft['acceptance_revision'],
        ])->assertOk()->assertJsonPath('data.status', 'accepted')->json('data');
        $this->patchJson($path.'/status', [
            'status' => 'accepted',
            'acceptance_revision' => $accepted['acceptance_revision'],
        ])->assertOk();
        $this->patchJson($path.'/status', ['status' => 'rejected'])->assertConflict();

        $this->getJson('/api/v1/quotes?status=accepted&search=Llevant&per_page=1&client_id='.$client->id)
            ->assertOk()->assertJsonPath('meta.total', 1)->assertJsonPath('data.0.id', $quote['id']);
        $this->getJson('/api/v1/quotes?status=sent')->assertOk()->assertJsonPath('meta.total', 0);

        $oldDate = array_replace($payload, ['issue_date' => '2026-10-31']);
        $old = $this->postJson('/api/v1/quotes', $oldDate)->assertCreated()->json('data');
        $this->patchJson('/api/v1/quotes/'.$old['id'].'/status', [
            'status' => 'accepted',
            'acceptance_revision' => $old['acceptance_revision'],
        ])->assertOk();

        $this->getJson('/api/v1/dashboard/summary')->assertOk()
            ->assertJsonPath('data.quotes_by_status.accepted', 2)
            ->assertJsonPath('data.accepted_quotes_monthly_total_cents', 1288);
        $this->deleteJson('/api/v1/clients/'.$client->id)->assertConflict();

        $invalid = $payload;
        $invalid['items'][0]['quantity'] = '1.234';
        $this->postJson('/api/v1/quotes', $invalid)
            ->assertUnprocessable()->assertJsonValidationErrors('items.0.quantity');

        $invalid['items'][0]['quantity'] = 2;
        $invalid['items'][0]['unit_price_cents'] = QuoteCalculator::MAX_CENTS;
        $this->postJson('/api/v1/quotes', $invalid)
            ->assertUnprocessable()->assertJsonValidationErrors('items');

        $this->postJson('/api/v1/quotes', $payload)
            ->assertCreated()->assertJsonPath('data.number', 'PRE-2026-0003');
    }

    public function test_foreign_quotes_and_clients_are_rejected_before_any_changes(): void
    {
        $owner = User::factory()->create();
        $client = $owner->clients()->create(['name' => 'Cliente del titular']);
        Sanctum::actingAs($owner);
        $quoteId = $this->postJson('/api/v1/quotes', $this->payload($client))->assertCreated()->json('data.id');
        $path = "/api/v1/quotes/{$quoteId}";

        Sanctum::actingAs(User::factory()->create());
        $this->getJson('/api/v1/quotes')->assertOk()->assertJsonCount(0, 'data');
        $this->getJson($path)->assertForbidden();
        $this->putJson($path, [])->assertForbidden();
        $this->patchJson($path.'/status', [])->assertForbidden();
        $this->deleteJson($path)->assertForbidden();
        $this->getJson($path.'/pdf')->assertForbidden();
        $this->postJson($path.'/pdf')->assertForbidden();
        $this->postJson('/api/v1/quotes', $this->payload($client))->assertForbidden();
        $this->assertDatabaseHas('quotes', ['id' => $quoteId, 'status' => 'draft', 'pdf_s3_key' => null]);
    }

    public function test_accepting_a_quote_requires_the_revision_that_was_reviewed(): void
    {
        $disk = Storage::fake('s3');
        $this->travelTo(Carbon::parse('2026-11-30 10:00:00'));
        $owner = User::factory()->create();
        $client = $owner->clients()->create(['name' => 'Cliente de prueba']);
        Sanctum::actingAs($owner);

        $payload = $this->payload($client);
        $payload['irpf_rate'] = 0;
        $payload['items'][0] = [
            'description' => 'Reparación',
            'quantity' => 1,
            'unit_price_cents' => 1000,
            'tax_rate' => 0,
        ];
        $quoteId = $this->postJson('/api/v1/quotes', $payload)->assertCreated()->json('data.id');
        $path = "/api/v1/quotes/{$quoteId}";
        $first = $this->getJson($path)->assertOk()->assertJsonPath('data.total_cents', 1000)->json('data');

        $payload['items'][0]['unit_price_cents'] = 2500;
        $second = $this->putJson($path, $payload)->assertOk()->assertJsonPath('data.total_cents', 2500)->json('data');
        $this->assertNotSame($first['acceptance_revision'], $second['acceptance_revision']);

        $this->patchJson($path.'/status', [
            'status' => 'accepted',
            'acceptance_revision' => $first['acceptance_revision'],
        ])->assertConflict()->assertJsonPath('code', 'QUOTE_REVISION_MISMATCH');
        $this->patchJson($path.'/status', ['status' => 'accepted'])
            ->assertUnprocessable()->assertJsonValidationErrors('acceptance_revision');
        $this->postJson($path.'/convert-to-work-order')->assertUnprocessable();

        $reviewed = $this->getJson($path)->assertOk()
            ->assertJsonPath('data.status', 'draft')
            ->assertJsonPath('data.total_cents', 2500)
            ->assertJsonPath('data.acceptance_revision', $second['acceptance_revision'])->json('data');
        $this->patchJson($path.'/status', [
            'status' => 'accepted',
            'acceptance_revision' => $reviewed['acceptance_revision'],
        ])->assertOk()->assertJsonPath('data.status', 'accepted')->assertJsonPath('data.total_cents', 2500);

        $this->postJson($path.'/pdf')->assertOk();
        $key = Quote::query()->findOrFail($quoteId)->pdf_s3_key;
        $this->assertStringStartsWith('%PDF-', $disk->get($key));
        $this->postJson($path.'/convert-to-work-order')->assertCreated()
            ->assertJsonPath('data.items.0.unit_price_cents', 2500)
            ->assertJsonPath('data.total_cents', 2500);
    }

    public function test_editing_an_accepted_quote_requires_accepting_it_again_before_conversion(): void
    {
        $disk = Storage::fake('s3');
        $owner = User::factory()->create();
        $client = $owner->clients()->create(['name' => 'Cliente de prueba']);
        Sanctum::actingAs($owner);

        $payload = $this->payload($client);
        $payload['irpf_rate'] = 0;
        $payload['items'][0] = [
            'description' => 'Reparación',
            'quantity' => 1,
            'unit_price_cents' => 1000,
            'tax_rate' => 21,
        ];
        $quote = $this->postJson('/api/v1/quotes', $payload)->assertCreated()->json('data');
        $quoteId = $quote['id'];
        $path = "/api/v1/quotes/{$quoteId}";
        $this->patchJson($path.'/status', [
            'status' => 'accepted',
            'acceptance_revision' => $quote['acceptance_revision'],
        ])->assertOk();
        $this->postJson($path.'/pdf')->assertOk();
        $oldKey = Quote::query()->findOrFail($quoteId)->pdf_s3_key;

        $payload['items'][0]['description'] = 'Reparación con condiciones actualizadas';
        $this->putJson($path, $payload)->assertOk()
            ->assertJsonPath('data.status', 'draft')
            ->assertJsonPath('data.total_cents', 1210)
            ->assertJsonPath('data.has_pdf', false);
        $disk->assertMissing($oldKey);
        $this->postJson($path.'/convert-to-work-order')->assertUnprocessable();

        $payload['items'][0]['unit_price_cents'] = 2000;
        $updated = $this->putJson($path, $payload)->assertOk()->assertJsonPath('data.total_cents', 2420)->json('data');
        $this->patchJson($path.'/status', [
            'status' => 'accepted',
            'acceptance_revision' => $updated['acceptance_revision'],
        ])->assertOk()
            ->assertJsonPath('data.status', 'accepted')
            ->assertJsonPath('data.items.0.unit_price_cents', 2000);
        $this->postJson($path.'/pdf')->assertOk();
        $acceptedKey = Quote::query()->findOrFail($quoteId)->pdf_s3_key;

        $payload['items'][0]['quantity'] = '1.00';
        $this->putJson($path, $payload)->assertOk()
            ->assertJsonPath('data.status', 'accepted')
            ->assertJsonPath('data.has_pdf', true);
        $disk->assertExists($acceptedKey);

        $this->postJson($path.'/convert-to-work-order')->assertCreated()
            ->assertJsonPath('data.items.0.unit_price_cents', 2000)
            ->assertJsonPath('data.total_cents', 2420);
    }

    public function test_enabled_free_plan_limit_returns_403_and_the_contract_code(): void
    {
        Storage::fake('s3');
        $owner = User::factory()->create();
        $client = $owner->clients()->create(['name' => 'Cliente del plan']);
        Sanctum::actingAs($owner);
        config([
            'partepro.enforce_plan_limits' => true,
            'partepro.free_quotes_per_month' => 1,
            'partepro.pro_quotes_per_month' => 2,
        ]);

        $this->travelTo(Carbon::parse('2026-10-31 22:30', 'UTC'));
        $this->postJson('/api/v1/quotes', $this->payload($client))->assertCreated();
        $this->travelTo(Carbon::parse('2026-10-31 23:05', 'UTC'));
        $this->getJson('/api/v1/dashboard/summary')->assertOk()
            ->assertJsonPath('data.plan_usage.quotes.used', 0)
            ->assertJsonPath('data.plan_usage.resets_on', '2026-12-01');
        $quoteId = $this->postJson('/api/v1/quotes', $this->payload($client))->assertCreated()->json('data.id');
        $this->deleteJson("/api/v1/quotes/{$quoteId}")->assertOk();
        $this->postJson('/api/v1/quotes', $this->payload($client))
            ->assertForbidden()->assertJsonPath('code', 'PLAN_LIMIT_REACHED');

        $this->getJson('/api/v1/dashboard/summary')->assertOk()
            ->assertJsonPath('data.plan_usage.plan', 'free')
            ->assertJsonPath('data.plan_usage.limits_enabled', true)
            ->assertJsonPath('data.plan_usage.quotes.used', 1)
            ->assertJsonPath('data.plan_usage.quotes.limit', 1)
            ->assertJsonPath('data.plan_usage.work_orders.used', 0)
            ->assertJsonPath('data.plan_usage.resets_on', '2026-12-01');

        $owner->forceFill(['plan' => 'pro'])->save();
        $this->postJson('/api/v1/quotes', $this->payload($client))
            ->assertCreated()->assertJsonPath('data.number', 'PRE-2026-0003');
        $this->postJson('/api/v1/quotes', $this->payload($client))
            ->assertForbidden()->assertJsonPath('code', 'PLAN_LIMIT_REACHED');
        $this->getJson('/api/v1/dashboard/summary')->assertOk()
            ->assertJsonPath('data.plan_usage.plan', 'pro')
            ->assertJsonPath('data.plan_usage.quotes.used', 2)
            ->assertJsonPath('data.plan_usage.quotes.limit', 2);
    }

    public function test_pdf_is_rendered_with_a_logo_and_old_objects_are_removed(): void
    {
        $disk = Storage::fake('s3');
        $owner = User::factory()->create();
        $client = $owner->clients()->create(['name' => 'Comunidad La Peña']);
        $logoKey = "users/{$owner->id}/logos/test.png";
        $disk->put($logoKey, UploadedFile::fake()->image('logo.png')->getContent());
        $profile = $owner->businessProfile()->create(['business_name' => 'Taller Martín']);
        $profile->forceFill(['logo_s3_key' => $logoKey])->save();
        Sanctum::actingAs($owner);
        config(['partepro.document_email_enabled' => false]);

        $payload = $this->payload($client);
        $quote = $this->postJson('/api/v1/quotes', $payload)->assertCreated()->json('data');
        $path = '/api/v1/quotes/'.$quote['id'];

        $this->getJson($path.'/pdf')->assertNotFound();
        $first = $this->postJson($path.'/pdf')->assertOk()->assertJsonPath('expires_in', 600)->json('url');
        $oldKey = Quote::query()->findOrFail($quote['id'])->pdf_s3_key;
        $this->assertStringStartsWith('%PDF-', $disk->get($oldKey));
        $this->assertMatchesRegularExpression('/\/Subtype\s*\/Image/', $disk->get($oldKey));
        $this->assertSame('/'.config('filesystems.disks.s3.bucket').'/'.$oldKey, parse_url($first, PHP_URL_PATH));
        $this->getJson($path.'/pdf')->assertOk()->assertJsonPath('expires_in', 600);

        $profile->update(['legal_footer' => 'Condiciones revisadas']);
        $this->getJson($path)->assertOk()->assertJsonPath('data.pdf_stale', true);
        $this->getJson($path.'/pdf')->assertConflict()->assertJsonPath('code', 'QUOTE_PDF_STALE');
        $this->postJson($path.'/pdf')->assertOk();
        $this->getJson($path)->assertOk()->assertJsonPath('data.pdf_stale', false);
        $regeneratedKey = Quote::query()->findOrFail($quote['id'])->pdf_s3_key;
        $this->assertNotSame($oldKey, $regeneratedKey);
        $disk->assertMissing($oldKey);
        $disk->assertExists($regeneratedKey);

        $client->update(['address' => 'Dirección nueva', 'phone' => '600123456']);
        $this->getJson($path.'/pdf')->assertConflict()->assertJsonPath('code', 'QUOTE_PDF_STALE');
        $this->postJson($path.'/pdf')->assertOk();
        $record = Quote::query()->findOrFail($quote['id']);
        $regeneratedKey = $record->pdf_s3_key;
        $record->forceFill(['pdf_context_revision' => null])->save();
        $this->getJson($path.'/pdf')->assertConflict()->assertJsonPath('code', 'QUOTE_PDF_STALE');

        $payload['items'][0]['description'] = 'Revisión anual actualizada';
        $this->putJson($path, $payload)->assertOk()
            ->assertJsonPath('data.has_pdf', false)
            ->assertJsonPath('data.items.0.description', 'Revisión anual actualizada');
        $disk->assertMissing($regeneratedKey);
        $this->getJson($path.'/pdf')->assertNotFound();

        $this->postJson($path.'/pdf')->assertOk();
        $newKey = Quote::query()->findOrFail($quote['id'])->pdf_s3_key;
        $this->deleteJson($path)->assertOk();
        $disk->assertMissing($newKey);
        $disk->assertExists($logoKey);
        $this->getJson($path)->assertNotFound();
    }

    public function test_generating_a_quote_pdf_with_a_missing_logo_preserves_the_previous_pdf(): void
    {
        $disk = Storage::fake('s3');
        $owner = User::factory()->create();
        $client = $owner->clients()->create(['name' => 'Cliente de prueba']);
        $profile = $owner->businessProfile()->create(['business_name' => 'Taller de prueba']);
        Sanctum::actingAs($owner);

        $id = $this->postJson('/api/v1/quotes', $this->payload($client))->assertCreated()->json('data.id');
        $path = "/api/v1/quotes/{$id}/pdf";
        $this->postJson($path)->assertOk();
        $quote = Quote::query()->findOrFail($id);
        $previousKey = $quote->pdf_s3_key;
        $previousPdf = $disk->get($previousKey);

        $profile->forceFill(['logo_s3_key' => "users/{$owner->id}/logos/ausente.png"])->save();

        $this->postJson($path)->assertServiceUnavailable()
            ->assertJsonPath('message', 'No se pudo generar el PDF porque uno de los archivos del documento no está disponible.');
        $this->assertSame($previousKey, $quote->refresh()->pdf_s3_key);
        $this->assertSame($previousPdf, $disk->get($previousKey));
        $this->assertSame([$previousKey], $disk->allFiles());
    }

    public function test_saving_an_unchanged_draft_or_sent_quote_preserves_its_pdf(): void
    {
        $disk = Storage::fake('s3');
        $owner = User::factory()->create();
        $client = $owner->clients()->create(['name' => 'Cliente de prueba']);
        Sanctum::actingAs($owner);
        $payload = $this->payload($client);
        $id = $this->postJson('/api/v1/quotes', $payload)->assertCreated()->json('data.id');
        $path = "/api/v1/quotes/{$id}";
        $quote = Quote::query()->findOrFail($id);

        foreach (['draft', 'sent'] as $status) {
            if ($status === 'sent') {
                $this->patchJson($path.'/status', ['status' => 'sent'])->assertOk()->assertJsonPath('data.has_pdf', false);
            }
            $this->postJson($path.'/pdf')->assertOk();
            $key = $quote->refresh()->pdf_s3_key;
            $bytes = $disk->get($key);
            $this->putJson($path, $payload)->assertOk()
                ->assertJsonPath('data.status', $status)->assertJsonPath('data.has_pdf', true);
            $this->assertSame($key, $quote->refresh()->pdf_s3_key);
            $this->assertSame($bytes, $disk->get($key));
        }
    }

    public function test_converted_and_rejected_quotes_keep_their_historical_pdf(): void
    {
        $disk = Storage::fake('s3');
        config(['partepro.document_email_enabled' => true, 'mail.default' => 'smtp']);
        $owner = User::factory()->create();
        $client = $owner->clients()->create(['name' => 'Cliente inicial', 'email' => 'inicial@example.test']);
        $profile = $owner->businessProfile()->create(['business_name' => 'Taller de prueba']);
        Sanctum::actingAs($owner);

        foreach (['rejected', 'converted'] as $kind) {
            $quote = $this->postJson('/api/v1/quotes', $this->payload($client))->assertCreated()->json('data');
            $path = '/api/v1/quotes/'.$quote['id'];
            if ($kind === 'converted') {
                $this->patchJson($path.'/status', [
                    'status' => 'accepted', 'acceptance_revision' => $quote['acceptance_revision'],
                ])->assertOk();
            }
            $revision = $this->postJson($path.'/pdf')->assertOk()->json('email_revision');
            $record = Quote::query()->findOrFail($quote['id']);
            $key = $record->pdf_s3_key;
            $bytes = $disk->get($key);
            if ($kind === 'converted') {
                $this->postJson($path.'/convert-to-work-order')->assertCreated();
            } else {
                $this->patchJson($path.'/status', ['status' => 'rejected'])->assertOk();
            }
            $client->update(['name' => 'Nuevo titular', 'email' => 'nuevo@example.test']);
            $profile->update(['legal_footer' => 'Condiciones '.$kind]);

            $this->getJson($path)->assertOk()->assertJsonPath('data.pdf_stale', false)
                ->assertJsonPath('data.email_review.stale', false)
                ->assertJsonPath('data.email_review.suggested_recipient', 'inicial@example.test');
            $this->getJson($path.'/pdf')->assertOk()->assertJsonPath('email_revision', $revision);
            $this->postJson($path.'/pdf')->assertOk()->assertJsonPath('email_revision', $revision);
            $this->assertSame($key, $record->refresh()->pdf_s3_key);
            $this->assertSame($bytes, $disk->get($key));
            $client->update(['name' => 'Cliente inicial', 'email' => 'inicial@example.test']);
        }
    }

    public function test_document_dates_must_be_within_the_supported_years(): void
    {
        $owner = User::factory()->create();
        $client = $owner->clients()->create(['name' => 'Cliente de prueba']);
        Sanctum::actingAs($owner);

        foreach (['quotes' => 'issue_date', 'work-orders' => 'work_date'] as $resource => $field) {
            foreach (['1999-12-31', '2101-01-01'] as $date) {
                $this->postJson('/api/v1/'.$resource, [$field => $date] + $this->payload($client))
                    ->assertUnprocessable()->assertJsonValidationErrors($field);
            }
            foreach (['2000-01-01', '2100-12-31'] as $date) {
                $this->postJson('/api/v1/'.$resource, [$field => $date] + $this->payload($client))
                    ->assertCreated()->assertJsonPath('data.'.$field, $date);
            }
        }
    }

    private function payload(Client $client): array
    {
        return [
            'client_id' => $client->id,
            'issue_date' => now()->toDateString(),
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
