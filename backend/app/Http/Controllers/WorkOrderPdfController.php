<?php

namespace App\Http\Controllers;

use App\Models\WorkOrder;
use App\Services\PdfService;
use Illuminate\Http\JsonResponse;

class WorkOrderPdfController extends Controller
{
    public function store(WorkOrder $workOrder, PdfService $pdf): JsonResponse
    {
        $pdf->store($workOrder);

        return $this->show($workOrder->refresh(), $pdf);
    }

    public function show(WorkOrder $workOrder, PdfService $pdf): JsonResponse
    {
        if ($workOrder->pdf_s3_key === null) {
            return response()->json(['message' => 'Este parte todavía no tiene PDF.'], 404);
        }

        return response()->json($pdf->download($workOrder));
    }
}
