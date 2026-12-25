import { inBrowser } from 'vitepress';

export const LOCALE_STORAGE_KEY = 'aomex-docs-locale';

export type DocsLocale = 'zh-CN' | 'zh-TW' | 'en' | 'ja' | 'ru';

/** 所有正文都在带前缀的路径下；`/` 只负责识别后跳转 */
export const localeHome: Record<DocsLocale, string> = {
  'zh-CN': '/zh/',
  'zh-TW': '/zh-TW/',
  'en': '/en/',
  'ja': '/ja/',
  'ru': '/ru/',
};

/**
 * 浏览器语言 → 文档 locale。
 * - zh-TW / zh-Hant → 繁体
 * - zh / zh-CN / zh-HK / 其它 zh* → 简体 /zh/
 * - ja* / ru* → 对应前缀
 * - en* 或无法识别（含 ko*）→ /en/
 */
export const detectBrowserLocale = (): DocsLocale => {
  const languages = navigator.languages?.length
    ? [...navigator.languages]
    : [navigator.language];

  for (const raw of languages) {
    const lang = (raw || '').toLowerCase();
    if (lang === 'zh-tw' || lang.startsWith('zh-hant')) {
      return 'zh-TW';
    }
    if (lang.startsWith('zh')) {
      return 'zh-CN';
    }
    if (lang.startsWith('ja')) {
      return 'ja';
    }
    if (lang.startsWith('ru')) {
      return 'ru';
    }
    if (lang.startsWith('en')) {
      return 'en';
    }
  }

  return 'en';
};

const knownLocales: DocsLocale[] = ['zh-CN', 'zh-TW', 'en', 'ja', 'ru'];

export const readStoredLocale = (): DocsLocale | null => {
  if (!inBrowser) {
    return null;
  }
  const value = localStorage.getItem(LOCALE_STORAGE_KEY);
  if (value && (knownLocales as string[]).includes(value)) {
    return value as DocsLocale;
  }
  return null;
};

export const writeStoredLocale = (locale: DocsLocale): void => {
  if (!inBrowser) {
    return;
  }
  localStorage.setItem(LOCALE_STORAGE_KEY, locale);
};

export const localeFromVitePressLang = (lang: string): DocsLocale => {
  if (lang === 'zh-TW') {
    return 'zh-TW';
  }
  if (lang === 'zh-CN' || lang.startsWith('zh')) {
    return 'zh-CN';
  }
  if (lang === 'ja-JP' || lang.startsWith('ja')) {
    return 'ja';
  }
  if (lang === 'ru-RU' || lang.startsWith('ru')) {
    return 'ru';
  }
  if (lang === 'en-US' || lang.startsWith('en')) {
    return 'en';
  }
  return 'en';
};

const legacyDocPath: Record<string, string> = {
  '/plugins/drizzle': '/orm/drizzle',
  '/plugins/prisma': '/orm/prisma',
  '/plugins/mongoose': '/orm/mongoose',
  '/plugins/cron': '/console/cron',
  '/plugins/async-trace': '/core/async-trace',
  '/plugins/cors': '/web/middleware/cors',
  '/plugins/compress': '/web/middleware/compress',
  '/plugins/etag': '/web/middleware/etag',
  '/plugins/access-log': '/web/middleware/access-log',
  '/plugins/pretty-json': '/web/middleware/pretty-json',
  '/plugins/response-time': '/web/middleware/response-time',
  '/plugins/serve-static': '/web/middleware/serve-static',
  '/plugins/abuse': '/web/security/abuse',
  '/plugins/attempt-limit': '/web/security/attempt-limit',
  '/plugins/quota': '/web/security/quota',
  '/plugins/rate-limit': '/web/security/rate-limit',
  '/plugins/csrf': '/web/security/csrf',
  '/plugins/otp-challenge': '/web/security/otp-challenge',
  '/plugins/helmet': '/web/security/helmet',
  '/plugins/auth': '/web/auth/',
  '/plugins/auth-bearer-strategy': '/web/auth/auth-bearer-strategy',
  '/plugins/auth-session-strategy': '/web/auth/auth-session-strategy',
  '/plugins/auth-api-key-strategy': '/web/auth/auth-api-key-strategy',
  '/plugins/auth-jwt-strategy': '/web/auth/auth-jwt-strategy',
  '/plugins/oauth2-client': '/web/auth/oauth2-client',
};

const normalizeDocPath = (path: string): string => {
  let next = path;
  if (next.endsWith('.html')) {
    next = next.slice(0, -5);
  }
  if (next.length > 1 && next.endsWith('/')) {
    next = next.slice(0, -1);
  }
  return next;
};

/**
 * 旧文档路径跳到与侧栏栏目一致的新目录。
 * 书签和站外旧链接仍能打开对应页面。
 */
export const maybeRedirectLegacyDocPath = (): void => {
  if (!inBrowser) {
    return;
  }

  const path = normalizeDocPath(window.location.pathname);
  const match = path.match(/^\/(zh-TW|zh|en|ja|ru)(\/plugins\/[a-z0-9-]+)$/);
  if (!match) {
    return;
  }

  const nextPath = legacyDocPath[match[2]];
  if (!nextPath) {
    return;
  }

  window.location.replace(
    `/${match[1]}${nextPath}${window.location.search}${window.location.hash}`,
  );
};

/**
 * 仅在站点根 `/` 上根据偏好或浏览器语言跳转。
 * 根路径没有文档正文；识别后一定 replace 到某个 locale 首页。
 */
export const maybeRedirectRootHome = (): void => {
  if (!inBrowser) {
    return;
  }

  const path = window.location.pathname;
  if (path !== '/' && path !== '/index.html') {
    return;
  }

  const stored = readStoredLocale();
  const target = stored ?? detectBrowserLocale();
  if (!stored) {
    writeStoredLocale(target);
  }

  window.location.replace(localeHome[target]);
};
