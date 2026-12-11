<?php

namespace App\Http\Controllers;

use App\Enums\QuoteStatus;
use App\Http\Requests\WorkOrderIndexRequest;
use App\Http\Requests\WorkOrderRequest;
use App\Http\Resources\WorkOrderResource;
use App\Models\Client;
use App\Models\Quote;
use App\Models\User;
use App\Models\WorkOrder;
use App\Services\DocumentNumberGenerator;
use App\Services\PlanLimitService;
use App\Services\QuoteCalculator;
use App\Services\S3StorageService;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Http\Exceptions\HttpResponseException;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\AnonymousResourceCollection;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Gate;
use Illuminate\Validation\ValidationException;
use OverflowException;

class WorkOrderController extends Controller
{
    public function index(WorkOrderIndexRequest $request): AnonymousResourceCollection
    {
        $orders = $request->user()->workOrders()->with('client')->latest('id');
        $filters = $request->validated();

        foreach (['status', 'client_id'] as $filter) {
            if (isset($filters[$filter])) {
                $orders->where($filter, $filters[$filter]);
            }
        }

        if (isset($filters['search'])) {
            $pattern = '%'.addcslashes($filters['search'], '\\%_').'%';
            $orders->where(function (Builder $query) use ($pattern): void {
                $query->whereLike('number', $pattern)
                    ->orWhereLike('summary', $pattern)
                    ->orWhereHas('client', fn (Builder $client) => $client->whereLike('name', $pattern));
            });
        }

        return WorkOrderResource::collection($orders->paginate((int) ($filters['per_page'] ?? 15))->withQueryString());
    }

    public function store(WorkOrderRequest $request, QuoteCalculator $calculator, DocumentNumberGenerator $numbers, PlanLimitService $limits): JsonResponse
    {
        $data = $request->validated();
        $attributes = $this->attributes($data, $calculator);

        $order = DB::transaction(function () use ($request, $data, $attributes, $numbers, $limits): WorkOrder {
            $user = User::query()->lockForUpdate()->findOrFail($request->user()->id);
            $this->authorizeClient((int) $data['client_id']);
            $order = $user->workOrders()->create($attributes + ['number' => $numbers->nextWorkOrder($user, $data['work_date'])]);
            $limits->recordCreation($user, $order);
            $order->items()->createMany($this->orderedItems($data['items']));

            return $order;
        }, 3);

        return $this->created($order);
    }

    public function convert(Request $request, Quote $quote, DocumentNumberGenerator $numbers, PlanLimitService $limits): JsonResponse
    {
        $order = DB::transaction(function () use ($request, $quote, $numbers, $limits): WorkOrder {
            $user = User::query()->lockForUpdate()->findOrFail($request->user()->id);
            $current = Quote::query()->lockForUpdate()->findOrFail($quote->id);
            $existing = $current->workOrder()->first();

            if ($existing !== null) {
                throw new HttpResponseException(response()->json([
                    'message' => 'El presupuesto ya tiene un parte de trabajo.',
                    'work_order_id' => $existing->id,
                ], 409));
            }

            if ($current->status !== QuoteStatus::Accepted) {
                throw ValidationException::withMessages(['quote' => 'El presupuesto debe estar aceptado para convertirlo.']);
            }

            $workDate = now(config('app.display_timezone'))->toDateString();
            $order = $user->workOrders()->create($current->only([
                'client_id', 'subtotal_cents', 'tax_cents', 'irpf_rate', 'irpf_cents', 'total_cents',
            ]) + [
                'quote_id' => $current->id,
                'number' => $numbers->nextWorkOrder($user, $workDate),
                'work_date' => $workDate,
                'summary' => $current->notes,
            ]);
            $limits->recordCreation($user, $order);
            $order->items()->createMany($current->items()->get()->map->only([
                'description', 'quantity', 'unit_price_cents', 'tax_rate', 'position',
            ])->all());

            return $order;
        }, 3);

        return $this->created($order);
    }

    public function show(WorkOrder $workOrder): WorkOrderResource
    {
        return new WorkOrderResource($workOrder->load(['client', 'items', 'photos']));
    }

    public function update(WorkOrderRequest $request, WorkOrder $workOrder, QuoteCalculator $calculator): WorkOrderResource
    {
        $data = $request->validated();
        $attributes = $this->attributes($data, $calculator);

        $current = DB::transaction(function () use ($workOrder, $attributes, $data): WorkOrder {
            $current = $workOrder->lockOpen();
            $this->authorizeClient((int) $data['client_id']);
            $current->update($attributes);
            $current->items()->delete();
            $current->items()->createMany($this->orderedItems($data['items']));

            return $current;
        }, 3);

        return $this->show($current);
    }

    public function destroy(WorkOrder $workOrder, S3StorageService $storage): JsonResponse
    {
        DB::transaction(function () use ($workOrder, $storage): void {
            $current = $workOrder->lockOpen();
            $current->delete();
            $storage->queueDeletion($current->storageDirectory(), true);
        });

        return response()->json(['data' => ['message' => 'Parte eliminado.']]);
    }

    private function created(WorkOrder $order): JsonResponse
    {
        return $this->show($order)->response()->setStatusCode(201);
    }

    private function authorizeClient(int $clientId): void
    {
        $client = Client::query()->sharedLock()->find($clientId);

        if ($client === null) {
            throw ValidationException::withMessages(['client_id' => __('validation.exists', ['attribute' => 'cliente'])]);
        }

        Gate::authorize('view', $client);
    }

    private function attributes(array $data, QuoteCalculator $calculator): array
    {
        $irpfRate = (int) ($data['irpf_rate'] ?? 0);

        try {
            $amounts = $calculator->calculate($data['items'], $irpfRate);
        } catch (OverflowException $exception) {
            throw ValidationException::withMessages(['items' => $exception->getMessage()]);
        }

        return $amounts + [
            'client_id' => $data['client_id'],
            'work_date' => $data['work_date'],
            'summary' => $data['summary'] ?? null,
            'irpf_rate' => $irpfRate,
        ];
    }

    private function orderedItems(array $items): array
    {
        foreach (array_keys($items) as $index) {
            $items[$index]['position'] ??= $index;
        }

        return $items;
    }
}
