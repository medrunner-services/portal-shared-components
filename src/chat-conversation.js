import { computed, onBeforeUnmount, ref, shallowRef, watch } from 'vue';
import { createCompositionController } from './chat-state.js';
import { createChatWindow } from './chat-window.js';

/** Credentials, APIs and notification ownership stay in the consuming portal. */
export function useChatConversation(options) {
  const events = shallowRef([]), pins = shallowRef([]), pinToken = ref(), eventToken = ref(), context = shallowRef();
  const typing = shallowRef(), loadingPins = ref(false), reply = shallowRef(), pending = ref(new Set());
  let generation = 0, eventsVersion = 0, pinsVersion = 0, transport, composition, expiry, sequence = 0, revision = -1, producer;
  const changes = new Map();
  let changeRevision = 0;
  const scope = () => options.scope();
  const fail = error => {
    const status = error?.status ?? error?.responseStatusCode;
    if (status === 401 || status === 403) clear();
    options.onError(error);
  };
  const window = createChatWindow((id, token) => options.context(id, token), value => { context.value = value; });
  const clearTyping = () => { clearTimeout(expiry); typing.value = undefined; };
  const stop = () => composition?.stop();
  const closeTransport = () => { composition?.dispose(); composition = undefined; clearTyping(); void transport?.dispose(); transport = undefined; };
  function clear() {
    generation++; eventsVersion++; pinsVersion++; changes.clear(); closeTransport(); window.clear();
    loadingPins.value = false; events.value = []; pins.value = []; pinToken.value = eventToken.value = undefined; reply.value = undefined; pending.value = new Set();
  }
  async function loadEvents(older = false) {
    const id = scope().id, token = older ? eventToken.value : undefined;
    if (!id || (older && !token)) return;
    const current = generation, version = ++eventsVersion;
    try {
      const page = await options.events(id, token);
      if (current !== generation || version !== eventsVersion) return;
      events.value = [...new Map([...events.value, ...page.data].map(item => [item.id, item])).values()];
      eventToken.value = page.paginationToken ?? undefined;
    } catch (error) { if (current === generation) fail(error); }
  }
  async function loadPins(older = false) {
    const id = scope().id, token = older ? pinToken.value : undefined;
    if (!id || (older && (!token || loadingPins.value))) return;
    const current = generation, version = ++pinsVersion; loadingPins.value = true;
    try {
      const page = await options.pins(id, token);
      if (current !== generation || version !== pinsVersion) return;
      pins.value = [...new Map([...(older ? pins.value : []), ...page.data].map(item => [item.id, item])).values()];
      pinToken.value = page.paginationToken ?? undefined;
    } catch (error) { if (current === generation) fail(error); }
    finally { if (current === generation && version === pinsVersion) loadingPins.value = false; }
  }
  const receive = snapshot => {
    if (snapshot.conversationId !== scope().id || (snapshot.generation === producer && snapshot.revision <= revision)) return;
    producer = snapshot.generation; revision = snapshot.revision; clearTyping();
    if (snapshot.available && snapshot.validForMilliseconds > 0) {
      typing.value = snapshot;
      expiry = setTimeout(clearTyping, Math.min(snapshot.validForMilliseconds, 10000));
    }
  };
  async function connect() {
    closeTransport();
    const id = scope().id, current = generation;
    if (!id || !scope().active || scope().transcript) return;
    const session = options.transport(); transport = session; producer = undefined; revision = -1;
    const watchConversation = async () => {
      stop(); clearTyping(); producer = undefined; revision = -1;
      const result = await session.hub.watchConversation(id, ++sequence);
      if (current !== generation || transport !== session) return;
      composition?.dispose();
      composition = createCompositionController(active => session.hub.reportTyping({ conversationId: id, sequence: ++sequence, active }), result.policy);
      receive(result.snapshot);
    };
    session.register({ typingChanged: async snapshot => { if (current === generation && transport === session) receive(snapshot); } });
    session.subscribe(event => {
      if (transport !== session) return;
      if (event.state !== 'Connected') { stop(); clearTyping(); }
      else void watchConversation().catch(() => clearTyping());
    });
    try { await session.start(); } catch { if (transport === session) closeTransport(); }
  }
  async function refresh() { await Promise.all([loadEvents(), loadPins()]); }
  async function messageChanged(id) {
    const current = generation, version = ++changeRevision;
    changes.set(id, version);
    try {
      const message = await options.message(id);
      if (current !== generation || changes.get(id) !== version || message.emergencyId !== scope().id) return;
      window.update(message); options.onMessage?.(message);
      if (reply.value?.id === id) reply.value = message.deleted ? undefined : message;
      await loadPins();
    } catch (error) { if (current === generation && changes.get(id) === version) fail(error); }
    finally { if (changes.get(id) === version) changes.delete(id); }
  }
  async function pin(message) {
    if (pending.value.has(message.id)) return;
    const current = generation;
    pending.value = new Set([...pending.value, message.id]);
    try { await options.pin(message.id, !message.pinnedAt); if (current === generation) await messageChanged(message.id); }
    catch (error) { if (current === generation) fail(error); }
    finally { if (current === generation) { const next = new Set(pending.value); next.delete(message.id); pending.value = next; } }
  }
  watch([() => scope().id, () => scope().accountId, () => scope().accessKey, () => scope().transcript], () => {
    clear(); if (scope().id) { void refresh(); void connect(); }
  }, { immediate: true, flush: 'sync' });
  watch(() => scope().active, () => { stop(); void connect(); });
  onBeforeUnmount(clear);
  return { events, pins, morePins: computed(() => !!pinToken.value), moreEvents: computed(() => !!eventToken.value), loadingPins,
    context, typing, reply, pending, stop, activity: text => composition?.activity(text), clear, refresh, loadPins, loadEvents, messageChanged, pin,
    source: async id => { const current = generation; try { return await window.open(id); } catch (error) { if (current === generation) fail(error); return false; } },
    page: direction => { const current = generation; return window.page(direction).catch(error => { if (current === generation) fail(error); }); }, latest: () => window.clear() };
}
