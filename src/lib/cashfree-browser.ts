export type CashfreeMode = 'sandbox' | 'production';

interface CashfreeCheckoutResult {
  error?: { message?: string };
  redirect?: boolean;
  paymentDetails?: { paymentMessage?: string };
}

interface CashfreeSdkInstance {
  checkout: (options: {
    paymentSessionId: string;
    redirectTarget?: '_modal' | '_self' | '_blank' | '_top';
  }) => Promise<CashfreeCheckoutResult>;
}

declare global {
  interface Window {
    Cashfree?: (options: { mode: CashfreeMode }) => CashfreeSdkInstance;
  }
}

let sdkLoadPromise: Promise<boolean> | null = null;

/**
 * Dynamically loads Cashfree Checkout JS SDK v3 once on the browser client.
 */
export async function loadCashfreeSdk(): Promise<boolean> {
  if (typeof window === 'undefined') return false;
  if (window.Cashfree) return true;
  if (sdkLoadPromise) return sdkLoadPromise;

  sdkLoadPromise = new Promise<boolean>((resolve) => {
    const existing = document.querySelector<HTMLScriptElement>(
      'script[src="https://sdk.cashfree.com/js/v3/cashfree.js"]',
    );
    if (existing) {
      existing.addEventListener('load', () => resolve(Boolean(window.Cashfree)), { once: true });
      existing.addEventListener('error', () => {
        sdkLoadPromise = null;
        resolve(false);
      }, { once: true });
      return;
    }

    const script = document.createElement('script');
    script.src = 'https://sdk.cashfree.com/js/v3/cashfree.js';
    script.async = true;
    script.onload = () => resolve(Boolean(window.Cashfree));
    script.onerror = () => {
      sdkLoadPromise = null;
      resolve(false);
    };
    document.body.appendChild(script);
  });

  return sdkLoadPromise;
}

/**
 * Opens Cashfree Checkout v3 for the provided `paymentSessionId` and normalizes outcome states.
 */
export async function launchCashfreeCheckout(params: {
  paymentSessionId: string;
  environment: CashfreeMode;
  redirectTarget?: '_modal' | '_self';
}): Promise<{
  completed: boolean;
  redirected: boolean;
  errorMessage: string | null;
}> {
  const loaded = await loadCashfreeSdk();
  if (!loaded || !window.Cashfree) {
    return {
      completed: false,
      redirected: false,
      errorMessage: 'Unable to load Cashfree Checkout SDK. Please retry or use UTR proof upload.',
    };
  }

  const cashfree = window.Cashfree({ mode: params.environment });
  const result = await cashfree.checkout({
    paymentSessionId: params.paymentSessionId,
    redirectTarget: params.redirectTarget ?? '_modal',
  });

  if (result?.error) {
    return {
      completed: false,
      redirected: false,
      errorMessage: result.error.message || 'Cashfree checkout could not be completed.',
    };
  }

  if (result?.redirect) {
    return { completed: false, redirected: true, errorMessage: null };
  }

  return { completed: true, redirected: false, errorMessage: null };
}
