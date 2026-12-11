<?php

namespace Database\Seeders;

use App\Enums\QuoteStatus;
use App\Models\User;
use App\Services\DocumentNumberGenerator;
use App\Services\PlanLimitService;
use App\Services\QuoteCalculator;
use Illuminate\Database\Seeder;
use Illuminate\Support\Facades\DB;

class DemoSeeder extends Seeder
{
    private const DEMO_EMAIL = 'demo@partenova.test';

    private const DEMO_NAME = 'Taller ParteNova';

    private const OLD_DEMO_EMAIL = 'demo@partepro.test';

    private const OLD_DEMO_NAME = 'Taller PartePro';

    public function run(DocumentNumberGenerator $numbers, QuoteCalculator $calculator, PlanLimitService $limits): void
    {
        if (! app()->environment(['local', 'testing'])) {
            return;
        }

        DB::transaction(function () use ($numbers, $calculator, $limits): void {
            $user = User::query()->where('email', self::DEMO_EMAIL)->lockForUpdate()->first()
                ?? User::query()->where('email', self::OLD_DEMO_EMAIL)->lockForUpdate()->first()
                ?? User::query()->firstOrCreate(
                    ['email' => self::DEMO_EMAIL],
                    ['name' => self::DEMO_NAME, 'password' => 'Demo1234!'],
                );

            if ($user->email === self::OLD_DEMO_EMAIL) {
                $user->email = self::DEMO_EMAIL;
                if ($user->name === self::OLD_DEMO_NAME) {
                    $user->name = self::DEMO_NAME;
                }
                $user->save();
            }

            $profile = $user->businessProfile()->firstOrCreate([], [
                'business_name' => self::DEMO_NAME,
                'email' => self::DEMO_EMAIL,
                'legal_footer' => 'Datos de ejemplo de ParteNova.',
            ]);
            foreach ([
                'business_name' => [self::OLD_DEMO_NAME, self::DEMO_NAME],
                'email' => [self::OLD_DEMO_EMAIL, self::DEMO_EMAIL],
                'legal_footer' => ['Datos de ejemplo de PartePro.', 'Datos de ejemplo de ParteNova.'],
            ] as $field => [$old, $new]) {
                if ($profile->{$field} === $old) {
                    $profile->{$field} = $new;
                }
            }
            if ($profile->isDirty()) {
                $profile->save();
            }

            $mirador = $user->clients()->firstOrCreate(['name' => 'Comunidad Mirador'], [
                'email' => 'mirador@example.test',
            ]);
            $llevant = $user->clients()->firstOrCreate(['name' => 'Estudio Llevant'], [
                'email' => 'llevant@example.test',
            ]);

            $items = [
                ['description' => 'Revisión de instalación', 'quantity' => '1.50', 'unit_price_cents' => 6500, 'tax_rate' => 21, 'position' => 0],
                ['description' => 'Material de sustitución', 'quantity' => '2.00', 'unit_price_cents' => 2450, 'tax_rate' => 10, 'position' => 1],
            ];
            $amounts = $calculator->calculate($items, 7) + ['irpf_rate' => 7];
            $now = now(config('app.display_timezone'));
            $today = $now->toDateString();

            foreach ([
                ['Cliente de demo: renovación de la sala técnica.', $mirador->id, QuoteStatus::Accepted],
                ['Cliente de demo: revisión de temporada.', $llevant->id, QuoteStatus::Draft],
            ] as [$notes, $clientId, $status]) {
                if (! $user->quotes()->where('notes', $notes)->exists()) {
                    $quote = $user->quotes()->create($amounts + [
                        'number' => $numbers->nextQuote($user, $today),
                        'client_id' => $clientId,
                        'status' => $status,
                        'issue_date' => $today,
                        'valid_until' => $now->copy()->addDays(30)->toDateString(),
                        'notes' => $notes,
                    ]);
                    $limits->recordCreation($user, $quote);
                    $quote->items()->createMany($items);
                }
            }

            $summary = 'Parte de demo: mantenimiento de la instalación.';

            if (! $user->workOrders()->where('summary', $summary)->exists()) {
                $order = $user->workOrders()->create($amounts + [
                    'number' => $numbers->nextWorkOrder($user, $today),
                    'client_id' => $llevant->id,
                    'work_date' => $today,
                    'summary' => $summary,
                ]);
                $limits->recordCreation($user, $order);
                $order->items()->createMany($items);
            }
        }, attempts: 3);
    }
}
