<?php

namespace App\Http\Controllers;

use App\Enums\QuoteStatus;
use App\Http\Requests\QuoteIndexRequest;
use App\Http\Requests\QuoteRequest;
use App\Http\Requests\QuoteStatusRequest;
use App\Http\Resources\QuoteResource;
use App\Models\Client;
use App\Models\Quote;
use App\Models\QuoteItem;
use App\Models\User;
use App\Services\DocumentNumberGenerator;
use App\Services\PlanLimitService;
use App\Services\QuoteCalculator;
use App\Services\S3StorageService;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Http\Exceptions\HttpResponseException;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Resources\Json\AnonymousResourceCollection;
use Illuminate\Support\Arr;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Gate;
use Illuminate\Validation\ValidationException;
use OverflowException;

class QuoteController extends Controller
{
    public function index(QuoteIndexRequest $request): AnonymousResourceCollection
    {
        $quotes = $request->user()->quotes()->with(['client', 'workOrder:id,quote_id', 'user.businessProfile'])->latest('id');
        $filters = $request->validated();

        foreach (['status', 'client_id'] as $filter) {
            if (isset($filters[$filter])) {
                $quotes->where($filter, $filters[$filter]);
            }
        }

        if (isset($filters['search'])) {
            $pattern = '%'.addcslashes($filters['search'], '\\%_').'%';
            $quotes->where(function (Builder $query) use ($pattern): void {
                $query->whereLike('number', $pattern)
                    ->orWhereHas('client', fn (Builder $client) => $client->whereLike('name', $pattern));
            });
        }

        return QuoteResource::collection($quotes->paginate((int) ($filters['per_page'] ?? 15))->withQueryString());
    }

    public function store(QuoteRequest $request, QuoteCalculator $calculator, DocumentNumberGenerator $numbers, PlanLimitService $limits): JsonResponse
    {
        $data = $request->validated();
        $attributes = $this->attributes($data, $calculator);

        $quote = DB::transaction(function () use ($request, $data, $attributes, $numbers, $limits): Quote {
            // Serializa las altas de una cuenta, incluida la comprobación de su cuota.
            $user = User::query()->lockForUpdate()->findOrFail($request->user()->id);
            $this->authorizeClient((int) $data['client_id']);

            $quote = $user->quotes()->create($attributes + ['number' => $numbers->nextQuote($user, $data['issue_date'])]);
            $limits->recordCreation($user, $quote);
            $quote->items()->createMany($this->orderedItems($data['items']));

            return $quote;
        }, 3);

        return $this->show($quote)->response()->setStatusCode(201);
    }

    public function show(Quote $quote): QuoteResource
    {
        return new QuoteResource($quote->load(['client', 'items', 'workOrder:id,quote_id']));
    }

    public function update(QuoteRequest $request, Quote $quote, QuoteCalculator $calculator, S3StorageService $storage): QuoteResource
    {
        $data = $request->validated();
        $attributes = $this->attributes($data, $calculator);
        $items = $this->orderedItems($data['items']);

        $current = DB::transaction(function () use ($quote, $attributes, $items, $storage): Quote {
            $current = Quote::query()->lockForUpdate()->findOrFail($quote->id);
            abort_if($current->workOrder()->exists(), 409, 'El presupuesto ya convertido queda bloqueado para cambios.');
            abort_if($current->status === QuoteStatus::Rejected, 409, 'El presupuesto rechazado es de solo lectura.');
            $this->authorizeClient((int) $attributes['client_id']);
            $current->fill($attributes);

            if (! $current->isDirty() && ! $this->itemsHaveChanged($current, $items)) {
                return $current;
            }

            if ($current->status === QuoteStatus::Accepted) {
                $current->status = QuoteStatus::Draft;
            }

            $previousPdf = $current->pdf_s3_key;

            $current->forceFill(['pdf_s3_key' => null, 'pdf_client_snapshot' => null, 'pdf_context_revision' => null])->save();
            $current->items()->delete();
            $current->items()->createMany($items);

            $storage->queueDeletion($previousPdf);

            return $current;
        }, 3);

        return $this->show($current);
    }

    public function changeStatus(QuoteStatusRequest $request, Quote $quote, S3StorageService $storage): QuoteResource
    {
        $newStatus = QuoteStatus::from($request->validated('status'));
        $revision = $request->validated('acceptance_revision');

        $current = DB::transaction(function () use ($quote, $newStatus, $revision, $storage): Quote {
            $current = Quote::query()->lockForUpdate()->findOrFail($quote->id);

            if ($newStatus === QuoteStatus::Accepted && ! hash_equals($current->acceptanceRevision(), $revision)) {
                throw new HttpResponseException(response()->json([
                    'message' => 'El presupuesto ha cambiado. Revisa el contenido y el total actualizado antes de aceptarlo.',
                    'code' => 'QUOTE_REVISION_MISMATCH',
                ], 409));
            }

            if ($current->status === $newStatus) {
                return $current;
            }

            if (! $current->status->canMoveTo($newStatus)) {
                throw new HttpResponseException(response()->json([
                    'message' => 'El presupuesto no puede pasar al estado solicitado.',
                ], 409));
            }

            if ($newStatus === QuoteStatus::Rejected) {
                $current->update(['status' => $newStatus]);

                return $current;
            }

            $previousPdf = $current->pdf_s3_key;
            $current->forceFill(['status' => $newStatus, 'pdf_s3_key' => null, 'pdf_client_snapshot' => null, 'pdf_context_revision' => null])->save();

            $storage->queueDeletion($previousPdf);

            return $current;
        }, 3);

        return $this->show($current);
    }

    public function destroy(Quote $quote, S3StorageService $storage): JsonResponse
    {
        DB::transaction(function () use ($quote, $storage): void {
            $current = Quote::query()->lockForUpdate()->findOrFail($quote->id);
            abort_if($current->workOrder()->exists(), 409, 'El presupuesto ya convertido queda bloqueado para cambios.');
            $storage->queueDeletion($current->pdfDirectory(), true);
            $current->delete();

        });

        return response()->json(['data' => ['message' => 'Presupuesto eliminado.']]);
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

        return Arr::only($data, ['client_id', 'issue_date']) + $amounts + [
            'valid_until' => $data['valid_until'] ?? null,
            'notes' => $data['notes'] ?? null,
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

    private function itemsHaveChanged(Quote $quote, array $items): bool
    {
        $values = static fn (QuoteItem $item): array => [
            $item->description,
            $item->quantity,
            $item->unit_price_cents,
            $item->tax_rate,
            (int) $item->position,
        ];

        $saved = $quote->items()->get()->map($values)->all();
        $updated = collect($items)->sortBy('position')->values()
            ->map(static fn (array $item): array => $values(new QuoteItem($item)))
            ->all();

        return $saved !== $updated;
    }
}
