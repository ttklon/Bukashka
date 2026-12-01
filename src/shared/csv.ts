/**
 * CSV-ячейка, устойчивая к формулам. Excel исполняет `=`, `+`, `-`, `@` и
 * их полноширинные варианты, если они стоят в начале ячейки. Числа не трогаем:
 * отрицательная сумма должна остаться числом, а не текстом с табом.
 */
const RISKY = /^[=+\-@\t\r\n＝＋－＠]/;

export function csvCell(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  const text = String(value);
  const safe = RISKY.test(text) ? `\t${text}` : text;
  return /[";\n\r\t]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

export function csvText(rows: unknown[][], delimiter = ';'): string {
  const body = rows.map((row) => row.map(csvCell).join(delimiter)).join('\r\n');
  return `\uFEFF${body}\r\n`;
}
