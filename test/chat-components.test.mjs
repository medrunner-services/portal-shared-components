import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { JSDOM } from 'jsdom';
const dom = new JSDOM('<div id="root"></div>', { url: 'https://portal.invalid', pretendToBeVisual: true });
for (const name of ['window', 'document', 'HTMLElement', 'Element', 'SVGElement', 'Node', 'Document', 'DocumentFragment', 'ShadowRoot', 'customElements', 'CSSStyleSheet', 'Event', 'EventTarget', 'CustomEvent', 'MutationObserver'])
  if (dom.window[name]) globalThis[name] = dom.window[name];
const { createApp, h, nextTick, reactive } = await import('vue');
const { ChatActions, ChatFeed, ChatTypingIndicator, DiscordReferences, CLIENT_AVATAR, STAFF_AVATAR, createChatScroll } = await import('../src/index.js');
const labels = { more: 'Actions', pinned: 'Pinned', pins: 'Pinned messages', morePins: 'More pins', loadMore: 'Load more', deletedSource: 'Source deleted',
  onlyYou: 'Private local notice', edited: 'Edited locally', dismiss: 'Dismiss', deleted: 'Deleted', unread: 'Unread', latest: 'Latest', empty: 'Empty', readMore: 'Read more' };
const row = (id, created = 1000) => ({ kind: 'message', id, created, author: 'Account name', senderId: 'other', staff: false, contents: 'Hello' });
const flush = async () => { await nextTick(); await new Promise(resolve => setTimeout(resolve, 30)); await nextTick(); };
function mount(render) {
  const app = createApp({ render });
  app.use(DiscordReferences, { client: { load: async () => undefined, peek: () => undefined }, link: url => url,
    labels: { loading: () => 'Loading', unavailable: () => 'Unavailable' } });
  app.mount('#root'); return app;
}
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
  container.scrollTop = 250; container.dispatchEvent(new Event('scroll'));
  height += 100; shift += 100; content.prepend(document.createElement('p'));
  await flush(); assert.equal(top, 350);
  height += 50; shift += 50; scroll.update(); await flush(); assert.equal(top, 400);
  scroll.latest(); await flush(); assert.equal(top, height - 200);
  scroll.dispose(); const before = top; height += 100; content.append(document.createElement('p')); await flush(); assert.equal(top, before);
  container.remove();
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
    pip.window.document.body.append(pip.window.document.adoptNode(container)); scroll.update();
    assert.deepEqual(openerCancelled, [11]); assert.equal(scheduled.length, 1);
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
  assert.equal(messages[1].highlight, true);
  assert.equal(document.querySelectorAll('.mr-chat-latest').length, 1);
  messages[0].parentElement.dispatchEvent(new dom.window.FocusEvent('focusin', { bubbles: true }));
  await flush();
  assert.ok(messages[0].hasAttribute('data-selected'));
  assert.match(messages[0].timestamp, /^\d{2}:\d{2}$/);
  app.unmount();
});
