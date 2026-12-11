<?php

namespace App\Mail;

use Illuminate\Mail\Mailable;
use Illuminate\Mail\Mailables\Address;
use Illuminate\Mail\Mailables\Attachment;
use Illuminate\Mail\Mailables\Content;
use Illuminate\Mail\Mailables\Envelope;

class DocumentPdf extends Mailable
{
    public function __construct(
        private string $label,
        private string $number,
        private string $pdf,
        private string $replyAddress,
    ) {}

    public function envelope(): Envelope
    {
        return new Envelope(
            replyTo: [new Address($this->replyAddress)],
            subject: "{$this->label} {$this->number}",
        );
    }

    public function content(): Content
    {
        return new Content(text: 'emails.document-pdf', with: ['label' => $this->label, 'number' => $this->number]);
    }

    public function attachments(): array
    {
        return [Attachment::fromData(fn (): string => $this->pdf, "{$this->number}.pdf")->withMime('application/pdf')];
    }
}
