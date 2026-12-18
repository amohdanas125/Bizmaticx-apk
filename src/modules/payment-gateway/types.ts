export const GATEWAY_PROVIDERS = ['razorpay', 'sandbox'] as const;
export type GatewayProvider = (typeof GATEWAY_PROVIDERS)[number];

export const GATEWAY_ORDER_STATUSES = ['created', 'authorized', 'captured', 'failed'] as const;
export type GatewayOrderStatus = (typeof GATEWAY_ORDER_STATUSES)[number];

export interface GatewayOrderRecord {
  id: string;
  clientId: string;
  clientName: string;
  invoiceId: string;
  invoiceNo: string;
  createdByUserId: string;
  provider: GatewayProvider;
  providerOrderId: string;
  providerPaymentId: string | null;
  amountPaise: number;
  currency: string;
  status: GatewayOrderStatus;
  checkoutUrl: string | null;
  paymentId: string | null;
  receiptRef: string;
  paidAt: Date | null;
  failureReason: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface GatewayCheckoutSession {
  order: GatewayOrderRecord;
  checkout: {
    provider: GatewayProvider;
    keyId: string;
    providerOrderId: string;
    amountPaise: number;
    currency: string;
    invoiceNo: string;
    clientName: string;
  };
}

export interface WebhookProcessResult {
  eventId: string;
  eventType: string;
  processingStatus: 'processed' | 'ignored_duplicate' | 'ignored_unhandled' | 'failed';
  duplicate: boolean;
  orderId: string | null;
  paymentId: string | null;
}
