import { onMounted, onScopeDispose, readonly, ref } from 'vue';

const now = ref(Date.now());
let consumers = 0, timer;
const tick = () => { now.value = Date.now(); };

/** One clock for mounted time displays, including refresh after returning to a tab. */
export function useRelativeClock() {
  let subscribed = false;
  onMounted(() => {
    tick();
    subscribed = true;
    if (consumers++ === 0) {
      timer = setInterval(tick, 1000);
      document.addEventListener('visibilitychange', tick);
    }
  });
  onScopeDispose(() => {
    if (subscribed && --consumers === 0) {
      clearInterval(timer);
      timer = undefined;
      document.removeEventListener('visibilitychange', tick);
    }
  });
  return readonly(now);
}

export function relativeTime(seconds, clock, locale) {
  const elapsed = seconds - clock / 1000;
  const [unit, divisor] = Math.abs(elapsed) < 60 ? ['second', 1]
    : Math.abs(elapsed) < 3600 ? ['minute', 60]
    : Math.abs(elapsed) < 86400 ? ['hour', 3600] : ['day', 86400];
  return new Intl.RelativeTimeFormat(locale, { numeric: 'auto' }).format(Math.trunc(elapsed / divisor), unit);
}
