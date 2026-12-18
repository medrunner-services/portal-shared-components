import { createApp, h, reactive, ref } from 'vue';
import { ChatFeed, ChatTypingIndicator, DiscordContent, DiscordReferences, createMetadataClient, createCompositionController } from '../src/index.js';
import '../src/styles.css';

const labels = { more: 'Message actions', pinned: 'Pinned', pins: 'Pinned messages', morePins: 'Show all pins', loadMore: 'Load more', deletedSource: 'Original message deleted',
  onlyYou: 'Only you can see this', dismiss: 'Dismiss', deleted: 'This message has been deleted', unread: 'New messages', latest: 'Jump to latest', empty: 'No messages', readMore: 'Read more', edited: 'edited' };
const start = new Date('2026-12-18T19:00:00Z').getTime();
const message = (id, index, contents, staff = false) => ({ kind: 'message', id, created: start + index * 60000,
  senderId: staff ? 'staff' : 'client', author: staff ? 'Responder_Lead' : 'Client_Handle', staff, contents });
const state = reactive({ light: false, transcript: false, typing: 'Responders are typing', draft: '', reports: [], items: [
  { kind: 'system', id: 'accepted', created: start, label: 'The lead accepted the mission.', icon: 'join' },
  { ...message('instruction', 1, 'Please remain at the marked landing zone. Keep your beacon active while we approach.', true), pinned: true },
  message('client-location', 2, 'I am beside the landing pad. There is cover next to the hangar.'),
  message('lead-ack', 3, 'Understood, <@123>. We are on our way.', true),
  { kind: 'system', id: 'embarked', created: start + 4 * 60000, label: 'The responding team embarked.', icon: 'join' },
  ...Array.from({ length: 10 }, (_, index) => message('progress-' + index, index + 5,
    index % 2 ? 'Copy that. I will stay in cover and keep the beacon active.' : 'Approaching your location. We will update you shortly.', index % 2 === 0)),
  { ...message('reply', 16, 'Confirmed. I can see the approach lights.'), reply: { id: 'instruction', author: 'Responder_Lead', contents: 'Please remain at the marked landing zone.', deleted: false } },
  { kind: 'notice', id: 'failure', created: start + 17 * 60000, contents: 'Your previous message could not be sent. Please check the connection before trying again.' },
] });
const composition = createCompositionController(active => { state.reports.push(active); }, { refreshMilliseconds: 3000, leaseMilliseconds: 8000 });
const styles = document.createElement('style'); styles.textContent = `
body{margin:0;padding:24px;background:#1e1f22;color:#dbdee1;font-family:Inter,Arial,sans-serif}
main{max-width:900px;margin:auto}header{display:flex;align-items:center;gap:12px;margin-bottom:16px}header h1{font-size:20px;margin-right:auto}
header button{padding:7px 12px;border:1px solid #777;border-radius:4px;background:transparent;color:inherit;cursor:pointer}
.review-chat{height:470px;border:1px solid #555;border-radius:6px;overflow:hidden}
.mr-chat-composer{padding:12px;background:#2b2d31;border-radius:0 0 6px 6px}textarea{box-sizing:border-box;width:100%;padding:12px;background:#383a40;color:#dbdee1;border:1px solid #777;border-radius:6px;resize:vertical}
body[data-light=true]{background:#e8e9eb;color:#232428}body[data-light=true] .mr-chat-composer{background:#f2f3f5}body[data-light=true] textarea{background:#fff;color:#232428}
.reference-sample{margin-top:20px;padding:12px;border:1px solid #777;border-radius:4px}
`; document.head.append(styles);
const feed = ref();
const app = createApp({ render() {
  document.body.dataset.light = String(state.light);
  const pins = state.items.filter(item => item.kind === 'message' && item.pinned);
  return h('main', [h('header', [h('h1', 'Mission conversation'),
    h('button', { id: 'theme', onClick: () => { state.light = !state.light; } }, 'Toggle theme'),
    h('button', { id: 'pins', onClick: () => { state.items.find(item => item.id === 'progress-8').pinned = !state.items.find(item => item.id === 'progress-8').pinned; } }, 'Toggle second pin'),
    h('button', { id: 'transcript', onClick: () => { state.transcript = !state.transcript; } }, 'Toggle transcript')]),
    h('div', { class: 'review-chat' }, [h(ChatFeed, { ref: feed, items: state.items, pins, pinCount: pins.length,
      lightTheme: state.light, transcript: state.transcript, labels,
      actions: item => [{ id: 'reply', label: 'Reply' }, { id: 'pin', label: item.pinned ? 'Unpin' : 'Pin' }],
      onAction: (action, item) => { if (action === 'pin') item.pinned = !item.pinned; else state.draft = 'Replying to ' + item.author; },
      onJump: id => feed.value?.jumpTo(id), onDismiss: id => { state.items = state.items.filter(item => item.id !== id); } })]),
    !state.transcript ? h('div', { class: 'mr-chat-composer' }, [h('textarea', { id: 'composer', rows: 2, placeholder: 'Message this conversation', value: state.draft,
      onInput: event => { state.draft = event.target.value; composition.activity(state.draft); }, onBlur: () => composition.stop() }),
      h(ChatTypingIndicator, { label: state.typing })]) : null,
    h('div', { class: 'reference-sample' }, [h('strong', 'Reference outside chat: '), h(DiscordContent, { text: 'Contact <@123> in <#456>.', lightTheme: state.light })]),
  ]);
} });
app.use(DiscordReferences, { client: createMetadataClient(async references => references.map(reference => ({ reference, status: 'resolved', name: reference.kind === 'channel' ? 'coordination' : 'Client_Handle' }))),
  guildId: '789', link: url => url, light: () => state.light, labels: { loading: () => 'Loading', unavailable: () => 'Unavailable' },
  timestamp: seconds => ({ label: new Intl.DateTimeFormat('en-GB', { dateStyle: 'short', timeStyle: 'short', timeZone: 'UTC' }).format(new Date(seconds * 1000)), title: 'UTC' }) });
app.mount('#review');
window.chatReview = { state, feed, composition };
