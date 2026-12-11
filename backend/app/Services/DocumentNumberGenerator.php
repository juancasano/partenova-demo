<?php

namespace App\Services;

use App\Models\User;
use Illuminate\Support\Facades\DB;

class DocumentNumberGenerator
{
    public function nextQuote(User $user, string $issueDate): string
    {
        return $this->next($user, 'quote', 'PRE', (int) substr($issueDate, 0, 4));
    }

    public function nextWorkOrder(User $user, string $workDate): string
    {
        return $this->next($user, 'work_order', 'PAR', (int) substr($workDate, 0, 4));
    }

    private function next(User $user, string $type, string $prefix, int $year): string
    {
        // La transacción de alta mantiene el bloqueo de la secuencia hasta guardar el documento.
        $identity = ['user_id' => $user->id, 'type' => $type, 'year' => $year];

        DB::table('document_sequences')->insertOrIgnore($identity);
        $sequence = DB::table('document_sequences')->where($identity)->lockForUpdate()->first();
        $number = $sequence->last_number + 1;

        DB::table('document_sequences')->where('id', $sequence->id)->update(['last_number' => $number]);

        return sprintf('%s-%d-%04d', $prefix, $year, $number);
    }
}
