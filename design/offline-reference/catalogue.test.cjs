const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.join(__dirname, 'site');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const families = vm.runInNewContext(read('catalogue.js') + ';families');
const journeys = vm.runInNewContext(read('journeys.js') + ';journeys');
const keys = new Set(families.flatMap(([id, , states]) => states.map(s => id + '/' + s)));

test('Each family has one addressable template per state', () => {
  assert.equal(new Set(families.map(([id]) => id)).size, 76);
  assert.equal(keys.size, 456);
  for (const [id, , states] of families) {
    const source = read('states/' + id + '.html');
    const ids = [...source.matchAll(/<template id="([^"]+)"[^>]*>\s*\n/g)].map(m => m[1]);
    assert.deepEqual(ids.filter(x=>states.includes(x)), Array.from(states), id);
    for (const link of source.matchAll(/(?:href|src|data-next|data-safe-return)="([SIPM]-\d+)\.html\?state=([\w-]+)/g)) {
      assert.ok(keys.has(link[1] + '/' + link[2]), id + ' → ' + link[0]);
    }
    assert.doesNotMatch(source, /\.\.\/\.\.\/docs\/|src="https?:/);
  }
});
test('Every journey has a unique key and complete routes', () => {
  assert.equal(new Set(journeys.map(j => j.id)).size, 10);
  for (const j of journeys) {
    assert.ok(j.steps.length > 1);
    for (const key of j.steps) assert.ok(keys.has(key), j.id + ' → ' + key);
  }
});
test('Identity and source references remain local and distinct', () => {
  const identity = read('css/identity.css');
  for (const font of ['Space Grotesk','DM Sans','DM Mono']) assert.ok(identity.includes(font));
  for (const url of identity.matchAll(/url\(([^)]+)\)/g)) assert.ok(fs.existsSync(path.resolve(root,'css',url[1])));
  for (const file of ['portrait.webp','logos/etaye-logo.svg','fonts/dmmono-OFL.txt','fonts/dmsans-OFL.txt','fonts/spacegrotesk-OFL.txt']) assert.ok(fs.statSync(path.join(root,file)).size > 100);
  const source = read('consultation.js');
  assert.match(source, /SRC-A-007-v1/);
  assert.match(source, /SRC-A-007-v2/);
  assert.match(source, /records\.dia=records\.sys/);
  assert.match(source, /SRC-A-004/);
  assert.match(source, /prefers-reduced-motion/);
  assert.match(source, /latest\?' · 68,4 kg · version 2':' · 86,4 kg · version 1'/);
  assert.match(source, /mobile\.matches\)layout\.prepend\(panel\)/);
});
