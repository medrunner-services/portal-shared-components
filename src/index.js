import { FolderIcon } from '@heroicons/vue/24/outline';
import { UserCircleIcon } from "@heroicons/vue/24/solid";
import { prepareDiscordStyles } from './discord-styles.js';
export { createChatWindow, updateMessageReferences } from './chat-window.js';
import { createChatComponents } from './chat.js';
export { ChatActions, ChatTypingIndicator } from './chat.js';
export * from './chat-state.js';
import { computed, defineComponent, h, inject, onMounted, onBeforeUnmount, nextTick, Teleport, ref, unref, watch } from 'vue';
import DOMPurify from 'dompurify';
import { relativeTime, useRelativeClock } from './relative-time.js';
import { parseContent, mentionLabel, referenceKey, channelPresentation, safeAvatar, defaultAvatar, roleColor, roleTint } from './parser.js';
export * from './parser.js';
const mentionReady = ref(!!globalThis.customElements?.get('discord-mention'));
let mentionDefinition;
function prepareMention() {
  return mentionDefinition ??= import('@skyra/discord-components-core/discord-mention.js').then(() => {
    prepareDiscordStyles(); mentionReady.value = true;
  });
}
const context = Symbol('Discord references');
const referenceStyle = 'text-decoration:none!important;line-height:1.25';

/** Coalesce component requests into bounded batches; display names never become HTML. */
export function createMetadataClient(resolve, guildId, options = {}) {
  const { freshMs = 60_000, retentionMs = 900_000, missingMs = 15_000, retryMs = 2_000, maxEntries = 2000, now = Date.now } = options;
  const entries = new Map(), pending = new Map();
  const revision = ref(0);
  let scheduled = false, flushing = false, sequence = 0;
  const normalize = reference => ({ ...reference, guildId: reference.guildId ?? unref(guildId) });
  const peek = reference => {
    revision.value;
    const key = referenceKey(normalize(reference));
    const entry = entries.get(key);
    if (entry?.retainUntil > now()) return entry.result;
    entries.delete(key);
  };
  const load = reference => {
    reference = normalize(reference);
    const key = referenceKey(reference);
    const entry = entries.get(key);
    if (entry?.until > now() && entry.retainUntil > now()) return Promise.resolve(entry.result);
    if (pending.has(key)) return pending.get(key).promise;
    let complete;
    const promise = new Promise(done => { complete = done; });
    pending.set(key, { reference, promise, complete, sequence: ++sequence });
    // One macrotask includes Vue's mounted hooks and post-flush updates across sibling surfaces.
    if (!scheduled && !flushing) { scheduled = true; setTimeout(flush, 0); }
    return promise;
  };
  async function flush() {
    scheduled = false; flushing = true;
    try {
      while (pending.size) {
        const batch = [...pending.entries()].slice(0, 100);
        let results = [];
        try { results = await resolve(batch.map(([, item]) => item.reference)); } catch { /* Retryable per-reference failure. */ }
        if (!Array.isArray(results)) results = [];
        for (const [key, item] of batch) {
          const result = results.find(result => result?.reference && referenceKey(normalize(result.reference)) === key) ?? { reference: item.reference, status: 'unavailable' };
          const current = entries.get(key), instant = now();
          const preserved = result.status === 'unavailable' && current?.result.status === 'resolved' && current.retainUntil > instant;
          const duration = result.status === 'resolved' ? freshMs : result.status === 'unavailable' ? retryMs : missingMs;
          const entry = current?.sequence > item.sequence ? current : preserved ? { ...current, until: instant + retryMs } : { sequence: item.sequence, result, until: instant + duration, retainUntil: instant + (result.status === 'resolved' ? Math.max(freshMs, retentionMs) : duration) };
          entries.delete(key);
          if (entries.size >= maxEntries) entries.delete(entries.keys().next().value);
          entries.set(key, entry);
          pending.delete(key); item.complete(entry.result);
        }
        revision.value++;
      }
    } finally { flushing = false; }
  }
  function prime(results) {
    if (!Array.isArray(results) || results.length > 100) throw new RangeError('Prime at most 100 guild references');
    const guild = unref(guildId), instant = now();
    if (!guild) return;
    for (const result of results) {
      const reference = result?.reference;
      if (result?.status !== 'resolved' || !reference || !['user', 'role', 'channel'].includes(reference.kind)
        || !/^[1-9]\d{0,19}$/.test(reference.id) || reference.guildId && reference.guildId !== guild) continue;
      const normalized = normalize(reference), key = referenceKey(normalized), current = entries.get(key);
      // A search result is a useful identity hint; fresh resolved metadata remains authoritative.
      if (current?.result.status === 'resolved' && current.until > instant) continue;
      entries.delete(key);
      if (entries.size >= maxEntries) entries.delete(entries.keys().next().value);
      entries.set(key, { sequence: ++sequence, result: { ...result, reference: normalized },
        until: instant + freshMs, retainUntil: instant + Math.max(freshMs, retentionMs) });
    }
    revision.value++;
  }
  return { peek, load, prime };
}

function useOptions() {
  const options = inject(context);
  if (!options) throw new Error('Install DiscordReferences before rendering Discord references');
  return options;
}
function destination(reference, options) {
  const guild = reference.guildId;
  const url = reference.kind === 'user' ? `https://discord.com/users/${reference.id}` : reference.kind === 'channel' && guild ? `https://discord.com/channels/${guild}/${reference.id}` : undefined;
  return url ? options.link(url) : undefined;
}

export const DiscordCategory = defineComponent({
  name: 'DiscordCategory',
  props: { id: { type: String, required: true }, name: String, guildId: String },
  setup(props) {
    const options = inject(context, null);
    const reference = computed(() => ({ kind: 'channel', id: props.id, guildId: props.guildId ?? unref(options?.guildId) }));
    watch([reference, () => props.name], () => { if (!props.name) void options?.client.load(reference.value).catch(() => {}); }, { immediate: true });
    return () => {
      const name = props.name ?? options?.client.peek(reference.value)?.name ?? props.id;
      return h('span', { class: 'discord-category', style: 'display:inline-flex;align-items:center;gap:.375rem;min-width:0;max-width:100%;font-weight:600' }, [h(FolderIcon, { style:'width:1rem;height:1rem;flex-shrink:0', 'aria-hidden':true }), h('span', { title:name, style:'overflow:hidden;text-overflow:ellipsis;white-space:nowrap' }, name)]);
    };
  }
});

export const DiscordReference = defineComponent({
  name: 'DiscordReference',
  props: { kind: { type: String, required: true }, id: { type: String, required: true }, guildId: String, avatar: Boolean, href: String, highlight: Boolean, lightTheme: { type: Boolean, default: undefined }, navigate: { type: Boolean, default: true }, hideId: Boolean, wrap: Boolean, active: Boolean, idActions: Object },
  setup(props) {
    const options = useOptions();
    const details = ref(null);
    let previousFocus;
    const copyState = ref('');
    const menu = ref(null);
    function closeDetails(event) {
      if (!event || !menu.value?.contains(event.target)) details.value = null;
    }
    function showDetails(event) {
      if (!props.idActions) return;
      if (event.type === 'keydown' && event.key !== 'ContextMenu' && !(event.shiftKey && event.key === 'F10')) return;
      event.preventDefault();
      event.stopPropagation();
      const rect = event.currentTarget.getBoundingClientRect();
      previousFocus = document.activeElement;
      details.value = { left: Math.max(8, Math.min(event.clientX || rect.left, window.innerWidth - 260)), top: Math.max(8, Math.min(event.clientY || rect.bottom, window.innerHeight - 100)) };
      copyState.value = '';
      void nextTick(() => menu.value?.querySelector('button')?.focus());
    }
    function escapeDetails(event) { if (event.key === 'Escape' && details.value) { event.preventDefault(); closeDetails(); previousFocus?.focus?.({ preventScroll: true }); } }
    watch(details, value => { const method = value ? 'addEventListener' : 'removeEventListener'; document[method]('pointerdown', closeDetails); document[method]('keydown', escapeDetails); });
    onBeforeUnmount(() => { document.removeEventListener('pointerdown', closeDetails); document.removeEventListener('keydown', escapeDetails); });
    async function copyId() {
      try { await navigator.clipboard.writeText(props.id); copyState.value = props.idActions.copied; }
      catch { copyState.value = props.idActions.failed; }
    }
    const nativeReady = mentionReady;
    const failed = ref(0);
    const reference = computed(() => ({ kind: props.kind, id: props.id, guildId: props.guildId ?? unref(options.guildId) }));
    let mounted = false, generation = 0;
    const resolving = ref(true);
    function load(value) {
      const current = ++generation;
      resolving.value = true;
      const finish = () => { if (current === generation) resolving.value = false; };
      void options.client.load(value).then(finish, finish);
    }
    watch(reference, value => { failed.value = 0; if (mounted) load(value); }, { flush: 'post' });
    onMounted(() => { mounted = true; load(reference.value); void prepareMention().catch(() => {}); });
    return () => {
      const entity = options.client.peek(reference.value);
      const loading = !entity && resolving.value;
      if (loading) {
        const block = 'display:inline-block;background:rgba(127,127,127,.25);flex-shrink:0;';
        return h('span', {
          class: 'discord-reference discord-reference-skeleton', role: 'status', 'aria-busy': true, 'aria-label': options.labels.loading(),
          style: 'display:inline-flex;align-items:center;gap:0.35em;vertical-align:baseline;max-width:100%;' + referenceStyle,
        }, [
          props.avatar && props.kind === 'user' ? h('span', { 'aria-hidden': true, style: block + 'width:24px;height:24px;border-radius:50%' }) : null,
          h('span', { 'aria-hidden': true, style: block + 'width:6em;max-width:100%;height:1em;border-radius:4px' }),
        ]);
      }
      const label = entity?.name ?? (props.hideId ? options.labels.unavailable() : `${options.labels.unavailable()} (${props.id})`);
      const light = props.lightTheme ?? options.light?.() ?? false;
      const color = roleColor(entity?.color, light);
      const mention = h(nativeReady.value ? 'discord-mention' : 'span', { class: 'mr-discord-component', 'data-wrap': String(props.wrap), 'data-active': String(props.active), 'data-navigate': String(props.navigate), style: referenceStyle + (color ? `;--mr-role-tint:${roleTint(entity.color, light)};--mr-role-hover-tint:${roleTint(entity.color, light, true)}` : ''), key: `${props.kind}:${light}:${entity?.color ?? ''}`, type: props.kind === 'channel' ? channelPresentation(entity?.channelType) : props.kind, color, '.highlight': props.highlight, '.lightTheme': light }, nativeReady.value ? mentionLabel(reference.value, label) : label);
      const image = props.avatar && props.kind === 'user' ? failed.value > 1
        ? h(UserCircleIcon, { class: 'discord-reference-avatar', 'aria-hidden': true, width: 24, height: 24,
            style: 'width:24px;height:24px;flex-shrink:0;color:#5865f2' }) : h('img', {
        src: failed.value === 1 ? defaultAvatar(props.id) : safeAvatar(entity?.avatarUrl) ?? defaultAvatar(props.id),
        alt: '', width: 24, height: 24, style: 'border-radius:50%;width:24px;height:24px;object-fit:cover;flex-shrink:0', onError: () => { if (failed.value < 2) failed.value++; },
      }) : null;
      const href = props.navigate ? (props.href ? options.link(props.href) : destination(reference.value, options)) : undefined;
      const attrs = { title: props.hideId ? undefined : props.id, onContextmenu: showDetails, onKeydown: showDetails, 'aria-busy': loading, style: 'display:inline-flex;align-items:center;gap:0.35em;vertical-align:baseline;max-width:100%;min-width:0;' + referenceStyle, 'data-wrap': String(props.wrap), class: 'discord-reference' };
      const referenceNode = href ? h('a', { ...attrs, href, target: '_blank', rel: 'noopener noreferrer' }, [image, mention]) : h('span', attrs, [image, mention]);
      if (!details.value) return referenceNode;
      return h('span', { style: 'display:contents' }, [referenceNode, h(Teleport, { to: 'body' }, h('div', {
        ref: menu, class: 'mr-discord-component', role: 'menu', 'aria-label': props.idActions.copy,
        style: `position:fixed;left:${details.value.left}px;top:${details.value.top}px;z-index:10000;min-width:220px;padding:8px;border:1px solid #6b7280;border-radius:8px;background:${light ? '#fff' : '#1f2937'};color:${light ? '#111827' : '#f9fafb'};box-shadow:0 6px 20px #0003;font:14px var(--mr-discord-font)`,
        onMousedown: event => event.preventDefault(), onContextmenu: event => event.preventDefault(),
      }, [h('code', { style: 'display:block;padding:4px 8px;user-select:all' }, props.id), h('button', { type: 'button', role: 'menuitem', 'aria-label': `${props.idActions.copy} ${props.id}`, onClick: copyId, style: 'display:block;width:100%;padding:6px 8px;text-align:left;background:transparent;color:inherit;border:0;cursor:pointer' }, copyState.value || props.idActions.copy), h('span', { role: 'status', style: 'position:absolute;width:1px;height:1px;overflow:hidden' }, copyState.value)]))]);
    };
  },
});

const RelativeTimestamp = defineComponent({
  props: { seconds: { type: Number, required: true }, title: String },
  setup(props) {
    const options = useOptions();
    const now = useRelativeClock();
    return () => h('span', { class: 'cursor-help underline decoration-dotted', title: props.title },
      relativeTime(props.seconds, now.value, options.locale?.()));
  },
});

export const DiscordContent = defineComponent({
  name: 'DiscordContent',
  props: { text: String, legacy: Boolean, highlightId: String, highlightName: String, lightTheme: { type: Boolean, default: undefined }, tag: { type: String, default: 'div' } },
  setup(props) {
    const options = useOptions();
    const content = computed(() => parseContent(props.text, { legacy: props.legacy, timestamp: options.timestamp }));
    return () => {
      const fragment = DOMPurify.sanitize(content.value.html, { RETURN_DOM_FRAGMENT: true });
      function node(value) {
        if (value.nodeType === 3) {
          if (!props.highlightName) return value.textContent;
          const needle = '@' + props.highlightName;
          return value.textContent.split(needle).flatMap((part, index) => index ? [h('span', { class: 'rounded-lg bg-gray-500/20 p-1 font-medium' }, needle), part] : [part]);
        }
        if (value.nodeType !== 1) return null;
        const seconds = value.getAttribute('data-discord-timestamp');
        if (seconds !== null) return h(RelativeTimestamp, { seconds: Number(seconds), title: value.getAttribute('title') });
        const index = value.getAttribute('data-discord-reference');
        if (index !== null) {
          const reference = content.value.references[Number(index)];
          return reference ? h(DiscordReference, { ...reference, lightTheme: props.lightTheme, highlight: reference.kind === 'user' && reference.id === props.highlightId }) : null;
        }
        const attrs = Object.fromEntries([...value.attributes].map(attribute => [attribute.name, attribute.value]));
        if (attrs.href) attrs.href = options.link(attrs.href);
        if (value.tagName === 'CODE') attrs.style = 'background:rgba(127,127,127,.2);color:inherit;border-radius:4px;padding:2px 4px';
        return h(value.tagName.toLowerCase(), attrs, [...value.childNodes].map(node));
      }
      return h(props.tag, { class: 'mr-discord-content' }, [...fragment.childNodes].map(node));
    };
  },
});

export const DiscordReferences = {
  install(app, options) {
    const light = ref(options.light?.() ?? false);
    if (typeof window !== 'undefined') {
      const observer = new window.MutationObserver(() => { light.value = options.light?.() ?? false; });
      observer.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
      app.onUnmount(() => observer.disconnect());
    }
    app.provide(context, { ...options, light: () => light.value });
    app.component('DiscordReference', DiscordReference);
    app.component('DiscordCategory', DiscordCategory);
    app.component('DiscordContent', DiscordContent);
  },
};

export const { ChatFeed } = createChatComponents(DiscordContent, useOptions);
export { useChatConversation } from './chat-conversation.js';

export { useChatOutbox } from './chat-outbox.js';
export { HistoryPresenceFilter } from './history-presence-filter.js';
