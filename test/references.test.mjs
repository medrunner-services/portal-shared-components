import assert from 'node:assert/strict';
import { test } from 'node:test';
import { JSDOM } from 'jsdom';
import { parseContent, plainText, channelPresentation, safeAvatar, defaultAvatar, roleColor, roleTint } from '../src/parser.js';
const dom = new JSDOM('<div id="root"></div>', { url: 'https://portal.invalid' });
for (const name of ['window', 'document', 'HTMLElement', 'Element', 'SVGElement', 'Node', 'Document', 'DocumentFragment', 'customElements', 'CSSStyleSheet', 'Event', 'EventTarget', 'CustomEvent']) {
  if (dom.window[name]) globalThis[name] = dom.window[name];
}
const { createApp, h, nextTick, ref } = await import('vue');
const { createMetadataClient, DiscordReferences, DiscordReference, DiscordContent } = await import('../src/index.js');

test('known primed identity renders immediately while native components prepare', async () => {
  const client = createMetadataClient(async () => { throw new Error('Primed identity should not fetch'); }, '456');
  client.prime([{ reference: { kind: 'role', id: '123' }, status: 'resolved', name: 'Logistics Staff Specialist', color: '#71368A' }]);
  const root = document.createElement('div'); document.body.append(root);
  const app = createApp({ render: () => h(DiscordReference, { kind: 'role', id: '123', hideId: true }) });
  app.use(DiscordReferences, { client, guildId: '456', link: url => url, labels: { loading: () => 'Loading', unavailable: () => 'Unavailable' } });
  app.mount(root);
  assert.match(root.textContent, /Logistics Staff Specialist/);
  assert.equal(root.querySelector('.discord-reference-skeleton'), null);
  await nextTick(); app.unmount(); root.remove();
});

test('guild-aware bounded priming preserves fresher metadata and defeats older pending replies', async () => {
  let instant = 100, resolve;
  const guild = ref('456');
  const client = createMetadataClient(() => new Promise(done => { resolve = done; }), guild, { now: () => instant, freshMs: 10 });
  const reference = { kind: 'role', id: '123' };
  const pending = client.load(reference);
  await new Promise(done => setTimeout(done, 2));
  client.prime([{ reference, status: 'resolved', name: 'Known selection' }]);
  resolve([{ reference: { ...reference, guildId: '456' }, status: 'resolved', name: 'Older reply' }]);
  assert.equal((await pending).name, 'Known selection');
  client.prime([{ reference, status: 'resolved', name: 'Older search' }]);
  assert.equal(client.peek(reference).name, 'Known selection');
  client.prime([{ reference: { ...reference, guildId: '789' }, status: 'resolved', name: 'Wrong guild' }]);
  assert.equal(client.peek(reference).name, 'Known selection');
  instant += 11;
  client.prime([{ reference, status: 'resolved', name: 'Refreshed search' }]);
  assert.equal(client.peek(reference).name, 'Refreshed search');
  guild.value = '789';
  assert.equal(client.peek(reference), undefined);
  assert.throws(() => client.prime(Array(101).fill({ reference, status: 'resolved' })), RangeError);
});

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
  assert.equal(roleColor('#ffffff', false), '#ffffff');
});

test('role colours pass 4.5:1 on exact-color default and hover fills in both themes', () => {
  const channels = color => color.slice(1).match(/../g).map(value => Number.parseInt(value, 16));
  const luminance = rgb => rgb.reduce((sum, channel, index) => {
    const normalized = channel / 255;
    return sum + (normalized <= 0.04045 ? normalized / 12.92 : ((normalized + 0.055) / 1.055) ** 2.4) * [0.2126, 0.7152, 0.0722][index];
  }, 0);
  for (const light of [false, true]) for (const red of [0, 64, 128, 192, 255]) for (const green of [0, 64, 128, 192, 255]) for (const blue of [0, 64, 128, 192, 255]) {
    const source = '#' + [red, green, blue].map(value => value.toString(16).padStart(2, '0')).join('');
    const foreground = luminance(channels(roleColor(source, light)));
    for (const hover of [false, true]) {
      const fill = roleTint(source, light, hover);
      const background = luminance(channels(fill));
      assert.ok((Math.max(foreground, background) + 0.05) / (Math.min(foreground, background) + 0.05) >= 4.5, `${source} in ${light ? 'light' : 'dark'} ${hover ? 'hover' : 'default'}`);
    }
  }
  assert.equal(roleColor('#F1C40F', false), '#F1C40F');
  assert.equal(roleColor('#71368A', true), '#71368A');
  assert.equal(roleColor('#000000', true), '#000000');
  assert.notEqual(roleColor('#000000', false), '#000000');
  assert.equal(roleColor('invalid', false), undefined);
  assert.equal(roleTint(null), undefined);
  assert.equal(roleTint('#e74c3c', false), '#352b36');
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
  await import('@skyra/discord-components-core/discord-mention.js');
  await nextTick();
  const root = document.querySelector('#root');
  assert.equal(root.querySelector('discord-mention').lightTheme, true);
  assert.equal(root.querySelectorAll('script').length, 0);
  assert.equal(root.querySelectorAll('img[onerror]').length, 0);
  assert.match(root.textContent, /<img src=x onerror=alert\(1\)>/);
  const image = root.querySelector('img');
  assert.match(image.src, /cdn.discordapp.com/);
  image.dispatchEvent(new dom.window.Event('error')); await nextTick();
  image.dispatchEvent(new dom.window.Event('error')); await nextTick();
  assert.equal(root.querySelector('img'), null);
  assert.ok(root.querySelector('svg.discord-reference-avatar'));
  app.unmount();
});

test('one mount turn aggregates references across content and explicit components and remounts reuse cache', async () => {
  const batches = [];
  const client = createMetadataClient(async references => { batches.push(references); return references.map(reference => ({reference,status:'resolved',name:'Cached'})); }, '456');
  const root = document.createElement('div'); document.body.append(root);
  const mount = () => {
    const app = createApp({render:()=>h('div',[h(DiscordContent,{text:'<@123> <#234>'}),h(DiscordContent,{text:'<@123> <@&345>'}),h(DiscordReference,{kind:'user',id:'123'})])});
    app.use(DiscordReferences,{client,guildId:'456',link:url=>url,labels:{loading:()=> 'Loading',unavailable:()=> 'Unavailable'}}); app.mount(root);return app;
  };
  let app = mount(); await new Promise(resolve=>setTimeout(resolve,10)); await nextTick();
  assert.equal(batches.length,1); assert.equal(batches[0].length,3); assert.ok(!root.textContent.includes('Loading'));
  app.unmount(); app=mount(); await new Promise(resolve=>setTimeout(resolve,10));
  assert.equal(batches.length,1);app.unmount();root.remove();
});

test('mounted channel references use the guild as soon as it becomes available', async () => {
  const guildId = ref();
  const channel = { kind: 'channel', id: '123' };
  const explicitChannel = { kind: 'channel', id: '234', guildId: '789' };
  const client = createMetadataClient(async references => references.map(reference => ({
    reference, status: 'resolved', name: reference.guildId ? 'Voice channel' : 'Channel',
  })), guildId);
  const root = document.createElement('div');
  document.body.append(root);
  const app = createApp({ render: () => h('div', [
    h('p', 'Portal is mounted'),
    h(DiscordContent, { text: '<#123>' }),
    h(DiscordReference, explicitChannel),
  ]) });
  app.use(DiscordReferences, { client, guildId, link: url => url, labels: { loading: () => 'Loading', unavailable: () => 'Unavailable' } });
  app.mount(root);
  try {
    await customElements.whenDefined('discord-mention');
    await Promise.all([client.load(channel), client.load(explicitChannel)]);
    await nextTick();
    assert.ok(root.textContent.includes('Portal is mounted'));
    assert.equal(root.querySelector('.mr-discord-content a'), null);
    const explicitLink = root.querySelector('a[href="https://discord.com/channels/789/234"]');
    assert.ok(explicitLink);

    guildId.value = '456';
    await nextTick();
    await client.load(channel);
    await nextTick();
    assert.equal(root.querySelector('.mr-discord-content a')?.href, 'https://discord.com/channels/456/123');
    assert.equal(client.peek(channel)?.name, 'Voice channel');
    assert.equal(root.querySelector('a[href="https://discord.com/channels/789/234"]'), explicitLink);
  } finally {
    app.unmount();
    root.remove();
  }
});

test('frontend cache preserves stale success, retries transient failures and bounds retention and size', async () => {
  let instant=0, status='resolved', calls=0;
  const client=createMetadataClient(async references=>{calls++;return references.map(reference=>({reference,status,name:status==='resolved'?'Known':undefined}));},'456',{now:()=>instant,freshMs:10,retentionMs:100,missingMs:5,retryMs:2,maxEntries:2});
  const reference={kind:'user',id:'123'};
  await Promise.all([client.load(reference),client.load(reference)]);assert.equal(calls,1);
  instant=11;status='unavailable';const pending=client.load(reference);assert.equal(client.peek(reference).name,'Known');await pending;
  assert.equal(client.peek(reference).name,'Known');await client.load(reference);assert.equal(calls,2);
  instant=14;status='missing';await client.load(reference);assert.equal(client.peek(reference).status,'missing');
  instant=20;assert.equal(client.peek(reference),undefined);status='resolved';await client.load(reference);
  await client.load({kind:'user',id:'234'});await client.load({kind:'user',id:'345'});assert.equal(client.peek(reference),undefined);
  instant=121;assert.equal(client.peek({kind:'user',id:'345'}),undefined);
});

test('expired negative cache renders an unavailable fallback rather than a stuck loading state', async () => {
  let instant=0;
  const client=createMetadataClient(async references=>references.map(reference=>({reference,status:'unavailable'})),'456',{now:()=>instant,retryMs:2});
  const light=(await import('vue')).ref(false),root=document.createElement('div');document.body.append(root);
  const app=createApp({render:()=>h(DiscordReference,{kind:'user',id:'123',lightTheme:light.value})});
  app.use(DiscordReferences,{client,guildId:'456',link:url=>url,labels:{loading:()=> 'Loading',unavailable:()=> 'Unavailable'}});app.mount(root);
  await new Promise(resolve=>setTimeout(resolve,10));await nextTick();
  instant=3;light.value=true;await nextTick();
  assert.ok(root.textContent.includes('Unavailable'));assert.equal(root.querySelector('.discord-reference').getAttribute('aria-busy'),'false');
  app.unmount();root.remove();
});

test('cold references show accessible skeletons with avatars only in requested user placements', async () => {
  let finish;
  const client = createMetadataClient(references => new Promise(resolve => { finish = () => resolve(references.map(reference => ({ reference, status: 'resolved', name: 'Medic' }))); }), '456');
  const root = document.createElement('div'); document.body.append(root);
  const references = [{ kind: 'user', id: '123' }, { kind: 'user', id: '234', avatar: true }, { kind: 'channel', id: '345', avatar: true }];
  const app = createApp({ render: () => h('div', references.map(reference => h(DiscordReference, reference))) });
  app.use(DiscordReferences, { client, guildId: '456', link: url => url, labels: { loading: () => 'Loading', unavailable: () => 'Unavailable' } });
  app.mount(root);
  const skeletons = [...root.querySelectorAll('.discord-reference-skeleton')];
  assert.deepEqual(skeletons.map(item => item.children.length), [1, 2, 1]);
  assert.ok(skeletons.every(item => item.getAttribute('aria-busy') === 'true' && item.getAttribute('aria-label') === 'Loading' && item.getAttribute('role') === 'status'));
  assert.equal(root.textContent, '');
  assert.equal(root.querySelectorAll('a, img, discord-mention').length, 0);
  await new Promise(resolve => setTimeout(resolve, 10));
  finish();
  await Promise.all(references.map(({ kind, id }) => client.load({ kind, id })));
  await nextTick();
  assert.equal(root.querySelectorAll('.discord-reference-skeleton').length, 0);
  assert.equal(root.querySelectorAll('discord-mention').length, 3);
  assert.equal(root.querySelectorAll('img').length, 1);
  app.unmount(); root.remove();
});

test('opt-in compact references hide IDs and expose copy through the context menu', async () => {
  const client = createMetadataClient(async references => references.map(reference => ({ reference, status: 'resolved', name: 'Medic', color: '#123456' })), '456');
  const app = createApp({ render: () => h(DiscordReference, { kind: 'role', id: '123456789012345678', navigate: false, hideId: true, idActions: { copy: 'Copy ID', copied: 'Copied', failed: 'Failed' } }) });
  app.use(DiscordReferences, { client, guildId: '456', link: value => value, labels: { loading: () => 'Loading', unavailable: () => 'Unavailable' } });
  const root = document.createElement('div'); document.body.append(root); app.mount(root);
  await new Promise(resolve => setTimeout(resolve, 20)); await nextTick();
  assert.equal(root.querySelector('.discord-reference').getAttribute('title'), null);
  assert.doesNotMatch(root.textContent, /123456789012345678/);
  const reference = root.querySelector('.discord-reference');
  reference.dispatchEvent(new dom.window.MouseEvent('contextmenu', { bubbles: true })); await nextTick();
  assert.match(document.querySelector('[role="menu"]').textContent, /123456789012345678/);
  const copied = [];
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { clipboard: { writeText: async value => copied.push(value) } } });
  document.querySelector('[role="menuitem"]').click(); await nextTick(); await nextTick();
  assert.deepEqual(copied, ['123456789012345678']);
  document.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'Escape' })); await nextTick();
  assert.equal(document.querySelector('[role="menu"]'), null);
  reference.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'F10', shiftKey: true })); await nextTick();
  assert.ok(document.querySelector('[role="menu"]'));
  app.unmount(); root.remove();
  assert.equal(document.querySelector('[role="menu"]'), null);
});

test('reference colors react to a portal theme class change without a metadata refresh', async () => {
  document.documentElement.classList.add('light-fixture');
  const client = createMetadataClient(async references => references.map(reference => ({ reference, status: 'resolved', name: 'Medic', color: '#57f287' })), '456');
  const app = createApp({ render: () => h(DiscordReference, { kind: 'role', id: '123', navigate: false }) });
  app.use(DiscordReferences, { client, guildId: '456', link: value => value, light: () => document.documentElement.classList.contains('light-fixture'), labels: { loading: () => 'Loading', unavailable: () => 'Unavailable' } });
  const root = document.createElement('div'); document.body.append(root); app.mount(root);
  await new Promise(resolve => setTimeout(resolve, 20)); await nextTick();
  assert.equal(root.querySelector('discord-mention').lightTheme, true);
  document.documentElement.classList.remove('light-fixture');
  await new Promise(resolve => setTimeout(resolve, 0)); await nextTick();
  assert.equal(root.querySelector('discord-mention').lightTheme, false);
  app.unmount(); root.remove();
});

test('reference wrapping is opt-in and container activation preserves distinct highlight semantics', async () => {
  const client = createMetadataClient(async () => [], '456');
  client.prime([{ reference: { kind: 'channel', id: '123' }, status: 'resolved', name: 'a-very-long-dispatch-channel-name', channelType: 0 }]);
  const root = document.createElement('div'); document.body.append(root);
  const wrap = ref(false), active = ref(false);
  const app = createApp({ render: () => h(DiscordReference, { kind: 'channel', id: '123', navigate: false, wrap: wrap.value, active: active.value }) });
  app.use(DiscordReferences, { client, guildId: '456', link: url => url, labels: { loading: () => 'Loading', unavailable: () => 'Unavailable' } });
  app.mount(root); await nextTick();
  assert.equal(root.querySelector('.discord-reference').dataset.wrap, 'false');
  wrap.value = true; active.value = true; await nextTick();
  assert.equal(root.querySelector('.discord-reference').dataset.wrap, 'true');
  assert.equal(root.querySelector('.mr-discord-component').dataset.active, 'true');
  assert.match(root.textContent, /a-very-long-dispatch-channel-name/);
  assert.equal(root.querySelector('a'), null);
  app.unmount(); root.remove();
});

test('built-in everyone receives one mention prefix without changing custom roles or inventing here targets', async () => {
  const { mentionLabel } = await import('../src/parser.js');
  assert.equal(mentionLabel({kind:'role',id:'123',guildId:'123'}, '@everyone'), 'everyone');
  assert.equal(mentionLabel({kind:'role',id:'456',guildId:'123'}, '@everyone'), '@everyone');
  assert.equal(mentionLabel({kind:'role',id:'456',guildId:'123'}, '@here'), '@here');
  assert.equal(plainText('<@&123>', () => ({name:'@everyone',reference:{guildId:'123'}})), '@everyone');
  assert.equal(parseContent('@here @everyone').references.length, 0);
});

test('categories use a plain folder identity rather than a channel mention', async () => {
  const { DiscordCategory } = await import('../src/index.js');
  const client = createMetadataClient(async () => [], '123');
  client.prime([{ reference:{kind:'channel',id:'456'},status:'resolved',name:'OPERATIONS',channelType:4 }]);
  const root = document.createElement('div'); document.body.append(root);
  const app = createApp({render:()=>h(DiscordCategory,{id:'456'})});
  app.use(DiscordReferences,{client,guildId:'123',link:url=>url,labels:{loading:()=> 'Loading',unavailable:()=> 'Unavailable'}});
  app.mount(root); await nextTick();
  assert.equal(root.textContent,'OPERATIONS');
  assert.equal(root.querySelector('discord-mention'),null);
  assert.equal(root.querySelector('a'),null);
  assert.ok(root.querySelector('svg'));
  app.unmount();root.remove();
});

test('all channel references share category detection, metadata hints and the identifier menu', async () => {
  const client = createMetadataClient(async () => [], '123');
  const type = ref(4), name = ref('OPERATIONS'), active = ref(false);
  const root = document.createElement('div'); document.body.append(root);
  const app = createApp({ render: () => h(DiscordReference, { kind:'channel', id:'456', channelType:type.value, name:name.value, navigate:false, hideId:true, active:active.value, idActions:{copy:'Copy ID',copied:'Copied',failed:'Failed'} }) });
  app.use(DiscordReferences,{client,guildId:'123',link:url=>url,labels:{loading:()=> 'Loading',unavailable:()=> 'Unavailable'}});
  app.mount(root); await nextTick();
  assert.equal(root.querySelector('.discord-reference-skeleton'), null);
  assert.equal(root.textContent,'OPERATIONS');
  assert.equal(root.querySelector('discord-mention'),null);
  assert.equal(root.querySelector('button'),null);
  active.value = true; await nextTick();
  assert.equal(root.querySelector('.discord-category').dataset.active,'true');
  const reference = root.querySelector('.discord-reference');
  reference.focus();
  reference.dispatchEvent(new window.KeyboardEvent('keydown',{key:'F10',shiftKey:true,bubbles:true}));
  await nextTick();
  assert.equal(document.querySelector('[role="menu"] code').textContent,'456');
  document.dispatchEvent(new window.KeyboardEvent('keydown',{key:'Escape',bubbles:true}));
  await nextTick();
  assert.equal(document.activeElement,reference);
  type.value=2; name.value='Dispatch voice'; await nextTick();
  await new Promise(resolve=>setTimeout(resolve,20)); await nextTick();
  assert.equal(root.querySelector('.discord-category'),null);
  assert.equal(root.querySelector('discord-mention').type,'voice');
  assert.match(root.textContent,/Dispatch voice/);
  app.unmount();root.remove();
});
