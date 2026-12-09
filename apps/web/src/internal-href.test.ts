import { describe, expect, it } from 'vitest';
import { internalHref } from './internal-href';

describe('internalHref', () => {
  it.each(['/compte/pratiques/x/taches', '/compte', '#patients'])('keeps the local destination %s', (value) => {
    expect(internalHref(value)).toBe(value);
  });

  it.each(['javascript:alert(1)', '//evil.example/x', '/\\evil.example', 'https://evil.example', 'data:text/html,x', ''])(
    'neutralises the foreign or scripted destination %j',
    (value) => {
      expect(internalHref(value)).toBe('#');
    },
  );
});
