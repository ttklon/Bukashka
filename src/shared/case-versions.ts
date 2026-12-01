/**
 * Версии своего кейса. Храним предыдущее состояние перед каждым изменением:
 * цена, предметы и название. Откат всегда возвращает черновик — опубликовать
 * кейс с другим RTP можно только после повторной проверки в конструкторе.
 */
export const CASE_REVISION_LIMIT = 12;

export interface CaseRevision {
  id: string;
  at: string;
  name: string;
  itemIds: string[];
  price: number;
  published: boolean;
}

export interface RollbackPlan {
  name: string;
  itemIds: string[];
  price: number;
  published: false;
  revisions: CaseRevision[];
}

export interface RevisionSource {
  name: string;
  itemIds: string[];
  price: number;
  published: boolean;
}

export function makeRevision(source: RevisionSource, at: string, id: string): CaseRevision {
  return {
    id,
    at,
    name: String(source.name ?? '').slice(0, 48),
    itemIds: [...new Set((source.itemIds ?? []).map(String))].slice(0, 40),
    price: Math.max(0, Math.round(Number(source.price) || 0)),
    published: Boolean(source.published),
  };
}

export function pushRevision(
  revisions: CaseRevision[] | undefined,
  source: RevisionSource,
  at: string,
  id: string,
): CaseRevision[] {
  return [...(revisions ?? []), makeRevision(source, at, id)].slice(-CASE_REVISION_LIMIT);
}

export function findRevision(revisions: CaseRevision[] | undefined, revisionId: string): CaseRevision | null {
  return (revisions ?? []).find((revision) => revision.id === revisionId) ?? null;
}

/** Откат денежных полей: цена и состав берутся из версии, кейс уходит в черновик. */
export function planRollback(
  current: RevisionSource,
  revision: CaseRevision,
  at: string,
  id: string,
): RollbackPlan {
  return {
    name: revision.name,
    itemIds: [...revision.itemIds],
    price: Math.min(1_000_000, Math.max(0, Math.round(Number(revision.price) || 0))),
    published: false,
    revisions: pushRevision((current as RevisionSource & { revisions?: CaseRevision[] }).revisions, current, at, id),
  };
}

export function duplicateName(name: string, max = 48): string {
  const suffix = ' (копия)';
  const base = String(name ?? '').trim();
  if (base.length + suffix.length <= max) return `${base}${suffix}`;
  return `${base.slice(0, Math.max(1, max - suffix.length))}${suffix}`;
}

export function revisionLabel(revision: CaseRevision): string {
  const date = new Date(revision.at);
  const stamp = Number.isFinite(date.getTime())
    ? date.toLocaleString('ru-RU', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })
    : revision.at;
  return `${stamp} · ${revision.itemIds.length} предметов · ${revision.price} капель${revision.published ? ' · был на витрине' : ''}`;
}
