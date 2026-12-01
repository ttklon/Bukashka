/**
 * Чек-лист против «AI-slop» в интерфейсе. Проверяет только уверенные паттерны:
 * декоративные градиенты-фиолетовые, боковые полосы, transition: all и т.п.
 * Предупреждения не валят сборку, нарушения — валят.
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const ROOT = new URL('..', import.meta.url).pathname;

interface Rule {
  id: string;
  test: RegExp;
  message: string;
  severity: 'fail' | 'warn';
  files: string[];
}

const RULES: Rule[] = [
  {
    id: 'transition-all',
    test: /transition\s*:\s*all\b/,
    message: 'transition: all — анимируйте конкретные свойства',
    severity: 'fail',
    files: ['.css'],
  },
  {
    id: 'side-stripe',
    test: /border-(?:left|right)\s*:\s*[2-9]px\s+solid/,
    message: 'боковая полоса-акцент — замените рамкой или меткой',
    severity: 'fail',
    files: ['.css'],
  },
  {
    id: 'ai-purple',
    test: /#(?:667eea|764ba2|7f5af0|a855f7|8b5cf6|6366f1)\b/i,
    message: 'фиолетово-синий «AI-градиент» вне палитры',
    severity: 'fail',
    files: ['.css', '.tsx'],
  },
  {
    id: 'default-font',
    test: /font-family\s*:\s*['"]?(?:Inter|Roboto)\b/i,
    message: 'дефолтный шрифт-заглушка — используйте системный стек проекта',
    severity: 'fail',
    files: ['.css'],
  },
  {
    id: 'bounce',
    test: /animation[^;]*bounce/i,
    message: 'bounce-анимация — движение должно объяснять состояние',
    severity: 'fail',
    files: ['.css'],
  },
  {
    id: 'gradient-text',
    test: /background-clip\s*:\s*text/,
    message: 'градиентный текст — плохо читается и выглядит шаблонно',
    severity: 'fail',
    files: ['.css'],
  },
  {
    id: 'backdrop-blur',
    test: /backdrop-filter\s*:\s*blur/,
    message: 'glassmorphism: blur допустим только на оверлеях, проверьте контекст',
    severity: 'warn',
    files: ['.css'],
  },
];

function walk(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) walk(path, out);
    else if (/\.(css|tsx)$/.test(path)) out.push(path);
  }
  return out;
}

const files = walk(join(ROOT, 'src/web'));
const violations: { file: string; line: number; rule: Rule; snippet: string }[] = [];
const warnings: { file: string; line: number; rule: Rule; snippet: string }[] = [];

for (const file of files) {
  const text = readFileSync(file, 'utf8');
  const lines = text.split('\n');
  for (const rule of RULES) {
    if (!rule.files.some((extension) => file.endsWith(extension))) continue;
    lines.forEach((line, index) => {
      if (!rule.test.test(line)) return;
      const item = { file: relative(ROOT, file), line: index + 1, rule, snippet: line.trim().slice(0, 90) };
      if (rule.severity === 'fail') violations.push(item);
      else warnings.push(item);
    });
  }
}

for (const item of [...violations, ...warnings]) {
  console.log(`${item.rule.severity === 'fail' ? 'FAIL' : 'WARN'} ${item.file}:${item.line} [${item.rule.id}] ${item.rule.message}`);
  console.log(`     ${item.snippet}`);
}
console.log(
  `\nUI audit: ${files.length} файлов · нарушений ${violations.length} · предупреждений ${warnings.length}`,
);
if (violations.length) process.exit(1);
