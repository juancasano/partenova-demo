<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        foreach (['quotes', 'work_orders'] as $table) {
            Schema::table($table, fn (Blueprint $table) => $table->json('pdf_client_snapshot')->nullable());
        }
    }

    public function down(): void
    {
        foreach (['quotes', 'work_orders'] as $table) {
            Schema::table($table, fn (Blueprint $table) => $table->dropColumn('pdf_client_snapshot'));
        }
    }
};
