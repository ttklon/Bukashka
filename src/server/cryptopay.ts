/**
 * Crypto Pay (CryptoBot) — второй канал пополнения рядом с ЮKassa.
 *
 * Счёт создаётся в USDT (по умолчанию), а сумма в рублях хранится в счёте
 * BUBS DROP. Курс задаёт владелец через CRYPTO_RUB_RATE; без токена и курса
 * касса честно не показывает способ оплаты. Вебхук приходит по секретному
 * пути, после чего сумма перепроверяется запросом к API.
 */
import { rubToCrypto, sameCryptoAmount } from '../shared/crypto.ts';

const TOKEN = process.env.CRYPTO_PAY_TOKEN ?? '';
const API_BASE = (process.env.CRYPTO_PAY_API_BASE ?? 'https://pay.crypt.bot/api').replace(/\/+$/, '');
const ASSET = (process.env.CRYPTO_PAY_ASSET ?? 'USDT').toUpperCase();
const RUB_PER_UNIT = Number(process.env.CRYPTO_RUB_RATE ?? 0);

export interface CryptoInvoice {
  id: string;
  status: 'active' | 'paid' | 'expired';
  amount: number;
  asset: string;
  url?: string;
}

export function cryptopayConfigured(): boolean {
  return Boolean(TOKEN && RUB_PER_UNIT > 0);
}

export function cryptopayAsset(): string {
  return ASSET;
}

export function cryptopayRate(): number {
  return Number.isFinite(RUB_PER_UNIT) ? RUB_PER_UNIT : 0;
}

export function cryptopayWebhookSecret(): string {
  return process.env.CRYPTO_PAY_WEBHOOK_SECRET ?? '';
}

async function call<T>(method: string, payload: Record<string, unknown>, httpMethod: 'GET' | 'POST' = 'POST'): Promise<T | null> {
  try {
    const query = new URLSearchParams();
    for (const [key, value] of Object.entries(payload)) {
      if (value !== undefined && value !== null) query.set(key, String(value));
    }
    const url = httpMethod === 'GET' ? `${API_BASE}/${method}?${query.toString()}` : `${API_BASE}/${method}`;
    const response = await fetch(url, {
      method: httpMethod,
      headers: { 'Content-Type': 'application/json', 'Crypto-Pay-API-Token': TOKEN },
      body: httpMethod === 'GET' ? undefined : JSON.stringify(payload),
      signal: AbortSignal.timeout(15_000),
    });
    const text = await response.text();
    if (!response.ok) {
      console.error('[cryptopay] request failed', method, response.status, text.slice(0, 300));
      return null;
    }
    const data = JSON.parse(text) as { ok?: boolean; result?: T };
    if (!data.ok || data.result === undefined) return null;
    return data.result;
  } catch (error) {
    console.error('[cryptopay] request error', method, error);
    return null;
  }
}

function parseInvoice(raw: unknown): CryptoInvoice | null {
  const record = raw as {
    invoice_id?: number | string;
    status?: string;
    amount?: string | number;
    asset?: string;
    bot_invoice_url?: string;
    mini_app_invoice_url?: string;
    web_app_invoice_url?: string;
    pay_url?: string;
    hash?: string;
  } | null;
  if (!record?.invoice_id) return null;
  const status = record.status === 'paid' ? 'paid' : record.status === 'expired' ? 'expired' : 'active';
  return {
    id: String(record.invoice_id),
    status,
    amount: Number(record.amount ?? 0),
    asset: String(record.asset ?? ASSET).toUpperCase(),
    url: record.bot_invoice_url ?? record.mini_app_invoice_url ?? record.web_app_invoice_url ?? record.pay_url,
  };
}

export async function createCryptoInvoice(input: { invoiceId: string; amountRub: number; description: string }): Promise<{
  invoice?: CryptoInvoice;
  error?: string;
}> {
  if (!cryptopayConfigured()) return { error: 'provider_not_configured' };
  const amount = rubToCrypto(input.amountRub, RUB_PER_UNIT);
  if (amount <= 0) return { error: 'bad_amount' };
  const result = await call<unknown>('createInvoice', {
    asset: ASSET,
    amount: amount.toFixed(6),
    description: input.description.slice(0, 1024),
    payload: input.invoiceId,
    expires_in: 3600,
    allow_comments: false,
    allow_anonymous: false,
  });
  const invoice = parseInvoice(result);
  if (!invoice) return { error: 'provider_bad_response' };
  return { invoice };
}

export async function fetchCryptoInvoice(invoiceId: string): Promise<CryptoInvoice | null> {
  if (!cryptopayConfigured()) return null;
  const result = await call<unknown>('getInvoices', { invoice_ids: String(invoiceId), count: 1 }, 'GET');
  // API отдаёт { count, items }, старые сборки — просто массив. Поддерживаем оба.
  const rows = Array.isArray(result)
    ? result
    : Array.isArray((result as { items?: unknown[] } | null)?.items)
      ? (result as { items: unknown[] }).items
      : [];
  if (rows.length === 0) return null;
  return parseInvoice(rows[0]);
}

/** Сверяет то, что просили, с тем, что подтвердил провайдер. */
export function cryptoAmountMatches(expected: CryptoInvoice | null, actual: CryptoInvoice | null): boolean {
  if (!expected || !actual) return false;
  return expected.asset === actual.asset && sameCryptoAmount(expected.amount, actual.amount);
}
