import { computed, defineComponent, h, inject, onMounted, ref, watch, watchEffect } from 'vue';
import DOMPurify from 'dompurify';
import { parseContent, referenceKey, channelPresentation, safeAvatar, defaultAvatar, roleColor } from './parser.js';
export * from './parser.js';
const context = Symbol('Discord references');
const noDecoration = 'text-decoration:none!important';
const localAvatar = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 32 32"><rect width="32" height="32" rx="16" fill="#5865f2"/><circle cx="16" cy="12" r="5" fill="white"/><path d="M6 28a10 10 0 0 1 20 0" fill="white"/></svg>');

/** Coalesce component requests into bounded batches; display names never become HTML. */
export function createMetadataClient(resolve, guildId) {
  const entries = new Map(), pending = new Map();
  const revision = ref(0);
  let scheduled = false;
  const normalize = reference => ({ ...reference, guildId: reference.guildId ?? guildId });
  const peek = reference => {
    revision.value;
    return entries.get(referenceKey(normalize(reference)))?.result;
  };
  const load = reference => {
    reference = normalize(reference);
    const key = referenceKey(reference);
    if (entries.get(key)?.until > Date.now()) return Promise.resolve(peek(reference));
    if (pending.has(key)) return pending.get(key).promise;
    let complete;
    const promise = new Promise(done => { complete = done; });
    pending.set(key, { reference, promise, complete });
    if (!scheduled) { scheduled = true; queueMicrotask(flush); }
    return promise;
  };
  async function flush() {
    scheduled = false;
    const batch = [...pending.entries()].filter(([, value]) => !value.started).slice(0, 100);
    for (const [, item] of batch) item.started = true;
    if ([...pending.values()].some(value => !value.started)) { scheduled = true; queueMicrotask(flush); }
    let results = [];
    try { results = await resolve(batch.map(([, item]) => item.reference)); } catch { /* Per-reference unavailable fallback. */ }
    for (const [key, item] of batch) {
      const result = results.find(result => referenceKey(normalize(result.reference)) === key) ?? { reference: item.reference, status: 'unavailable' };
      if (entries.size >= 2000) entries.delete(entries.keys().next().value);
      entries.set(key, { result, until: Date.now() + 60000 });
      pending.delete(key); item.complete(result);
    }
    revision.value++;
  }
  return { peek, load };
}

function useOptions() {
  const options = inject(context);
  if (!options) throw new Error('Install DiscordReferences before rendering Discord references');
  return options;
}
function destination(reference, options) {
  const guild = reference.guildId ?? options.guildId;
  const url = reference.kind === 'user' ? `https://discord.com/users/${reference.id}` : reference.kind === 'channel' && guild ? `https://discord.com/channels/${guild}/${reference.id}` : undefined;
  return url ? options.link(url) : undefined;
}

export const DiscordReference = defineComponent({
  name: 'DiscordReference',
  props: { kind: { type: String, required: true }, id: { type: String, required: true }, guildId: String, avatar: Boolean, href: String, highlight: Boolean, lightTheme: { type: Boolean, default: undefined }, navigate: { type: Boolean, default: true } },
  setup(props) {
    const options = useOptions();
    const failed = ref(0);
    const reference = computed(() => ({ kind: props.kind, id: props.id, guildId: props.guildId ?? options.guildId }));
    watch(reference, value => { failed.value = 0; void options.client.load(value); }, { immediate: true });
    onMounted(() => { void import('@skyra/discord-components-core/discord-mention.js'); });
    return () => {
      const entity = options.client.peek(reference.value);
      const loading = !entity;
      const label = entity?.name ?? (loading ? options.labels.loading() : `${options.labels.unavailable()} (${props.id})`);
      const light = props.lightTheme ?? options.light?.() ?? false;
      const mention = h('discord-mention', { style: noDecoration, key: `${props.kind}:${light}:${entity?.color ?? ''}`, type: props.kind === 'channel' ? channelPresentation(entity?.channelType) : props.kind, color: roleColor(entity?.color, light), '.highlight': props.highlight, '.lightTheme': light }, label);
      const image = props.avatar && props.kind === 'user' ? h('img', {
        src: failed.value > 1 ? localAvatar : failed.value === 1 ? defaultAvatar(props.id) : safeAvatar(entity?.avatarUrl) ?? defaultAvatar(props.id),
        alt: '', width: 24, height: 24, style: 'border-radius:50%;width:24px;height:24px;object-fit:cover;flex-shrink:0', onError: () => { if (failed.value < 2) failed.value++; },
      }) : null;
      const href = props.navigate ? (props.href ? options.link(props.href) : destination(reference.value, options)) : undefined;
      const attrs = { title: props.id, 'aria-busy': loading, style: 'display:inline-flex;align-items:center;gap:0.35em;vertical-align:baseline;max-width:100%;overflow-wrap:anywhere;' + noDecoration, class: 'discord-reference' };
      return href ? h('a', { ...attrs, href, target: '_blank', rel: 'noopener noreferrer' }, [image, mention]) : h('span', attrs, [image, mention]);
    };
  },
});

export const DiscordContent = defineComponent({
  name: 'DiscordContent',
  props: { text: String, legacy: Boolean, highlightId: String, highlightName: String, lightTheme: { type: Boolean, default: undefined }, tag: { type: String, default: 'div' } },
  setup(props) {
    const options = useOptions();
    const content = computed(() => parseContent(props.text, { legacy: props.legacy, timestamp: options.timestamp }));
    watchEffect(() => { for (const reference of content.value.references) void options.client.load(reference); });
    return () => {
      const fragment = DOMPurify.sanitize(content.value.html, { RETURN_DOM_FRAGMENT: true });
      function node(value) {
        if (value.nodeType === 3) {
          if (!props.highlightName) return value.textContent;
          const needle = '@' + props.highlightName;
          return value.textContent.split(needle).flatMap((part, index) => index ? [h('span', { class: 'rounded-lg bg-gray-500/20 p-1 font-medium' }, needle), part] : [part]);
        }
        if (value.nodeType !== 1) return null;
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
      return h(props.tag, [...fragment.childNodes].map(node));
    };
  },
});

export const DiscordReferences = {
  install(app, options) {
    app.provide(context, options);
    app.component('DiscordReference', DiscordReference);
    app.component('DiscordContent', DiscordContent);
  },
};
