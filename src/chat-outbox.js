import { onBeforeUnmount, ref, watch } from 'vue';

/** Local delivery state belongs to this account/conversation, never to fetched server pages. */
export function useChatOutbox(options) {
  const messages = ref([]), drafts = new Map();
  let generation = 0;
  const clear = () => { generation++; messages.value = []; drafts.clear(); };
  watch(options.scope, clear, { flush: 'sync' });
  onBeforeUnmount(clear);
  async function deliver(id) {
    const entry = messages.value.find(item => item.id === id);
    if (!entry || !drafts.has(id)) return;
    const current = generation, draft = drafts.get(id);
    messages.value = messages.value.map(item => item.id === id ? { ...item, error: false, sendError: undefined } : item);
    try {
      const result = await options.send(draft);
      if (current !== generation) return;
      options.onDelivered(result);
      messages.value = messages.value.filter(item => item.id !== id);
      drafts.delete(id);
    } catch (error) {
      if (current !== generation) return;
      messages.value = messages.value.map(item => item.id === id ? { ...item, error: true, sendError: options.failure(error) } : item);
    }
  }
  function send(draft) {
    const id = `local:${crypto.randomUUID()}`, created = new Date();
    drafts.set(id, draft);
    messages.value = [...messages.value, { ...draft, id, created, updated: created, local: true, error: false }];
    return deliver(id);
  }
  function retry(id) {
    if (!messages.value.some(item => item.id === id && item.error)) return Promise.resolve();
    return deliver(id);
  }
  return { messages, send, retry };
}
