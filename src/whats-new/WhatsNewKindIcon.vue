<script setup lang="ts">
import { ArrowsRightLeftIcon, CheckIcon, MinusIcon, PlusIcon } from "@heroicons/vue/20/solid";
import type { ChangeKind } from './types';

defineProps<{ kind: ChangeKind }>();
const marks = { feature: PlusIcon, change: ArrowsRightLeftIcon, fix: CheckIcon, removal: MinusIcon };
</script>

<template>
  <span aria-hidden="true" class="mr-wn-kind" :data-kind="kind">
    <component :is="marks[kind]" />
  </span>
</template>
