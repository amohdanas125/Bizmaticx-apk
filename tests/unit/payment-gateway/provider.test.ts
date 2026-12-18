import { describe, expect, it } from 'vitest';
import {
  deriveWebhookEventId,
  signCheckoutPayload,
  signWebhookBody,
  verifyCheckoutSignature,
  verifyWebhookSignature,
} from '@/modules/payment-gateway/provider';

describe('payment-gateway/provider signatures', () => {
  const secret = 'test-webhook-hmac-secret-123456';

  it('verifies checkout signatures using constant-time HMAC-SHA256', () => {
    const sig = signCheckoutPayload('order_ABC123', 'pay_XYZ987', secret);
    expect(verifyCheckoutSignature('order_ABC123', 'pay_XYZ987', sig, secret)).toBe(true);
    expect(verifyCheckoutSignature('order_ABC123', 'pay_TAMPERED', sig, secret)).toBe(false);
    expect(verifyCheckoutSignature('order_ABC123', 'pay_XYZ987', 'badhex', secret)).toBe(false);
    expect(verifyCheckoutSignature('order_ABC123', 'pay_XYZ987', sig, null)).toBe(false);
  });

  it('verifies raw webhook body signatures strictly before mutation', () => {
    const raw = JSON.stringify({ event: 'payment.captured', amount: 1299900 });
    const sig = signWebhookBody(raw, secret);

    expect(verifyWebhookSignature(raw, sig, secret)).toBe(true);
    expect(verifyWebhookSignature(`${raw} `, sig, secret)).toBe(false);
    expect(verifyWebhookSignature(raw, undefined, secret)).toBe(false);
  });

  it('derives stable event ids when header is absent', () => {
    const raw = '{"event":"order.paid"}';
    expect(deriveWebhookEventId(raw, 'evt_123')).toBe('evt_123');
    const hashA = deriveWebhookEventId(raw, null);
    const hashB = deriveWebhookEventId(raw, '');
    expect(hashA).toBe(hashB);
    expect(hashA.startsWith('sha256_')).toBe(true);
  });
});
