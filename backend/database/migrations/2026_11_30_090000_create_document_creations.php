<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        if (! Schema::hasTable('document_creations')) {
            Schema::create('document_creations', function (Blueprint $table) {
                $table->foreignId('user_id')->constrained()->cascadeOnDelete();
                $table->enum('document_type', ['quote', 'work_order']);
                $table->unsignedBigInteger('document_id');
                $table->timestamp('created_at');

                // La alta pertenece a la cuenta aunque después se borre el documento.
                $table->unique(['document_type', 'document_id']);
                $table->index(['user_id', 'created_at']);
            });
        }

        foreach (['quotes' => 'quote', 'work_orders' => 'work_order'] as $source => $type) {
            DB::table('document_creations')->insertOrIgnoreUsing(
                ['user_id', 'document_type', 'document_id', 'created_at'],
                DB::table($source)->selectRaw('user_id, ?, id, created_at', [$type])->whereNotNull('created_at'),
            );
        }
    }

    public function down(): void
    {
        Schema::dropIfExists('document_creations');
    }
};
