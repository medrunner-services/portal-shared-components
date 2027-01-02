import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { JSDOM } from 'jsdom';
const dom = new JSDOM('<div id="root"></div>', { url: 'https://portal.invalid', pretendToBeVisual: true });
for (const name of ['window', 'document', 'HTMLElement', 'Element', 'SVGElement', 'Node', 'Document', 'DocumentFragment', 'ShadowRoot', 'customElements', 'CSSStyleSheet', 'Event', 'EventTarget', 'CustomEvent', 'MutationObserver'])
  if (dom.window[name]) globalThis[name] = dom.window[name];
const { createApp, h, nextTick, reactive } = await import('vue');
const { ChatActions, ChatFeed, ChatTypingIndicator, conversationEventPresentation, chatTimestamp, useChatOutbox, DiscordContent, DiscordReferences, CLIENT_AVATAR, STAFF_AVATAR, createChatScroll } = await import('../src/index.js');
const labels = { more: 'Actions', pinned: 'Pinned', pins: 'Pinned messages', morePins: 'More pins', loadMore: 'Load more', deletedSource: 'Source deleted',
  onlyYou: 'Private local notice', edited: 'Edited locally', dismiss: 'Dismiss', deleted: 'Deleted', unread: 'Unread', latest: 'Latest', empty: 'Empty', readMore: 'Read more' };
const row = (id, created = 1000) => ({ kind: 'message', id, created, author: 'Account name', senderId: 'other', staff: false, contents: 'Hello' });
const flush = async () => { await nextTick(); await new Promise(resolve => setTimeout(resolve, 30)); await nextTick(); };
function mount(render, options = {}) {
  const app = createApp({ render });
  app.use(DiscordReferences, { client: { load: async () => undefined, peek: () => undefined }, link: url => url,
    labels: { loading: () => 'Loading', unavailable: () => 'Unavailable' }, ...options });
  app.mount('#root'); return app;
}
test('relative timestamps and chat headers tick every second from one clock and release it on unmount', async (t) => {
  const created = Date.parse('2026-12-13T10:00:00Z');
  let now = created + 1000, tick, intervals = 0, cleared = 0;
  t.mock.method(Date, 'now', () => now);
  t.mock.method(globalThis, 'setInterval', (callback, delay) => {
    assert.equal(delay, 1000);
    tick = callback;
    intervals++;
    return 123;
  });
  t.mock.method(globalThis, 'clearInterval', timer => { assert.equal(timer, 123); cleared++; });
  const state = reactive({ text: `<t:${created / 1000}:R>`, feed: true, locale: 'en-US' });
  const app = mount(() => h('div', [h(DiscordContent, { text: state.text }),
    state.feed ? h(ChatFeed, { items: [row('recent', created)], labels }) : null]), { locale: () => state.locale });
  try {
    await customElements.whenDefined('discord-message');
    await flush();
    const body = () => document.querySelector('.mr-discord-content').textContent.trim();
    const header = () => document.querySelector('discord-message').timestamp;
    assert.equal(body(), '1 second ago');
    assert.equal(document.querySelector('.mr-discord-content span').title, new Date(created).toISOString());
    assert.equal(header(), chatTimestamp(created, now, state.locale));
    assert.equal(intervals, 1);
    for (const [elapsed, label] of [[2000, '2 seconds ago'], [59000, '59 seconds ago'], [60000, '1 minute ago'], [120000, '2 minutes ago']]) {
      now = created + elapsed; tick(); await nextTick();
      assert.equal(body(), label);
      assert.equal(header(), chatTimestamp(created, now, state.locale));
    }
    now = created + 180000;
    document.dispatchEvent(new Event('visibilitychange')); await nextTick();
    assert.equal(body(), '3 minutes ago');
    state.locale = 'de-DE'; await nextTick();
    assert.equal(body(), 'vor 3 Minuten');
    assert.equal(header(), chatTimestamp(created, now, state.locale));
    state.locale = 'en-US';
    state.text = `<t:${(now + 60000) / 1000}:R>`; await nextTick();
    assert.equal(body(), 'in 1 minute');
    state.feed = false; await nextTick();
    assert.equal(cleared, 0);
    state.text = '`<t:123:R>`'; await nextTick();
    assert.equal(body(), '<t:123:R>');
    assert.equal(cleared, 1);
    state.text = '<t:123:f>'; await nextTick();
    assert.equal(intervals, 1);
  } finally { app.unmount(); }
  assert.equal(cleared, 1);
});

test('message presentation uses fixed identities, reacts to theme and excludes ephemeral state from transcripts', async () => {
  const state = reactive({ light: false, transcript: false });
  const items = [row('client'), { ...row('staff', 2000), staff: true, author: 'RSI staff', pinned: true },
    { kind: 'system', id: 'event', created: 2500, label: 'Embarked', icon: 'join' },
    { kind: 'notice', id: 'local', created: 3000, contents: 'Local failure' }];
  const app = mount(() => h(ChatFeed, { items, lightTheme: state.light, transcript: state.transcript, labels }));
  await Promise.all(['discord-message', 'discord-messages', 'discord-system-message'].map(tag => customElements.whenDefined(tag)));
  await flush();
  const messages = [...document.querySelectorAll('discord-message')];
  assert.equal(messages[0].author, 'Account name'); assert.equal(messages[0].avatar, CLIENT_AVATAR);
  assert.equal(messages[1].author, 'RSI staff'); assert.equal(messages[1].avatar, STAFF_AVATAR);
  assert.equal(messages[1].highlight, false);
  assert.ok(messages[1].closest('.mr-chat-pinned'));
  assert.match(document.body.textContent, /Private local notice/);
  assert.equal(messages[0].lightTheme, false);
  state.light = true; await flush(); assert.equal(messages[0].lightTheme, true);
  assert.equal(document.querySelector('.mr-chat').dataset.theme, 'light');
  state.transcript = true; await flush();
  assert.equal(document.querySelectorAll('.mr-chat-notice').length, 0);
  assert.equal(document.querySelectorAll('.mr-chat-actions').length, 0);
  assert.equal(document.querySelectorAll('discord-system-message').length, 1);
  app.unmount();
});

test('message actions support explicit touch activation, keyboard movement, Escape and pending locks', async () => {
  const chosen = [];
  const app = mount(() => h(ChatActions, { label: 'Message actions', actions: [{ id: 'reply', label: 'Reply' }, { id: 'pin', label: 'Pin', pending: true }],
    onAction: id => chosen.push(id) }));
  await flush();
  const trigger = document.querySelector('.mr-chat-trigger');
  assert.equal(trigger.getAttribute('aria-label'), 'Message actions');
  trigger.click(); await flush();
  const reply = document.querySelector('[role=menuitem]');
  assert.equal(document.activeElement, reply);
  assert.equal(document.querySelectorAll('[role=menuitem]')[1].disabled, true);
  reply.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'End', bubbles: true }));
  assert.equal(document.activeElement, reply);
  reply.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); await flush();
  assert.equal(document.activeElement, trigger); assert.equal(trigger.getAttribute('aria-expanded'), 'false');
  trigger.click(); await flush(); document.querySelector('[role=menuitem]').click(); await flush();
  assert.deepEqual(chosen, ['reply']); assert.equal(trigger.getAttribute('aria-expanded'), 'false');
  app.unmount();
});

test('deleting a focused message tears down its actions without a focusout error', async () => {
  const state = reactive({ items: [row('delete-me')] });
  const errors = [];
  const app = mount(() => h(ChatFeed, { items: state.items, labels,
    actions: () => [{ id: 'delete', label: 'Delete' }],
    onAction: () => { state.items[0].deleted = true; state.items[0].contents = ''; },
  }));
  app.config.errorHandler = error => errors.push(error);
  try {
    await flush();
    const actions = document.querySelector('.mr-chat-actions');
    actions.querySelector('.mr-chat-trigger').click(); await flush();
    const button = actions.querySelector('[role=menuitem]');
    assert.equal(document.activeElement, button);
    button.click(); await flush();
    assert.equal(document.querySelector('.mr-chat-actions'), null);
    // Removal can deliver focusout after Vue has cleared the component's element refs.
    // JSDOM does not emit that browser event when it removes the focused element.
    actions.dispatchEvent(new dom.window.FocusEvent('focusout', { bubbles: true, relatedTarget: document.body }));
    assert.deepEqual(errors, []);
    const body = document.querySelector('.mr-chat-body');
    assert.equal(body.textContent.trim(), labels.deleted);
    assert.ok(body.classList.contains('mr-chat-deleted'));
  } finally { app.unmount(); }
});

test('reply deletion, pin list density and long-message expansion keep controlled presentation', async () => {
  const pins = reactive([ { ...row('pin'), pinned: true, contents: 'A pinned instruction' } ]);
  const items = [{ ...row('long'), contents: 'x'.repeat(700), reply: { id: 'deleted', deleted: true } }];
  const app = mount(() => h(ChatFeed, { items, pins, pinCount: pins.length, labels }));
  await flush();
  assert.equal(document.querySelector('.mr-chat-reply').disabled, true);
  assert.match(document.querySelector('.mr-chat-reply').textContent, /Source deleted/);
  const more = [...document.querySelectorAll('button')].find(button => button.textContent === 'Read more');
  assert.ok(more); more.click(); await flush();
  assert.equal([...document.querySelectorAll('button')].some(button => button.textContent === 'Read more'), false);
  document.querySelector('.mr-chat-pins button').click(); await flush();
  assert.equal(document.querySelector('.mr-chat-pins').dataset.single, 'true');
  assert.match(document.querySelector('.mr-chat-pin-preview').textContent, /A pinned instruction/);
  pins.push({ ...row('second'), pinned: true }); await flush();
  assert.equal(document.querySelector('.mr-chat-pins').dataset.single, 'false');
  app.unmount();
});

test('typing reserves a labeled status line and typography/reduced-motion rules are shared', async () => {
  const state = reactive({ label: '' });
  const app = mount(() => h(ChatTypingIndicator, { label: state.label }));
  assert.ok(document.querySelector('[role=status]')); assert.equal(document.querySelector('.mr-chat-dots'), null);
  state.label = 'Responders are typing'; await flush();
  assert.equal(document.querySelector('.mr-chat-dots').getAttribute('aria-hidden'), 'true');
  assert.equal(document.querySelector('.mr-chat-dots').children.length, 3);
  const css = await readFile(new URL('../src/styles.css', import.meta.url), 'utf8');
  assert.match(css, /@font-face/); assert.match(css, /\.discord-reference/); assert.match(css, /prefers-reduced-motion:reduce/);
  assert.match(css, /\.mr-chat-typing[^}]+min-height:1\.5rem/); assert.match(css, /code[^}]+monospace/);
  app.unmount();
});

test('sticky previews appear above the viewport and disappear when their source is visible or below it', async () => {
  const items = Array.from({ length: 8 }, (_, index) => row(String(index), index * 1000));
  const selected = reactive({ pin: items[0] });
  const app = mount(() => h(ChatFeed, { items, pins: [selected.pin], pinCount: 1, labels }));
  await flush();
  const container = document.querySelector('.mr-chat'); let top = 0;
  Object.defineProperties(container, { clientHeight: { get: () => 200 }, scrollHeight: { get: () => 800 },
    scrollTop: { get: () => top, set: value => { top = Math.max(0, Math.min(600, value)); } } });
  container.getBoundingClientRect = () => ({ top: 0, bottom: 200 });
  [...container.querySelectorAll('[data-row-key]')].forEach((element, index) => {
    element.getBoundingClientRect = () => ({ top: index * 100 - top, bottom: (index + 1) * 100 - top });
  });
  container.scrollTop = 600; container.dispatchEvent(new Event('scroll')); await flush();
  assert.ok(document.querySelector('.mr-chat-pin-preview'));
  container.scrollTop = 0; container.dispatchEvent(new Event('scroll')); await flush();
  assert.equal(document.querySelector('.mr-chat-pin-preview'), null);
  selected.pin = items[7]; await flush();
  assert.equal(document.querySelector('.mr-chat-pin-preview'), null);
  app.unmount();
});

test('scroll anchoring preserves a middle row through prepend/expansion and disposes observers', async () => {
  const container = document.createElement('div'), content = document.createElement('div'); container.append(content); document.body.append(container);
  let height = 800, top = 0, shift = 0;
  Object.defineProperties(container, { clientHeight: { get: () => 200 }, scrollHeight: { get: () => height },
    scrollTop: { get: () => top, set: value => { top = Math.max(0, Math.min(height - 200, value)); } } });
  container.getBoundingClientRect = () => ({ top: 0, bottom: 200 });
  for (let index = 0; index < 8; index++) {
    const element = document.createElement('article'); element.dataset.rowKey = `message:${index}`;
    element.getBoundingClientRect = () => ({ top: index * 100 + shift - top, bottom: (index + 1) * 100 + shift - top });
    content.append(element);
  }
  const scroll = createChatScroll(container, content);
  assert.equal(top, 600);
  container.scrollTop = 590; container.dispatchEvent(new Event('scroll'));
  content.lastElementChild.textContent = 'Updated timestamp';
  await flush(); assert.equal(top, 590, 'a content update must not pull the reader back to the bottom');
  container.scrollTop = 250; container.dispatchEvent(new Event('scroll'));
  height += 100; shift += 100; content.prepend(document.createElement('p'));
  await flush(); assert.equal(top, 350);
  height += 50; shift += 50; scroll.update(); await flush(); assert.equal(top, 400);
  container.scrollTop = height - 200; container.dispatchEvent(new Event('scroll'));
  height += 20; scroll.update(); await flush();
  assert.equal(top, height - 200, 'manually reaching the bottom resumes following new content');
  scroll.latest(); await flush(); assert.equal(top, height - 200);
  scroll.dispose(); const before = top; height += 100; content.append(document.createElement('p')); await flush(); assert.equal(top, before);
  container.remove();
});

test('removing the first visible row preserves the next surviving visible row', async () => {
  const container = document.createElement('div'), content = document.createElement('div'); container.append(content); document.body.append(container);
  let top = 0;
  Object.defineProperties(container, { clientHeight: { get: () => 200 }, scrollHeight: { get: () => content.children.length * 100 },
    scrollTop: { get: () => top, set: value => { top = Math.max(0, Math.min(container.scrollHeight - 200, value)); } } });
  container.getBoundingClientRect = () => ({ top: 0, bottom: 200 });
  for (let index = 0; index < 8; index++) {
    const element = document.createElement('article'); element.dataset.rowKey = `message:${index}`;
    element.getBoundingClientRect = () => {
      const position = [...content.children].indexOf(element) * 100 - top;
      return { top: position, bottom: position + 100 };
    };
    content.append(element);
  }
  const scroll = createChatScroll(container, content);
  try {
    container.scrollTop = 250; container.dispatchEvent(new Event('scroll'));
    const next = content.children[3];
    content.children[2].remove(); await flush();
    assert.equal(next.getBoundingClientRect().top, 50);
    assert.equal(top, 150);
  } finally { scroll.dispose(); container.remove(); }
});

test('message actions rebind outside-click dismissal after a PiP document adoption', async () => {
  const app = mount(() => h(ChatActions, { label: 'Actions', actions: [{ id: 'reply', label: 'Reply' }] }));
  await flush();
  const pip = new JSDOM('<body></body>', { pretendToBeVisual: true });
  const actions = document.querySelector('.mr-chat-actions');
  pip.window.document.body.append(pip.window.document.adoptNode(actions));
  actions.querySelector('.mr-chat-trigger').click(); await flush();
  assert.ok(actions.querySelector('[role=menu]'));
  pip.window.document.body.dispatchEvent(new pip.window.MouseEvent('pointerdown', { bubbles: true, composed: true })); await flush();
  assert.equal(actions.querySelector('[role=menu]'), null);
  app.unmount(); pip.window.close();
});

test('scroll frames move to the active PiP window and cancel work in the previous document', () => {
  const container = document.createElement('div'), content = document.createElement('div'); container.append(content); document.body.append(container);
  Object.defineProperties(container, { clientHeight: { value: 100 }, scrollHeight: { value: 300 } });
  const originalFrame = window.requestAnimationFrame, originalCancel = window.cancelAnimationFrame;
  const openerCancelled = [], pipCancelled = [], scheduled = [];
  window.requestAnimationFrame = () => 11; window.cancelAnimationFrame = id => openerCancelled.push(id);
  const pip = new JSDOM('<body></body>', { pretendToBeVisual: true });
  pip.window.requestAnimationFrame = callback => { scheduled.push(callback); return 22; };
  pip.window.cancelAnimationFrame = id => pipCancelled.push(id);
  try {
    const scroll = createChatScroll(container, content); scroll.update();
    pip.window.document.body.append(pip.window.document.adoptNode(container));
    container.scrollTop = 0; container.dispatchEvent(new Event('scroll')); scroll.update();
    assert.deepEqual(openerCancelled, [11]); assert.equal(scheduled.length, 1);
    scheduled[0](); assert.equal(container.scrollTop, 300, 'document adoption must preserve follow mode despite resetting scrollTop');
    scroll.update();
    scroll.dispose(); assert.deepEqual(pipCancelled, [22]);
  } finally { window.requestAnimationFrame = originalFrame; window.cancelAnimationFrame = originalCancel; container.remove(); pip.window.close(); }
});

test('native Discord elements created in an adopted document use literal local shadow styles', async () => {
  const { prepareDiscordStyles, synchronizeDiscordStyles } = await import('../src/discord-styles.js');
  await import('@skyra/discord-components-core/discord-message.js'); prepareDiscordStyles();
  const pip = new JSDOM('<body></body>', { pretendToBeVisual: true });
  const message = document.createElement('discord-message'); message.author = 'RSI name';
  pip.window.document.body.append(pip.window.document.adoptNode(message));
  await message.updateComplete;
  synchronizeDiscordStyles(pip.window.document);
  const styles = message.shadowRoot.querySelector('style[data-mr-discord]');
  assert.ok(styles); assert.match(styles.textContent, /discord-message/);
  assert.equal(message.shadowRoot.adoptedStyleSheets.length, 0);
  const author = message.shadowRoot.querySelector('discord-author-info'); await author.updateComplete;
  assert.ok(author.shadowRoot.querySelector('style[data-mr-discord]'));
  message.remove(); pip.window.close();
});

test('context navigation uses the in-feed latest button and only real mentions highlight messages', async () => {
  const app = mount(() => h(ChatFeed, { items: [{ ...row('pin'), pinned: true }, { ...row('mention', 2000), contents: '<@123>' }],
    contextMode: true, highlightId: '123', labels }));
  await flush();
  const messages = [...document.querySelectorAll('discord-message')];
  assert.equal(messages[0].highlight, false);
  assert.equal(messages[1].highlight, false);
  assert.ok(messages[1].closest('.mr-chat-mentioned'));
  assert.equal(document.querySelectorAll('.mr-chat-latest').length, 1);
  messages[0].parentElement.dispatchEvent(new dom.window.FocusEvent('focusin', { bubbles: true }));
  await flush();
  assert.ok(messages[0].hasAttribute('data-selected'));
  assert.match(messages[0].timestamp, /^\d{2}:\d{2}$/);
  app.unmount();
});

test('conversation event presentation distinguishes native Discord icons and semantic tones', async () => {
  const expected = {
    LeadAccepted: ['join', 'positive'], LeadWithdrew: ['leave', 'negative'],
    TeamEmbarked: ['leave', 'info'], MissionCompleted: ['upgrade', 'positive'],
    ResponderJoined: ['join', 'positive'], ResponderLeft: ['leave', 'negative'],
    ResponderRoleChanged: ['edit', 'info'], TeamAssigned: ['join', 'positive'],
    TeamReturning: ['join', 'info'], TeamClosed: ['pin', 'muted'],
  };
  const items = Object.entries(expected).map(([name, [icon, tone]], index) => {
    assert.deepEqual(conversationEventPresentation(name), { icon, tone });
    return { kind: 'system', id: name, created: index * 1000, label: name, ...conversationEventPresentation(name) };
  });
  const app = mount(() => h(ChatFeed, { items, labels }));
  await flush();
  const elements = [...document.querySelectorAll('discord-system-message')];
  assert.deepEqual(elements.map(element => [element.type, element.dataset.tone]), Object.values(expected));
  app.unmount();
});

test('chat timestamps use relative text only within the past hour', () => {
  const now = new Date('2026-12-19T12:00:00Z').getTime();
  assert.equal(chatTimestamp(now, now, 'en'), 'now');
  assert.equal(chatTimestamp(now - 59 * 60_000, now, 'en', 'Full locale date and time'), '59m ago');
  assert.equal(chatTimestamp(now - 60 * 60_000, now, 'en', 'Full locale date and time'), 'Full locale date and time');
  assert.equal(chatTimestamp(now - 30_000, now, 'en'), '30s ago');
  assert.equal(chatTimestamp(now - 59 * 60_000, now, 'en'), '59m ago');
  assert.match(chatTimestamp(now - 60 * 60_000, now, 'en'), /^\d{2}:\d{2}$/);
  assert.match(chatTimestamp(now + 60_000, now, 'en'), /^\d{2}:\d{2}$/);
});

test('outbox inserts immediately, keeps failed rows and retries one stable record', async () => {
  let outbox, resolve, reject, attempts = 0;
  const delivered = [];
  const send = () => { attempts++; return new Promise((yes, no) => { resolve = yes; reject = no; }); };
  const app = createApp({ setup() {
    outbox = useChatOutbox({ scope: () => 'account:room', send, onDelivered: item => delivered.push(item), failure: () => 'Offline' });
    return () => h(ChatFeed, { items: outbox.messages.value.map(item => ({ ...item, kind: 'message', author: 'Me', staff: false })), labels: { ...labels, sending: 'Sending', retrySend: 'Retry send' }, onAction: (action, item) => outbox.retry(item.id) });
  } });
  app.use(DiscordReferences, { client: { load: async () => undefined, peek: () => undefined }, link: url => url, labels: { loading: () => 'Loading', unavailable: () => 'Unavailable' } });
  app.mount('#root');
  const request = outbox.send({ contents: 'Keep my draft', senderId: 'me', replyToMessageId: 'source' });
  assert.equal(outbox.messages.value.length, 1);
  const id = outbox.messages.value[0].id;
  await flush();
  assert.match(document.body.textContent, /Sending/);
  reject(new Error('Offline')); await request; await flush();
  assert.equal(outbox.messages.value[0].error, true);
  assert.equal(outbox.messages.value[0].contents, 'Keep my draft');
  assert.equal(outbox.messages.value[0].replyToMessageId, 'source');
  [...document.querySelectorAll('button')].find(button => button.textContent === 'Retry send').click();
  assert.equal(outbox.messages.value[0].id, id);
  assert.equal(outbox.messages.value[0].error, false);
  await outbox.retry(id);
  assert.equal(attempts, 2);
  resolve({ id: 'server-id' }); await flush();
  assert.equal(outbox.messages.value.length, 0);
  assert.deepEqual(delivered, [{ id: 'server-id' }]);
  app.unmount();
});
test('outbox ignores completion after the account or conversation changes', async () => {
  const state = reactive({ scope: 'account:room' });
  let outbox, resolve; const delivered = [];
  const app = createApp({ setup() {
    outbox = useChatOutbox({ scope: () => state.scope, send: () => new Promise(yes => { resolve = yes; }), onDelivered: value => delivered.push(value), failure: () => 'Failed' });
    return () => h('div');
  } });
  app.mount('#root');
  const pending = outbox.send({ contents: 'Private draft' });
  state.scope = 'other:room';
  assert.equal(outbox.messages.value.length, 0);
  resolve({ id: 'old-account-result' }); await pending;
  assert.deepEqual(delivered, []);
  app.unmount();
});
