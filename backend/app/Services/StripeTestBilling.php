<?php

namespace App\Services;

use App\Models\User;
use Illuminate\Http\Client\PendingRequest;
use Illuminate\Http\Client\Response;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Str;

class StripeTestBilling
{
    public static function enabled(): bool
    {
        return app()->environment(['local', 'testing'])
            && (bool) config('partepro.stripe_test.enabled')
            && preg_match('/^(?:sk|rk|rkcs)_test_[a-z0-9_]+$/i', (string) config('partepro.stripe_test.secret')) === 1
            && Str::startsWith((string) config('partepro.stripe_test.webhook_secret'), 'whsec_')
            && preg_match('/^price_[a-z0-9]+$/i', (string) config('partepro.stripe_test.price')) === 1;
    }

    public function checkout(User $user): string
    {
        abort_unless(self::enabled(), 404);
        $return = $this->returnUrl();

        return DB::transaction(function () use ($user, $return): string {
            $current = User::query()->lockForUpdate()->findOrFail($user->id);
            abort_if($current->effectivePlan() === 'pro', 409, 'Tu cuenta ya tiene Pro.');
            abort_if($current->stripe_test_subscription_id !== null
                && ! in_array($current->stripe_test_status, ['canceled', 'incomplete_expired'], true),
                409, 'Gestiona la suscripción existente desde el portal.');

            if ($current->stripe_test_checkout_id !== null) {
                $previous = $this->result($this->stripe()->get('checkout/sessions/'.$current->stripe_test_checkout_id));
                if (($previous['status'] ?? null) === 'open') {
                    return $this->redirect($previous, 'checkout.stripe.com');
                }
                abort_if(($previous['status'] ?? null) === 'complete'
                    && ($previous['subscription'] ?? null) !== $current->stripe_test_subscription_id,
                    409, 'Stripe todavía está confirmando la suscripción. Actualiza la página en unos instantes.');
            }

            if ($current->stripe_test_customer_id === null) {
                $customer = $this->result($this->stripe()->withHeaders([
                    'Idempotency-Key' => 'partenova-test-customer-'.hash('sha256', $return.':'.$current->id.':'.$current->email),
                ])->post('customers', [
                    'email' => $current->email,
                    'metadata[partenova_user_id]' => $current->id,
                ]));
                abort_unless(preg_match('/^cus_[a-z0-9]+$/i', (string) ($customer['id'] ?? '')), 502);
                $current->forceFill(['stripe_test_customer_id' => $customer['id']])->save();
            }

            $session = $this->result($this->stripe()->withHeaders([
                'Idempotency-Key' => 'partenova-test-checkout-'.hash('sha256', $current->stripe_test_customer_id.':'.($current->stripe_test_checkout_id ?? 'first')),
            ])->post('checkout/sessions', [
                'mode' => 'subscription',
                'customer' => $current->stripe_test_customer_id,
                'client_reference_id' => (string) $current->id,
                'line_items[0][price]' => config('partepro.stripe_test.price'),
                'line_items[0][quantity]' => 1,
                'success_url' => $return.'?checkout=complete',
                'cancel_url' => $return.'?checkout=cancelled',
            ]));
            abort_unless(preg_match('/^cs_test_[a-z0-9]+$/i', (string) ($session['id'] ?? '')), 502);
            $url = $this->redirect($session, 'checkout.stripe.com');
            $current->forceFill(['stripe_test_checkout_id' => $session['id']])->save();

            return $url;
        });
    }

    public function portal(User $user): string
    {
        abort_unless(self::enabled(), 404);
        abort_if($user->stripe_test_customer_id === null, 409, 'Todavía no hay una cuenta de Stripe de prueba.');

        return $this->redirect($this->result($this->stripe()->post('billing_portal/sessions', [
            'customer' => $user->stripe_test_customer_id,
            'return_url' => $this->returnUrl(),
        ])), 'billing.stripe.com');
    }

    public function webhook(string $body, string $signature): void
    {
        abort_unless(self::enabled(), 404);
        $this->verifySignature($body, $signature);
        $event = json_decode($body, true);
        $eventId = $event['id'] ?? '';
        abort_unless(($event['livemode'] ?? null) === false
            && is_string($eventId) && preg_match('/^evt_[a-z0-9_]{1,120}$/i', $eventId), 400);

        $object = $event['data']['object'] ?? [];
        $subscriptionId = match ($event['type'] ?? '') {
            'checkout.session.completed' => $object['subscription'] ?? null,
            'customer.subscription.updated', 'customer.subscription.deleted' => $object['id'] ?? null,
            'invoice.paid', 'invoice.payment_failed' => data_get($object, 'parent.subscription_details.subscription') ?? ($object['subscription'] ?? null),
            default => null,
        };
        if (! is_string($subscriptionId) || ! preg_match('/^sub_[a-z0-9_]+$/i', $subscriptionId)
            || DB::table('stripe_test_events')->where('id', $eventId)->exists()) {
            return;
        }

        $customer = $object['customer'] ?? null;
        if (! is_string($customer) || ! User::query()->where('stripe_test_customer_id', $customer)->exists()) {
            return;
        }

        // Stripe puede entregar avisos fuera de orden. Consulta el estado vigente.
        $current = $this->result($this->stripe()->get("subscriptions/{$subscriptionId}", ['expand' => ['latest_invoice']]));
        if (($current['id'] ?? null) !== $subscriptionId || ($current['customer'] ?? null) !== $customer) {
            return;
        }

        $item = collect(data_get($current, 'items.data', []))->first(
            fn (array $item): bool => data_get($item, 'price.id') === config('partepro.stripe_test.price'),
        );
        if ($item === null) {
            return;
        }
        $state = $current['status'] ?? '';
        $end = (int) ($item['current_period_end'] ?? ($current['current_period_end'] ?? 0));
        $covered = (int) collect(data_get($current, 'latest_invoice.lines.data', []))
            ->filter(fn (array $line): bool => (data_get($line, 'pricing.price_details.price') ?? data_get($line, 'price.id'))
                === config('partepro.stripe_test.price'))
            ->max('period.end');
        $paidEnd = $state === 'active' && data_get($current, 'latest_invoice.status') === 'paid' && $end > 0 && $covered > 0
            ? Carbon::createFromTimestampUTC(min($end, $covered))
            : null;

        DB::transaction(function () use ($eventId, $customer, $subscriptionId, $state, $paidEnd): void {
            $user = User::query()->where('stripe_test_customer_id', $customer)->lockForUpdate()->first();
            if ($user === null || DB::table('stripe_test_events')->insertOrIgnore(['id' => $eventId, 'processed_at' => now()]) === 0) {
                return;
            }
            $laterPaidEnd = $paidEnd !== null && ($user->stripe_test_paid_through === null || $paidEnd->greaterThan($user->stripe_test_paid_through));
            if ($user->stripe_test_subscription_id !== null && $user->stripe_test_subscription_id !== $subscriptionId && ! $laterPaidEnd) {
                return;
            }
            $user->forceFill([
                'stripe_test_subscription_id' => $subscriptionId,
                'stripe_test_status' => $state,
                'stripe_test_paid_through' => $laterPaidEnd ? $paidEnd : $user->stripe_test_paid_through,
            ])->save();
        }, 3);
    }

    private function verifySignature(string $body, string $header): void
    {
        preg_match('/(?:^|,)t=(\d{1,12})(?=,|$)/', $header, $timestamp);
        $signedAt = $timestamp[1] ?? null;
        abort_unless($signedAt !== null && abs(now()->timestamp - (int) $signedAt) <= 300, 400);
        preg_match_all('/(?:^|,)v1=([a-f0-9]{64})(?=,|$)/', $header, $signatures);
        $expected = hash_hmac('sha256', $signedAt.'.'.$body, (string) config('partepro.stripe_test.webhook_secret'));
        abort_unless(collect($signatures[1])->contains(fn (string $value): bool => hash_equals($expected, $value)), 400);
    }

    private function stripe(): PendingRequest
    {
        return Http::baseUrl('https://api.stripe.com/v1')
            ->asForm()
            ->acceptJson()
            ->withToken((string) config('partepro.stripe_test.secret'))
            ->withHeaders(['Stripe-Version' => '2025-04-30.basil'])
            ->withoutRedirecting()
            ->timeout(8);
    }

    private function result(Response $response): array
    {
        abort_unless($response->successful() && $response->json('livemode') === false, 502, 'Stripe de pruebas no respondió con una sesión válida.');

        return $response->json();
    }

    private function redirect(array $data, string $host): string
    {
        $url = $data['url'] ?? '';
        abort_unless(is_string($url) && parse_url($url, PHP_URL_SCHEME) === 'https'
            && parse_url($url, PHP_URL_HOST) === $host, 502, 'Stripe no devolvió un enlace válido.');

        return $url;
    }

    private function returnUrl(): string
    {
        $url = (string) config('partepro.stripe_test.return_url');
        $host = parse_url($url, PHP_URL_HOST);
        $scheme = parse_url($url, PHP_URL_SCHEME);
        abort_unless(in_array($host, ['localhost', '127.0.0.1'], true) && in_array($scheme, ['http', 'https'], true)
            && parse_url($url, PHP_URL_QUERY) === null && parse_url($url, PHP_URL_FRAGMENT) === null, 503,
            'Configura la URL local de vuelta de Stripe.');

        return $url;
    }
}
