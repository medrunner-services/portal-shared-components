import { createApp, h, nextTick, reactive, ref } from 'vue';
import { ChatFeed, DiscordReferences, useChatConversation } from '../src/index.js';
import '../src/styles.css';

const labels = { more: 'Actions', pinned: 'Pinned', pins: 'Pinned messages', morePins: 'Show all pins', loadMore: 'Load more',
  deletedSource: 'Source deleted', onlyYou: 'Private notice', edited: 'Edited', dismiss: 'Dismiss', deleted: 'Deleted',
  unread: 'Unread', latest: 'Jump to latest', empty: 'Empty', readMore: 'Read more' };
const message = index => ({ kind: 'message', id: String(index), created: index * 60000, senderId: String(index % 2),
  author: `Person ${index % 2}`, staff: false, contents: `Message ${index}` });
const state = reactive({ items: [], context: false, generation: 0, results: [], running: false });
const feed = ref();
const styles = document.createElement('style');
styles.textContent = 'body{font:16px Arial;margin:24px;background:#1e1f22;color:#eee}#chat-fixture{height:320px;width:640px;margin-top:16px;overflow:hidden}.mr-chat::-webkit-scrollbar{width:12px}.mr-chat::-webkit-scrollbar-track{background:#242528}.mr-chat::-webkit-scrollbar-thumb{background:#888;border-radius:6px}button{cursor:pointer}li{margin:8px 0}';
document.head.append(styles);
const app = createApp({ render: () => h('main', [h('h1', 'Chat scroll regression checks'),
  h('button', { disabled: state.running, onClick: run }, state.running ? 'Running…' : 'Run checks'),
  h('ol', state.results.map(result => h('li', result))),
  h('div', { id: 'chat-fixture' }, [h(ChatFeed, { key: state.generation, ref: feed, items: state.items,
    pins: state.items.filter(item => item.pinned), pinCount: state.items.filter(item => item.pinned).length,
    contextMode: state.context, labels, onLatest: () => { state.context = false; } })]),
]) });
app.use(DiscordReferences, { client: { load: async () => undefined, peek: () => undefined }, link: url => url,
  locale: () => 'en-US', labels: { loading: () => 'Loading', unavailable: () => 'Unavailable' } });
app.mount('#review');

const settle = async () => { await nextTick(); await new Promise(resolve => setTimeout(resolve, 120)); await nextTick(); };
let movedContainer;
const container = () => movedContainer ?? document.querySelector('.mr-chat');
const rows = () => [...container().querySelectorAll('[data-row-key]')];
const gap = () => container().scrollHeight - container().clientHeight - container().scrollTop;
const latest = () => container().querySelector('.mr-chat-latest');
const check = (condition, message) => { if (!condition) throw new Error(message); };
const close = (actual, expected, message) => check(Math.abs(actual - expected) <= 1, `${message}: ${actual} vs ${expected}`);
const scrollTo = async top => { container().scrollTop = top; container().dispatchEvent(new Event('scroll')); await settle(); };
const anchor = () => {
  const top = container().getBoundingClientRect().top + (container().querySelector('.mr-chat-pins')?.getBoundingClientRect().height ?? 0);
  const row = rows().find(row => row.getBoundingClientRect().bottom > top);
  return { row, offset: row.getBoundingClientRect().top - container().getBoundingClientRect().top };
};
const unchanged = (saved, label) => close(saved.row.getBoundingClientRect().top - container().getBoundingClientRect().top, saved.offset, label);
const reset = async (count = 30) => {
  state.context = false; state.generation++;
  document.querySelector('#chat-fixture').style.height = '320px';
  document.querySelector('#chat-fixture').style.width = '640px';
  state.items = Array.from({ length: count }, (_, index) => message(index + 10));
  await settle(); feed.value.latest(); await settle();
};
const tests = [
  ['paragraphs keep one blank line while ordinary line breaks stay compact', async () => {
    await reset(1);
    for (const separator of ['\n\n', '\n\n\n\n', '\r\n \r\n']) {
      state.items[0].contents = `First line\nSecond line${separator}Next paragraph`;
      await settle();
      const body = container().querySelector('.mr-chat-body');
      const paragraphs = body.querySelectorAll('p');
      check(paragraphs.length === 2, 'paragraph boundary lost');
      check(paragraphs[0].querySelectorAll('br').length === 1, 'ordinary line break lost');
      const lineHeight = parseFloat(getComputedStyle(paragraphs[1]).lineHeight);
      close(paragraphs[1].getBoundingClientRect().top - paragraphs[0].getBoundingClientRect().bottom,
        lineHeight, 'one blank line between paragraphs');
      close(parseFloat(getComputedStyle(paragraphs[0]).marginTop), 0, 'no leading blank line');
      close(parseFloat(getComputedStyle(paragraphs[1]).marginBottom), 0, 'no trailing blank line');
    }
  }],
  ['new messages follow at the bottom, preserve history, and manual return hides the button', async () => {
    await reset(); state.items.push(message(40)); await settle(); close(gap(), 0, 'follow new message');
    const bottomInset = container().getBoundingClientRect().bottom - container().querySelector('discord-messages').getBoundingClientRect().bottom;
    await scrollTo(container().scrollTop - 150); const saved = anchor();
    state.items.push(message(41)); await settle(); unchanged(saved, 'history position'); check(latest(), 'missing jump button');
    await scrollTo(container().scrollHeight); check(!latest(), 'jump button remains after manual return');
    close(container().getBoundingClientRect().bottom - container().querySelector('discord-messages').getBoundingClientRect().bottom, bottomInset, 'no extra scroll space');
  }],
  ['prepending older messages at the top preserves the visible message', async () => {
    await reset(); await scrollTo(0); const saved = anchor();
    state.items.unshift(...Array.from({ length: 10 }, (_, index) => message(index)));
    await settle(); unchanged(saved, 'prepended history');
  }],
  ['edits, expansion, delayed row resizing and deletion preserve history', async () => {
    await reset(); await scrollTo(500); let saved = anchor();
    state.items[0].contents = 'An edited message\n\n'.repeat(20); await settle(); unchanged(saved, 'edited row above viewport');
    const expandedRow = rows()[0]; expandedRow.style.height = `${expandedRow.offsetHeight + 100}px`;
    await settle(); unchanged(saved, 'delayed row height'); expandedRow.style.height = ''; await settle();
    const image = document.createElement('img'); rows()[0].querySelector('.mr-chat-body').append(image); await settle();
    image.src = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="50" height="140"></svg>');
    await image.decode(); await settle(); unchanged(saved, 'delayed image load');
    state.items[0].deleted = true; await settle(); unchanged(saved, 'deleted earlier row');
    saved = anchor(); const index = state.items.findIndex(item => `message:${item.id}` === saved.row.dataset.rowKey);
    const next = rows()[rows().indexOf(saved.row) + 1];
    const nextOffset = next.getBoundingClientRect().top - container().getBoundingClientRect().top;
    state.items.splice(index, 1); await settle();
    close(next.getBoundingClientRect().top - container().getBoundingClientRect().top, nextOffset, 'removed anchor fallback');
  }],
  ['long message expansion and pin previews preserve position', async () => {
    await reset(); state.items[0].contents = 'A long message. '.repeat(100); state.items[0].pinned = true;
    await settle(); await scrollTo(200); let saved = anchor();
    rows()[0].querySelector('discord-message button').click(); await settle(); unchanged(saved, 'read more');
    saved = anchor(); container().querySelector('.mr-chat-pins > button').click(); await settle(); unchanged(saved, 'pin preview');
  }],
  ['height and width changes preserve history and keep the latest message followed', async () => {
    await reset(); await scrollTo(500); const saved = anchor();
    document.querySelector('#chat-fixture').style.height = '250px'; await settle(); unchanged(saved, 'shorter viewport');
    document.querySelector('#chat-fixture').style.width = '300px'; await settle(); unchanged(saved, 'narrower viewport');
    feed.value.latest(); await settle();
    document.querySelector('#chat-fixture').style.height = '400px'; await settle(); close(gap(), 0, 'larger viewport at latest');
  }],
  ['short, empty, and overflowing conversations have no artificial space', async () => {
    await reset(1); close(gap(), 0, 'short conversation'); check(!latest(), 'jump button in short conversation');
    state.items = []; await settle(); close(gap(), 0, 'empty conversation'); check(!latest(), 'jump button in empty conversation');
    state.items = Array.from({ length: 30 }, (_, index) => message(index)); await settle(); close(gap(), 0, 'short to overflowing');
  }],
  ['reply/context jumps and return to latest use the correct mode', async () => {
    await reset(); check(await feed.value.jumpTo('15'), 'jump target missing'); await settle();
    check(latest(), 'jump button missing after reply jump');
    state.context = true; await settle(); await scrollTo(container().scrollHeight);
    check(latest(), 'context window must retain return-to-live button');
    latest().click(); await settle(); check(!state.context && !latest(), 'return to live failed'); close(gap(), 0, 'return to latest');
  }],
  ['moving the chat into another document and back preserves history and following', async () => {
    await reset(); await scrollTo(500); const saved = anchor();
    const frame = document.createElement('iframe'); document.body.append(frame);
    const fixture = document.querySelector('#chat-fixture');
    const parent = fixture.parentNode; const sibling = fixture.nextSibling;
    try {
      for (const style of document.querySelectorAll('style, link[rel=stylesheet]')) frame.contentDocument.head.append(style.cloneNode(true));
      movedContainer = container();
      frame.contentDocument.body.append(fixture); await settle(); unchanged(saved, 'move into secondary document');
      state.items.push(message(40)); await settle(); unchanged(saved, 'new message in secondary document');
      feed.value.latest(); await settle(); close(gap(), 0, 'latest in secondary document');
      parent.insertBefore(fixture, sibling); movedContainer = undefined; await settle(); close(gap(), 0, 'return to original document');
    } finally { parent.insertBefore(fixture, sibling); movedContainer = undefined; frame.remove(); }
  }],
  ['event refresh and visibility changes keep existing nodes and the history position intact', async () => {
    const host = document.createElement('div'); host.style.cssText = 'height:320px;width:640px;overflow:hidden'; document.body.append(host);
    const scope = reactive({ id: 'mission', accountId: 'viewer', accessKey: 0, active: false, refreshRevision: 0 });
    const initial = { id: 'event', created: 0, kind: 'system', label: 'Existing event' };
    let conversation, refreshing = false, finish;
    const handle = ref();
    const session = { register() {}, subscribe() {}, async start() {}, async dispose() {} };
    const testApp = createApp({ setup() {
      conversation = useChatConversation({ scope: () => ({ ...scope }), onError: error => { throw error; }, transport: () => session,
        events: async () => refreshing ? new Promise(resolve => { finish = resolve; }) : { data: [initial] },
        pins: async () => ({ data: [] }), context: async () => ({ data: [] }) });
      return () => h(ChatFeed, { ref: handle, labels, items: [...conversation.events.value, ...Array.from({ length: 30 }, (_, index) => message(index + 10))] });
    } });
    testApp.use(DiscordReferences, { client: { load: async () => undefined, peek: () => undefined }, link: url => url,
      labels: { loading: () => 'Loading', unavailable: () => 'Unavailable' } });
    testApp.mount(host);
    try {
      await settle(); handle.value.latest(); await settle();
      const feed = host.querySelector('.mr-chat');
      feed.scrollTop -= 150; feed.dispatchEvent(new Event('scroll')); await settle();
      const before = feed.scrollTop, height = feed.scrollHeight;
      const existing = host.querySelector('[data-row-key="system:event"]');
      refreshing = true; const pending = conversation.refresh();
      scope.active = true; scope.refreshRevision++; await settle();
      check(host.querySelector('[data-row-key="system:event"]') === existing, 'event node replaced while refreshing');
      close(feed.scrollTop, before, 'history position during refresh'); close(feed.scrollHeight, height, 'height during refresh');
      finish({ data: [initial, { id: 'new-event', created: 1000, kind: 'system', label: 'New event' }] });
      await pending; await settle();
      check(host.querySelector('[data-row-key="system:event"]') === existing, 'event node replaced after refreshing');
      check(host.querySelector('[data-row-key="system:new-event"]'), 'new event missing');
      close(feed.scrollTop - before, feed.scrollHeight - height, 'new event preserves reading position');
    } finally { testApp.unmount(); host.remove(); }
  }],
  ['fractional upward scrolling stays put across timestamp updates', async () => {
    await reset(); await scrollTo(container().scrollTop - 2.5); const before = container().scrollTop;
    await new Promise(resolve => setTimeout(resolve, 1100)); close(container().scrollTop, before, 'fractional upward position');
    await scrollTo(container().scrollHeight - container().clientHeight - 0.5); check(!latest(), 'fractional bottom detection');
  }],
];
async function run() {
  state.running = true; state.results = [];
  await customElements.whenDefined('discord-message'); await document.fonts.ready;
  for (const [name, test] of tests) {
    try { await test(); state.results.push(`PASS: ${name}`); }
    catch (error) { state.results.push(`FAIL: ${name}: ${error.message}`); }
  }
  state.running = false;
}
