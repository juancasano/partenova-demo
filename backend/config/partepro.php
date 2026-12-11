<?php

return [
    'enforce_plan_limits' => (bool) env('ENFORCE_PLAN_LIMITS', false),
    'document_email_enabled' => (bool) env('DOCUMENT_EMAIL_ENABLED', false),
    'free_quotes_per_month' => (int) env('FREE_QUOTES_PER_MONTH', 10),
    'free_work_orders_per_month' => (int) env('FREE_WORK_ORDERS_PER_MONTH', 10),
    'pro_quotes_per_month' => (int) env('PRO_QUOTES_PER_MONTH', 100),
    'pro_work_orders_per_month' => (int) env('PRO_WORK_ORDERS_PER_MONTH', 100),
    'max_work_order_photos' => 12,
    'stripe_test' => [
        'enabled' => (bool) env('STRIPE_TEST_ENABLED', false),
        'secret' => env('STRIPE_TEST_SECRET'),
        'webhook_secret' => env('STRIPE_TEST_WEBHOOK_SECRET'),
        'price' => env('STRIPE_TEST_PRICE_ID'),
        'return_url' => env('STRIPE_TEST_RETURN_URL', 'http://localhost:4200/plans'),
    ],
];
