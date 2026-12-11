<?php

namespace Tests\Feature;

use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Client\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Http;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

class StripeTestBillingTest extends TestCase
{
    use RefreshDatabase;

    private const WEBHOOK_SECRET = 'whsec_fixture_no_network';

    protected function setUp(): void
    {
        parent::setUp();
        config([
            'partepro.stripe_test.enabled' => true,
            'partepro.stripe_test.secret' => 'sk_test_fixture_no_network',
            'partepro.stripe_test.webhook_secret' => self::WEBHOOK_SECRET,
            'partepro.stripe_test.price' => 'price_PartNovaFixture',
            'partepro.stripe_test.return_url' => 'http://localhost:4200/plans',
        ]);
        Http::preventStrayRequests();
    }

    public function test_checkout_and_portal_accept_a_temporary_sandbox_key_and_reuse_open_checkout(): void
    {
        config(['partepro.stripe_test.secret' => 'rkcs_test_fixture_no_network']);
        Http::fake([
            'https://api.stripe.com/v1/customers' => Http::response(['livemode' => false, 'id' => 'cus_PartNova']),
            'https://api.stripe.com/v1/checkout/sessions' => Http::response([
                'livemode' => false, 'id' => 'cs_test_PartNova', 'url' => 'https://checkout.stripe.com/c/pay/fixture',
            ]),
            'https://api.stripe.com/v1/checkout/sessions/cs_test_PartNova' => Http::response([
                'livemode' => false, 'status' => 'open', 'url' => 'https://checkout.stripe.com/c/pay/fixture',
            ]),
            'https://api.stripe.com/v1/billing_portal/sessions' => Http::response([
                'livemode' => false, 'url' => 'https://billing.stripe.com/p/session/fixture',
            ]),
        ]);
        $this->postJson('/api/v1/billing/stripe-test/checkout')->assertUnauthorized();
        $user = User::factory()->create();
        Sanctum::actingAs($user);
        $this->getJson('/api/v1/billing/stripe-test')->assertOk()->assertJsonPath('data.enabled', true)
            ->assertJsonPath('data.plan', 'free');
        $this->postJson('/api/v1/billing/stripe-test/checkout')->assertOk()
            ->assertJsonPath('data.url', 'https://checkout.stripe.com/c/pay/fixture');
        $user->refresh();
        $this->postJson('/api/v1/billing/stripe-test/checkout')->assertOk();
        $this->postJson('/api/v1/billing/stripe-test/portal')->assertOk()
            ->assertJsonPath('data.url', 'https://billing.stripe.com/p/session/fixture');
        $this->assertSame('cus_PartNova', $user->stripe_test_customer_id);
        Http::assertSentCount(4);
        Http::assertSent(fn (Request $request): bool => $request->url() === 'https://api.stripe.com/v1/checkout/sessions'
            && $request['mode'] === 'subscription' && $request['line_items[0][price]'] === 'price_PartNovaFixture'
            && $request->hasHeader('Stripe-Version', '2025-04-30.basil'));

        config(['partepro.stripe_test.secret' => 'sk_live_fixture_not_used']);
        $this->getJson('/api/v1/billing/stripe-test')->assertOk()->assertJsonPath('data.enabled', false);
        $this->postJson('/api/v1/billing/stripe-test/checkout')->assertNotFound();
        Http::assertSentCount(4);
    }

    public function test_paid_renewed_overdue_and_cancelled_subscriptions_use_the_last_paid_period(): void
    {
        $this->travelTo(Carbon::parse('2026-11-30 10:00:00'));
        config(['partepro.enforce_plan_limits' => true, 'partepro.free_quotes_per_month' => 1]);
        $user = User::factory()->create();
        $user->forceFill(['stripe_test_customer_id' => 'cus_PartNova'])->save();
        $client = $user->clients()->create(['name' => 'Cliente de prueba']);
        $subscription = [
            'id' => 'sub_PartNova',
            'customer' => 'cus_PartNova',
            'livemode' => false,
            'status' => 'active',
            'latest_invoice' => ['status' => 'open', 'lines' => ['data' => [[
                'pricing' => ['price_details' => ['price' => 'price_PartNovaFixture']],
                'period' => ['end' => now()->addDays(10)->timestamp],
            ]]]],
            'items' => ['data' => [[
                'price' => ['id' => 'price_PartNovaFixture'],
                'current_period_end' => now()->addDays(10)->timestamp,
            ]]],
        ];
        Http::fake(function (Request $request) use (&$subscription) {
            $this->assertStringStartsWith('https://api.stripe.com/v1/subscriptions/sub_PartNova', $request->url());

            return Http::response($subscription);
        });
        Sanctum::actingAs($user);
        $this->event('evt_initial', 'checkout.session.completed')->assertNoContent();
        $this->assertSame('free', $user->refresh()->effectivePlan());
        $subscription['latest_invoice']['status'] = 'paid';
        $this->event('evt_paid', 'invoice.paid')->assertNoContent();
        $this->event('evt_paid', 'invoice.paid')->assertNoContent();
        $this->assertDatabaseCount('stripe_test_events', 2);
        $this->assertSame('pro', $user->refresh()->effectivePlan());
        $firstEnd = $user->stripe_test_paid_through->timestamp;

        $quote = [
            'client_id' => $client->id,
            'issue_date' => now()->toDateString(),
            'items' => [['description' => 'Visita', 'quantity' => 1, 'unit_price_cents' => 1000, 'tax_rate' => 21]],
        ];
        $id = $this->postJson('/api/v1/quotes', $quote)->assertCreated()->json('data.id');
        $this->postJson('/api/v1/quotes', $quote)->assertCreated();
        $subscription['items']['data'][0]['current_period_end'] = now()->addDays(40)->timestamp;
        $subscription['latest_invoice']['lines']['data'][0]['period']['end'] = now()->addDays(40)->timestamp;
        $this->event('evt_renewed', 'invoice.paid')->assertNoContent();
        $renewedEnd = $user->refresh()->stripe_test_paid_through->timestamp;
        $this->assertGreaterThan($firstEnd, $renewedEnd);

        $subscription['status'] = 'past_due';
        $subscription['latest_invoice']['status'] = 'open';
        $subscription['items']['data'][0]['current_period_end'] = now()->addDays(70)->timestamp;
        $this->event('evt_failed', 'invoice.payment_failed')->assertNoContent();
        $this->event('evt_late', 'invoice.paid')->assertNoContent();
        $subscription['status'] = 'canceled';
        $this->event('evt_cancelled', 'customer.subscription.deleted')->assertNoContent();
        $this->assertSame($renewedEnd, $user->refresh()->stripe_test_paid_through->timestamp);
        $this->assertSame('pro', $user->effectivePlan());

        $this->travelTo(Carbon::createFromTimestampUTC($renewedEnd));
        $this->assertSame('free', $user->refresh()->effectivePlan());
        $this->getJson("/api/v1/quotes/{$id}")->assertOk();
        $quote['issue_date'] = now()->toDateString();
        $this->postJson('/api/v1/quotes', $quote)->assertCreated();
        $this->postJson('/api/v1/quotes', $quote)->assertForbidden()->assertJsonPath('code', 'PLAN_LIMIT_REACHED');
    }

    public function test_webhook_rejects_live_and_invalid_signatures(): void
    {
        Http::fake();
        $this->event('evt_live', 'invoice.paid', live: true)->assertBadRequest();
        $this->event('evt_bad', 'invoice.paid', key: 'incorrecta')->assertBadRequest();
        $this->assertDatabaseCount('stripe_test_events', 0);
        Http::assertNothingSent();
    }

    private function event(string $id, string $type, bool $live = false, string $key = self::WEBHOOK_SECRET)
    {
        $payload = json_encode([
            'id' => $id, 'type' => $type, 'livemode' => $live,
            'data' => ['object' => [
                'id' => 'sub_PartNova', 'customer' => 'cus_PartNova', 'subscription' => 'sub_PartNova',
            ]],
        ], JSON_THROW_ON_ERROR);
        $timestamp = now()->timestamp;
        $signature = hash_hmac('sha256', $timestamp.'.'.$payload, $key);

        return $this->call('POST', '/api/v1/billing/stripe-test/webhook', [], [], [], [
            'CONTENT_TYPE' => 'application/json',
            'HTTP_STRIPE_SIGNATURE' => "t={$timestamp},v1={$signature}",
        ], $payload);
    }
}
