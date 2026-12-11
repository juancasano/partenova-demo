<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('pending_s3_deletions', function (Blueprint $table) {
            $table->id();
            $table->string('path');
            $table->boolean('directory');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('pending_s3_deletions');
    }
};
