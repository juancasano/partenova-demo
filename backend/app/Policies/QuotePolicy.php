<?php

namespace App\Policies;

use App\Models\Quote;
use App\Models\User;
use Illuminate\Auth\Access\Response;

class QuotePolicy
{
    public function view(User $user, Quote $quote): Response
    {
        return $quote->user_id === $user->id
            ? Response::allow()
            : Response::deny('No tienes permiso para acceder a este presupuesto.');
    }

    public function update(User $user, Quote $quote): Response
    {
        return $this->view($user, $quote);
    }

    public function delete(User $user, Quote $quote): Response
    {
        return $this->view($user, $quote);
    }
}
