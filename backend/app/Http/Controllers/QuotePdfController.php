<?php

namespace App\Http\Controllers;

use App\Models\Quote;
use App\Services\PdfService;
use Illuminate\Http\JsonResponse;

class QuotePdfController extends Controller
{
    public function store(Quote $quote, PdfService $pdf): JsonResponse
    {
        $pdf->store($quote);

        return $this->show($quote->refresh(), $pdf);
    }

    public function show(Quote $quote, PdfService $pdf): JsonResponse
    {
        if ($quote->pdf_s3_key === null) {
            return response()->json(['message' => 'Este presupuesto todavía no tiene PDF.'], 404);
        }

        return response()->json($pdf->download($quote));
    }
}
