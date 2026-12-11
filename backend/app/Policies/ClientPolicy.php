<?php

namespace App\Policies;

use App\Models\Client;
use App\Models\User;
use Illuminate\Auth\Access\Response;

class ClientPolicy
{
    public function view(User $user, Client $client): Response
    {
        return $client->user_id === $user->id
            ? Response::allow()
            : Response::deny('No tienes permiso para acceder a este cliente.');
    }

    public function update(User $user, Client $client): Response
    {
        return $this->view($user, $client);
    }

    public function delete(User $user, Client $client): Response
    {
        return $this->view($user, $client);
    }
}
