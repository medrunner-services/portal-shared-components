import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createReleaseDateFormatter, createWhatsNewState, resolveRecapEndpoint, resolveRecapVersions } from '../src/whats-new/state.js';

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


test('uses the build date only for a matching undated endpoint without changing reviewed evidence', () => {
  const release = Object.freeze({ from: 'v2.14.1', to: 'v2.15.0-dev.7', dates: Object.freeze({ 'v2.14.1': '2026-12-28' }) });
  for (const built of ['2.15.0-dev.7', 'v2.15.0-dev.8+g1234567', '2.15.0']) {
    assert.deepEqual(resolveRecapVersions(release, built, '2027-01-03'), [
      { version: 'v2.14.1', date: '2026-12-28' },
      { version: resolveRecapEndpoint(release.to, built), date: '2027-01-03' },
    ]);
  }
  assert.equal(release.to, 'v2.15.0-dev.7');
  assert.equal(release.dates[release.to], undefined);
});

test('keeps catalog dates and leaves archived or incompatible builds without a fallback', () => {
  const release = { from: 'v2.14.1', to: 'v2.15.0-dev.7', dates: { 'v2.14.1': '2026-12-28', 'v2.15.0-dev.7': '2027-01-01' } };
  assert.equal(resolveRecapVersions(release, '2.15.0-dev.7', '2027-01-03')[1].date, '2027-01-01');
  assert.equal(resolveRecapVersions(release)[1].date, '2027-01-01');
  const undated = { ...release, dates: {} };
  for (const built of [undefined, 'invalid', '2.15.0-dev.6', '2.16.0-dev.1']) {
    assert.deepEqual(resolveRecapVersions(undated, built, '2027-01-03'), [
      { version: 'v2.14.1', date: undefined },
      { version: 'v2.15.0-dev.7', date: undefined },
    ]);
  }
  assert.equal(resolveRecapVersions(undated, '2.15.0-dev.7')[1].date, undefined);
  assert.deepEqual(resolveRecapVersions({ to: 'v2.15.0', dates: { 'v2.15.0': '2027-01-01' } }), [
    { version: 'v2.15.0', date: '2027-01-01' },
  ]);
});


test('a symbolic active endpoint takes its version and date solely from the build', () => {
  const release = Object.freeze({ from: 'v2.13.0', to: 'current', reviewedTo: 'v2.13.0-dev.21', dates: Object.freeze({ 'v2.13.0': '2026-12-27' }) });
  for (const [build, expected] of [['2.13.0-dev.22+g1234567', 'v2.13.0-dev.22'], ['2.13.0', 'v2.13.0'], ['2.14.0', 'v2.14.0']]) {
    assert.deepEqual(resolveRecapVersions(release, build, '2027-01-03'), [
      { version: 'v2.13.0', date: '2026-12-27' },
      { version: expected, date: '2027-01-03' },
    ]);
  }
  for (const build of [undefined, 'invalid']) {
    assert.deepEqual(resolveRecapVersions(release, build, '2027-01-03'), [
      { version: 'v2.13.0', date: '2026-12-27' },
    ]);
  }
  assert.equal(release.to, 'current');
  assert.equal(release.reviewedTo, 'v2.13.0-dev.21');
});
