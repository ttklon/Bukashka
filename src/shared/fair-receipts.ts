import type { FairReceipt, SeedArchiveEntry } from './types.ts';

/** Строка, которую подписывает HMAC; вынесена, чтобы сервер и браузер не расходились. */
export function fairReceiptMessage(
  receipt: Pick<FairReceipt, 'clientSeed' | 'nonce' | 'caseId'>,
): string {
  return `${receipt.clientSeed}:${receipt.nonce}:${receipt.caseId}`;
}

export function seedForReceipt(
  receipt: Pick<FairReceipt, 'serverSeedHash'>,
  archive: SeedArchiveEntry[],
): SeedArchiveEntry | null {
  return archive.find((entry) => entry.hash === receipt.serverSeedHash) ?? null;
}

/** Человеческая причина, почему квитанцию пока нельзя проверить. */
export function receiptStatusRu(
  receipt: Pick<FairReceipt, 'serverSeedHash'>,
  archive: SeedArchiveEntry[],
): 'ready' | 'waiting' {
  return seedForReceipt(receipt, archive) ? 'ready' : 'waiting';
}
