import { createHash, randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';

const webOrigin = process.env.PARTENOVA_WEB_ORIGIN ?? 'http://localhost:4200';
const s3Origin = process.env.PARTENOVA_S3_ORIGIN ?? 'http://localhost:4566';
const mailpitOrigin = process.env.PARTENOVA_MAILPIT_ORIGIN ?? 'http://localhost:8026';
const api = webOrigin + '/api/v1';

async function createTestAccount(request) {
  const email = `ci-${randomUUID()}@example.test`;
  const password = 'CuentaFicticia123!';
  const account = await request.post(api + '/auth/register', {
    data: { name: 'Profesional ficticio', email, password, password_confirmation: password },
  });
  expect(account.status()).toBe(201);
  const { data: { token } } = await account.json();
  expect(token).toEqual(expect.any(String));
  const headers = { Authorization: `Bearer ${token}`, Accept: 'application/json' };

  const client = await request.post(api + '/clients', {
    headers,
    data: { name: 'Cliente ficticio' },
  });
  expect(client.status()).toBe(201);
  const { data: { id: clientId } } = await client.json();
  const quoteData = {
    client_id: clientId,
    issue_date: new Date().toISOString().slice(0, 10),
    items: [{ description: 'Trabajo ficticio', quantity: 1, unit_price_cents: 500, tax_rate: 21 }],
  };
  return { email, password, headers, quoteData, clientId };
}

test('un presupuesto se convierte en un parte firmado con foto y PDF', async ({ page, request }) => {
  test.setTimeout(60_000);
  const account = await createTestAccount(request);
  const created = await request.post(api + '/quotes', {
    headers: account.headers,
    data: account.quoteData,
  });
  expect(created.status()).toBe(201);
  const { data: draft } = await created.json();
  const acceptedQuote = await request.patch(api + `/quotes/${draft.id}/status`, {
    headers: account.headers,
    data: { status: 'accepted', acceptance_revision: draft.acceptance_revision },
  });
  expect(acceptedQuote.status()).toBe(200);

  function responseFor(path, method) {
    return page.waitForResponse(
      (response) => response.request().method() === method && new URL(response.url()).pathname === '/api/v1' + path,
    );
  }

  async function checkPdf(response) {
    expect(response.ok()).toBe(true);
    const { url } = await response.json();
    expect(new URL(url).origin).toBe(s3Origin);
    const pdf = await request.get(url);
    expect(pdf.status()).toBe(200);
    const bytes = await pdf.body();
    expect(bytes.subarray(0, 5).toString()).toBe('%PDF-');
    return bytes;
  }

  async function checkEmail(path, documentNumber, pdf) {
    const recipient = `ci-${randomUUID()}@example.test`;
    const open = page.getByRole('button', { name: 'Enviar por correo', exact: true });
    const dialog = page.getByRole('dialog', { name: 'Enviar PDF por correo' });
    const address = dialog.getByLabel('Correo del destinatario');

    async function matchingMessages() {
      const response = await request.get(mailpitOrigin + '/api/v1/search', {
        params: { query: `to:${recipient}` },
      });
      expect(response.ok()).toBe(true);
      return (await response.json()).messages ?? [];
    }

    await open.click();
    await address.fill(recipient);
    await dialog.getByRole('button', { name: 'Cancelar', exact: true }).click();
    await expect(dialog).toBeHidden();
    expect(await matchingMessages()).toHaveLength(0);

    await open.click();
    await address.fill(recipient);
    const sending = responseFor(path + '/pdf/email', 'POST');
    await dialog.getByRole('button', { name: 'Enviar PDF', exact: true }).click();
    expect((await sending).status()).toBe(204);
    await expect(dialog.getByRole('status')).toContainText(recipient);
    await dialog.getByRole('button', { name: 'Cerrar', exact: true }).click();

    await expect.poll(async () => (await matchingMessages()).length).toBe(1);
    const [{ ID: messageId }] = await matchingMessages();
    const message = await request.get(mailpitOrigin + '/api/v1/message/' + messageId);
    expect(message.ok()).toBe(true);
    const { Attachments, To, ReplyTo } = await message.json();
    expect(To).toMatchObject([{ Address: recipient }]);
    expect(ReplyTo).toMatchObject([{ Address: account.email }]);
    expect(Attachments).toMatchObject([
      { FileName: documentNumber + '.pdf', ContentType: 'application/pdf', Size: pdf.length },
    ]);

    const attachment = await request.get(
      mailpitOrigin + `/api/v1/message/${messageId}/part/${encodeURIComponent(Attachments[0].PartID)}`,
    );
    expect(attachment.ok()).toBe(true);
    expect(createHash('sha256').update(await attachment.body()).digest('hex')).toBe(
      createHash('sha256').update(pdf).digest('hex'),
    );
  }

  await page.goto(webOrigin);
  await page.getByLabel('Correo electrónico', { exact: true }).fill(account.email);
  await page.getByLabel('Contraseña', { exact: true }).fill(account.password);
  await page.getByRole('button', { name: 'Iniciar sesión' }).click();
  await page.getByRole('link', { name: 'Presupuestos', exact: true }).click();

  const accepted = page.locator('.item-card').filter({ hasText: 'Aceptado' });
  const quoteLink = accepted.getByRole('link', { name: 'Abrir', exact: true });
  const quotePath = await quoteLink.getAttribute('href');
  const quoteLoading = responseFor(quotePath, 'GET');
  await quoteLink.click();
  const { data: quote } = await (await quoteLoading).json();

  const generating = responseFor(quotePath + '/pdf', 'POST');
  await page.getByRole('button', { name: 'Generar PDF', exact: true }).click();
  const quotePdf = await checkPdf(await generating);
  await checkEmail(quotePath, quote.number, quotePdf);

  const converting = responseFor(quotePath + '/convert-to-work-order', 'POST');
  await page.getByRole('button', { name: 'Convertir a parte' }).click();
  expect((await converting).status()).toBe(201);
  await page.waitForURL(/\/work-orders\/\d+$/);

  const orderPath = new URL(page.url()).pathname;
  const caption = 'Foto ficticia de verificación';
  await page.getByLabel('Fase', { exact: true }).selectOption('after');
  await page.getByLabel('Pie de foto (opcional)').fill(caption);
  const image = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 154;
    canvas.height = 96;
    const context = canvas.getContext('2d');
    context.fillStyle = '#eef3f9';
    context.fillRect(0, 0, 154, 96);
    context.fillStyle = '#275473';
    context.fillRect(20, 18, 100, 60);
    return canvas.toDataURL('image/png').split(',')[1];
  });
  const uploading = responseFor(orderPath + '/photos', 'POST');
  await page.locator('input[type=file]').setInputFiles({
    name: 'foto-ficticia.png',
    mimeType: 'image/png',
    buffer: Buffer.from(image, 'base64'),
  });
  expect((await uploading).status()).toBe(201);
  await page.getByRole('img', { name: caption }).evaluate((photo) => photo.decode());

  const signer = 'Firma de Prueba';
  await page.getByLabel('Nombre y apellidos del firmante').fill(signer);
  const pad = page.locator('app-signature-pad canvas');
  await pad.scrollIntoViewIfNeeded();
  const bounds = await pad.boundingBox();
  expect(bounds).not.toBeNull();
  await page.mouse.move(bounds.x + bounds.width * 0.17, bounds.y + bounds.height * 0.63);
  await page.mouse.down();
  await page.mouse.move(bounds.x + bounds.width * 0.33, bounds.y + bounds.height * 0.23, { steps: 5 });
  await page.mouse.move(bounds.x + bounds.width * 0.43, bounds.y + bounds.height * 0.73, { steps: 5 });
  await page.mouse.move(bounds.x + bounds.width * 0.68, bounds.y + bounds.height * 0.43, { steps: 5 });
  await page.mouse.up();

  const signing = responseFor(orderPath + '/sign', 'POST');
  await page.getByRole('button', { name: 'Firmar y cerrar parte' }).click();
  expect((await signing).status()).toBe(200);
  await expect(page.getByRole('heading', { name: 'Firma registrada y PDF' })).toBeVisible();

  const reloading = responseFor(orderPath, 'GET');
  await page.reload();
  const { data: order } = await (await reloading).json();
  expect(order).toMatchObject({
    quote_id: quote.id,
    status: 'signed',
    signed_by_name: signer,
    subtotal_cents: quote.subtotal_cents,
    tax_cents: quote.tax_cents,
    irpf_cents: quote.irpf_cents,
    total_cents: quote.total_cents,
  });
  expect(order.photos).toHaveLength(1);
  await page.getByRole('img', { name: caption }).evaluate((photo) => photo.decode());
  await page.getByRole('img', { name: 'Firma del cliente' }).evaluate((signature) => signature.decode());

  const opening = responseFor(orderPath + '/pdf', 'GET');
  await page.getByRole('button', { name: 'Abrir PDF', exact: true }).click();
  const orderPdf = await checkPdf(await opening);
  await checkEmail(orderPath, order.number, orderPdf);
});

test('el borrado conserva el consumo, el tope bloquea altas y convertir suma un parte', async ({
  request,
}) => {
  const { headers, quoteData: data, clientId } = await createTestAccount(request);

  async function usage() {
    const summary = await request.get(api + '/dashboard/summary', { headers });
    expect(summary.ok()).toBe(true);
    return (await summary.json()).data.plan_usage;
  }

  const initial = await usage();
  expect(initial).toMatchObject({
    plan: 'free',
    limits_enabled: true,
    quotes: { used: 0, limit: 10 },
    work_orders: { used: 0, limit: 10 },
  });

  const first = await request.post(api + '/quotes', { headers, data });
  expect(first.status()).toBe(201);
  const { data: { id: firstId } } = await first.json();
  expect((await request.delete(api + '/quotes/' + firstId, { headers })).status()).toBe(200);
  expect((await usage()).quotes.used).toBe(1);

  let latest;
  for (let used = 1; used < initial.quotes.limit; used += 1) {
    const created = await request.post(api + '/quotes', { headers, data });
    expect(created.status()).toBe(201);
    latest = (await created.json()).data;
  }
  const denied = await request.post(api + '/quotes', { headers, data });
  expect(denied.status()).toBe(403);
  expect((await denied.json()).code).toBe('PLAN_LIMIT_REACHED');
  expect((await usage()).quotes).toEqual({ used: 10, limit: 10 });

  const quotePath = api + '/quotes/' + latest.id;
  const accepted = await request.patch(quotePath + '/status', {
    headers,
    data: { status: 'accepted', acceptance_revision: latest.acceptance_revision },
  });
  expect(accepted.status()).toBe(200);
  expect((await request.post(quotePath + '/convert-to-work-order', { headers })).status()).toBe(201);
  expect((await request.post(quotePath + '/convert-to-work-order', { headers })).status()).toBe(409);
  expect(await usage()).toMatchObject({
    quotes: { used: 10, limit: 10 },
    work_orders: { used: 1, limit: 10 },
  });

  const workOrderData = { client_id: clientId, work_date: data.issue_date, items: [] };
  for (let used = 1; used < initial.work_orders.limit; used += 1) {
    const created = await request.post(api + '/work-orders', { headers, data: workOrderData });
    expect(created.status()).toBe(201);
  }
  const deniedWorkOrder = await request.post(api + '/work-orders', { headers, data: workOrderData });
  expect(deniedWorkOrder.status()).toBe(403);
  expect((await deniedWorkOrder.json()).code).toBe('PLAN_LIMIT_REACHED');
  expect((await usage()).work_orders).toEqual({ used: 10, limit: 10 });
});
