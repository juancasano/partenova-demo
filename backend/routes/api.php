<?php

use App\Http\Controllers\AuthController;
use App\Http\Controllers\ClientController;
use App\Http\Controllers\DashboardController;
use App\Http\Controllers\DocumentEmailController;
use App\Http\Controllers\HealthController;
use App\Http\Controllers\ProfileController;
use App\Http\Controllers\QuoteController;
use App\Http\Controllers\QuotePdfController;
use App\Http\Controllers\StripeTestController;
use App\Http\Controllers\WorkOrderController;
use App\Http\Controllers\WorkOrderMediaController;
use App\Http\Controllers\WorkOrderPdfController;
use Illuminate\Support\Facades\Route;

Route::get('/health', HealthController::class)->middleware('throttle:30,1');
Route::post('billing/stripe-test/webhook', [StripeTestController::class, 'webhook']);

Route::prefix('auth')->middleware('throttle:5,1')->group(function (): void {
    Route::post('register', [AuthController::class, 'register']);
    Route::post('login', [AuthController::class, 'login']);
});

Route::middleware('auth:sanctum')->group(function (): void {
    Route::get('auth/me', [AuthController::class, 'me']);
    Route::post('auth/logout', [AuthController::class, 'logout']);

    Route::get('dashboard/summary', DashboardController::class);
    Route::get('billing/stripe-test', [StripeTestController::class, 'show']);
    Route::post('billing/stripe-test/checkout', [StripeTestController::class, 'checkout'])->middleware('throttle:5,1,billing-test');
    Route::post('billing/stripe-test/portal', [StripeTestController::class, 'portal'])->middleware('throttle:5,1,billing-test');
    Route::get('profile', [ProfileController::class, 'show']);
    Route::put('profile', [ProfileController::class, 'update']);
    Route::post('profile/logo', [ProfileController::class, 'uploadLogo']);
    Route::delete('profile/logo', [ProfileController::class, 'deleteLogo']);

    Route::apiResource('clients', ClientController::class);

    Route::get('quotes', [QuoteController::class, 'index']);
    Route::post('quotes', [QuoteController::class, 'store']);
    Route::get('quotes/{quote}', [QuoteController::class, 'show'])->can('view', 'quote');
    Route::put('quotes/{quote}', [QuoteController::class, 'update'])->can('update', 'quote');
    Route::delete('quotes/{quote}', [QuoteController::class, 'destroy'])->can('delete', 'quote');
    Route::patch('quotes/{quote}/status', [QuoteController::class, 'changeStatus'])->can('update', 'quote');
    Route::post('quotes/{quote}/pdf', [QuotePdfController::class, 'store'])->can('update', 'quote');
    Route::get('quotes/{quote}/pdf', [QuotePdfController::class, 'show'])->can('view', 'quote');
    Route::post('quotes/{quote}/pdf/email', [DocumentEmailController::class, 'quote'])
        ->can('view', 'quote')->middleware('throttle:5,1,document-email');
    Route::post('quotes/{quote}/convert-to-work-order', [WorkOrderController::class, 'convert'])->can('view', 'quote');

    Route::get('work-orders', [WorkOrderController::class, 'index']);
    Route::post('work-orders', [WorkOrderController::class, 'store']);
    Route::get('work-orders/{workOrder}', [WorkOrderController::class, 'show'])->can('view', 'workOrder');
    Route::put('work-orders/{workOrder}', [WorkOrderController::class, 'update'])->can('update', 'workOrder');
    Route::delete('work-orders/{workOrder}', [WorkOrderController::class, 'destroy'])->can('delete', 'workOrder');
    Route::post('work-orders/{workOrder}/photos', [WorkOrderMediaController::class, 'storePhoto'])->can('update', 'workOrder');
    Route::delete('work-orders/{workOrder}/photos/{photoId}', [WorkOrderMediaController::class, 'deletePhoto'])
        ->whereNumber('photoId')->can('update', 'workOrder');
    Route::post('work-orders/{workOrder}/sign', [WorkOrderMediaController::class, 'sign'])->can('update', 'workOrder');
    Route::post('work-orders/{workOrder}/pdf', [WorkOrderPdfController::class, 'store'])->can('update', 'workOrder');
    Route::get('work-orders/{workOrder}/pdf', [WorkOrderPdfController::class, 'show'])->can('view', 'workOrder');
    Route::post('work-orders/{workOrder}/pdf/email', [DocumentEmailController::class, 'workOrder'])
        ->can('view', 'workOrder')->middleware('throttle:5,1,document-email');
});
