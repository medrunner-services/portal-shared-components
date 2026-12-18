import { compareMessages } from './chat-state.js';

export function updateMessageReferences(items, message) {
  return items.map(item => item.id === message.id ? message : item.replyToMessageId === message.id
    ? { ...item, replyPreview: { id: message.id, deleted: !!message.deleted, senderRsiHandle: message.deleted ? null : message.senderRsiHandle,
      contents: message.deleted ? null : message.contents?.slice(0, 200) } } : item);
}

/** A context window never mixes disconnected history with a live tail. */
export function createChatWindow(read, changed = () => {}) {
  let generation = 0, state, pending = false;
  const updates = new Map();
  const applyUpdates = items => [...updates.values()].reduce(updateMessageReferences, items);
  const publish = value => { state = value; changed(value); };
  const merge = items => [...new Map(items.map(item => [item.id, item])).values()].sort(compareMessages);
  return {
    get current() { return state; },
    clear() { generation++; pending = false; updates.clear(); publish(undefined); },
    async open(id) {
      const version = ++generation;
      pending = true; updates.clear();
      try {
        const page = await read(id);
        if (version === generation) publish({ anchor: id, ...page, data: applyUpdates(merge(page.data)) });
        return version === generation;
      } finally { if (version === generation) pending = false; }
    },
    async page(direction) {
      const token = state?.[direction === 'older' ? 'olderToken' : 'newerToken'];
      if (!token || pending) return;
      const version = generation, anchor = state.anchor;
      pending = true; updates.clear();
      try {
        const page = await read(anchor, token);
        if (version === generation) publish({ ...state, data: applyUpdates(merge([...state.data, ...page.data])),
          [direction === 'older' ? 'olderToken' : 'newerToken']: page[direction === 'older' ? 'olderToken' : 'newerToken'] });
      } finally { if (version === generation) pending = false; }
    },
    update(message) {
      if (pending) {
        updates.set(message.id, message);
        if (updates.size > 512) { generation++; pending = false; updates.clear(); publish(undefined); return; }
      }
      if (!state) return;
      publish({ ...state, data: updateMessageReferences(state.data, message) });
    },
  };
}
