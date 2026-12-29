import { FunnelIcon } from "@heroicons/vue/24/outline";
import { FunnelIcon as FunnelSolidIcon } from "@heroicons/vue/24/solid";
import { defineComponent, h, nextTick, onBeforeUnmount, onMounted, ref, useId } from 'vue';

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
          h(active ? FunnelSolidIcon : FunnelIcon, { 'aria-hidden': 'true' }),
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
