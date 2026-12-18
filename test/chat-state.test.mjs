import assert from 'node:assert/strict';
import test from 'node:test';
import { conversationRows, createCompositionController, createUnreadState } from '../src/chat-state.js';

const message = (id, created = 1000, senderId = 'other') => ({ kind: 'message', id, created, senderId, author: senderId, staff: false, contents: 'text' });
test('feed deduplicates overlaps and breaks grouping on time, day, author and system rows', () => {
  const first = message('a'), second = message('b', 2000);
  const system = { kind: 'system', id: 'event', created: 1500, label: 'Embarked' };
  assert.deepEqual(conversationRows([second, first, { ...first, contents: 'updated' }]).map(row => [row.item.id, row.continuation]), [['a', false], ['b', true]]);
  assert.equal(conversationRows([first, { ...first, contents: 'updated' }])[0].item.contents, 'updated');
  assert.equal(conversationRows([first, system, second])[2].continuation, false);
  assert.equal(conversationRows([first, message('b', 301000)])[1].continuation, false);
  assert.equal(conversationRows([first, message('b', 2000, 'another')])[1].continuation, false);
  const midnight = new Date(2026, 11, 18, 23, 59).getTime();
  assert.equal(conversationRows([message('a', midnight), message('b', midnight + 120000)])[1].continuation, false);
});

function memory() { const values = new Map(); return { values, getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) }; }
test('local unread state survives reloads, requires visible active reading, and isolates accounts', () => {
  const storage = memory(), state = createUnreadState('me', storage);
  const initial = [message('a')];
  assert.equal(state.enter('mission', initial), undefined);
  const rows = [...initial, message('b', 2000), message('own', 2500, 'me'), { kind: 'system', id: 'event', created: 3000, label: 'Done' }];
  assert.deepEqual(state.unread('mission', rows).map(row => row.id), ['b']);
  state.reached('mission', rows, false, true);
  state.reached('mission', rows, true, false);
  assert.equal(state.unread('mission', rows).length, 1);
  const restored = createUnreadState('me', storage);
  assert.equal(restored.enter('mission', rows), 'b');
  restored.reached('mission', rows, true, true);
  assert.equal(restored.unread('mission', rows).length, 0);
  assert.equal(restored.unread('mission', [{ ...rows[1], edited: true, pinned: true }]).length, 0);
  createUnreadState('different-account', storage).enter('mission', initial);
  assert.equal(storage.values.size, 2);
  assert.ok([...storage.values.values()].every(value => !value.includes('contents') && !value.includes('text')));
});

test('local unread storage is bounded and resilient to corrupt or unavailable storage', () => {
  const storage = memory(), state = createUnreadState('me', storage, 2);
  for (const id of ['one', 'two', 'three']) state.enter(id, [message('a')]);
  assert.equal(JSON.parse([...storage.values.values()][0]).length, 2);
  const broken = { getItem() { throw new Error('unavailable'); }, setItem() { throw new Error('quota'); } };
  const fallback = createUnreadState('me', broken);
  fallback.enter('mission', [message('a')]);
  assert.equal(fallback.unread('mission', [message('b', 2000)]).length, 1);
  assert.doesNotThrow(() => createUnreadState('me', { getItem: () => 'invalid json' }));
});

function clock() {
  let time = 0, id = 0; const pending = new Map();
  return { now: () => time, setTimeout: (callback, delay) => { pending.set(++id, { callback, at: time + delay }); return id; }, clearTimeout: key => pending.delete(key),
    advance(delay) {
      const end = time + delay;
      while (true) {
        const next = [...pending].filter(([, value]) => value.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
        if (!next) break;
        pending.delete(next[0]); time = next[1].at; next[1].callback();
      }
      time = end;
    }, get pending() { return pending.size; },
  };
}
test('explicit paste/template activity reports immediately, refreshes are throttled, and inactivity stops', () => {
  const time = clock(), reports = [];
  const typing = createCompositionController(active => reports.push([time.now(), active]), { refreshMilliseconds: 3000, leaseMilliseconds: 8000 }, time);
  time.advance(10000); assert.equal(reports.length, 0, 'Restoring a draft alone does not call activity');
  typing.activity('pasted or template text');
  typing.activity('more user text');
  assert.deepEqual(reports, [[10000, true]]);
  time.advance(3000); assert.deepEqual(reports.at(-1), [13000, true]);
  time.advance(5000); assert.deepEqual(reports.at(-1), [18000, false]);
  assert.equal(time.pending, 0);
  typing.activity('draft'); typing.stop(); assert.equal(reports.at(-1)[1], false);
  typing.reconnect(); time.advance(10000); assert.equal(time.pending, 0);
  typing.activity('fresh composition'); typing.activity(''); assert.equal(reports.at(-1)[1], false);
  typing.activity('draft'); typing.dispose(); time.advance(10000); assert.equal(time.pending, 0);
  const count = reports.length; typing.activity('after disposal'); assert.equal(reports.length, count);
});

test('composition transport failure is ancillary and stops refresh work', async () => {
  const time = clock();
  const typing = createCompositionController(async () => { throw new Error('offline'); }, { refreshMilliseconds: 3000, leaseMilliseconds: 8000 }, time);
  assert.doesNotThrow(() => typing.activity('draft'));
  await Promise.resolve(); await Promise.resolve();
  assert.equal(time.pending, 0);
  typing.dispose();
});

test('context windows isolate navigation, ignore stale reads and redact current reply sources', async () => {
  const { createChatWindow } = await import('../src/chat-window.js');
  let resolveOld;
  const context = createChatWindow(async (id, token) => id === 'stale' ? new Promise(resolve => { resolveOld = resolve; })
    : { data: [{ ...message(token ? 'earlier' : id, token ? 500 : 1000), replyToMessageId: 'source', replyPreview: { contents: 'old' } }], olderToken: token ? null : 'cursor', newerToken: 'next' });
  const stale = context.open('stale'); await context.open('target');
  resolveOld({ data: [message('stale')], olderToken: null }); assert.equal(await stale, false);
  assert.deepEqual(context.current.data.map(item => item.id), ['target']);
  await context.page('older'); assert.deepEqual(context.current.data.map(item => item.id), ['earlier', 'target']);
  assert.equal(context.current.newerToken, 'next');
  context.update({ ...message('source'), deleted: true });
  assert.equal(context.current.data[0].replyPreview.contents, null);
  assert.equal(context.current.data[0].replyPreview.deleted, true);
  context.clear(); assert.equal(context.current, undefined);
});


test('an empty first visit establishes a baseline and another tab cannot regress the stored watermark', () => {
  const storage = memory(), first = createUnreadState('me', storage), second = createUnreadState('me', storage);
  first.enter('mission', []);
  assert.equal(first.unread('mission', [message('later', 2000)]).length, 1);
  second.enter('mission', [message('initial', 1000)]);
  first.reached('mission', [message('latest', 3000)], true, true);
  second.reached('mission', [message('middle', 2000)], true, true);
  assert.equal(createUnreadState('me', storage).unread('mission', [message('latest', 3000)]).length, 0);
});

test('a context read started before deletion cannot restore copied source contents', async () => {
  const { createChatWindow } = await import('../src/chat-window.js');
  let complete;
  const context = createChatWindow(() => new Promise(resolve => { complete = resolve; }));
  const reading = context.open('reply');
  context.update({ ...message('source'), deleted: true });
  complete({ data: [{ ...message('reply'), replyToMessageId: 'source', replyPreview: { contents: 'former private source' } }] });
  assert.equal(await reading, true);
  assert.equal(context.current.data[0].replyPreview.contents, null);
  assert.equal(context.current.data[0].replyPreview.deleted, true);
});
