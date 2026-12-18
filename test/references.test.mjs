import assert from 'node:assert/strict';
import { test } from 'node:test';
import { JSDOM } from 'jsdom';
import { parseContent, plainText, channelPresentation, safeAvatar, defaultAvatar, roleColor } from '../src/parser.js';
const dom = new JSDOM('<div id="root"></div>', { url: 'https://portal.invalid' });
for (const name of ['window', 'document', 'HTMLElement', 'Element', 'SVGElement', 'Node', 'Document', 'DocumentFragment', 'customElements', 'CSSStyleSheet', 'Event', 'EventTarget', 'CustomEvent']) {
  if (dom.window[name]) globalThis[name] = dom.window[name];
}
const { createApp, h, nextTick } = await import('vue');
const { createMetadataClient, DiscordReferences, DiscordReference, DiscordContent } = await import('../src/index.js');

test('native syntax, legacy opt-in, code, escaping and link destinations', () => {
  const parsed = parseContent('Hi <@123> <@!456> <@&789> <#321> @654 987 ` <@111> ` \\<@222> [link](https://example.com/<@333>)', { legacy: true });
  assert.deepEqual(parsed.references.map(item => [item.kind, item.id]), [['user','123'],['user','456'],['role','789'],['channel','321'],['user','654']]);
  assert.equal(parseContent('Hi @123').references.length, 0);
  assert.equal(parseContent('123').references.length, 0);
  assert.equal(channelPresentation(2), 'voice');
  assert.equal(channelPresentation(11), 'thread');
  assert.equal(channelPresentation(15), 'forum');
  assert.equal(channelPresentation(999), 'channel');
  assert.notEqual(roleColor('#57f287', true), '#57f287');
  assert.equal(roleColor('#57f287', false), '#57f287');
});
test('plain notifications use RSI/cache substitutions and remain text', () => {
  assert.equal(plainText('Hi <@123> <#456>', () => ({ name: 'Channel' }), { 123: 'RSI' }), 'Hi @RSI #Channel');
  assert.equal(plainText('<@123>', () => undefined), '@123');
  assert.equal(safeAvatar('javascript:alert(1)'), undefined);
  assert.equal(safeAvatar('https://evil.invalid/avatar.png'), undefined);
  assert.match(defaultAvatar('18446744073709551615'), /avatars\/[0-5]\.png$/);
});
test('deduplicates and bounds batches while rendering inert metadata and avatar fallback', async () => {
  const batches = [];
  const client = createMetadataClient(async references => {
    batches.push(references);
    return references.map(reference => ({ reference, status: 'resolved', name: '<img src=x onerror=alert(1)>', avatarUrl: 'https://evil.invalid/avatar.png', channelType: 2 }));
  }, '456');
  await Promise.all(Array.from({ length: 205 }, (_, i) => client.load({ kind: 'user', id: String(i + 1) })));
  assert.deepEqual(batches.map(batch => batch.length), [100, 100, 5]);
  const before = batches.length;
  await client.load({ kind: 'user', id: '1' });
  assert.equal(batches.length, before);
  const app = createApp({ render: () => h('div', [h(DiscordReference, { kind: 'user', id: '1', avatar: true, lightTheme: true }), h(DiscordContent, { text: '**Hello** <#2> <script>alert(1)</script>' })]) });
  app.use(DiscordReferences, { client, guildId: '456', link: url => url, labels: { loading: () => 'Loading', unavailable: () => 'Unavailable' } });
  app.mount('#root');
  await nextTick();
  await customElements.whenDefined('discord-mention');
  const root = document.querySelector('#root');
  assert.equal(root.querySelector('discord-mention').lightTheme, true);
  assert.equal(root.querySelectorAll('script').length, 0);
  assert.equal(root.querySelectorAll('img[onerror]').length, 0);
  assert.match(root.textContent, /<img src=x onerror=alert\(1\)>/);
  const image = root.querySelector('img');
  assert.match(image.src, /cdn.discordapp.com/);
  image.dispatchEvent(new dom.window.Event('error')); await nextTick();
  image.dispatchEvent(new dom.window.Event('error')); await nextTick();
  assert.match(image.src, /^data:image\/svg/);
  app.unmount();
});
