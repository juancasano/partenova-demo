<?php

namespace App\Http\Controllers;

use App\Http\Requests\LoginRequest;
use App\Http\Requests\RegisterRequest;
use App\Http\Resources\UserResource;
use App\Models\User;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\DB;

class AuthController extends Controller
{
    public function register(RegisterRequest $request): JsonResponse
    {
        return DB::transaction(function () use ($request): JsonResponse {
            $user = User::query()->create($request->validated());
            $user->businessProfile()->create();

            return $this->tokenResponse($user, 201);
        });
    }

    public function login(LoginRequest $request): JsonResponse
    {
        $guard = Auth::guard('web');

        if (! $guard->once($request->validated())) {
            return response()->json(['message' => 'El correo o la contraseña son incorrectos.'], 401);
        }

        return $this->tokenResponse($guard->user());
    }

    public function me(Request $request): UserResource
    {
        return new UserResource($request->user());
    }

    public function logout(Request $request): JsonResponse
    {
        $request->user()->currentAccessToken()->delete();

        return response()->json(['data' => ['message' => 'Sesión cerrada.']]);
    }

    private function tokenResponse(User $user, int $status = 200): JsonResponse
    {
        return response()->json(['data' => [
            'user' => new UserResource($user),
            'token' => $user->createToken('partepro')->plainTextToken,
        ]], $status);
    }
}
