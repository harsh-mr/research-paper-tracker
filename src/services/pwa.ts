/**
 * Pure PWA helper utilities: Web Share Target parsing, app shortcut launch params,
 * display-mode / platform detection, and dynamic theme-color synchronization.
 */

const URL_IN_TEXT_RE = /https?:\/\/[^\s<>"')]+/i;
const ARXIV_ID_IN_TEXT_RE = /\b(?:arXiv:)?(\d{4}\.\d{4,5}(?:v\d+)?)\b/i;
const DOI_IN_TEXT_RE = /\b(10\.\d{4,9}\/[-._;()/:A-Z0-9]+)\b/i;

const PWA_LAUNCH_PARAMS = [
  'share',
  'share_title',
  'share_text',
  'share_url',
  'action',
] as const;

export const THEME_COLOR_LIGHT = '#ffffff';
export const THEME_COLOR_DARK = '#15171a';

function stripTrailingPunctuation(raw: string): string {
  return raw.trim().replace(/[.,;:!?)]+$/, '');
}

/**
 * Extract an importable URL, arXiv ID, or DOI from Web Share Target query params
 * (`/?share=1&share_title=...&share_text=...&share_url=...`).
 */
export function extractSharedImportInput(search: string): string | null {
  const params = new URLSearchParams(search);
  const hasShare =
    params.has('share') ||
    params.has('share_url') ||
    params.has('share_text') ||
    params.has('share_title');
  if (!hasShare) return null;

  const rawUrl = params.get('share_url')?.trim() ?? '';
  if (/^https?:\/\//i.test(rawUrl)) {
    return rawUrl;
  }

  const rawText = params.get('share_text')?.trim() ?? '';
  if (rawText) {
    const urlMatch = rawText.match(URL_IN_TEXT_RE);
    if (urlMatch?.[0]) return stripTrailingPunctuation(urlMatch[0]);

    const doiMatch = rawText.match(DOI_IN_TEXT_RE);
    if (doiMatch?.[1]) return stripTrailingPunctuation(doiMatch[1]);

    const arxivMatch = rawText.match(ARXIV_ID_IN_TEXT_RE);
    if (arxivMatch?.[1]) return arxivMatch[1];
  }

  const rawTitle = params.get('share_title')?.trim() ?? '';
  if (rawTitle) {
    const urlMatch = rawTitle.match(URL_IN_TEXT_RE);
    if (urlMatch?.[0]) return stripTrailingPunctuation(urlMatch[0]);

    const doiMatch = rawTitle.match(DOI_IN_TEXT_RE);
    if (doiMatch?.[1]) return stripTrailingPunctuation(doiMatch[1]);

    const arxivMatch = rawTitle.match(ARXIV_ID_IN_TEXT_RE);
    if (arxivMatch?.[1]) return arxivMatch[1];
  }

  return rawUrl || rawText || rawTitle || null;
}

/** True when launched from the manifest "Import Paper" shortcut (`/?action=import`). */
export function hasImportActionParam(search: string): boolean {
  const params = new URLSearchParams(search);
  return params.get('action')?.trim().toLowerCase() === 'import';
}

/**
 * Remove one-shot PWA launch query params (`share*`, `action`) while keeping
 * pathname, `?paper=<id>`, and `#hash` intact.
 */
export function stripPwaLaunchParams(locationLike: {
  pathname: string;
  search: string;
  hash: string;
}): string {
  const params = new URLSearchParams(locationLike.search);
  let changed = false;
  for (const key of PWA_LAUNCH_PARAMS) {
    if (params.has(key)) {
      params.delete(key);
      changed = true;
    }
  }
  const nextSearch = params.toString();
  if (!changed) {
    return `${locationLike.pathname}${locationLike.search}${locationLike.hash}`;
  }
  return `${locationLike.pathname}${nextSearch ? `?${nextSearch}` : ''}${locationLike.hash}`;
}

export function detectStandaloneDisplayMode(win: Window | undefined = typeof window !== 'undefined' ? window : undefined): boolean {
  if (!win) return false;
  const mediaStandalone =
    typeof win.matchMedia === 'function' &&
    (win.matchMedia('(display-mode: standalone)').matches ||
      win.matchMedia('(display-mode: minimal-ui)').matches);
  const iosStandalone = Boolean(
    (win.navigator as Navigator & { standalone?: boolean } | undefined)?.standalone,
  );
  return mediaStandalone || iosStandalone;
}

export type InstallPlatform = 'ios-safari' | 'ios-chrome' | 'ios-other' | 'android' | 'desktop';

export function detectInstallPlatform(
  nav: { userAgent: string; maxTouchPoints?: number; platform?: string } | undefined =
    typeof navigator !== 'undefined' ? navigator : undefined,
): InstallPlatform {
  if (!nav) return 'desktop';
  const ua = nav.userAgent || '';
  const isIosDevice =
    /iPhone|iPad|iPod/i.test(ua) ||
    (nav.platform === 'MacIntel' && (nav.maxTouchPoints ?? 0) > 1);
  if (isIosDevice) {
    if (/CriOS/i.test(ua)) return 'ios-chrome';
    const isThirdPartyIosBrowser = /FxiOS|EdgiOS|OPiOS|DuckDuckGo|FBAN|FBAV|Instagram|Line\/|Twitter|GSA/i.test(ua);
    const isSafariEngine = /Safari/i.test(ua) && /AppleWebKit/i.test(ua) && /Version\//i.test(ua);
    if (isSafariEngine && !isThirdPartyIosBrowser) return 'ios-safari';
    return 'ios-other';
  }
  if (/Android/i.test(ua)) return 'android';
  return 'desktop';
}

export function detectIosSafari(
  nav: { userAgent: string; maxTouchPoints?: number; platform?: string } | undefined =
    typeof navigator !== 'undefined' ? navigator : undefined,
): boolean {
  return detectInstallPlatform(nav) === 'ios-safari';
}

export function syncThemeColorMeta(
  theme: 'light' | 'dark',
  doc: Document | undefined = typeof document !== 'undefined' ? document : undefined,
): void {
  if (!doc) return;
  const color = theme === 'dark' ? THEME_COLOR_DARK : THEME_COLOR_LIGHT;
  let meta = doc.querySelector<HTMLMetaElement>('meta[name="theme-color"]:not([media])');
  if (!meta) {
    meta = doc.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
  }
  if (!meta && doc.head) {
    meta = doc.createElement('meta');
    meta.name = 'theme-color';
    doc.head.appendChild(meta);
  }
  if (meta) {
    meta.content = color;
  }
}
