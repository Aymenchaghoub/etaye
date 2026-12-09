/** Application links stay on this origin: a local path or an in-page anchor. Anything else (`javascript:`, `//host`, `/\host`) becomes an inert anchor. */
export function internalHref(value: string): string {
  const local = value.startsWith('/') && !value.startsWith('//') && !value.startsWith('/\\');
  return local || value.startsWith('#') ? value : '#';
}
