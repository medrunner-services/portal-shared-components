<script setup lang="ts">
import type { ChangeKind } from './types';

defineProps<{ kind: ChangeKind }>();
const marks = {
  feature: 'M8 3v10M3 8h10',
  change: 'M3 5h10m-3-3 3 3-3 3M13 11H3m3-3-3 3 3 3',
  fix: 'm3 8 3 3 7-7',
  removal: 'M3 8h10',
};
</script>

<template>
  <span aria-hidden="true" class="mr-wn-kind" :data-kind="kind">
    <svg viewBox="0 0 16 16" fill="none">
      <path :d="marks[kind]" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" />
    </svg>
  </span>
</template>
