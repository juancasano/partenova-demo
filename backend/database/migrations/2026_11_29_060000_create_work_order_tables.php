<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('work_orders', function (Blueprint $table): void {
            $table->id();
            $table->foreignId('user_id')->constrained()->cascadeOnDelete();
            $table->foreignId('client_id')->constrained()->restrictOnDelete();
            $table->foreignId('quote_id')->nullable()->unique()->constrained()->nullOnDelete();
            $table->string('number');
            $table->enum('status', ['open', 'signed'])->default('open');
            $table->date('work_date');
            $table->text('summary')->nullable();
            $table->unsignedBigInteger('subtotal_cents');
            $table->unsignedBigInteger('tax_cents');
            $table->unsignedTinyInteger('irpf_rate')->default(0);
            $table->unsignedBigInteger('irpf_cents')->default(0);
            $table->unsignedBigInteger('total_cents');
            $table->string('signed_by_name')->nullable();
            $table->timestamp('signed_at')->nullable();
            $table->string('signature_s3_key')->nullable();
            $table->string('pdf_s3_key')->nullable();
            $table->timestamps();

            $table->unique(['user_id', 'number']);
            $table->index(['user_id', 'status']);
            $table->index(['user_id', 'created_at']);
        });

        Schema::create('work_order_items', function (Blueprint $table): void {
            $table->id();
            $table->foreignId('work_order_id')->constrained()->cascadeOnDelete();
            $table->text('description');
            $table->decimal('quantity', 10, 2);
            $table->unsignedBigInteger('unit_price_cents');
            $table->unsignedTinyInteger('tax_rate');
            $table->unsignedInteger('position')->default(0);
        });

        Schema::create('work_order_photos', function (Blueprint $table): void {
            $table->id();
            $table->foreignId('work_order_id')->constrained()->cascadeOnDelete();
            $table->enum('phase', ['before', 'during', 'after']);
            $table->string('caption')->nullable();
            $table->string('s3_key');
            $table->string('mime_type');
            $table->unsignedInteger('size_bytes');
            $table->timestamps();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('work_order_photos');
        Schema::dropIfExists('work_order_items');
        Schema::dropIfExists('work_orders');
    }
};
