<?php

namespace App\Http\Controllers;

use App\Http\Requests\SendDocumentEmailRequest;
use App\Models\Quote;
use App\Models\WorkOrder;
use App\Services\DocumentEmailService;
use Illuminate\Http\Response;

class DocumentEmailController extends Controller
{
    public function quote(SendDocumentEmailRequest $request, Quote $quote, DocumentEmailService $email): Response
    {
        $email->send($quote, $request->validated());

        return response()->noContent();
    }

    public function workOrder(SendDocumentEmailRequest $request, WorkOrder $workOrder, DocumentEmailService $email): Response
    {
        $email->send($workOrder, $request->validated());

        return response()->noContent();
    }
}
