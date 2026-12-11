<?php

namespace App\Http\Controllers;

use App\Services\StripeTestBilling;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Response;

class StripeTestController extends Controller
{
    public function show(Request $request): JsonResponse
    {
        $user = $request->user();

        return response()->json(['data' => [
            'enabled' => StripeTestBilling::enabled(),
            'plan' => $user->effectivePlan(),
            'can_manage' => $user->stripe_test_customer_id !== null,
            'status' => $user->stripe_test_status,
            'paid_through' => $user->stripe_test_paid_through?->toISOString(),
            'free' => [
                'quotes' => config('partepro.free_quotes_per_month'),
                'work_orders' => config('partepro.free_work_orders_per_month'),
            ],
            'pro' => [
                'quotes' => config('partepro.pro_quotes_per_month'),
                'work_orders' => config('partepro.pro_work_orders_per_month'),
            ],
        ]]);
    }

    public function checkout(Request $request, StripeTestBilling $billing): JsonResponse
    {
        return response()->json(['data' => ['url' => $billing->checkout($request->user())]]);
    }

    public function portal(Request $request, StripeTestBilling $billing): JsonResponse
    {
        return response()->json(['data' => ['url' => $billing->portal($request->user())]]);
    }

    public function webhook(Request $request, StripeTestBilling $billing): Response
    {
        $billing->webhook($request->getContent(), (string) $request->header('Stripe-Signature'));

        return response()->noContent();
    }
}
