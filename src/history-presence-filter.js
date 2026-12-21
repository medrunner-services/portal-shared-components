import { defineComponent, h, nextTick, onBeforeUnmount, onMounted, ref, useId } from 'vue';

const filterPaths = Object.freeze({
  active: 'M3.792 2.938A49.069 49.069 0 0 1 12 2.25c2.797 0 5.54.236 8.209.688a1.857 1.857 0 0 1 1.541 1.836v1.044a3 3 0 0 1-.879 2.121l-6.182 6.182a1.5 1.5 0 0 0-.439 1.061v2.927a3 3 0 0 1-1.658 2.684l-1.757.878A.75.75 0 0 1 9.75 21v-5.818a1.5 1.5 0 0 0-.44-1.06L3.13 7.938a3 3 0 0 1-.879-2.121V4.774c0-.897.64-1.683 1.542-1.836Z',
  inactive: 'M12 3c2.755 0 5.455.232 8.083.678.533.09.917.556.917 1.096v1.044a2.25 2.25 0 0 1-.659 1.591l-5.432 5.432a2.25 2.25 0 0 0-.659 1.591v2.927a2.25 2.25 0 0 1-1.244 2.013L9.75 21v-6.568a2.25 2.25 0 0 0-.659-1.591L3.659 7.409A2.25 2.25 0 0 1 3 5.818V4.774c0-.54.384-1.006.917-1.096A48.32 48.32 0 0 1 12 3Z',
});
const controls = Object.freeze(['aar', 'feedback']);
const choices = Object.freeze([{ label: 'any', value: undefined }, { label: 'present', value: true }, { label: 'missing', value: false }]);

/** Shared tri-state filter UI; undefined, true and false retain their API meanings. */
export const HistoryPresenceFilter = defineComponent({
  name: 'HistoryPresenceFilter',
  props: { modelValue: { type: Object, required: true }, labels: { type: Object, required: true } },
  emits: ['update:modelValue', 'change'],
  setup(props, { emit }) {
    const id = `${useId()}-presence`, root = ref(), trigger = ref(), panel = ref();
    const open = ref(false), native = ref(false), position = ref({ left: '0px', top: '0px' });
    const place = () => {
      if (!trigger.value) return;
      const rect = trigger.value.getBoundingClientRect();
      const width = panel.value?.offsetWidth || 256, height = panel.value?.offsetHeight || 240;
      position.value = {
        left: `${Math.max(8, Math.min(rect.left, window.innerWidth - width - 8))}px`,
        top: `${Math.max(8, Math.min(rect.bottom + 8, window.innerHeight - height - 8))}px`,
      };
    };
    const close = (restore = false) => {
      if (native.value && panel.value?.matches(':popover-open')) panel.value.hidePopover();
      open.value = false;
      if (restore) trigger.value?.focus();
    };
    const toggle = async () => {
      if (open.value) { close(); return; }
      place(); open.value = true; await nextTick();
      if (native.value) panel.value.showPopover();
      place();
    };
    const outside = event => { if (!native.value && !root.value?.contains(event.target)) close(); };
    const moved = () => { if (open.value) place(); };
    onMounted(() => {
      native.value = typeof panel.value.showPopover === 'function';
      document.addEventListener('pointerdown', outside);
      window.addEventListener('resize', moved);
      window.addEventListener('scroll', moved, true);
    });
    onBeforeUnmount(() => {
      document.removeEventListener('pointerdown', outside);
      window.removeEventListener('resize', moved);
      window.removeEventListener('scroll', moved, true);
    });
    const update = (key, value) => {
      emit('update:modelValue', { ...props.modelValue, [key]: value });
      emit('change');
    };
    return () => {
      const active = controls.some(key => props.modelValue[key] !== undefined);
      return h('span', { ref: root, class: 'mr-history-presence', onKeydown: event => { if (event.key === 'Escape') { event.preventDefault(); close(true); } } }, [
        h('button', { ref: trigger, type: 'button', class: 'mr-history-presence-trigger', 'aria-label': props.labels.filters, 'aria-expanded': open.value, 'aria-controls': id, onClick: toggle }, [
          h('svg', { viewBox: '0 0 24 24', 'aria-hidden': 'true', fill: active ? 'currentColor' : 'none', stroke: active ? undefined : 'currentColor', 'stroke-width': active ? undefined : '1.5' }, [
            h('path', active ? { d: filterPaths.active, 'fill-rule': 'evenodd', 'clip-rule': 'evenodd' } : { d: filterPaths.inactive, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }),
          ]),
        ]),
        h('div', { ref: panel, id, popover: native.value ? 'auto' : undefined, hidden: !native.value && !open.value, class: 'mr-history-presence-panel', style: position.value, onToggle: async event => { open.value = event.newState === 'open'; if (open.value) { await nextTick(); place(); } } },
          controls.map(key => h('fieldset', { key }, [
            h('legend', props.labels[key]),
            ...choices.map(choice => h('label', { class: 'mr-history-presence-choice' }, [
              h('input', { type: 'radio', name: `${id}-${key}`, checked: props.modelValue[key] === choice.value, onChange: () => update(key, choice.value) }),
              h('span', props.labels[choice.label]),
            ])),
          ]))),
      ]);
    };
  },
});
