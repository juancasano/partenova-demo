<?php

namespace App\Enums;

enum QuoteStatus: string
{
    case Draft = 'draft';
    case Sent = 'sent';
    case Accepted = 'accepted';
    case Rejected = 'rejected';

    public function canMoveTo(self $status): bool
    {
        return match ($this) {
            self::Draft => in_array($status, [self::Sent, self::Accepted, self::Rejected], true),
            self::Sent => in_array($status, [self::Draft, self::Accepted, self::Rejected], true),
            self::Accepted, self::Rejected => false,
        };
    }

    public function label(): string
    {
        return match ($this) {
            self::Draft => 'Borrador',
            self::Sent => 'Enviado',
            self::Accepted => 'Aceptado',
            self::Rejected => 'Rechazado',
        };
    }
}
