import crypto from 'node:crypto';

export function renderTemplateVariables(
  template: string,
  variables: Record<string, string>,
): string {
  return template.replace(/\{\{([a-z0-9_]+)\}\}/gi, (_match, key: string) => {
    return variables[key] ?? '';
  });
}

export function normalizePhoneForWhatsApp(phone: string): string {
  const digits = phone.replace(/[^0-9]/g, '');
  if (digits.length === 10) {
    return `91${digits}`;
  }
  return digits;
}

export function buildWhatsAppDeepLink(phone: string, body: string): string {
  const normalized = normalizePhoneForWhatsApp(phone);
  return `https://wa.me/${normalized}?text=${encodeURIComponent(body)}`;
}

export function escapeHtml(raw: string): string {
  return raw
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

export interface BrandedEmailHtmlInput {
  badgeLabel: string;
  headline: string;
  contactName: string;
  businessName: string;
  invoiceNo?: string | null;
  amountFormatted?: string | null;
  dueDate?: string | null;
  bodyParagraphs: string[];
  ctaLabel?: string | null;
  ctaUrl?: string | null;
  secondaryNote?: string | null;
}

export function buildBrandedPaymentEmailHtml(input: BrandedEmailHtmlInput): string {
  const paragraphsHtml = input.bodyParagraphs
    .filter((p) => p.trim().length > 0)
    .map(
      (p) =>
        `<p style="margin:0 0 12px 0;color:#334155;font-size:14px;line-height:1.6;">${escapeHtml(p)}</p>`,
    )
    .join('');

  const summaryRows: string[] = [];
  if (input.invoiceNo) {
    summaryRows.push(
      `<tr><td style="padding:6px 0;color:#64748b;font-size:13px;">Invoice No</td><td style="padding:6px 0;text-align:right;font-weight:600;color:#0f172a;font-size:13px;">${escapeHtml(input.invoiceNo)}</td></tr>`,
    );
  }
  if (input.amountFormatted) {
    summaryRows.push(
      `<tr><td style="padding:6px 0;color:#64748b;font-size:13px;">Amount</td><td style="padding:6px 0;text-align:right;font-weight:700;color:#0f172a;font-size:15px;">${escapeHtml(input.amountFormatted)}</td></tr>`,
    );
  }
  if (input.dueDate) {
    summaryRows.push(
      `<tr><td style="padding:6px 0;color:#64748b;font-size:13px;">Due Date</td><td style="padding:6px 0;text-align:right;font-weight:600;color:#0f172a;font-size:13px;">${escapeHtml(input.dueDate)}</td></tr>`,
    );
  }

  const summaryBox =
    summaryRows.length > 0
      ? `<table role="presentation" style="width:100%;border-collapse:collapse;background:#f8fafc;border:1px solid #e2e8f0;border-radius:10px;padding:12px 16px;margin:16px 0;"><tbody>${summaryRows.join('')}</tbody></table>`
      : '';

  const safeHref =
    input.ctaUrl && /^https?:\/\//i.test(input.ctaUrl) ? escapeHtml(input.ctaUrl) : null;
  const ctaButton =
    safeHref && input.ctaLabel
      ? `<div style="margin:22px 0 8px 0;"><a href="${safeHref}" style="display:inline-block;background:#0f172a;color:#ffffff;text-decoration:none;font-weight:600;font-size:14px;padding:12px 22px;border-radius:10px;">${escapeHtml(input.ctaLabel)}</a></div>`
      : '';

  return `<!doctype html>
<html>
<body style="margin:0;padding:24px;background:#f1f5f9;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;">
  <div style="max-width:560px;margin:0 auto;background:#ffffff;border:1px solid #e2e8f0;border-radius:16px;overflow:hidden;">
    <div style="background:#0f172a;padding:20px 24px;color:#ffffff;">
      <div style="font-size:11px;letter-spacing:0.08em;text-transform:uppercase;color:#38bdf8;font-weight:700;">BizmaticX Agency Billing</div>
      <div style="margin-top:6px;font-size:18px;font-weight:700;">${escapeHtml(input.headline)}</div>
    </div>
    <div style="padding:24px;">
      <span style="display:inline-block;background:#e0f2fe;color:#0369a1;font-size:11px;font-weight:700;padding:4px 10px;border-radius:999px;margin-bottom:14px;">${escapeHtml(input.badgeLabel)}</span>
      <p style="margin:0 0 12px 0;color:#0f172a;font-size:14px;font-weight:600;">Hello ${escapeHtml(input.contactName)} (${escapeHtml(input.businessName)}),</p>
      ${paragraphsHtml}
      ${summaryBox}
      ${ctaButton}
      ${input.secondaryNote ? `<p style="margin:14px 0 0 0;color:#64748b;font-size:12px;line-height:1.5;">${escapeHtml(input.secondaryNote)}</p>` : ''}
    </div>
    <div style="background:#f8fafc;border-top:1px solid #e2e8f0;padding:14px 24px;color:#64748b;font-size:11px;">
      Sent automatically by BizmaticX Agency Portal. Please ignore if you have already completed this payment.
    </div>
  </div>
</body>
</html>`;
}

export interface MetaWhatsAppTemplateOptions {
  name: string;
  language?: string | null;
  bodyParams?: string[];
  buttonUrlSuffix?: string | null;
}

export function buildMetaWhatsAppMessagePayload(input: {
  phone: string;
  body: string;
  metaTemplate?: MetaWhatsAppTemplateOptions | null;
}): Record<string, unknown> {
  const to = normalizePhoneForWhatsApp(input.phone);

  if (input.metaTemplate?.name?.trim()) {
    const components: Record<string, unknown>[] = [];
    if (input.metaTemplate.bodyParams && input.metaTemplate.bodyParams.length > 0) {
      components.push({
        type: 'body',
        parameters: input.metaTemplate.bodyParams.map((val) => ({
          type: 'text',
          text: val,
        })),
      });
    }
    if (input.metaTemplate.buttonUrlSuffix) {
      components.push({
        type: 'button',
        sub_type: 'url',
        index: '0',
        parameters: [{ type: 'text', text: input.metaTemplate.buttonUrlSuffix }],
      });
    }

    return {
      messaging_product: 'whatsapp',
      to,
      type: 'template',
      template: {
        name: input.metaTemplate.name.trim(),
        language: { code: input.metaTemplate.language?.trim() || 'en' },
        ...(components.length > 0 ? { components } : {}),
      },
    };
  }

  return {
    messaging_product: 'whatsapp',
    to,
    type: 'text',
    text: { body: input.body },
  };
}

export interface ProviderSendResult {
  ok: boolean;
  deliveryMode:
    | 'resend'
    | 'whatsapp_cloud'
    | 'whatsapp_cloud_template'
    | 'wa_me_fallback'
    | 'sandbox_log';
  providerMessageId: string | null;
  errorMessage: string | null;
  waMeUrl: string | null;
}

export async function sendEmailViaProvider(input: {
  to: string;
  subject: string;
  body: string;
  html?: string | null;
}): Promise<ProviderSendResult> {
  const resendKey = process.env.RESEND_API_KEY?.trim();
  const fromEmail = process.env.EMAIL_FROM?.trim() || 'BizmaticX <noreply@bizmaticx.com>';

  if (!resendKey) {
    return {
      ok: true,
      deliveryMode: 'sandbox_log',
      providerMessageId: `sbx_email_${crypto.randomBytes(6).toString('hex')}`,
      errorMessage: null,
      waMeUrl: null,
    };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10_000);
  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${resendKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: fromEmail,
        to: [input.to],
        subject: input.subject,
        text: input.body,
        ...(input.html ? { html: input.html } : {}),
      }),
      signal: controller.signal,
    });
    if (!res.ok) {
      return {
        ok: false,
        deliveryMode: 'resend',
        providerMessageId: null,
        errorMessage: `Resend API error (${res.status})`,
        waMeUrl: null,
      };
    }
    const json = (await res.json()) as { id?: string };
    return {
      ok: true,
      deliveryMode: 'resend',
      providerMessageId: json.id ?? `resend_${Date.now()}`,
      errorMessage: null,
      waMeUrl: null,
    };
  } catch (err) {
    return {
      ok: false,
      deliveryMode: 'resend',
      providerMessageId: null,
      errorMessage: err instanceof Error ? err.message : 'Email send failed',
      waMeUrl: null,
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function sendWhatsAppViaProvider(input: {
  phone: string;
  body: string;
  metaTemplate?: MetaWhatsAppTemplateOptions | null;
}): Promise<ProviderSendResult> {
  const waMeUrl = buildWhatsAppDeepLink(input.phone, input.body);
  const token = process.env.WHATSAPP_CLOUD_TOKEN?.trim();
  const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID?.trim();
  const isTemplateMode = Boolean(input.metaTemplate?.name?.trim());
  const activeDeliveryMode = isTemplateMode ? 'whatsapp_cloud_template' : 'whatsapp_cloud';

  if (!token || !phoneNumberId) {
    return {
      ok: true,
      deliveryMode: 'wa_me_fallback',
      providerMessageId: `wa_link_${crypto.randomBytes(5).toString('hex')}`,
      errorMessage: null,
      waMeUrl,
    };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10_000);
  try {
    const payload = buildMetaWhatsAppMessagePayload(input);
    const res = await fetch(`https://graph.facebook.com/v21.0/${phoneNumberId}/messages`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
    if (!res.ok) {
      return {
        ok: false,
        deliveryMode: activeDeliveryMode,
        providerMessageId: null,
        errorMessage: `WhatsApp Cloud API error (${res.status})`,
        waMeUrl,
      };
    }
    const json = (await res.json()) as { messages?: { id?: string }[] };
    return {
      ok: true,
      deliveryMode: activeDeliveryMode,
      providerMessageId: json.messages?.[0]?.id ?? `wa_${Date.now()}`,
      errorMessage: null,
      waMeUrl,
    };
  } catch (err) {
    return {
      ok: false,
      deliveryMode: activeDeliveryMode,
      providerMessageId: null,
      errorMessage: err instanceof Error ? err.message : 'WhatsApp send failed',
      waMeUrl,
    };
  } finally {
    clearTimeout(timer);
  }
}
