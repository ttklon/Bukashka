/** Публичный срез доступности. Без балансов, очередей и ключей провайдеров. */
export type ServiceState = 'ok' | 'degraded' | 'off';

export interface ServiceComponent {
  id: string;
  label: string;
  state: ServiceState;
  detail: string;
}

export interface PublicStatus {
  ok: boolean;
  checkedAt: string;
  uptimeSeconds: number;
  version: string;
  components: ServiceComponent[];
  note: string;
}
