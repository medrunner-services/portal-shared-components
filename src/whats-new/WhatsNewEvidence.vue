<script setup lang="ts">
import { ChevronLeftIcon, ChevronRightIcon } from "@heroicons/vue/20/solid";
import type { ChangeNote, WhatsNewLabels } from './types';
import { computed, ref, useTemplateRef } from 'vue';

const props = defineProps<{
  change: ChangeNote;
  labels: Pick<WhatsNewLabels, 'previous' | 'next'>;
  assetUrl: (path: string) => string;
}>();
const track = useTemplateRef<HTMLDivElement>('track');
const active = ref(0);
const aspectRatio = computed(() => Math.min(...props.change.images.map(image => image.width / image.height)));
const diagramScale = computed(() => Math.max(...props.change.diagrams.map(diagram => diagram.width)));
const paragraphParts = computed(() => props.change.summary.map(paragraph => paragraph.split('**')));

function goTo(index: number) {
  const list = track.value;
  const slide = list?.children[index] as HTMLElement | undefined;
  if (!list || !slide) return;
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  list.scrollTo({ left: slide.offsetLeft, behavior: reducedMotion ? 'instant' : 'smooth' });
}

function syncActive() {
  const list = track.value;
  if (!list) return;
  const max = list.scrollWidth - list.clientWidth;
  const distance = (slide: Element) => Math.abs(Math.min((slide as HTMLElement).offsetLeft, max) - list.scrollLeft);
  const slides = [...list.children];
  active.value = slides.reduce((nearest, slide, index) => distance(slide) < distance(slides[nearest]!) ? index : nearest, 0);
}
</script>

<template>
  <div class="mr-wn-evidence">
    <div class="mr-wn-summary">
      <p v-for="(parts, paragraph) in paragraphParts" :key="paragraph">
        <template v-for="(part, index) in parts" :key="index"><strong v-if="index % 2">{{ part }}</strong><template v-else>{{ part }}</template></template>
      </p>
    </div>

    <div v-if="change.images.length">
      <div
        ref="track" class="mr-wn-gallery-track" tabindex="0" role="group" :aria-label="change.title"
        @scroll.passive="syncActive" @keydown.left.prevent="goTo(active - 1)" @keydown.right.prevent="goTo(active + 1)"
      >
        <figure v-for="image in change.images" :key="image.asset" class="mr-wn-evidence-card mr-wn-gallery-slide">
          <figcaption class="mr-wn-evidence-label"><span class="mr-wn-version">{{ image.version }}</span></figcaption>
          <div class="mr-wn-image-frame" :style="{ aspectRatio }">
            <img :src="assetUrl(image.asset)" :alt="image.alt" :width="image.width" :height="image.height">
          </div>
        </figure>
      </div>
      <div v-if="change.images.length > 1" class="mr-wn-gallery-controls" role="group" :aria-label="change.title">
        <button type="button" class="mr-wn-gallery-arrow" :aria-label="labels.previous" :disabled="active === 0" @click="goTo(active - 1)">
          <ChevronLeftIcon aria-hidden="true" class="mr-wn-nav-icon" />
        </button>
        <button
          v-for="(image, index) in change.images" :key="image.asset"
          type="button" class="mr-wn-gallery-dot" :aria-label="image.version"
          :aria-current="active === index || undefined" @click="goTo(index)"
        />
        <button type="button" class="mr-wn-gallery-arrow" :aria-label="labels.next" :disabled="active === change.images.length - 1" @click="goTo(active + 1)">
          <ChevronRightIcon aria-hidden="true" class="mr-wn-nav-icon" />
        </button>
      </div>
    </div>

    <div v-if="change.diagrams.length" class="mr-wn-diagrams">
      <figure v-for="diagram in change.diagrams" :key="diagram.asset" class="mr-wn-evidence-card">
        <figcaption class="mr-wn-evidence-label"><span class="mr-wn-version">{{ diagram.version }}</span></figcaption>
        <div class="mr-wn-diagram">
          <img
            :src="assetUrl(diagram.asset)" :alt="`${change.title} (${diagram.version})`"
            :width="diagram.width" :height="diagram.height"
            :style="{ width: `min(${diagram.width}px, ${100 * diagram.width / diagramScale}%)` }"
          >
        </div>
      </figure>
    </div>
  </div>
</template>
