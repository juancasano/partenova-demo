<?php

namespace Tests\Unit;

use App\Services\QuoteCalculator;
use OverflowException;
use PHPUnit\Framework\TestCase;

class QuoteCalculatorTest extends TestCase
{
    public function test_it_rounds_lines_and_applies_all_tax_rates_in_whole_cents(): void
    {
        $calculator = new QuoteCalculator;

        $amounts = $calculator->calculate([
            ['quantity' => '0.50', 'unit_price_cents' => 5, 'tax_rate' => 21],
            ['quantity' => '1.25', 'unit_price_cents' => 1001, 'tax_rate' => 10],
            ['quantity' => '2.00', 'unit_price_cents' => 249, 'tax_rate' => 4],
            ['quantity' => '1.00', 'unit_price_cents' => 85, 'tax_rate' => 0],
        ], 7);

        $this->assertSame([
            'subtotal_cents' => 1837,
            'tax_cents' => 146,
            'irpf_cents' => 129,
            'total_cents' => 1854,
        ], $amounts);
        $this->assertSame(['base_cents' => 5, 'tax_cents' => 1], $calculator->line('1.00', 5, 10));
    }

    public function test_it_preserves_the_largest_safe_integer_and_rejects_overflow(): void
    {
        $calculator = new QuoteCalculator;
        $price = QuoteCalculator::MAX_CENTS;

        $this->assertSame($price, $calculator->line('1.00', $price, 0)['base_cents']);
        $this->expectException(OverflowException::class);

        $calculator->line('2.00', $price, 0);
    }
}
