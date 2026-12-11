<?php

namespace App\Http\Controllers;

use App\Http\Requests\ClientIndexRequest;
use App\Http\Requests\ClientRequest;
use App\Http\Resources\ClientResource;
use App\Models\Client;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\QueryException;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Resources\Json\AnonymousResourceCollection;
use Illuminate\Support\Facades\Gate;

class ClientController extends Controller
{
    public function index(ClientIndexRequest $request): AnonymousResourceCollection
    {
        $clients = $request->user()->clients()->latest('id');
        $search = $request->validated('search');

        if ($search !== null) {
            $pattern = '%'.addcslashes($search, '\\%_').'%';
            $clients->where(function (Builder $query) use ($pattern): void {
                $query->whereLike('name', $pattern)
                    ->orWhereLike('tax_id', $pattern)
                    ->orWhereLike('phone', $pattern);
            });
        }

        return ClientResource::collection($clients->paginate((int) $request->validated('per_page', 15))->withQueryString());
    }

    public function store(ClientRequest $request): JsonResponse
    {
        $client = $request->user()->clients()->create($request->validated());

        return (new ClientResource($client))->response()->setStatusCode(201);
    }

    public function show(Client $client): ClientResource
    {
        Gate::authorize('view', $client);

        return new ClientResource($client);
    }

    public function update(ClientRequest $request, Client $client): ClientResource
    {
        $client->update($request->validated());

        return new ClientResource($client);
    }

    public function destroy(Client $client): JsonResponse
    {
        Gate::authorize('delete', $client);

        try {
            $client->delete();
        } catch (QueryException $exception) {
            if ((int) ($exception->errorInfo[1] ?? 0) !== 1451) {
                throw $exception;
            }

            return response()->json(['message' => 'El cliente tiene presupuestos o partes asociados.'], 409);
        }

        return response()->json(['data' => ['message' => 'Cliente eliminado.']]);
    }
}
