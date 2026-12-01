/**
 * Безопасность аккаунта: устройство и браузер определяем эвристикой, а IP
 * маскируем. Полный IP и токен сессии не должны попадать даже владельцу
 * аккаунта: для узнавания устройства достаточно «Chrome · Windows · 85.12.*.*».
 */
export interface SessionView {
  id: string;
  current: boolean;
  device: string;
  ipMasked: string;
  createdAt: string;
  lastSeenAt: string;
  expiresAt: string;
}

export function deviceLabel(userAgent: string | null | undefined): string {
  const ua = (userAgent ?? '').trim();
  if (!ua) return 'Неизвестное устройство';
  const mobile = /iPhone|iPad|iPod|Android|Mobile/i.test(ua);
  let browser = 'Браузер';
  if (/Edg\//i.test(ua)) browser = 'Edge';
  else if (/OPR\/|Opera/i.test(ua)) browser = 'Opera';
  else if (/YaBrowser/i.test(ua)) browser = 'Яндекс Браузер';
  else if (/Firefox\//i.test(ua)) browser = 'Firefox';
  else if (/Chrome\//i.test(ua) && !/Chromium/i.test(ua)) browser = 'Chrome';
  else if (/Safari\//i.test(ua)) browser = 'Safari';
  let system = '';
  if (/Windows NT/i.test(ua)) system = 'Windows';
  else if (/Android/i.test(ua)) system = 'Android';
  else if (/iPhone|iPad|iPod/i.test(ua)) system = 'iOS';
  else if (/Mac OS X/i.test(ua)) system = 'macOS';
  else if (/Linux/i.test(ua)) system = 'Linux';
  return [browser, system, mobile && system !== 'Android' && system !== 'iOS' ? 'моб.' : '']
    .filter(Boolean)
    .join(' · ');
}

/** IPv4 — первые два октета, IPv6 — первые три группы; остальное скрыто. */
export function maskIp(raw: string | null | undefined): string {
  let value = (raw ?? '').trim();
  if (!value) return 'адрес скрыт';
  const mapped = value.match(/^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/i);
  if (mapped?.[1]) value = mapped[1];
  if (value.includes(':')) {
    const groups = value
      .replace(/^\[|\]$/g, '')
      .split(':')
      .filter(Boolean)
      .slice(0, 3);
    return `${groups.join(':') || 'IPv6'}:…`;
  }
  const parts = value.split('.');
  if (parts.length !== 4) return 'адрес скрыт';
  return `${parts[0]}.${parts[1]}.*.*`;
}

export function sessionLimitRu(count: number, limit: number): string {
  if (count <= 1) return 'Это единственный вход в аккаунт';
  if (count >= limit) return `Открыто ${count} из ${limit}: закройте лишние`;
  return `Открыто ${count} из ${limit} устройств`;
}
