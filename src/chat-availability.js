import { onBeforeUnmount, onMounted, readonly, ref, watch } from 'vue';

/** Observes an API deadline; the duration and permission policy belong to the server. */
export function useChatAvailability(scope, refresh) {
  const canCompose = ref(false);
  let timer, generation = 0, deadline = Infinity;
  watch([() => scope().accountId, () => scope().id, () => scope().window, () => scope().open], () => {
    generation++;
    clearTimeout(timer);
    const { window, open } = scope();
    const remaining = window?.closesAt == null ? Infinity : new Date(window.closesAt).getTime() - new Date(window.serverNow).getTime();
    deadline = performance.now() + remaining;
    canCompose.value = !!open && remaining > 0;
    if (canCompose.value && Number.isFinite(remaining))
      timer = setTimeout(() => { canCompose.value = false; void revalidate(); }, remaining);
  }, { immediate: true, flush: 'sync' });
  async function revalidate() {
    const current = generation;
    if (!scope().id) return;
    try { await refresh(); }
    catch { if (current === generation) canCompose.value = false; }
  }
  onMounted(() => { void revalidate(); });
  const resume = () => { if (document.visibilityState === 'visible') { if (performance.now() >= deadline) canCompose.value = false; void revalidate(); } };
  if (typeof document !== 'undefined') document.addEventListener('visibilitychange', resume);
  if (typeof window !== 'undefined') window.addEventListener('focus', resume);
  onBeforeUnmount(() => {
    generation++; clearTimeout(timer);
    if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', resume);
    if (typeof window !== 'undefined') window.removeEventListener('focus', resume);
  });
  return { canCompose: readonly(canCompose), refresh: revalidate };
}
