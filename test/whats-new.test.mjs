import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createReleaseDateFormatter, createWhatsNewState, resolveRecapEndpoint } from '../src/whats-new/state.js';

test('uses the CI release in the active range only within the reviewed release line', () => {
  const reviewed = 'v2.13.0-dev.12';
  assert.equal(resolveRecapEndpoint(reviewed, '2.13.0-dev.13+g1234567'), 'v2.13.0-dev.13');
  assert.equal(resolveRecapEndpoint(reviewed, '2.13.0'), 'v2.13.0');
  assert.equal(resolveRecapEndpoint(reviewed, '2.13.0-dev.9'), reviewed);
  assert.equal(resolveRecapEndpoint(reviewed, '2.13.1-dev.1'), reviewed);
  assert.equal(resolveRecapEndpoint('v2.13.0', '2.13.0-dev.14'), 'v2.13.0');
  assert.equal(resolveRecapEndpoint(reviewed), reviewed);
});

test('shows exact dates alongside reader-local relative calendar dates', () => {
  const format = createReleaseDateFormatter('en-US', new Date(2026, 11, 23, 23, 55));
  assert.deepEqual(format('2026-12-23'), { absolute: 'Dec 23, 2026', relative: 'today' });
  assert.deepEqual(format('2026-12-22'), { absolute: 'Dec 22, 2026', relative: 'yesterday' });
  assert.deepEqual(format('2026-12-17'), { absolute: 'Dec 17, 2026', relative: '6 days ago' });
  assert.deepEqual(format('2026-12-24'), { absolute: 'Dec 24, 2026', relative: 'tomorrow' });
  assert.equal(format(undefined), undefined);
  assert.equal(format('invalid'), undefined);
});

test('uses the active locale and readable units for archived ranges', () => {
  const now = new Date(2026, 11, 23);
  const format = createReleaseDateFormatter('en-US', now);
  assert.equal(format('2026-12-02').relative, '3 weeks ago');
  assert.equal(format('2026-10-09').relative, '2 months ago');
  assert.equal(format('2025-12-23').relative, 'last year');
  const german = createReleaseDateFormatter('de-DE', now);
  assert.equal(german('2026-12-22').relative, 'gestern');
  assert.notEqual(german('2026-12-22').absolute, format('2026-12-22').absolute);
});

test('remembers the latest release per portal and account across browser sessions', async t => {
  const values = new Map();
  const storage = () => ({ getItem: key => values.get(key), setItem: (key, value) => values.set(key, value) });
  globalThis.window = { localStorage: storage(), sessionStorage: storage() };
  t.after(() => { delete globalThis.window; });
  createWhatsNewState('staff:account-a').markSeen('release-current');
  assert.equal(values.get('staff:account-a'), 'release-current');

  // A new browser session keeps local storage but has no session storage or module memory.
  globalThis.window = { localStorage: storage() };
  const reloaded = await import('../src/whats-new/state.js?reload');
  const account = reloaded.createWhatsNewState('staff:account-a');
  assert.equal(account.hasSeen('release-current'), true);
  assert.equal(account.hasSeen('release-next'), false);
  assert.equal(reloaded.createWhatsNewState('staff:account-b').hasSeen('release-current'), false);
  assert.equal(reloaded.createWhatsNewState('client:account-a').hasSeen('release-current'), false);
  account.markSeen('release-next');
  assert.equal(account.hasSeen('release-next'), true);
  assert.equal(values.get('staff:account-a'), 'release-next');

  // Another device/browser profile has its own local storage.
  globalThis.window = { localStorage: { getItem: () => null } };
  const otherDevice = await import('../src/whats-new/state.js?other-device');
  assert.equal(otherDevice.createWhatsNewState('staff:account-a').hasSeen('release-next'), false);
});

test('remembers seen releases in the running portal when storage is blocked', t => {
  globalThis.window = {
    get localStorage() { throw new Error('Storage blocked'); },
  };
  t.after(() => { delete globalThis.window; });
  const seen = createWhatsNewState('blocked:account-a');
  assert.equal(seen.hasSeen('release-current'), false);
  seen.markSeen('release-current');
  assert.equal(createWhatsNewState('blocked:account-a').hasSeen('release-current'), true);
  assert.equal(seen.hasSeen('release-next'), false);
  assert.equal(createWhatsNewState('blocked:account-b').hasSeen('release-current'), false);
});
