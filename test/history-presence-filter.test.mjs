import assert from 'node:assert/strict';
import test from 'node:test';
import { JSDOM } from 'jsdom';
const dom = new JSDOM('<div id="root"></div><button id="outside">Outside</button>', { pretendToBeVisual: true });
for (const name of ['window','document','HTMLElement','Element','SVGElement','Node','Event']) globalThis[name] = dom.window[name];
// Exercise the fallback independently of a browser's native popover implementation.
dom.window.HTMLElement.prototype.showPopover = undefined;
const { createApp, h, nextTick, ref } = await import('vue');
const { HistoryPresenceFilter } = await import('../src/history-presence-filter.js');
const labels = { filters:'Filters', aar:'After Action Report', feedback:'Client feedback', any:'Any', present:'Submitted', missing:'Missing' };
const setup = (count=1) => {
  const initial={}, model=ref(initial); let changes=0;
  const app=createApp({render:()=>h('div',Array.from({length:count},()=>h(HistoryPresenceFilter,{modelValue:model.value,labels,'onUpdate:modelValue':value=>{model.value=value;},onChange:()=>changes++})))});
  app.mount('#root');return {app,model,initial,changes:()=>changes};
};
test('presence radios preserve all three API states and update only the selected filter',async()=>{
  const state=setup();
  try {
    const trigger=document.querySelector('.mr-history-presence-trigger');trigger.click();await nextTick();
    assert.equal(trigger.getAttribute('aria-expanded'),'true');
    const groups=document.querySelectorAll('fieldset');assert.equal(groups.length,2);
    assert.equal(document.querySelectorAll('select').length,0);
    assert.equal(groups[0].querySelectorAll('input[type=radio]').length,3);
    const choose=async(group,index)=>{const radio=groups[group].querySelectorAll('input')[index];radio.checked=true;radio.dispatchEvent(new Event('change',{bubbles:true}));await nextTick();};
    await choose(0,1);assert.equal(state.model.value.aar,true);assert.equal(state.changes(),1);
    await choose(1,2);assert.equal(state.model.value.feedback,false);assert.equal(state.model.value.aar,true);
    await choose(0,0);assert.equal(state.model.value.aar,undefined);assert.equal(state.model.value.feedback,false);assert.equal(state.changes(),3);
    assert.deepEqual(state.initial,{});assert.equal(trigger.querySelector('svg').getAttribute('fill'),'currentColor');
  } finally {state.app.unmount();}
});
test('popover closes on outside interaction and Escape, restoring keyboard focus',async()=>{
  const state=setup();
  try {
    const trigger=document.querySelector('.mr-history-presence-trigger');trigger.click();await nextTick();
    document.querySelector('#outside').dispatchEvent(new Event('pointerdown',{bubbles:true}));await nextTick();assert.equal(trigger.getAttribute('aria-expanded'),'false');
    trigger.click();await nextTick();document.querySelector('input').dispatchEvent(new dom.window.KeyboardEvent('keydown',{key:'Escape',bubbles:true}));await nextTick();
    assert.equal(trigger.getAttribute('aria-expanded'),'false');assert.equal(document.activeElement,trigger);
  } finally {state.app.unmount();}
});
test('separate instances have independent radio-group names',()=>{
  const state=setup(2);
  try {assert.equal(new Set([...document.querySelectorAll('input')].map(input=>input.name)).size,4);}
  finally {state.app.unmount();}
});
