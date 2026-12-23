import { synchronizeDiscordStyles } from './discord-styles.js';
export const STAFF_AVATAR = 'https://cdn.medrunner.space/theme/red-light/icons/medrunner-icon-fill.svg';
export const CLIENT_AVATAR = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 40"><rect width="40" height="40" rx="20" fill="#5865f2"/><circle cx="20" cy="15" r="7" fill="white"/><path d="M6 42v-4a14 14 0 0 1 28 0v4Z" fill="white"/></svg>');
const eventPresentations = {
  LeadAccepted: { icon: 'join', tone: 'positive' },
  LeadWithdrew: { icon: 'leave', tone: 'negative' },
  TeamEmbarked: { icon: 'leave', tone: 'info' },
  MissionCompleted: { icon: 'upgrade', tone: 'positive' },
  ResponderJoined: { icon: 'join', tone: 'positive' },
  ResponderLeft: { icon: 'leave', tone: 'negative' },
  ResponderRoleChanged: { icon: 'edit', tone: 'info' },
  TeamAssigned: { icon: 'join', tone: 'positive' },
  TeamReturning: { icon: 'join', tone: 'info' },
  TeamClosed: { icon: 'pin', tone: 'muted' },
};
export const conversationEventPresentation = name => eventPresentations[name] ?? { icon: 'alert', tone: 'muted' };
export function chatTimestamp(value, now = Date.now(), locale, absoluteLabel) {
  const elapsed = now - new Date(value).getTime();
  if (elapsed >= 0 && elapsed < 3_600_000) {
    const unit = elapsed < 60_000 ? 'second' : 'minute';
    const amount = Math.floor(elapsed / (unit === 'second' ? 1000 : 60_000));
    return new Intl.RelativeTimeFormat(locale, { style: 'narrow', numeric: 'auto' }).format(-amount, unit);
  }
  return absoluteLabel ?? new Date(value).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit', hour12: false });
}
export const messageTime = value => value instanceof Date ? value.getTime() : typeof value === 'number' ? value : Date.parse(value);
export const compareMessages = (a, b) => messageTime(a.created) - messageTime(b.created) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
const localDay = value => { const date = new Date(messageTime(value)); return `${date.getFullYear()}:${date.getMonth()}:${date.getDate()}`; };

/** Deduplicate independent source pages and group only across adjacent message rows. */
export function conversationRows(items) {
  const rows = [...new Map(items.map(item => [`${item.kind}:${item.id}`, item])).values()].sort((a, b) => compareMessages(a, b) || a.kind.localeCompare(b.kind));
  return rows.map((item, index) => {
    const previous = rows[index - 1];
    const continuation = item.kind === 'message' && previous?.kind === 'message'
      && item.senderId === previous.senderId && item.staff === previous.staff
      && messageTime(item.created) - messageTime(previous.created) < 300_000
      && localDay(item.created) === localDay(previous.created);
    return { item, continuation };
  });
}

/** Per-account browser state contains positions only, never message text or receipts. */
export function createUnreadState(accountId, storage, maxConversations = 200) {
  const key = `medrunner.chat.read.v1:${accountId}`;
  let entries = new Map();
  try {
    const parsed = JSON.parse(storage?.getItem(key) ?? '[]');
    if (Array.isArray(parsed)) entries = new Map(parsed.filter(entry => Array.isArray(entry) && typeof entry[0] === 'string'
      && entry[1] && typeof entry[1].id === 'string' && Number.isFinite(entry[1].created)).slice(-maxConversations));
  } catch { /* Corrupt or unavailable browser storage starts a local baseline. */ }
  const incoming = messages => messages.filter(item => item.kind === 'message' && !item.local && item.senderId !== accountId).sort(compareMessages);
  const mergeStored = () => {
    try {
      const stored = JSON.parse(storage?.getItem(key) ?? '[]');
      if (!Array.isArray(stored)) return;
      for (const entry of stored.slice(-maxConversations)) {
        if (!Array.isArray(entry) || typeof entry[0] !== 'string' || typeof entry[1]?.id !== 'string' || !Number.isFinite(entry[1]?.created)) continue;
        if (!entries.has(entry[0]) || compareMessages(entry[1], entries.get(entry[0])) > 0) entries.set(...entry);
      }
    } catch { /* Memory state remains usable. */ }
  };
  const persist = () => { try { storage?.setItem(key, JSON.stringify([...entries])); } catch { /* Keep memory state. */ } };
  const set = (conversation, item) => {
    mergeStored();
    const previous = entries.get(conversation);
    const latest = previous && compareMessages(previous, item) > 0 ? previous : { id: item.id, created: messageTime(item.created) };
    entries.delete(conversation);
    entries.set(conversation, latest);
    while (entries.size > maxConversations) entries.delete(entries.keys().next().value);
    persist();
  };
  return {
    enter(conversation, messages) {
      const candidates = incoming(messages);
      mergeStored();
      if (!entries.has(conversation)) set(conversation, candidates.at(-1) ?? { id: '', created: 0 });
      return this.unread(conversation, messages)[0]?.id;
    },
    unread(conversation, messages) {
      mergeStored();
      const watermark = entries.get(conversation);
      return watermark ? incoming(messages).filter(item => compareMessages(item, watermark) > 0) : [];
    },
    reached(conversation, messages, visible, active) {
      if (!visible || !active) return;
      const latest = incoming(messages).at(-1);
      if (latest && (!entries.has(conversation) || compareMessages(latest, entries.get(conversation)) > 0)) set(conversation, latest);
    },
  };
}

/** Fresh explicit composition drives refreshes; restoration never invokes activity(). */
export function createCompositionController(report, policy, clock = { now: Date.now, setTimeout: (callback, delay) => globalThis.setTimeout(callback, delay), clearTimeout: timer => globalThis.clearTimeout(timer) }) {
  let lastActivity = -Infinity, lastSent = -Infinity, active = false, timer, generation = 0, disposed = false;
  const clear = () => { if (timer !== undefined) clock.clearTimeout(timer); timer = undefined; };
  const send = value => {
    const version = generation;
    try { Promise.resolve(report(value)).catch(() => { if (version === generation) { active = false; clear(); } }); }
    catch { active = false; clear(); }
  };
  const stop = () => {
    generation++; clear();
    if (active) { active = false; send(false); }
    lastActivity = lastSent = -Infinity;
  };
  const tick = () => {
    clear();
    if (disposed || !active) return;
    const now = clock.now();
    if (now - lastActivity >= policy.leaseMilliseconds) { stop(); return; }
    if (now - lastSent >= policy.refreshMilliseconds) { lastSent = now; send(true); }
    if (active) timer = clock.setTimeout(tick, Math.min(policy.refreshMilliseconds, policy.leaseMilliseconds - (now - lastActivity)));
  };
  return {
    activity(text) {
      if (disposed) return;
      if (!text?.trim()) { stop(); return; }
      lastActivity = clock.now();
      if (!active) { active = true; lastSent = -Infinity; }
      tick();
    },
    stop,
    reconnect() { stop(); },
    dispose() { stop(); disposed = true; },
  };
}

/** Preserve a visible row anchor through prepends, expansion, and native element/font resizing. */
export function createChatScroll(container, content, callbacks = {}) {
  const view = container.ownerDocument.defaultView;
  let owner = container.ownerDocument;
  let follow = true, anchors = [], pending, pendingView, disposed = false, atTop = false, pinRegion, relocating = false;
  const rows = () => [...container.querySelectorAll('[data-row-key]')];
  const capture = () => {
    follow = container.scrollHeight - container.scrollTop - container.clientHeight <= 1;
    const top = container.getBoundingClientRect().top;
    const visibleTop = top + (container.querySelector('.mr-chat-pins')?.getBoundingClientRect().height ?? 0);
    const visible = rows().filter(row => row.getBoundingClientRect().bottom > visibleTop && row.getBoundingClientRect().top < top + container.clientHeight);
    anchors = visible.map(row => ({ id: row.getAttribute('data-row-key'), offset: row.getBoundingClientRect().top - top }));
    callbacks.viewport?.(visible.map(row => row.getAttribute('data-row-key')), follow);
    const nextTop = container.scrollTop <= 1 && container.scrollHeight > container.clientHeight;
    if (nextTop && !atTop) callbacks.top?.();
    atTop = nextTop;
  };
  const restore = () => {
    pending = undefined;
    if (disposed) return;
    if (follow) container.scrollTop = container.scrollHeight;
    else {
      const currentRows = new Map(rows().map(row => [row.getAttribute('data-row-key'), row]));
      const anchor = anchors.find(anchor => currentRows.has(anchor.id));
      if (anchor) container.scrollTop += currentRows.get(anchor.id).getBoundingClientRect().top - container.getBoundingClientRect().top - anchor.offset;
    }
    relocating = false;
    capture();
  };
  const update = () => {
    if (owner !== container.ownerDocument) {
      owner = container.ownerDocument; relocating = true; observe(); synchronizeDiscordStyles(container);
    }
    const nextPin = container.querySelector('.mr-chat-pins');
    if (pinRegion !== nextPin) { if (pinRegion) resize?.unobserve(pinRegion); pinRegion = nextPin; if (pinRegion) resize?.observe(pinRegion); }
    const currentView = container.ownerDocument.defaultView ?? view;
    if (pending !== undefined && pendingView !== currentView) { pendingView.cancelAnimationFrame(pending); pending = undefined; }
    if (pending === undefined) { pendingView = currentView; pending = currentView.requestAnimationFrame(restore); }
  };
  const mutation = new view.MutationObserver(records => {
    if (owner !== container.ownerDocument || records.some(record => container.contains(record.target))) update();
  });
  // Moving an ancestor does not mutate the feed itself. Detect document adoption there too.
  const observe = () => {
    mutation.disconnect();
    mutation.observe(container, { childList: true, subtree: true, characterData: true });
    mutation.observe(owner, { childList: true, subtree: true });
  };
  observe();
  const resize = view.ResizeObserver ? new view.ResizeObserver(update) : null;
  resize?.observe(content); resize?.observe(container);
  const onScroll = () => {
    if (owner !== container.ownerDocument) { update(); return; }
    if (!relocating) capture();
  };
  container.addEventListener('scroll', onScroll, { passive: true });
  container.scrollTop = container.scrollHeight;
  capture();
  return {
    update,
    latest() { follow = true; update(); },
    jump(id) {
      const target = rows().find(row => row.getAttribute('data-row-key') === id);
      if (!target) return false;
      follow = false;
      const box = target.getBoundingClientRect();
      container.scrollTop += box.top - container.getBoundingClientRect().top - (container.clientHeight - (box.bottom - box.top)) / 2;
      target.focus?.({ preventScroll: true }); capture(); return true;
    },
    dispose() {
      disposed = true; mutation.disconnect(); resize?.disconnect();
      container.removeEventListener('scroll', onScroll);
      if (pending !== undefined) pendingView.cancelAnimationFrame(pending);
    },
  };
}
