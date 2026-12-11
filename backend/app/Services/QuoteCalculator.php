<?php

namespace App\Services;

use OverflowException;

class QuoteCalculator
{
    public const MAX_CENTS = 9_007_199_254_740_991;

    public function calculate(array $items, int $irpfRate): array
    {
        $subtotal = 0;
        $tax = 0;

        foreach ($items as $item) {
            $line = $this->line((string) $item['quantity'], (int) $item['unit_price_cents'], (int) $item['tax_rate']);
            $subtotal = $this->checkedCents((string) ($subtotal + $line['base_cents']));
            $tax = $this->checkedCents((string) ($tax + $line['tax_cents']));
        }

        $irpf = $this->percentage($subtotal, $irpfRate);

        return [
            'subtotal_cents' => $subtotal,
            'tax_cents' => $tax,
            'irpf_cents' => $irpf,
            'total_cents' => $this->checkedCents((string) ($subtotal + $tax - $irpf)),
        ];
    }

    public function line(string $quantity, int $price, int $rate): array
    {
        $base = $this->roundCents(bcmul($quantity, (string) $price, 2));

        return [
            'base_cents' => $base,
            'tax_cents' => $this->percentage($base, $rate),
        ];
    }

    private function percentage(int $amount, int $rate): int
    {
        return $this->roundCents(bcdiv(bcmul((string) $amount, (string) $rate, 0), '100', 2));
    }

    private function roundCents(string $amount): int
    {
        return $this->checkedCents(bcadd($amount, '0.5', 0));
    }

    private function checkedCents(string $amount): int
    {
        if (bccomp($amount, (string) self::MAX_CENTS, 0) > 0) {
            throw new OverflowException('El importe supera el máximo que puede representarse en céntimos.');
        }

        return (int) $amount;
    }
}
