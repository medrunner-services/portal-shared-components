<script setup lang="ts">
import { ChevronLeftIcon } from "@heroicons/vue/20/solid";
import { XMarkIcon } from "@heroicons/vue/24/outline";
import type { ChangeKind, ChangeNote, WhatsNewProps } from './types';
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, useId, useTemplateRef } from 'vue';
import { createWhatsNewState } from './state.js';
import WhatsNewEvidence from './WhatsNewEvidence.vue';
import WhatsNewKindIcon from './WhatsNewKindIcon.vue';
import WhatsNewReleaseList from './WhatsNewReleaseList.vue';
import './whats-new.css';

const props = defineProps<WhatsNewProps>();
const seen = createWhatsNewState(props.storageKey);
const currentIndex = props.catalog.releases.findIndex(release => release.id === props.catalog.current);
const index = ref(currentIndex);
const release = computed(() => props.catalog.releases[index.value]);
const releaseBuild = computed(() => release.value?.id === props.catalog.current
  ? { buildVersion: props.buildVersion, buildDate: props.buildDate }
  : {});
const selected = shallowRef<{ change: ChangeNote; kind: ChangeKind }>();
const dialog = useTemplateRef<HTMLDialogElement>('dialog');
const closeButton = useTemplateRef<HTMLButtonElement>('closeButton');
const backButton = useTemplateRef<HTMLButtonElement>('backButton');
const openButton = useTemplateRef<HTMLButtonElement>('openButton');
const isOpen = ref(false);
const titleId = useId();
const introductionId = useId();
const today = shallowRef(new Date());
let clock: ReturnType<typeof setTimeout>;
let backdropPressed = false;

function refreshToday() {
  const now = new Date();
  today.value = now;
  const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  clock = setTimeout(refreshToday, midnight.getTime() - now.getTime());
}

function showDialog() {
  if (!dialog.value || dialog.value.open) return;
  isOpen.value = true;
  dialog.value.showModal();
  seen.markSeen(props.catalog.current);
}

function showFullRelease() {
  index.value = currentIndex;
  selected.value = undefined;
  showDialog();
}

function selectChange(change: ChangeNote, kind: ChangeKind) {
  selected.value = { change, kind };
  showDialog();
  if (dialog.value) dialog.value.scrollTop = 0;
  void nextTick(() => backButton.value?.focus());
}

function navigate(step: number) {
  index.value = Math.max(0, Math.min(props.catalog.releases.length - 1, index.value + step));
  if (dialog.value?.open) dialog.value.scrollTop = 0;
}

async function backToRelease() {
  const changeId = selected.value?.change.id;
  selected.value = undefined;
  await nextTick();
  const entry = changeId && dialog.value?.querySelector<HTMLButtonElement>(`[data-change="${CSS.escape(changeId)}"]`);
  if (entry) entry.focus();
  else closeButton.value?.focus();
}

function dismissDialog() {
  dialog.value?.close();
}

function clickedBackdrop(event: MouseEvent) {
  if (!dialog.value || event.target !== dialog.value) return false;
  const { left, right, top, bottom } = dialog.value.getBoundingClientRect();
  return event.clientX < left || event.clientX > right || event.clientY < top || event.clientY > bottom;
}

function handleBackdropClick(event: MouseEvent) {
  if (backdropPressed && clickedBackdrop(event)) dismissDialog();
  backdropPressed = false;
}

function handleClose() {
  backdropPressed = false;
  isOpen.value = false;
  selected.value = undefined;
  if (document.activeElement === document.body) openButton.value?.focus();
}

onMounted(() => {
  if (!release.value) return;
  refreshToday();
  if (props.announcement && !seen.hasSeen(props.catalog.current)) showFullRelease();
});
onBeforeUnmount(() => clearTimeout(clock));
</script>

<template>
  <component :is="announcement ? 'div' : 'section'" v-if="release" class="mr-whats-new">
    <div v-if="!announcement" class="mr-wn-section-header">
      <h2 class="mr-wn-section-title">{{ labels.title }}</h2>
      <button ref="openButton" type="button" class="mr-wn-button" aria-haspopup="dialog" @click="showFullRelease">
        {{ labels.readMore }}
      </button>
    </div>

    <div v-if="!announcement" class="mr-wn-card">
      <WhatsNewReleaseList
        :release="release" :index="index" :count="catalog.releases.length"
        :labels="labels" :locale="locale" :today="today" v-bind="releaseBuild"
        @navigate="navigate" @select="selectChange"
      />
    </div>

    <dialog
      ref="dialog" class="mr-wn-dialog" :aria-labelledby="titleId" :aria-describedby="!selected && release.introduction ? introductionId : undefined"
      @cancel.prevent="dismissDialog" @close="handleClose"
      @pointerdown="backdropPressed = clickedBackdrop($event)" @click.self="handleBackdropClick"
    >
      <header class="mr-wn-dialog-header">
        <h2 :id="titleId">
          <WhatsNewKindIcon v-if="selected" :kind="selected.kind" />
          <span>{{ selected?.change.title ?? labels.title }}</span>
        </h2>
        <button ref="closeButton" type="button" class="mr-wn-dialog-close" :aria-label="labels.close" autofocus @click="dismissDialog">
          <XMarkIcon aria-hidden="true" />
        </button>
      </header>

      <div v-if="isOpen" class="mr-wn-dialog-body">
        <template v-if="selected">
          <button ref="backButton" type="button" class="mr-wn-back" @click="backToRelease">
            <ChevronLeftIcon aria-hidden="true" class="mr-wn-nav-icon" /> {{ labels.back }}
          </button>
          <WhatsNewEvidence :key="selected.change.id" :change="selected.change" :labels="labels" :asset-url="assetUrl" />
        </template>
        <template v-else>
          <p v-if="release.introduction" :id="introductionId" class="mr-wn-introduction">{{ release.introduction }}</p>
          <WhatsNewReleaseList
            :release="release" :index="index" :count="catalog.releases.length" two-columns
            :labels="labels" :locale="locale" :today="today" v-bind="releaseBuild"
            @navigate="navigate" @select="selectChange"
          />
        </template>
      </div>

      <footer v-if="isOpen" class="mr-wn-dialog-footer">
        <button type="button" class="mr-wn-button" @click="dismissDialog">{{ labels.dismiss }}</button>
      </footer>
    </dialog>
  </component>
</template>
