<?php

namespace Tests\Feature;

use App\Mail\DocumentPdf;
use App\Models\Quote;
use App\Models\User;
use App\Models\WorkOrder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

class DocumentEmailTest extends TestCase
{
    use RefreshDatabase;

    public function test_quote_email_attaches_the_reviewed_pdf_and_replay_does_not_resend_it(): void
    {
        $disk = Storage::fake('s3');
        Mail::fake();
        config(['partepro.document_email_enabled' => true, 'mail.default' => 'smtp']);
        $owner = User::factory()->create();
        $owner->businessProfile()->create(['email' => 'oficina@example.test']);
        $client = $owner->clients()->create(['name' => 'Cliente de prueba']);
        Sanctum::actingAs($owner);

        $quote = $this->postJson('/api/v1/quotes', [
            'client_id' => $client->id,
            'issue_date' => now()->toDateString(),
            'irpf_rate' => 0,
            'items' => [['description' => 'Visita', 'quantity' => 1, 'unit_price_cents' => 1000, 'tax_rate' => 21]],
        ])->assertCreated()->json('data');
        $pdfPath = '/api/v1/quotes/'.$quote['id'].'/pdf';
        $revision = $this->postJson($pdfPath)->assertOk()->json('email_revision');
        $key = Quote::query()->findOrFail($quote['id'])->pdf_s3_key;
        $bytes = $disk->get($key);
        $payload = ['recipient' => 'presupuesto@example.test', 'revision' => $revision, 'request_id' => (string) Str::uuid()];

        $this->assertStringStartsWith('%PDF-', $bytes);
        $this->postJson($pdfPath.'/email', $payload)->assertNoContent();
        $this->postJson($pdfPath.'/email', $payload)->assertNoContent();
        Mail::assertSent(DocumentPdf::class, function (DocumentPdf $mail) use ($payload, $quote, $bytes): bool {
            $mail->assertHasTo($payload['recipient']);
            $mail->assertHasReplyTo('oficina@example.test');
            $mail->assertHasSubject('Presupuesto '.$quote['number']);
            $mail->assertHasAttachedData($bytes, $quote['number'].'.pdf', ['mime' => 'application/pdf']);

            return true;
        });

        $next = $this->postJson($pdfPath)->assertOk()->json('email_revision');
        $this->postJson($pdfPath.'/email', array_replace($payload, ['request_id' => (string) Str::uuid()]))->assertConflict();
        $this->postJson($pdfPath.'/email', array_replace($payload, ['recipient' => 'correo inválido']))
            ->assertUnprocessable()->assertJsonValidationErrors('recipient');
        config(['partepro.document_email_enabled' => false]);
        $this->getJson($pdfPath)->assertOk()->assertJsonPath('email_revision', null);
        $this->postJson($pdfPath.'/email', array_replace($payload, ['revision' => $next]))
            ->assertServiceUnavailable()->assertJsonPath('code', 'DOCUMENT_EMAIL_NOT_ATTEMPTED');

        Sanctum::actingAs(User::factory()->create());
        $this->postJson($pdfPath.'/email', $payload)->assertForbidden();
        Mail::assertSentCount(1);
    }

    public function test_quote_requires_regeneration_for_a_new_identity_and_gates_uncertain_replays(): void
    {
        Storage::fake('s3');
        config(['partepro.document_email_enabled' => true, 'mail.default' => 'smtp']);
        $owner = User::factory()->create();
        $client = $owner->clients()->create(['name' => 'Cliente anterior', 'email' => 'anterior@example.test']);
        Sanctum::actingAs($owner);
        $id = $this->postJson('/api/v1/quotes', [
            'client_id' => $client->id,
            'issue_date' => now()->toDateString(),
            'items' => [['description' => 'Visita', 'quantity' => 1, 'unit_price_cents' => 1000, 'tax_rate' => 21]],
        ])->assertCreated()->json('data.id');
        $path = "/api/v1/quotes/{$id}/pdf";
        $revision = $this->postJson($path)->assertOk()
            ->assertJsonPath('email_review.documented_client.name', 'Cliente anterior')->json('email_revision');
        $client->update(['email' => 'corregido@example.test']);
        $this->getJson($path)->assertConflict()->assertJsonPath('code', 'QUOTE_PDF_STALE');
        $revision = $this->postJson($path)->assertOk()->assertJsonPath('email_review.stale', false)
            ->assertJsonPath('email_review.suggested_recipient', 'corregido@example.test')->json('email_revision');
        $client->update(['name' => 'Nuevo titular', 'email' => 'nuevo@example.test']);
        $this->getJson($path)->assertConflict()->assertJsonPath('code', 'QUOTE_PDF_STALE');
        $this->getJson("/api/v1/quotes/{$id}")->assertOk()
            ->assertJsonPath('data.pdf_stale', true)
            ->assertJsonPath('data.email_review.stale', true);
        $payload = ['recipient' => 'nuevo@example.test', 'revision' => $revision, 'request_id' => (string) Str::uuid()];
        $this->postJson($path.'/email', $payload)->assertConflict()->assertJsonPath('code', 'QUOTE_PDF_STALE');
        $payload['revision'] = $this->postJson($path)->assertOk()
            ->assertJsonPath('email_review.documented_client.name', 'Nuevo titular')->json('email_revision');

        $pending = \Mockery::mock(\Illuminate\Mail\PendingMail::class);
        $pending->shouldReceive('send')->twice()->andReturnUsing(
            fn () => throw new \Symfony\Component\Mailer\Exception\TransportException('Confirmación perdida'),
            fn () => null,
        );
        Mail::shouldReceive('to')->with($payload['recipient'])->twice()->andReturn($pending);
        $this->postJson($path.'/email', $payload)->assertServiceUnavailable()->assertJsonPath('code', 'DOCUMENT_EMAIL_UNCERTAIN');
        $this->postJson($path.'/email', $payload)->assertConflict()->assertJsonPath('code', 'DOCUMENT_EMAIL_UNCERTAIN');
        $another = array_replace($payload, ['request_id' => (string) Str::uuid()]);
        $this->postJson($path.'/email', $another)->assertConflict()->assertJsonPath('code', 'DOCUMENT_EMAIL_UNCERTAIN');
        $this->postJson($path.'/email', $another + ['send_another' => true])->assertNoContent();
    }

    public function test_missing_pdf_and_pre_mail_failure_are_distinguished_from_uncertain_delivery(): void
    {
        $disk = Storage::fake('s3');
        Mail::fake();
        config(['partepro.document_email_enabled' => true, 'mail.default' => 'smtp']);
        $owner = User::factory()->create();
        $client = $owner->clients()->create(['name' => 'Cliente de prueba']);
        Sanctum::actingAs($owner);
        $quote = $this->postJson('/api/v1/quotes', [
            'client_id' => $client->id,
            'issue_date' => now()->toDateString(),
            'items' => [['description' => 'Visita', 'quantity' => 1, 'unit_price_cents' => 1000, 'tax_rate' => 21]],
        ])->assertCreated()->json('data');
        $path = '/api/v1/quotes/'.$quote['id'].'/pdf';
        $payload = ['recipient' => 'cliente@example.test', 'revision' => str_repeat('a', 64), 'request_id' => (string) Str::uuid()];

        $this->postJson($path.'/email', array_replace($payload, [
            'revision' => 'incorrecta', 'request_id' => 'incorrecto', 'send_another' => 'incorrecto',
        ]))->assertUnprocessable()
            ->assertJsonPath('errors.revision.0', 'El formato del campo revisión del PDF no es válido.')
            ->assertJsonPath('errors.request_id.0', 'El campo identificador del envío debe ser un identificador válido.')
            ->assertJsonPath('errors.send_another.0', 'El campo confirmación de otra copia debe ser verdadero o falso.');
        $this->postJson($path.'/email', $payload)->assertNotFound()->assertJsonPath('code', 'DOCUMENT_PDF_MISSING');
        $payload['revision'] = $this->postJson($path)->assertOk()->json('email_revision');
        $key = Quote::query()->findOrFail($quote['id'])->pdf_s3_key;
        $bytes = $disk->get($key);
        $disk->delete($key);
        $this->postJson($path.'/email', $payload)->assertServiceUnavailable()->assertJsonPath('code', 'DOCUMENT_EMAIL_NOT_ATTEMPTED');
        Mail::assertNothingSent();

        $disk->put($key, $bytes);
        $this->postJson($path.'/email', $payload)->assertNoContent();
        Mail::assertSentCount(1);
    }

    public function test_work_order_email_requires_a_signature_and_attaches_the_historical_pdf(): void
    {
        $disk = Storage::fake('s3');
        Mail::fake();
        config(['partepro.document_email_enabled' => true, 'mail.default' => 'smtp']);
        $owner = User::factory()->create();
        $client = $owner->clients()->create(['name' => 'Cliente del parte']);
        Sanctum::actingAs($owner);

        $order = $this->postJson('/api/v1/work-orders', [
            'client_id' => $client->id,
            'work_date' => now()->toDateString(),
            'irpf_rate' => 0,
            'items' => [],
        ])->assertCreated()->json('data');
        $path = '/api/v1/work-orders/'.$order['id'];
        $payload = ['recipient' => 'parte@example.test', 'revision' => str_repeat('a', 64), 'request_id' => (string) Str::uuid()];
        $this->postJson($path.'/pdf/email', $payload)->assertConflict();
        Mail::assertNothingSent();

        $revision = $this->post($path.'/sign', [
            'signed_by_name' => 'Cliente ficticio',
            'signing_revision' => $order['signing_revision'],
            'signature' => UploadedFile::fake()->image('firma.png'),
        ])->assertOk()->json('data.email_revision');
        $record = WorkOrder::query()->findOrFail($order['id']);
        $key = $record->pdf_s3_key;
        $bytes = $disk->get($key);
        $client->update(['name' => 'Nuevo titular', 'email' => 'nuevo@example.test']);
        $this->getJson($path.'/pdf')->assertOk()
            ->assertJsonPath('email_review.documented_client.name', 'Cliente del parte')
            ->assertJsonPath('email_review.suggested_recipient', null);

        $this->postJson($path.'/pdf/email', array_replace($payload, ['revision' => $revision]))->assertNoContent();
        Mail::assertSent(DocumentPdf::class, function (DocumentPdf $mail) use ($owner, $payload, $order, $bytes): bool {
            $mail->assertHasTo($payload['recipient']);
            $mail->assertHasReplyTo($owner->email);
            $mail->assertHasSubject('Parte firmado '.$order['number']);
            $mail->assertHasAttachedData($bytes, $order['number'].'.pdf', ['mime' => 'application/pdf']);

            return true;
        });
        $record->forceFill(['pdf_client_snapshot' => null])->save();
        $legacy = array_replace($payload, ['revision' => $revision, 'request_id' => (string) Str::uuid()]);
        $this->postJson($path.'/pdf/email', $legacy)->assertConflict();
        $this->postJson($path.'/pdf/email', $legacy + ['confirmed_legacy_pdf' => true])->assertNoContent();
        $this->assertSame($bytes, $disk->get($key));
        Mail::assertSentCount(2);
    }
}
