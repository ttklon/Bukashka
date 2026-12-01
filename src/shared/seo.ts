/**
 * Аудит OG-разметки без внешнего краулера: проверяем то, что реально отдаёт
 * HTML-оболочка. Telegram/VK/Kakao читают именно эти теги, а не JS.
 */
export interface SeoSnapshot {
  title: string | null;
  description: string | null;
  ogTitle: string | null;
  ogDescription: string | null;
  ogImage: string | null;
  ogUrl: string | null;
  ogType: string | null;
  twitterCard: string | null;
  twitterImage: string | null;
  canonical: string | null;
  robots: string | null;
  jsonLd: string | null;
  titleCount: number;
  descriptionCount: number;
  ogTitleCount: number;
  ogImageCount: number;
}

export interface SeoCheck {
  id: string;
  label: string;
  ok: boolean;
  detail: string;
  weight: number;
}

export interface SeoAudit {
  score: number;
  checks: SeoCheck[];
  failed: string[];
}

export function auditSeo(snapshot: SeoSnapshot, expected: { origin: string; path: string }): SeoAudit {
  const checks: SeoCheck[] = [];
  const add = (id: string, label: string, ok: boolean, detail: string, weight = 10) =>
    checks.push({ id, label, ok, detail, weight });

  const title = snapshot.ogTitle ?? snapshot.title ?? '';
  const description = snapshot.ogDescription ?? snapshot.description ?? '';
  add('title', 'Заголовок для соцсетей', Boolean(title), title || 'og:title и <title> пусты');
  add('title-length', 'Длина заголовка', title.length >= 15 && title.length <= 70, `${title.length} символов (15–70)`);
  add('description', 'Описание', Boolean(description), description || 'description пуст');
  add(
    'description-length',
    'Длина описания',
    description.length >= 50 && description.length <= 180,
    `${description.length} символов (50–180)`,
  );
  add('og-image', 'og:image', Boolean(snapshot.ogImage), snapshot.ogImage || 'картинка не задана');
  const imageSecure = Boolean(
    snapshot.ogImage?.startsWith('https://') ||
      (expected.origin.startsWith('http://') && snapshot.ogImage?.startsWith(expected.origin)),
  );
  add(
    'og-image-absolute',
    'Картинка абсолютная',
    imageSecure,
    imageSecure ? 'абсолютный URL' : 'нужен https-URL: краулеры не открывают относительные',
  );
  add(
    'og-url',
    'og:url совпадает с canonical',
    Boolean(snapshot.ogUrl) && snapshot.ogUrl === snapshot.canonical && snapshot.ogUrl === `${expected.origin}${expected.path}`,
    `${snapshot.ogUrl ?? '—'} / ${snapshot.canonical ?? '—'}`,
  );
  add('og-type', 'og:type', Boolean(snapshot.ogType), snapshot.ogType ?? 'не задан');
  add(
    'twitter',
    'Twitter card',
    snapshot.twitterCard === 'summary_large_image' && Boolean(snapshot.twitterImage),
    `${snapshot.twitterCard ?? '—'} · image ${snapshot.twitterImage ? 'есть' : 'нет'}`,
  );
  add(
    'single-title',
    'Один og:title',
    snapshot.ogTitleCount === 1 && snapshot.titleCount === 1,
    `title ${snapshot.titleCount}, og:title ${snapshot.ogTitleCount}`,
  );
  add(
    'single-description',
    'Одно описание',
    snapshot.descriptionCount === 1,
    `description ${snapshot.descriptionCount}`,
  );
  add('single-image', 'Один og:image', snapshot.ogImageCount === 1, `og:image ${snapshot.ogImageCount}`);
  if (snapshot.robots) {
    add('robots', 'Индексация', !snapshot.robots.includes('noindex'), snapshot.robots, 5);
  }
  if (snapshot.jsonLd) {
    let valid = false;
    try {
      const parsed = JSON.parse(snapshot.jsonLd);
      valid = Boolean(parsed?.['@type']);
    } catch {
      valid = false;
    }
    add('jsonld', 'JSON-LD', valid, valid ? 'валидный schema.org' : 'не разбирается как JSON', 5);
  }

  const total = checks.reduce((sum, check) => sum + check.weight, 0);
  const earned = checks.reduce((sum, check) => sum + (check.ok ? check.weight : 0), 0);
  const score = total ? Math.round((earned / total) * 100) : 0;
  return { score, checks, failed: checks.filter((check) => !check.ok).map((check) => check.id) };
}

/** Быстрый разбор head: нам нужны только meta/link/script, не весь DOM. */
export function parseSeoHead(html: string): SeoSnapshot {
  const meta = (attr: 'property' | 'name', key: string): string[] => {
    const result: string[] = [];
    const pattern = new RegExp(`<meta[^>]*${attr}=["']${key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}["'][^>]*>`, 'gi');
    for (const tag of html.match(pattern) ?? []) {
      const content = tag.match(/content=["']([^"']*)["']/i)?.[1];
      if (content !== undefined) result.push(content);
    }
    return result;
  };
  const first = (values: string[]) => values[0] ?? null;
  const titleTags = html.match(/<title>[\s\S]*?<\/title>/gi) ?? [];
  const canonical = html.match(/<link[^>]*rel=["']canonical["'][^>]*>/i)?.[0]?.match(/href=["']([^"']*)["']/i)?.[1] ?? null;
  const jsonLd = html.match(/<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/i)?.[1]?.trim() ?? null;
  const title = titleTags[0]?.replace(/<\/?title>/gi, '') ?? null;
  const description = meta('name', 'description');
  const ogTitle = meta('property', 'og:title');
  const ogDescription = meta('property', 'og:description');
  const ogImage = meta('property', 'og:image');
  const robots = meta('name', 'robots');
  return {
    title,
    description: first(description),
    ogTitle: first(ogTitle),
    ogDescription: first(ogDescription),
    ogImage: first(ogImage),
    ogUrl: first(meta('property', 'og:url')),
    ogType: first(meta('property', 'og:type')),
    twitterCard: first(meta('name', 'twitter:card')),
    twitterImage: first(meta('name', 'twitter:image')),
    canonical,
    robots: first(robots),
    jsonLd,
    titleCount: titleTags.length,
    descriptionCount: description.length,
    ogTitleCount: ogTitle.length,
    ogImageCount: ogImage.length,
  };
}
