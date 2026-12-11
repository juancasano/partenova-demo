<?php

namespace App\Http\Controllers;

use App\Enums\QuoteStatus;
use App\Services\PlanLimitService;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

class DashboardController extends Controller
{
    public function __invoke(Request $request, PlanLimitService $limits): JsonResource
    {
        $user = $request->user();
        $quotes = $user->quotes();
        $counts = (clone $quotes)->selectRaw('status, count(*) as amount')->groupBy('status')->pluck('amount', 'status');
        $workOrderCounts = $user->workOrders()
            ->selectRaw('status, count(*) as amount')->groupBy('status')->pluck('amount', 'status');
        $start = now(config('app.display_timezone'))->startOfMonth();
        $acceptedTotal = $quotes->where('status', QuoteStatus::Accepted->value)
            ->where('issue_date', '>=', $start->toDateString())
            ->where('issue_date', '<', $start->copy()->addMonth()->toDateString())
            ->sum('total_cents');

        return JsonResource::make([
            'quotes_by_status' => [
                'draft' => (int) ($counts['draft'] ?? 0),
                'sent' => (int) ($counts['sent'] ?? 0),
                'accepted' => (int) ($counts['accepted'] ?? 0),
                'rejected' => (int) ($counts['rejected'] ?? 0),
            ],
            'work_orders_by_status' => [
                'open' => (int) ($workOrderCounts['open'] ?? 0),
                'signed' => (int) ($workOrderCounts['signed'] ?? 0),
            ],
            'accepted_quotes_monthly_total_cents' => (int) $acceptedTotal,
            'plan_usage' => $limits->usage($user),
        ]);
    }
}
