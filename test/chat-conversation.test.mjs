import assert from 'node:assert/strict';
import test from 'node:test';
import { JSDOM } from 'jsdom';
const dom = new JSDOM('<div id="root"></div>');
for (const name of ['window', 'document', 'HTMLElement', 'Element', 'SVGElement', 'Node']) globalThis[name] = dom.window[name];
const { createApp, h, nextTick, reactive } = await import('vue');
const { useChatConversation } = await import('../src/chat-conversation.js');
const flush = async () => { await nextTick(); await new Promise(resolve => setTimeout(resolve, 10)); };
const message = (id, emergencyId = 'a') => ({ id, emergencyId, created: new Date(1000), contents: 'current source', senderRsiHandle: 'RSI name' });
function fixture(overrides = {}) {
  const scope = reactive({ id: 'a', accountId: 'viewer', active: true, accessKey: 0 });
  const sessions = [], errors = [], reports = [], updates = [];
  let conversation;
  const snapshot = (patch = {}) => ({ conversationId: scope.id, available: true, generation: 'worker', revision: 1, validForMilliseconds: 100,
    clientTyping: false, respondersTyping: false, ...patch });
  const options = { scope: () => ({ ...scope }), onError: error => errors.push(error), onMessage: value => updates.push(value),
    events: async () => ({ data: [] }), pins: async () => ({ data: [] }), context: async id => ({ data: [message(id)], olderToken: 'older' }),
    message: async id => message(id), pin: async () => {},
    transport() {
      let lastSequence = -1;
      const advance = value => { assert.ok(value > lastSequence, "Watch and reports share one increasing sequence"); lastSequence = value; };
      const session = { disposed: false, receiver: undefined, observer: undefined,
        hub: { watchConversation: async (_, sequence) => { advance(sequence); return { policy: { refreshMilliseconds: 30, leaseMilliseconds: 80 }, snapshot: snapshot() }; },
          reportTyping: async report => { advance(report.sequence); reports.push(report); } },
        register(receiver) { assert.equal(this.receiver, undefined); this.receiver = receiver; },
        subscribe(observer) { assert.equal(this.observer, undefined); this.observer = observer; },
        async start() { this.observer({ state: 'Connected' }); },
        async dispose() { this.disposed = true; },
      }; sessions.push(session); return session;
    }, ...overrides };
  const app = createApp({ setup() { conversation = useChatConversation(options); return () => h('div', conversation.events.value.map(event => h('p', { key: event.id, 'data-event-id': event.id }, event.kind))); } }); app.mount('#root');
  return { app, scope, sessions, errors, reports, updates, snapshot, get conversation() { return conversation; } };
}
test('visibility and unrelated scope updates preserve mounted events, pins, context and replies', async () => {
  const event = { id: 'existing', kind: 'LeadAccepted', created: new Date(1000) };
  const f = fixture({ events: async () => ({ data: [event] }), pins: async () => ({ data: [message('pin')] }) });
  try {
    await flush(); await f.conversation.source('source');
    f.conversation.reply.value = message('reply');
    const records = f.conversation.events.value, pins = f.conversation.pins.value, context = f.conversation.context.value;
    const node = document.querySelector('[data-event-id="existing"]');
    for (const active of [false, true]) {
      f.scope.active = active; f.scope.refreshRevision = (f.scope.refreshRevision ?? 0) + 1;
      await flush();
      assert.equal(f.conversation.events.value, records);
      assert.equal(f.conversation.pins.value, pins);
      assert.equal(f.conversation.context.value, context);
      assert.equal(f.conversation.reply.value.id, 'reply');
      assert.equal(document.querySelector('[data-event-id="existing"]'), node);
    }
  } finally { f.app.unmount(); }
});

test('event refresh retains loaded history and DOM nodes until an incremental response arrives or fails', async () => {
  let resolve, reject, refreshing = false;
  const existing = { id: 'existing', kind: 'LeadAccepted', created: new Date(1000) };
  const f = fixture({ events: async () => refreshing ? new Promise((done, fail) => { resolve = done; reject = fail; }) : { data: [existing] } });
  try {
    await flush(); const node = document.querySelector('[data-event-id="existing"]');
    refreshing = true; const pending = f.conversation.refresh(); await flush();
    assert.equal(document.querySelector('[data-event-id="existing"]'), node);
    assert.equal(f.conversation.events.value.length, 1);
    resolve({ data: [{ ...existing, kind: 'Updated' }, { id: 'new', kind: 'TeamAssigned', created: new Date(2000) }] });
    await pending; await flush();
    assert.equal(document.querySelector('[data-event-id="existing"]'), node);
    assert.equal(node.textContent, 'Updated');
    assert.deepEqual(f.conversation.events.value.map(event => event.id), ['existing', 'new']);
    const failed = f.conversation.refresh(); reject(new Error('Offline')); await failed; await flush();
    assert.equal(document.querySelector('[data-event-id="existing"]'), node);
    assert.equal(f.conversation.events.value.length, 2);
    assert.equal(f.errors.length, 1);
  } finally { f.app.unmount(); }
});

test('typing follows explicit activity, revision order, expiry, visibility and reconnect without draft replay', async () => {
  const f = fixture(); await flush();
  const c = f.conversation, session = f.sessions[0];
  c.activity('pasted template'); await flush(); assert.equal(f.reports[0].active, true);
  await session.receiver.typingChanged(f.snapshot({ revision: 3, respondersTyping: true }));
  await session.receiver.typingChanged(f.snapshot({ revision: 2, respondersTyping: false }));
  assert.equal(c.typing.value.respondersTyping, true);
  session.observer({ state: 'Reconnecting' }); assert.equal(c.typing.value, undefined);
  const count = f.reports.length;
  session.observer({ state: 'Connected' }); await flush();
  assert.equal(f.reports.length, count);
  await session.receiver.typingChanged(f.snapshot({ revision: 5, respondersTyping: true, validForMilliseconds: 1 }));
  await flush(); assert.equal(c.typing.value, undefined);
  f.scope.active = false; await flush(); assert.equal(session.disposed, true);
  f.scope.active = true; await flush(); assert.equal(f.sessions.length, 2);
  c.activity('fresh text'); c.stop(); assert.equal(f.reports.at(-1).active, false);
  f.app.unmount(); assert.equal(f.sessions[1].disposed, true);
});
test('scope/access generations reject late events, pins, contexts and notifications', async () => {
  const resolve = {};
  const f = fixture({ events: id => new Promise(done => { resolve[id] = done; }) });
  await flush(); const old = f.sessions[0];
  f.scope.id = 'b'; await flush();
  resolve.b({ data: [{ id: 'b-event', kind: 0, created: new Date() }] });
  resolve.a({ data: [{ id: 'a-private', kind: 4, created: new Date() }] }); await flush();
  await old.receiver.typingChanged(f.snapshot({ respondersTyping: true }));
  assert.deepEqual(f.conversation.events.value.map(item => item.id), ['b-event']);
  assert.equal(f.conversation.typing.value.respondersTyping, false);
  f.scope.accessKey++; await flush(); assert.equal(f.conversation.events.value.length, 0);
  f.app.unmount();
});
test('pins lock concurrent writes; message edits/deletes refresh current reply sources and failures clear privileged state', async () => {
  let finishPin, denied = false;
  const f = fixture({ pins: async () => { if (denied) throw { status: 403 }; return { data: [message('pin')] }; }, pin: () => new Promise(done => { finishPin = done; }), message: async id => ({ ...message(id), deleted: true }) });
  await flush();
  await f.conversation.source('source');
  const pin = f.conversation.pin(message('source'));
  assert.equal(f.conversation.pending.value.has('source'), true);
  await f.conversation.pin(message('source'));
  finishPin(); await pin;
  assert.equal(f.conversation.pending.value.size, 0);
  assert.equal(f.conversation.context.value.data[0].deleted, true);
  assert.equal(f.updates.length, 1);
  denied = true; await f.conversation.refresh();
  assert.equal(f.conversation.context.value, undefined);
  assert.equal(f.conversation.pins.value.length, 0);
  assert.equal(f.conversation.typing.value, undefined);
  f.app.unmount();
});

test('out-of-order message fetches cannot replace deletion with an older source preview', async () => {
  const reads = [];
  const f = fixture({ message: () => new Promise(resolve => reads.push(resolve)) }); await flush();
  const first = f.conversation.messageChanged('source'), second = f.conversation.messageChanged('source');
  reads[1]({ ...message('source'), deleted: true }); await second;
  reads[0](message('source')); await first;
  assert.equal(f.updates.length, 1); assert.equal(f.updates[0].deleted, true);
  f.app.unmount();
});

test('late source/context failures cannot clear the newly selected authorized scope', async () => {
  for (const operation of ['source', 'page']) {
    let reject;
    const f = fixture({ context: async (id, token) => operation === 'page' && !token
      ? { data: [message(id)], olderToken: 'older' }
      : new Promise((_, fail) => { reject = fail; }) });
    await flush();
    if (operation === 'page') await f.conversation.source('source');
    const pending = operation === 'source' ? f.conversation.source('source') : f.conversation.page('older');
    f.scope.id = 'b'; await flush();
    const current = f.sessions.at(-1);
    reject({ status: 403 }); await pending;
    assert.equal(current.disposed, false); assert.deepEqual(f.errors, []);
    assert.equal(f.conversation.typing.value.conversationId, 'b');
    f.app.unmount();
  }
});
