import { describe, expect, it } from 'vitest';
import { internalHref } from './internal-href';

describe('internalHref', () => {
  it.each(['/compte/pratiques/x/taches', '/compte', '#patients'])('keeps the local destination %s unchanged', (value) => {
    expect(internalHref(value)).toBe(value);
  });

  it.each([
    ['javascript:alert(1)', '/javascript%3Aalert(1)'],
    ['//evil.example/x', '/evil.example/x'],
    ['/\\evil.example', '/%5Cevil.example'],
    ['https://evil.example', '/https%3A/evil.example'],
    ['data:text/html,x', '/data%3Atext/html%2Cx'],
  ])('turns the foreign or scripted destination %j into the inert same-origin path %j', (value, expected) => {
    const href = internalHref(value);
    expect(href).toBe(expected);
    expect(href.startsWith('/')).toBe(true);
    expect(href.startsWith('//')).toBe(false);
  });
});
