import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createProviderGatewayOrder,
  deriveWebhookEventId,
  fetchAndVerifyCashfreePaidOrder,
  signCashfreeWebhookPayload,
  signSandboxPayload,
  verifyCashfreeWebhookSignature,
  verifySandboxSignature,
} from '@/modules/payment-gateway/provider';

describe('payment-gateway/provider signatures & Cashfree adapter', () => {
  const secret = 'test-cashfree-webhook-secret-123456';

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it('verifies local sandbox checkout signatures using constant-time HMAC-SHA256', () => {
    const sig = signSandboxPayload('sbx_order_ABC123', 'sbx_pay_XYZ987', secret);
    expect(verifySandboxSignature('sbx_order_ABC123', 'sbx_pay_XYZ987', sig, secret)).toBe(true);
    expect(verifySandboxSignature('sbx_order_ABC123', 'sbx_pay_TAMPERED', sig, secret)).toBe(false);
    expect(verifySandboxSignature('sbx_order_ABC123', 'sbx_pay_XYZ987', 'badhex', secret)).toBe(
      false,
    );
    expect(verifySandboxSignature('sbx_order_ABC123', 'sbx_pay_XYZ987', sig, null)).toBe(false);
  });

  it('verifies Cashfree webhook Base64(HMAC-SHA256(timestamp + rawBody)) strictly', () => {
    const raw = JSON.stringify({
      type: 'PAYMENT_SUCCESS_WEBHOOK',
      data: { order: { order_id: 'cf_bmx_1' }, payment: { payment_amount: 12999 } },
    });
    const ts = '1797847146';
    const sig = signCashfreeWebhookPayload(raw, ts, secret);

    expect(verifyCashfreeWebhookSignature(raw, sig, ts, secret)).toBe(true);
    expect(verifyCashfreeWebhookSignature(`${raw} `, sig, ts, secret)).toBe(false);
    expect(verifyCashfreeWebhookSignature(raw, sig, '1797847147', secret)).toBe(false);
    expect(verifyCashfreeWebhookSignature(raw, undefined, ts, secret)).toBe(false);
    expect(verifyCashfreeWebhookSignature(raw, sig, undefined, secret)).toBe(false);
    expect(verifyCashfreeWebhookSignature(raw, sig, ts, null)).toBe(false);
  });

  it('derives stable event ids across timestamp + body or explicit idempotency key', () => {
    const raw = '{"type":"PAYMENT_SUCCESS_WEBHOOK"}';
    expect(deriveWebhookEventId(raw, '1797847146', 'cf_evt_123')).toBe('cf_evt_123');
    const hashA = deriveWebhookEventId(raw, '1797847146', null);
    const hashB = deriveWebhookEventId(raw, '1797847146', '');
    const hashDifferentTs = deriveWebhookEventId(raw, '1797847999', null);
    expect(hashA).toBe(hashB);
    expect(hashA).not.toBe(hashDifferentTs);
    expect(hashA.startsWith('sha256_')).toBe(true);
  });

  it('calls Cashfree PG Orders API when CASHFREE_APP_ID & CASHFREE_SECRET_KEY are set', async () => {
    vi.stubEnv('CASHFREE_APP_ID', 'TEST123456789');
    vi.stubEnv('CASHFREE_SECRET_KEY', 'cfsk_ma_test_secret_12345');
    vi.stubEnv('CASHFREE_ENV', 'sandbox');

    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          order_id: 'cf_bmx_mocked_001',
          payment_session_id: 'session_cf_mock_xyz',
          order_status: 'ACTIVE',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );
    vi.stubGlobal('fetch', fetchMock);

    const created = await createProviderGatewayOrder({
      amountPaise: 1299900,
      currency: 'INR',
      receiptRef: 'BMX-2026-0001',
      customer: {
        id: 'client_001',
        name: 'Alpha Brand',
        phone: '+91 9876543210',
        email: 'alpha@example.com',
      },
      returnUrl: 'https://portal.example.com/my-payments?cf_order_id={order_id}',
      notifyUrl: 'https://portal.example.com/api/payments/gateway/webhook',
      tags: { invoiceNo: 'BMX-2026-0001' },
    });

    expect(created.provider).toBe('cashfree');
    expect(created.environment).toBe('sandbox');
    expect(created.providerOrderId).toBe('cf_bmx_mocked_001');
    expect(created.paymentSessionId).toBe('session_cf_mock_xyz');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://sandbox.cashfree.com/pg/orders');
    const headers = init.headers as Record<string, string>;
    expect(headers['x-client-id']).toBe('TEST123456789');
    expect(headers['x-client-secret']).toBe('cfsk_ma_test_secret_12345');
    expect(headers['x-api-version']).toBe('2025-01-01');
  });

  it('verifies Cashfree PAID order and extracts cf_payment_id safely', async () => {
    vi.stubEnv('CASHFREE_APP_ID', 'TEST123456789');
    vi.stubEnv('CASHFREE_SECRET_KEY', 'cfsk_ma_test_secret_12345');
    vi.stubEnv('CASHFREE_ENV', 'production');

    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            order_id: 'cf_bmx_paid_001',
            order_amount: 12999.0,
            order_currency: 'INR',
            order_status: 'PAID',
          }),
          { status: 200 },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify([
            {
              cf_payment_id: 9876543210,
              payment_status: 'SUCCESS',
              payment_amount: 12999.0,
            },
          ]),
          { status: 200 },
        ),
      );
    vi.stubGlobal('fetch', fetchMock);

    const verified = await fetchAndVerifyCashfreePaidOrder('cf_bmx_paid_001', 1299900);
    expect(verified).toEqual({
      status: 'PAID',
      cfPaymentId: '9876543210',
      amountPaise: 1299900,
    });
    expect(fetchMock.mock.calls[0][0]).toBe('https://api.cashfree.com/pg/orders/cf_bmx_paid_001');
  });
});
