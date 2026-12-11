<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('users', function (Blueprint $table): void {
            $table->string('stripe_test_customer_id')->nullable()->unique();
            $table->string('stripe_test_checkout_id')->nullable();
            $table->string('stripe_test_subscription_id')->nullable();
            $table->string('stripe_test_status')->nullable();
            $table->timestamp('stripe_test_paid_through')->nullable();
        });

        Schema::create('stripe_test_events', function (Blueprint $table): void {
            $table->string('id')->primary();
            $table->timestamp('processed_at');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('stripe_test_events');
        Schema::table('users', function (Blueprint $table): void {
            $table->dropUnique(['stripe_test_customer_id']);
            $table->dropColumn([
                'stripe_test_customer_id', 'stripe_test_checkout_id', 'stripe_test_subscription_id',
                'stripe_test_status', 'stripe_test_paid_through',
            ]);
        });
    }
};
