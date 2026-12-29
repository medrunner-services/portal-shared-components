<script setup lang="ts">
import { ChevronLeftIcon, ChevronRightIcon, ArrowRightIcon } from "@heroicons/vue/20/solid";
import type { ChangeKind, ChangeNote, ReleaseSet, WhatsNewLabels } from './types';
import { computed } from 'vue';
import { createReleaseDateFormatter, resolveRecapEndpoint } from './state.js';
import WhatsNewKindIcon from './WhatsNewKindIcon.vue';

const props = defineProps<{
  release: ReleaseSet;
  index: number;
  count: number;
  labels: WhatsNewLabels;
  locale: string;
  today: Date;
  buildVersion?: string;
  twoColumns?: boolean;
}>();
const emit = defineEmits<{
  navigate: [step: number];
  select: [change: ChangeNote, kind: ChangeKind];
}>();

const versions = computed(() => {
  const format = createReleaseDateFormatter(props.locale, props.today);
  const { from } = props.release;
  const to = resolveRecapEndpoint(props.release.to, props.buildVersion);
  return (from ? [from, to] : [to]).map(version => {
    const date = props.release.dates[version];
    return { version, date, label: format(date) };
  });
});
</script>

<template>
  <section>
    <div class="mr-wn-release-toolbar" :class="{ 'mr-wn-release-toolbar-paged': count > 1 }" role="group" :aria-label="labels.title">
      <button v-if="count > 1" type="button" class="mr-wn-button mr-wn-older" :disabled="index === count - 1" @click="emit('navigate', 1)">
        <ChevronLeftIcon aria-hidden="true" class="mr-wn-nav-icon" /> {{ labels.previous }}
      </button>
      <div class="mr-wn-release-range" aria-live="polite">
        <template v-for="({ version, date, label }, position) in versions" :key="version">
          <ArrowRightIcon v-if="position" aria-hidden="true" class="mr-wn-range-arrow mr-wn-nav-icon" />
          <div class="mr-wn-release-version">
            <span class="mr-wn-version">{{ version }}</span>
            <time v-if="label" :datetime="date" class="mr-wn-date">
              {{ label.absolute }} <span class="mr-wn-relative-date">({{ label.relative }})</span>
            </time>
          </div>
        </template>
      </div>
      <button v-if="count > 1" type="button" class="mr-wn-button mr-wn-newer" :disabled="index === 0" @click="emit('navigate', -1)">
        {{ labels.next }} <ChevronRightIcon aria-hidden="true" class="mr-wn-nav-icon" />
      </button>
    </div>

    <div :class="{ 'mr-wn-release-columns': twoColumns }">
      <section v-for="group in release.groups" :key="group.kind" class="mr-wn-release-group">
        <h3>{{ labels.categories[group.kind] ?? group.heading }}</h3>
        <ul>
          <li v-for="change in group.changes" :key="change.id">
            <div v-if="change.historical" class="mr-wn-history-item">
              <WhatsNewKindIcon :kind="group.kind" />
              <span>{{ change.title }}</span>
            </div>
            <button v-else type="button" class="mr-wn-item" :data-change="change.id" :title="change.title" aria-haspopup="dialog" @click="emit('select', change, group.kind)">
              <WhatsNewKindIcon :kind="group.kind" />
              <span>{{ change.title }}</span>
            </button>
          </li>
        </ul>
      </section>
    </div>
  </section>
</template>
