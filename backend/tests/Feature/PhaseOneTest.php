<?php

namespace Tests\Feature;

use App\Models\User;
use Database\Seeders\DemoSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Storage;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

class PhaseOneTest extends TestCase
{
    use RefreshDatabase;

    public function test_protected_api_routes_return_json_for_guests_without_an_accept_header(): void
    {
        foreach (['/api/v1/auth/me', '/api/v1/quotes/999999'] as $path) {
            $this->get($path)
                ->assertUnauthorized()
                ->assertHeader('Content-Type', 'application/json')
                ->assertExactJson(['message' => 'Debes iniciar sesión.']);
        }
    }

    public function test_registration_creates_a_profile_and_the_token_can_be_revoked(): void
    {
        $response = $this->postJson('/api/v1/auth/register', [
            'name' => 'Ana Ruiz',
            'email' => 'ana@example.test',
            'password' => 'ClaveDePrueba2026',
            'password_confirmation' => 'ClaveDePrueba2026',
        ])->assertCreated()->assertJsonPath('data.user.plan', 'free');

        $user = User::query()->where('email', 'ana@example.test')->firstOrFail();
        $this->assertDatabaseHas('business_profiles', ['user_id' => $user->id]);
        $this->assertTrue(Hash::check('ClaveDePrueba2026', $user->password));

        $this->withToken($response->json('data.token'))->getJson('/api/v1/auth/me')
            ->assertOk()->assertJsonPath('data.id', $user->id);
        Auth::forgetGuards();
        $this->postJson('/api/v1/auth/logout')->assertOk();
        Auth::forgetGuards();
        $this->getJson('/api/v1/auth/me')->assertUnauthorized();
    }

    public function test_login_issues_a_token_that_expires_after_seven_days(): void
    {
        $user = User::factory()->create(['password' => 'ClaveDePrueba2026']);

        $this->postJson('/api/v1/auth/login', [
            'email' => $user->email,
            'password' => 'ClaveErrónea2026',
        ])->assertUnauthorized();

        $response = $this->postJson('/api/v1/auth/login', [
            'email' => $user->email,
            'password' => 'ClaveDePrueba2026',
        ])->assertOk()->assertJsonPath('data.user.id', $user->id);

        $token = $user->tokens()->firstOrFail();
        $token->forceFill(['created_at' => now()->subDays(7)->addMinute()])->save();
        $this->withToken($response->json('data.token'))->getJson('/api/v1/auth/me')->assertOk();

        $token->forceFill(['created_at' => now()->subDays(7)->subMinute()])->save();
        Auth::forgetGuards();
        $this->getJson('/api/v1/auth/me')->assertUnauthorized();
    }

    public function test_authentication_validates_in_spanish_and_limits_attempts(): void
    {
        for ($attempt = 0; $attempt < 5; $attempt++) {
            $this->postJson('/api/v1/auth/login', [])
                ->assertUnprocessable()
                ->assertJsonPath('errors.email.0', 'El campo correo es obligatorio.');
        }

        $this->postJson('/api/v1/auth/login', [])->assertTooManyRequests()->assertHeader('Retry-After');
    }

    public function test_clients_are_paginated_and_foreign_clients_return_403(): void
    {
        $owner = User::factory()->create();
        $other = User::factory()->create();
        $foreign = $other->clients()->create(['name' => 'Mirador ajeno', 'phone' => '600123456']);
        Sanctum::actingAs($owner);

        $response = $this->postJson('/api/v1/clients', [
            'name' => 'Mirador Norte',
            'tax_id' => 'F12345678',
            'phone' => '600123456',
        ])->assertCreated();

        $ownId = $response->json('data.id');
        $path = "/api/v1/clients/{$ownId}";

        $this->getJson($path)->assertOk()->assertJsonPath('data.name', 'Mirador Norte');
        $this->putJson($path, ['name' => 'Mirador Sur'])->assertOk()->assertJsonPath('data.name', 'Mirador Sur');

        foreach (['Mirador', 'F12345678', '600123456'] as $search) {
            $this->getJson('/api/v1/clients?per_page=1&search='.$search)
                ->assertOk()->assertJsonCount(1, 'data')->assertJsonPath('meta.total', 1)
                ->assertJsonPath('data.0.id', $ownId);
        }
        $this->getJson('/api/v1/clients?per_page=51')->assertUnprocessable();

        $foreignPath = "/api/v1/clients/{$foreign->id}";
        $this->getJson($foreignPath)->assertForbidden();
        $this->putJson($foreignPath, [])->assertForbidden();
        $this->deleteJson($foreignPath)->assertForbidden();
        $this->assertDatabaseHas('clients', ['id' => $foreign->id, 'name' => 'Mirador ajeno']);

        $this->deleteJson($path)->assertOk();
        $this->getJson($path)->assertNotFound();
    }

    public function test_profile_and_dashboard_work_for_an_existing_account(): void
    {
        $user = User::factory()->create();
        Sanctum::actingAs($user);

        $this->getJson('/api/v1/profile')
            ->assertOk()->assertJsonPath('data.default_tax_rate', 21)->assertJsonPath('data.logo_url', null);

        $this->putJson('/api/v1/profile', [
            'business_name' => 'Taller Norte',
            'default_tax_rate' => 10,
            'default_irpf_rate' => 7,
        ])->assertOk()->assertJsonPath('data.default_irpf_rate', 7);

        $this->assertDatabaseHas('business_profiles', ['user_id' => $user->id, 'business_name' => 'Taller Norte']);
        $this->putJson('/api/v1/profile', ['default_tax_rate' => 19])->assertUnprocessable();
        $this->getJson('/api/v1/dashboard/summary')
            ->assertOk()->assertJsonPath('data.quotes_by_status.accepted', 0)
            ->assertJsonPath('data.work_orders_by_status.open', 0)
            ->assertJsonPath('data.accepted_quotes_monthly_total_cents', 0);
    }

    public function test_logo_payload_is_validated_and_previous_objects_are_removed(): void
    {
        $disk = Storage::fake('s3');
        $user = User::factory()->create();
        Sanctum::actingAs($user);

        $this->post('/api/v1/profile/logo', ['logo' => UploadedFile::fake()->create('falso.png', 2, 'text/plain')])
            ->assertUnprocessable()->assertJsonValidationErrors('logo');
        $this->post('/api/v1/profile/logo', ['logo' => UploadedFile::fake()->image('grande.png')->size(5121)])
            ->assertUnprocessable()->assertJsonValidationErrors('logo');

        $this->post('/api/v1/profile/logo', ['logo' => UploadedFile::fake()->image('primero.jpg', 2000, 100)])
            ->assertOk()->assertJsonStructure(['data' => ['logo_url']]);

        $key = $user->businessProfile()->firstOrFail()->logo_s3_key;
        $this->assertStringStartsWith("users/{$user->id}/logos/", $key);
        $disk->assertExists($key);
        $dimensions = getimagesizefromstring($disk->get($key));
        $this->assertSame([1600, 80, IMAGETYPE_PNG], array_slice($dimensions, 0, 3));

        $this->post('/api/v1/profile/logo', ['logo' => UploadedFile::fake()->image('segundo.png')])->assertOk();
        $newKey = $user->businessProfile()->firstOrFail()->logo_s3_key;
        $this->assertNotSame($key, $newKey);
        $disk->assertMissing($key);
        $disk->assertExists($newKey);

        $this->deleteJson('/api/v1/profile/logo')->assertOk()->assertJsonPath('data.logo_url', null);
        $disk->assertMissing($newKey);
        $this->assertDatabaseHas('business_profiles', ['user_id' => $user->id, 'logo_s3_key' => null]);
    }

    public function test_demo_seeder_can_be_rerun_without_duplicate_records(): void
    {
        $this->seed(DemoSeeder::class);
        $this->seed(DemoSeeder::class);

        $user = User::query()->where('email', 'demo@partenova.test')->sole();
        $this->assertSame(1, $user->businessProfile()->count());
        $this->assertSame(2, $user->clients()->count());
        $this->assertSame(2, $user->quotes()->count());
        $this->assertSame(1, $user->quotes()->where('status', 'accepted')->count());
        $this->assertSame(1, $user->workOrders()->count());
    }

    public function test_demo_seeder_renames_the_original_demo_account_in_place(): void
    {
        $this->seed(DemoSeeder::class);
        $user = User::query()->where('email', 'demo@partenova.test')->sole();
        $quoteIds = $user->quotes()->orderBy('id')->pluck('id')->all();

        $user->update(['email' => 'demo@partepro.test', 'name' => 'Taller PartePro']);
        $user->businessProfile()->update([
            'business_name' => 'Taller Personalizado',
            'email' => 'demo@partepro.test',
            'legal_footer' => 'Datos de ejemplo de PartePro.',
        ]);

        $this->seed(DemoSeeder::class);

        $this->assertDatabaseMissing('users', ['email' => 'demo@partepro.test']);
        $this->assertDatabaseHas('users', [
            'id' => $user->id,
            'email' => 'demo@partenova.test',
            'name' => 'Taller ParteNova',
        ]);
        $this->assertDatabaseHas('business_profiles', [
            'user_id' => $user->id,
            'business_name' => 'Taller Personalizado',
            'email' => 'demo@partenova.test',
            'legal_footer' => 'Datos de ejemplo de ParteNova.',
        ]);
        $this->assertSame($quoteIds, $user->quotes()->orderBy('id')->pluck('id')->all());
    }
}
