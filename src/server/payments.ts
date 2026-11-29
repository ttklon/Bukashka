/**
 * Платёжный адаптер ЮKassa (https://yookassa.ru/developers/api).
 *
 * Работает только с боевыми ключами магазина. Без них `paymentsConfigured()` = false,
 * и витрина честно пишет, что оплата недоступна — никаких «демо-зачислений».
 */

const API_BASE = (process.env.YOOKASSA_API_BASE ?? 'https://api.yookassa.ru/v3').replace(/\/+$/, '');
const SHOP_ID = process.env.YOOKASSA_SHOP_ID ?? '';
const SECRET_KEY = process.env.YOOKASSA_SECRET_KEY ?? '';

export type ProviderStatus = 'pending' | 'waiting_for_capture' | 'succeeded' | 'canceled';

export interface ProviderPayment {
  id: string;
  status: ProviderStatus;
  amount: number;
  currency: string;
  confirmationUrl?: string;
  paid: boolean;
}

export function paymentsConfigured(): boolean {
  return Boolean(SHOP_ID && SECRET_KEY);
}

function authHeader(): string {
  return `Basic ${Buffer.from(`${SHOP_ID}:${SECRET_KEY}`).toString('base64')}`;
}

function parsePayment(raw: unknown): ProviderPayment | null {
  const record = raw as {
    id?: string;
    status?: ProviderStatus;
    paid?: boolean;
    amount?: { value?: string; currency?: string };
    confirmation?: { confirmation_url?: string };
  } | null;
  if (!record?.id || !record.status) return null;
  return {
    id: record.id,
    status: record.status,
    paid: Boolean(record.paid) || record.status === 'succeeded',
    amount: Number(record.amount?.value ?? 0),
    currency: record.amount?.currency ?? 'RUB',
    confirmationUrl: record.confirmation?.confirmation_url,
  };
}

export async function createProviderPayment(input: {
  invoiceId: string;
  amount: number;
  description: string;
  returnUrl: string;
}): Promise<{ payment?: ProviderPayment; error?: string }> {
  if (!paymentsConfigured()) return { error: 'provider_not_configured' };
  try {
    const response = await fetch(`${API_BASE}/payments`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: authHeader(),
        'Idempotence-Key': input.invoiceId,
      },
      body: JSON.stringify({
        amount: { value: input.amount.toFixed(2), currency: 'RUB' },
        capture: true,
        confirmation: { type: 'redirect', return_url: input.returnUrl },
        description: input.description.slice(0, 128),
        metadata: { invoiceId: input.invoiceId },
      }),
      signal: AbortSignal.timeout(15_000),
    });
    const text = await response.text();
    if (!response.ok) {
      console.error('[payments] create failed', response.status, text.slice(0, 300));
      return { error: `provider_${response.status}` };
    }
    const payment = parsePayment(JSON.parse(text));
    if (!payment) return { error: 'provider_bad_response' };
    return { payment };
  } catch (error) {
    console.error('[payments] create error', error);
    return { error: 'provider_unreachable' };
  }
}

export async function fetchProviderPayment(providerId: string): Promise<ProviderPayment | null> {
  if (!paymentsConfigured()) return null;
  try {
    const response = await fetch(`${API_BASE}/payments/${encodeURIComponent(providerId)}`, {
      headers: { Authorization: authHeader(), Accept: 'application/json' },
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) {
      console.error('[payments] fetch failed', response.status);
      return null;
    }
    return parsePayment(await response.json());
  } catch (error) {
    console.error('[payments] fetch error', error);
    return null;
  }
}
