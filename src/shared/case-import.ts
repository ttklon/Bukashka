/**
 * Импорт кейсов без ручного перебора: CSV одной корзины и JSON-экспорт
 * нескольких кейсов. Файл — недоверенный ввод: строки обрезаем, дубликаты
 * убираем, количество предметов и кейсов проверяем до записи в стор.
 */
export const IMPORT_CASE_LIMIT = 24;
export const IMPORT_ITEMS_MIN = 3;
export const IMPORT_ITEMS_MAX = 40;

export interface ParsedItemRow {
  line: number;
  itemId: string;
  name: string;
}

export interface ImportedCase {
  name: string;
  itemIds: string[];
  price: number;
  published: boolean;
}

export interface CsvParseResult {
  rows: ParsedItemRow[];
  errors: string[];
  delimiter: ',' | ';' | '\t';
  cases: string[];
}

export interface JsonParseResult {
  cases: ImportedCase[];
  errors: string[];
}

const clean = (value: unknown) => String(value ?? '').replace(/\r/g, '').trim();

function splitCsvLine(line: string, delimiter: string): string[] {
  const cells: string[] = [];
  let current = '';
  let quoted = false;
  for (let index = 0; index < line.length; index += 1) {
    const char = line[index];
    if (char === '"') {
      if (quoted && line[index + 1] === '"') {
        current += '"';
        index += 1;
      } else {
        quoted = !quoted;
      }
      continue;
    }
    if (char === delimiter && !quoted) {
      cells.push(current.trim());
      current = '';
      continue;
    }
    current += char;
  }
  cells.push(current.trim());
  return cells;
}

function detectDelimiter(header: string): ',' | ';' | '\t' {
  const counts: [',' | ';' | '\t', number][] = [
    [',', (header.match(/,/g) ?? []).length],
    [';', (header.match(/;/g) ?? []).length],
    ['\t', (header.match(/\t/g) ?? []).length],
  ];
  counts.sort((a, b) => b[1] - a[1]);
  return counts[0][1] > 0 ? counts[0][0] : ',';
}

/** CSV: `itemId,name` или просто список id в первом столбце. */
export function parseCaseCsv(text: string): CsvParseResult {
  const numbered = String(text ?? '')
    .replace(/^\uFEFF/, '')
    .split('\n')
    .map((line, index) => ({ line: line.trim(), number: index + 1 }))
    .filter((entry) => entry.line);
  if (!numbered.length) return { rows: [], errors: ['Файл пуст'], delimiter: ',', cases: [] };
  const delimiter = detectDelimiter(numbered[0].line);
  const header = splitCsvLine(numbered[0].line, delimiter).map((cell) => cell.toLowerCase());
  const hasHeader = header.some((cell) => ['itemid', 'item_id', 'id', 'skinid', 'name', 'предмет', 'case'].includes(cell));
  const idColumn = hasHeader
    ? header.findIndex((cell) => ['itemid', 'item_id', 'id', 'skinid', 'предмет'].includes(cell))
    : 0;
  const nameColumn = hasHeader ? header.findIndex((cell) => ['name', 'skin', 'название'].includes(cell)) : 1;
  const caseColumn = hasHeader ? header.findIndex((cell) => ['case', 'case_name', 'кейс'].includes(cell)) : -1;
  const body = hasHeader ? numbered.slice(1) : numbered;
  const rows: ParsedItemRow[] = [];
  const errors: string[] = [];
  const cases = new Set<string>();
  body.forEach((entry) => {
    const cells = splitCsvLine(entry.line, delimiter);
    const itemId = idColumn >= 0 ? clean(cells[idColumn]) : '';
    const name = nameColumn >= 0 ? clean(cells[nameColumn]) : '';
    if (!itemId && !name) return;
    if (!itemId) {
      errors.push(`Строка ${entry.number}: нет itemId, только название`);
      return;
    }
    const caseName = caseColumn >= 0 ? clean(cells[caseColumn]) : '';
    if (caseName) cases.add(caseName);
    rows.push({ line: entry.number, itemId, name });
  });
  return { rows, errors, delimiter, cases: [...cases] };
}

/** JSON: массив кейсов или `{cases:[...]}` из экспорта конструктора. */
export function parseCasesJson(text: string): JsonParseResult {
  let raw: unknown;
  try {
    raw = JSON.parse(String(text ?? ''));
  } catch (error) {
    return { cases: [], errors: [`JSON не разобран: ${(error as Error).message}`] };
  }
  const list = Array.isArray(raw)
    ? raw
    : raw && typeof raw === 'object' && Array.isArray((raw as { cases?: unknown }).cases)
      ? (raw as { cases: unknown[] }).cases
      : null;
  if (!list) return { cases: [], errors: ['Ожидается массив кейсов или объект { cases: [...] }'] };
  const errors: string[] = [];
  const cases: ImportedCase[] = [];
  list.slice(0, IMPORT_CASE_LIMIT).forEach((entry, index) => {
    if (!entry || typeof entry !== 'object') {
      errors.push(`Кейс ${index + 1}: не объект`);
      return;
    }
    const item = entry as Record<string, unknown>;
    const name = clean(item.name).slice(0, 48);
    const ids = Array.isArray(item.itemIds) ? item.itemIds.map(clean).filter(Boolean) : [];
    const itemIds = [...new Set(ids)];
    if (name.length < 3) {
      errors.push(`Кейс ${index + 1}: имя короче 3 символов`);
      return;
    }
    if (itemIds.length < IMPORT_ITEMS_MIN) {
      errors.push(`«${name}»: меньше ${IMPORT_ITEMS_MIN} предметов`);
      return;
    }
    if (itemIds.length > IMPORT_ITEMS_MAX) {
      errors.push(`«${name}»: больше ${IMPORT_ITEMS_MAX} предметов`);
      return;
    }
    cases.push({
      name,
      itemIds,
      price: Math.max(0, Math.min(1_000_000, Math.round(Number(item.price) || 0))),
      published: false,
    });
  });
  if (list.length > IMPORT_CASE_LIMIT) errors.push(`Импортируем первые ${IMPORT_CASE_LIMIT} кейсов`);
  return { cases, errors };
}

export function caseExportPayload(cases: { name: string; itemIds: string[]; price: number; published: boolean }[]) {
  return {
    format: 'bubs-cases',
    version: 1,
    exportedAt: new Date().toISOString(),
    cases: cases.map((entry) => ({
      name: entry.name,
      itemIds: [...entry.itemIds],
      price: entry.price,
      published: entry.published,
    })),
  };
}
