<?php

namespace App\Services;

use App\Models\Quote;
use App\Models\User;
use App\Models\WorkOrder;
use Carbon\CarbonInterface;
use Illuminate\Database\Query\Builder;
use Illuminate\Http\Exceptions\HttpResponseException;
use Illuminate\Support\Facades\DB;

class PlanLimitService
{
    private const QUOTE = 'quote';

    private const WORK_ORDER = 'work_order';

    // El llamador guarda el documento y su alta en la misma transacción con la cuenta bloqueada.
    public function recordCreation(User $user, Quote|WorkOrder $document): void
    {
        $type = $document instanceof Quote ? self::QUOTE : self::WORK_ORDER;
        $createdAt = $document->created_at;

        if (config('partepro.enforce_plan_limits')) {
            $start = $createdAt->copy()->setTimezone(config('app.display_timezone'))->startOfMonth();
            $count = $this->creationsInMonth($user, $start)
                ->where('document_type', $type)
                ->count();

            if ($count >= $this->limit($user, $type)) {
                $label = $type === self::QUOTE ? 'presupuestos' : 'partes';

                throw new HttpResponseException(response()->json([
                    'message' => "Has alcanzado el límite mensual de {$label} de tu plan. Consulta el próximo reinicio en Inicio.",
                    'code' => 'PLAN_LIMIT_REACHED',
                ], 403));
            }
        }

        DB::table('document_creations')->insert([
            'user_id' => $user->id,
            'document_type' => $type,
            'document_id' => $document->id,
            'created_at' => $createdAt,
        ]);
    }

    public function usage(User $user): array
    {
        $start = now(config('app.display_timezone'))->startOfMonth();
        $counts = $this->creationsInMonth($user, $start)
            ->selectRaw('document_type, count(*) as total')
            ->groupBy('document_type')
            ->pluck('total', 'document_type');

        return [
            'plan' => $user->effectivePlan(),
            'billing_test_enabled' => StripeTestBilling::enabled(),
            'limits_enabled' => (bool) config('partepro.enforce_plan_limits'),
            'resets_on' => $start->copy()->addMonth()->toDateString(),
            'quotes' => [
                'used' => (int) ($counts[self::QUOTE] ?? 0),
                'limit' => $this->limit($user, self::QUOTE),
            ],
            'work_orders' => [
                'used' => (int) ($counts[self::WORK_ORDER] ?? 0),
                'limit' => $this->limit($user, self::WORK_ORDER),
            ],
        ];
    }

    private function creationsInMonth(User $user, CarbonInterface $start): Builder
    {
        return DB::table('document_creations')
            ->where('user_id', $user->id)
            ->where('created_at', '>=', $start->copy()->utc())
            ->where('created_at', '<', $start->copy()->addMonth()->utc());
    }

    private function limit(User $user, string $type): int
    {
        $plan = $user->effectivePlan() === 'pro' ? 'pro' : 'free';
        $documents = $type === self::QUOTE ? 'quotes' : 'work_orders';

        return (int) config("partepro.{$plan}_{$documents}_per_month");
    }
}
