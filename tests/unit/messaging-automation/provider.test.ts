import { describe, expect, it } from 'vitest';
import {
  isWithinIstBusinessHours,
  resolveDunningStage,
} from '@/modules/messaging-automation/dunning';
import {
  buildBrandedPaymentEmailHtml,
  buildMetaWhatsAppMessagePayload,
  buildWhatsAppDeepLink,
  normalizePhoneForWhatsApp,
  renderTemplateVariables,
} from '@/modules/messaging-automation/provider';

describe('messaging-automation/provider & dunning cadence', () => {
  it('interpolates safe template placeholders without crashing on missing keys', () => {
    const out = renderTemplateVariables(
      'Hi {{contact_name}}, invoice {{invoice_no}} for {{business_name}} due {{missing_var}}.',
      {
        contact_name: 'Riya',
        invoice_no: 'BMX-2026-0001',
        business_name: 'Alpha Studio',
      },
    );
    expect(out).toBe('Hi Riya, invoice BMX-2026-0001 for Alpha Studio due .');
  });

  it('normalizes 10-digit Indian phone numbers and encodes WhatsApp wa.me deep link', () => {
    expect(normalizePhoneForWhatsApp('98200-11223')).toBe('919820011223');
    expect(normalizePhoneForWhatsApp('+91 98200 11223')).toBe('919820011223');

    const link = buildWhatsAppDeepLink('9820011223', 'Hello Invoice BMX-2026-0001!');
    expect(link).toBe('https://wa.me/919820011223?text=Hello%20Invoice%20BMX-2026-0001!');
  });

  it('escapes HTML and blocks unsafe non-http CTA links in branded payment emails', () => {
    const safeHtml = buildBrandedPaymentEmailHtml({
      badgeLabel: 'Due Today',
      headline: 'Payment Due <script>alert(1)</script>',
      contactName: 'Riya',
      businessName: 'Alpha & Co',
      invoiceNo: 'BMX-2026-0012',
      amountFormatted: '₹19,999',
      dueDate: '2026-12-13',
      bodyParagraphs: ['Please review & pay online.'],
      ctaLabel: 'Pay Now',
      ctaUrl: 'https://portal.bizmaticx.com/pay/abc123',
    });

    expect(safeHtml).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(safeHtml).toContain('Alpha &amp; Co');
    expect(safeHtml).toContain('href="https://portal.bizmaticx.com/pay/abc123"');

    const unsafeCtaHtml = buildBrandedPaymentEmailHtml({
      badgeLabel: 'Test',
      headline: 'Test',
      contactName: 'Riya',
      businessName: 'Alpha',
      bodyParagraphs: ['Hello'],
      ctaLabel: 'Bad',
      ctaUrl: 'javascript:alert(1)',
    });
    expect(unsafeCtaHtml).not.toContain('javascript:alert(1)');
  });

  it('builds Meta Cloud API template payload vs plain text payload', () => {
    const templatePayload = buildMetaWhatsAppMessagePayload({
      phone: '9820011223',
      body: 'Fallback body',
      metaTemplate: {
        name: 'payment_due_utility',
        language: 'en',
        bodyParams: ['Riya', 'BMX-2026-001', '₹12,999', '2026-12-15'],
        buttonUrlSuffix: 'tok_xyz',
      },
    });
    expect(templatePayload).toMatchObject({
      messaging_product: 'whatsapp',
      to: '919820011223',
      type: 'template',
      template: {
        name: 'payment_due_utility',
        language: { code: 'en' },
      },
    });

    const textPayload = buildMetaWhatsAppMessagePayload({
      phone: '9820011223',
      body: 'Hello Riya',
    });
    expect(textPayload).toEqual({
      messaging_product: 'whatsapp',
      to: '919820011223',
      type: 'text',
      text: { body: 'Hello Riya' },
    });
  });

  it('progresses politely across dunning stages without daily spam', () => {
    const sent = new Set<string>();

    expect(
      resolveDunningStage({ todayIst: '2026-12-09', dueDate: '2026-12-15', dispatchedStages: sent }),
    ).toBeNull();

    const tMinus3 = resolveDunningStage({
      todayIst: '2026-12-12',
      dueDate: '2026-12-15',
      dispatchedStages: sent,
    });
    expect(tMinus3?.stage).toBe('T-3');
    sent.add('T-3');

    // Does NOT spam again on T-1 once T-3 was sent
    expect(
      resolveDunningStage({ todayIst: '2026-12-14', dueDate: '2026-12-15', dispatchedStages: sent }),
    ).toBeNull();

    const tZero = resolveDunningStage({
      todayIst: '2026-12-15',
      dueDate: '2026-12-15',
      dispatchedStages: sent,
    });
    expect(tZero?.stage).toBe('T0');
    sent.add('T0');

    expect(
      resolveDunningStage({ todayIst: '2026-12-18', dueDate: '2026-12-15', dispatchedStages: sent })
        ?.stage,
    ).toBe('T+3');

    expect(
      resolveDunningStage({ todayIst: '2026-12-22', dueDate: '2026-12-15', dispatchedStages: sent })
        ?.stage,
    ).toBe('T+7');

    expect(
      resolveDunningStage({ todayIst: '2027-01-12', dueDate: '2026-12-15', dispatchedStages: sent })
        ?.stage,
    ).toBe('WEEKLY_W4');
  });

  it('enforces Monday-Saturday 10:00-18:59 IST business hours', () => {
    // 2026-12-14 is Monday: 11:00 IST = 05:30 UTC
    expect(isWithinIstBusinessHours(new Date('2026-12-14T05:30:00Z'))).toBe(true);
    // 2026-12-14 Monday 09:00 IST = 03:30 UTC (too early)
    expect(isWithinIstBusinessHours(new Date('2026-12-14T03:30:00Z'))).toBe(false);
    // 2026-12-13 is Sunday: 12:00 IST = 06:30 UTC (Sunday skipped)
    expect(isWithinIstBusinessHours(new Date('2026-12-13T06:30:00Z'))).toBe(false);
  });
});
