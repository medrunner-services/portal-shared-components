import { ArrowUturnLeftIcon, BookmarkIcon, EllipsisHorizontalIcon } from "@heroicons/vue/24/outline";
import { prepareDiscordStyles } from './discord-styles.js';
import { computed, defineComponent, h, nextTick, onBeforeUnmount, onMounted, ref } from 'vue';
import { mentionsUser, plainText } from './parser.js';
import { CLIENT_AVATAR, STAFF_AVATAR, chatTimestamp, compareMessages, conversationRows, createChatScroll } from './chat-state.js';
import { useRelativeClock } from './relative-time.js';

const pinIcon = () => h(BookmarkIcon, { style: 'width:14px;height:14px;flex-shrink:0', 'aria-hidden': 'true' });
const replyIcon = () => h(ArrowUturnLeftIcon, { style: 'display:inline-block;width:16px;height:16px;flex-shrink:0;vertical-align:middle', 'aria-hidden': 'true' });

export const ChatActions = defineComponent({
  name: 'ChatActions',
  props: { actions: { type: Array, required: true }, label: { type: String, required: true } },
  emits: ['action'],
  setup(props, { emit }) {
    const root = ref(), trigger = ref(), menu = ref(), open = ref(false), submitting = ref(false);
    const close = (restore = true) => { open.value = false; if (restore) trigger.value?.focus(); };
    const outside = event => { if (!event.composedPath().includes(root.value)) close(false); };
    let owner;
    const bindOwner = () => {
      const current = root.value.ownerDocument;
      if (owner === current) return;
      owner?.removeEventListener('pointerdown', outside);
      owner = current; owner.addEventListener('pointerdown', outside);
    };
    onMounted(bindOwner);
    onBeforeUnmount(() => owner?.removeEventListener('pointerdown', outside));
    const toggle = async () => {
      bindOwner();
      open.value = !open.value;
      if (open.value) { await nextTick(); menu.value?.querySelector('button:not(:disabled)')?.focus(); }
    };
    const keys = event => {
      if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); close(); }
      if (!['ArrowRight', 'ArrowLeft', 'ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
      event.preventDefault();
      const buttons = [...menu.value.querySelectorAll('button:not(:disabled)')];
      const current = buttons.indexOf(root.value.ownerDocument.activeElement);
      const index = event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length - 1
        : (current + (['ArrowLeft', 'ArrowUp'].includes(event.key) ? -1 : 1) + buttons.length) % buttons.length;
      buttons[index]?.focus();
    };
    return () => h('div', { ref: root, class: 'mr-chat-actions', 'data-open': open.value,
      onFocusout: event => { if (!event.currentTarget.contains(event.relatedTarget)) close(false); } }, [
      h('button', { ref: trigger, type: 'button', class: 'mr-chat-trigger', title: props.label, 'aria-label': props.label,
        'aria-haspopup': 'menu', 'aria-expanded': open.value, onClick: toggle, onKeydown: event => { if (event.key === 'Escape') close(); } }, [h(EllipsisHorizontalIcon, { style: 'width:18px;height:18px;flex-shrink:0', 'aria-hidden': true })]),
      open.value ? h('div', { ref: menu, role: 'menu', 'aria-label': props.label, class: 'mr-chat-menu', onKeydown: keys },
        props.actions.map(action => h('button', { key: action.id, type: 'button', role: 'menuitem', disabled: action.pending || action.disabled || submitting.value,
          'aria-busy': action.pending || undefined, onClick: () => {
            if (submitting.value || action.pending || action.disabled) return;
            submitting.value = true; emit('action', action.id); close(); nextTick(() => { submitting.value = false; });
          } }, action.label))) : null,
    ]);
  },
});

export const ChatTypingIndicator = defineComponent({
  name: 'ChatTypingIndicator',
  props: { label: { type: String, required: true } },
  setup: props => () => h('div', { class: 'mr-chat-typing', 'data-active': !!props.label, role: 'status', 'aria-live': 'polite', 'aria-atomic': 'true' },
    props.label ? [h('span', { class: 'mr-chat-dots', 'aria-hidden': 'true' }, [h('span'), h('span'), h('span')]), h('span', { class: 'mr-chat-typing-label' }, props.label)] : []),
});

/** Content/metadata injection keeps one renderer without circular module imports. */
export function createChatComponents(Content, useOptions) {
  const ChatFeed = defineComponent({
    name: 'ChatFeed',
    props: {
      items: { type: Array, required: true }, pins: { type: Array, default: () => [] }, pinCount: { type: Number, default: 0 },
      morePins: Boolean, loadingPins: Boolean, lightTheme: Boolean, transcript: Boolean, contextMode: Boolean, readOnly: Boolean,
      labels: { type: Object, required: true }, actions: { type: Function, default: () => [] },
      highlightId: String, highlightName: String, firstUnreadId: String, unreadCount: { type: Number, default: 0 },
    },
    emits: ['action', 'jump', 'loadOlder', 'loadPins', 'viewport', 'latest', 'dismiss'],
    setup(props, { emit, slots, expose }) {
      const options = useOptions();
      const container = ref(), content = ref(), visible = ref([]), following = ref(true), pinList = ref(false), jump = ref(), expanded = ref({});
      const ready = ref(false), selectedRow = ref();
      let scroll, jumpTimer;
      const now = useRelativeClock();
      const rows = computed(() => conversationRows(props.transcript ? props.items.filter(item => item.kind !== 'notice' && !item.local) : props.items));
      const timestampLabel = value => options.timestamp?.(Math.floor(new Date(value).getTime() / 1000), 'f').label ?? new Date(value).toLocaleString(options.locale?.());
      const snippets = text => plainText(text, options.client.peek).replace(/\s+/g, ' ');
      const visiblePins = computed(() => {
        if (pinList.value) return props.pins;
        const first = rows.value.find(row => visible.value.includes(`${row.item.kind}:${row.item.id}`))?.item;
        return first ? props.pins.filter(pin => compareMessages(pin, first) < 0 && !visible.value.includes(`message:${pin.id}`)) : [];
      });
      const markJump = id => {
        jump.value = id; clearTimeout(jumpTimer); jumpTimer = setTimeout(() => { jump.value = undefined; }, 1800);
      };
      const jumpTo = async id => { await nextTick(); const found = scroll?.jump(`message:${id}`) ?? false; if (found) markJump(id); return found; };
      expose({ jumpTo, latest: () => scroll?.latest() });
      onMounted(async () => {
        await Promise.all([
          import('@skyra/discord-components-core/discord-messages.js'),
          import('@skyra/discord-components-core/discord-message.js'),
          import('@skyra/discord-components-core/discord-system-message.js'),
        ]);
        prepareDiscordStyles(); ready.value = true; await nextTick();
        if (!container.value || !content.value) return;
        scroll = createChatScroll(container.value, content.value, {
          top: () => emit('loadOlder'),
          viewport: (keys, bottom) => { visible.value = keys; following.value = bottom; emit('viewport', keys, bottom); },
        });
      });
      onBeforeUnmount(() => { scroll?.dispose(); clearTimeout(jumpTimer); });
      const source = item => h('button', { type: 'button', class: 'mr-chat-reply', disabled: item.reply.deleted,
        onClick: () => emit('jump', item.reply.id) }, [replyIcon(), item.reply.deleted ? props.labels.deletedSource : `${item.reply.author ?? ''}: ${snippets(item.reply.contents)}`]);
      const renderRow = ({ item, continuation }) => {
        const key = `${item.kind}:${item.id}`;
        const mentioned = item.kind === 'message' && !!((props.highlightId && mentionsUser(item.contents, props.highlightId)) || (props.highlightName && snippets(item.contents).includes('@' + props.highlightName)));
        const children = [];
        if (!props.transcript && item.kind === 'message' && item.id === props.firstUnreadId)
          children.push(h('div', { class: 'mr-chat-unread', role: 'separator', 'aria-label': props.labels.unread }, props.labels.unread));
        if (item.kind === 'system') children.push(h('discord-system-message', { class: 'mr-discord-component mr-chat-event', 'data-tone': item.tone ?? 'muted', '.lightTheme': props.lightTheme,
          '.timestamp': chatTimestamp(item.created, Math.max(now.value, Date.now()), options.locale?.(), timestampLabel(item.created)), title: timestampLabel(item.created), '.type': item.icon ?? 'alert' }, item.label));
        else if (item.kind === 'notice') children.push(h('section', { class: 'mr-chat-notice', role: 'status' }, [
          slots.notice?.({ item }) ?? h(Content, { text: item.contents, lightTheme: props.lightTheme }),
          h('div', { class: 'mr-chat-notice-footer' }, [h('span', props.labels.onlyYou),
            item.dismissible !== false ? h('button', { type: 'button', onClick: () => emit('dismiss', item.id) }, props.labels.dismiss) : null]),
        ]));
        else {
          if (item.pinned) children.push(h('div', { class: 'mr-chat-pin-label' }, [pinIcon(), props.labels.pinned]));
          if (item.reply) children.push(source(item));
          children.push(h('discord-message', {
            class: 'mr-discord-component', '.author': item.author, '.avatar': item.staff ? STAFF_AVATAR : CLIENT_AVATAR,
            '.roleColor': item.staff ? 'var(--mr-staff-name)' : 'var(--mr-client-name)', '.timestamp': chatTimestamp(item.created, Math.max(now.value, Date.now()), options.locale?.()),
            title: timestampLabel(item.created), 'data-selected': selectedRow.value === key ? '' : undefined,
            '.lightTheme': props.lightTheme, '.messageBodyOnly': continuation && !item.reply, '.edited': false,
            '.highlight': false, '.twentyFour': true,
            style: { opacity: item.local && !item.error ? '.55' : '1' },
          }, [h(Content, { class: ['mr-chat-body', item.deleted ? 'mr-chat-deleted' : ''], text: item.deleted ? props.labels.deleted : !expanded.value[item.id] && item.contents.length > 500 ? item.contents.slice(0, 500) + '…' : item.contents,
            legacy: true, lightTheme: props.lightTheme, highlightId: props.highlightId, highlightName: props.highlightName }),
            item.edited ? h('span', { class: 'mr-chat-edited', title: item.updated ? timestampLabel(item.updated) : undefined }, `(${props.labels.edited})`) : null,
            !item.deleted && item.contents.length > 500 && !expanded.value[item.id] ? h('button', { type: 'button',
              onClick: () => { expanded.value[item.id] = true; } }, props.labels.readMore) : null]));
          if (item.local) children.push(h('div', { class: 'mr-chat-send-status', 'data-failed': !!item.error, role: 'status' }, [
            h('span', item.error ? item.sendError || props.labels.sendFailed : props.labels.sending),
            item.error && !props.readOnly ? h('button', { type: 'button', onClick: () => emit('action', 'retry', item) }, props.labels.retrySend) : null,
          ]));
          const actions = props.transcript || item.local || item.deleted ? [] : props.actions(item);
          if (actions.length) children.push(h(ChatActions, { actions, label: props.labels.more,
            onAction: action => emit('action', action, item) }));
        }
        return h('article', { key, 'data-row-key': key, 'data-jump': jump.value === item.id,
          tabindex: item.kind !== 'system' ? 0 : undefined,
          onFocusin: () => { selectedRow.value = key; },
          onFocusout: event => { if (!event.currentTarget.contains(event.relatedTarget)) selectedRow.value = undefined; },
          class: ['mr-chat-row', item.pinned ? 'mr-chat-pinned' : '', mentioned ? 'mr-chat-mentioned' : '', item.kind === 'notice' ? 'mr-chat-notice-row' : ''], style: { marginTop: continuation ? '0' : '.75rem' } }, children);
      };
      return () => h('div', { ref: container, class: 'mr-chat', 'data-theme': props.lightTheme ? 'light' : 'dark',
        style: { overflowY: 'auto', height: '100%', minHeight: 0 }, onFocusin: () => scroll?.update() }, [
        props.pinCount ? h('div', { class: 'mr-chat-pins', 'data-single': props.pinCount === 1 }, [
          h('button', { type: 'button', 'aria-expanded': pinList.value, onClick: () => { pinList.value = !pinList.value; } }, [pinIcon(), `${props.labels.pins} (${props.pins.length}${props.morePins ? '+' : ''})`]),
          ...visiblePins.value.slice(0, pinList.value ? undefined : 3).map(pin => h('button', { key: pin.id, type: 'button', class: 'mr-chat-pin-entry', onClick: () => { pinList.value = false; emit('jump', pin.id); } },
            [h('span', { class: 'mr-chat-pin-preview', title: snippets(pin.contents) }, `${pin.author}: ${snippets(pin.contents)}`)])),
          !pinList.value && visiblePins.value.length > 3 ? h('button', { type: 'button', onClick: () => { pinList.value = true; } }, props.labels.morePins) : null,
          pinList.value && props.morePins ? h('button', { type: 'button', disabled: props.loadingPins, onClick: () => emit('loadPins') }, props.labels.loadMore) : null,
        ]) : null,
        slots.before?.(),
        ready.value ? h('discord-messages', { ref: content, class: 'mr-discord-component', '.lightTheme': props.lightTheme, '.noBackground': true,
          style: { display: 'block', border: 'none' } }, rows.value.length ? rows.value.map(renderRow) : h('p', { style: 'text-align:center;padding:1rem' }, props.labels.empty)) : null,
        !props.transcript && (!following.value || props.contextMode) ? h('div', { class: 'mr-chat-latest-overlay' }, [
          h('button', { type: 'button', class: 'mr-chat-latest',
            onClick: () => { scroll?.latest(); emit('latest'); } }, props.labels.latest),
        ]) : null,
      ]);
    },
  });
  return { ChatFeed };
}
