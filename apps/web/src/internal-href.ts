/**
 * Application links stay on this origin. The href is rebuilt from encoded path segments behind a literal `/` (or `#` for
 * an in-page anchor), so a scripted or foreign destination (`javascript:`, `//host`, `https://host`) can only become an
 * inert same-origin path. Legitimate application paths are unchanged.
 */
export function internalHref(value: string): string {
  if (value.startsWith('#')) return `#${encodeURIComponent(value.slice(1))}`;
  return `/${value.split('/').filter(Boolean).map(encodeURIComponent).join('/')}`;
}
