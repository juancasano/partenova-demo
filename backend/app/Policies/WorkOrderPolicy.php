<?php

namespace App\Policies;

use App\Models\User;
use App\Models\WorkOrder;
use Illuminate\Auth\Access\Response;

class WorkOrderPolicy
{
    public function view(User $user, WorkOrder $order): Response
    {
        return $order->user_id === $user->id
            ? Response::allow()
            : Response::deny('No tienes permiso para acceder a este parte.');
    }

    public function update(User $user, WorkOrder $order): Response
    {
        return $this->view($user, $order);
    }

    public function delete(User $user, WorkOrder $order): Response
    {
        return $this->view($user, $order);
    }
}
