/**
 * Быстрые ответы поддержки. Это не чат-бот и не авто-решение по деньгам:
 * шаблон лишь вставляет проверенный текст, отправку подтверждает человек.
 *
 * Правила текстов: без обещаний сроков, без «мы вернём деньги», без просьб
 * присылать пароль или коды. Спорные кейсы (KYC-отказ, чарджбэк, блокировка)
 * остаются ручными.
 */

export interface SupportMacro {
  id: string;
  label: string;
  text: string;
}

export const SUPPORT_MACRO_LIMIT = 24;
export const SUPPORT_MACRO_TEXT_LIMIT = 600;

export const DEFAULT_SUPPORT_MACROS: SupportMacro[] = [
  {
    id: 'withdrawal-status',
    label: 'Статус вывода',
    text:
      'Проверил заявку на вывод. Она в очереди на отправку; статус и ссылка на обмен появятся в профиле, когда админ отправит оффер. Если трейд-ссылка устарела — обновите её в профиле и ответьте сюда.',
  },
  {
    id: 'kyc-docs',
    label: 'Документы KYC',
    text:
      'Для проверки личности нужны фото документа с именем и датой рождения и селфи с документом. Загрузите их в профиле в разделе проверки. Не присылайте пароль Steam, коды и данные банковской карты — они не нужны.',
  },
  {
    id: 'bonus-terms',
    label: 'Условия бонуса',
    text:
      'Бонусные капли зачисляются на баланс и участвуют в игре, но не выводятся напрямую: вывод доступен только скинами. Условия конкретной акции видны в разделе «Бонусы» и в истории начислений.',
  },
  {
    id: 'payment-failed',
    label: 'Платёж не прошёл',
    text:
      'Платёж мог не подтвердиться на стороне провайдера. Проверьте статус в разделе «Пополнение»: если счёт не оплачен, создайте новый. Если деньги списались, а баланс не изменился — пришлите дату, сумму и последние 4 цифры карты, разберём вручную.',
  },
  {
    id: 'lost-item',
    label: 'Где предмет',
    text:
      'Предметы после открытия лежат в инвентаре. Если предмет продан, запись останется в истории операций; если он выведен — статус заявки виден в профиле. Проверьте, что вы вошли в тот же Steam-аккаунт.',
  },
  {
    id: 'responsible-play',
    label: 'Ответственная игра',
    text:
      'Если игра перестала быть развлечением, сделайте паузу в профиле: 24 часа, 7, 30 дней или 6 месяцев. Пауза снимается только по окончании срока. Лимиты трат и проигрыша тоже настраиваются в профиле — это бесплатно и не влияет на вывод.',
  },
];

const cleanId = (value: unknown, fallback: string): string => {
  const raw = String(value ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
  return raw || fallback;
};

/**
 * Нормализует шаблоны из настроек. Испорченный JSON не должен ронять админку:
 * возвращаем безопасный набор по умолчанию.
 */
export function normalizeSupportMacros(raw: unknown): SupportMacro[] {
  if (!Array.isArray(raw)) return DEFAULT_SUPPORT_MACROS.map((macro) => ({ ...macro }));
  const result: SupportMacro[] = [];
  const ids = new Set<string>();
  for (const [index, entry] of raw.entries()) {
    if (!entry || typeof entry !== 'object') continue;
    const source = entry as Record<string, unknown>;
    const label = String(source.label ?? '').replace(/\s+/g, ' ').trim().slice(0, 40);
    const text = String(source.text ?? '').replace(/\r\n/g, '\n').trim().slice(0, SUPPORT_MACRO_TEXT_LIMIT);
    if (label.length < 2 || text.length < 2) continue;
    const id = cleanId(source.id, `macro-${index + 1}`);
    if (ids.has(id)) continue;
    ids.add(id);
    result.push({ id, label, text });
    if (result.length >= SUPPORT_MACRO_LIMIT) break;
  }
  return result;
}

/** Вставка шаблона в уже начатый ответ: не затираем текст, добавляем с новой строки. */
export function insertSupportMacro(current: string, text: string): string {
  const base = String(current ?? '').trimEnd();
  const addition = String(text ?? '').trim();
  if (!addition) return base;
  if (!base) return addition;
  return `${base}\n\n${addition}`;
}
