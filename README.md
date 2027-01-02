# Portal Discord references

## Shared conversation presentation

Import `@medrunner/portal-shared-components/styles.css` once in each portal entry point. It loads the library-documented Whitney faces with fallbacks and scopes Discord typography to shared content, references and chat; code/pre retain monospace. Apply `mr-chat-composer` to the composer wrapper. PiP must copy the same stylesheet/font rules. Pass reactive `lightTheme` props or a `light` callback that reads the portal's reactive theme store; reading the document class alone does not subscribe to theme changes.

`ChatFeed` accepts discriminated `message`, `system`, and local `notice` items, plus independently loaded pin rows, translated `ChatLabels`, allowed action descriptors and optional unread position/count. Message rows use account names supplied by the portal and fixed client/staff avatars, never author metadata lookup. Colors follow theme. `conversationRows` deduplicates overlaps and groups only adjacent authors within five minutes and one local day. System rows interrupt grouping. The feed preserves row anchors through prepends and resizing and follows latest only while already at the bottom.

The component emits `action(actionId, message)`, `jump(messageId)`, `loadOlder`, `loadPins`, `viewport(rowKeys, following)`, `latest` and `dismiss(noticeId)`. Exposed `jumpTo(id)` returns whether the row was loaded; otherwise the portal uses the authorized context read, replaces/extends a contiguous window, and calls it after rendering. Never merge disconnected windows as contiguous history. Deleted reply sources show placeholders. Pin previews appear only for sources above the viewport; the pin-list button also makes pins elsewhere discoverable. A sole pin can wrap within the visible cap; multiple pins use ellipsis lines and collapsed overflow. Transcript mode suppresses local notices and mutation actions.

Use the `notice` slot for existing structured error/diagnostic presentation. The library's native ephemeral footer hard-codes English, so shared notices provide translated only-you/dismiss controls with equivalent visual treatment. Message action buttons are keyboard/touch accessible; menus return focus on Escape and disable pending actions. All authorization stays server-side.

Place `ChatTypingIndicator` directly below the form, outside `ChatFeed`. Its reserved line uses subtly animated decorative dots and a localized live status, with static reduced-motion rendering. `createCompositionController(report, serverPolicy)` accepts explicit `activity(text)` calls for input/paste/template insertion. Do not call it merely because a restored draft exists. Immediate-send templates remain immediate sends and call `stop()`. Blur, submission, scope changes, hidden documents, reconnect and disposal clear activity. The caller owns the hub sequence, session and snapshot expiry; no SDK or API credentials enter this package.

`createUnreadState(accountId, storage)` stores only bounded browser-local conversation positions. First displayed history establishes a baseline; `reached` advances only when visible and active. Call it with visible incoming rows, never the entire background cache. Own messages, local optimistic rows and system events do not count as unread. Keep the first-unread divider fixed for a visit; recompute on the next visit. Edits/pins do not move creation positions and are separate from mention relevance. Storage failure keeps in-memory state, and nothing is sent to the server.

Run `node --test test/*.test.mjs` directly for isolated package tests, or the normal workspace test command after restoring the workspace. DOM tests cover message identity/theme, local notices/transcripts, action menus, typing status, reply placeholders and scroll anchoring; controlled-clock tests cover composition and local read state.

Shared Vue components for Client and Staff Portals. Consumers pin this repository as a Git submodule at `ref/portal-shared-components`, include it in `pnpm-workspace.yaml`, and declare `"@medrunner/portal-shared-components": "workspace:*"`. The exports point directly to maintained source; there is no package publication or separate library build.

Clone with `--recurse-submodules`, or run `git submodule update --init --recursive` before `pnpm install --frozen-lockfile`. Within this repository, run `pnpm install --frozen-lockfile` and `pnpm test`. Update a consumer by committing a reviewed submodule revision and its pnpm lockfile changes. Keep Vue as a peer dependency so each portal uses one Vue runtime.

## What’s New

Consumers may pass `buildVersion` and `buildDate` (a UTC `YYYY-MM-DD` build date).
Use `to: 'current'` for a new active range, with its exact evidence endpoint in `reviewedTo`.
Its header uses the supplied build version and UTC build date; neither is authored in the
catalog. Until valid build metadata is supplied, only the baseline is displayed.
Only the active range receives build metadata. For legacy versioned endpoints, an accepted
build version on the reviewed release line can display its build date when its endpoint has no catalog date. Catalog dates take
precedence, while archived dates and all evidence versions remain fixed.

Import `WhatsNew` from `@medrunner/portal-shared-components/whats-new` in a Vue/Vite consumer.
Pass the portal's generated `catalog`, account-scoped local `storageKey`, translated `labels`, active `locale`, and an `assetUrl(path)` resolver for its Vite base path.
The component includes its styles, Profile list, first-visit dialog, archive navigation, screenshot gallery, and diagram comparison.
The dialog records the current catalog release ID in `localStorage` when shown, so it auto-opens once per release, account and browser profile. A new catalog release ID enables the next announcement; evidence or build-label updates do not. Profile can always reopen it manually. Storage failures fall back to memory for the running page.
Keep each portal's release catalog and evidence assets in that portal.
Release dates use the published calendar date for the exact label and the reader's local calendar day for the relative label.
Legacy recap pages can carry a single release version and entries marked `historical: true`. Those entries need only an ID and title and appear as plain list items.

```ts
import { createMetadataClient, DiscordReferences } from '@medrunner/portal-shared-components';
const client = createMetadataClient(async references => {
  const response = await api.discord.entities.resolve.post({ references });
  return response?.results ?? [];
}, guildId);
app.use(DiscordReferences, {
  client, guildId,
  link: url => url, // supply the portal's Discord web/app preference
  labels: { loading: () => t('discord_loading'), unavailable: () => t('discord_unavailable') },
});
```

Configure Vue/Vite's `isCustomElement` for `discord-*`. Use `<DiscordContent :text="message" legacy :highlight-id="currentDiscordId" />` for chat; omit `legacy` on other Markdown surfaces. `<DiscordReference kind="user" :id="discordId" avatar />` includes avatar fallback. Omit `avatar` for compact placements such as a report’s More information row. A channel can supply `href` to preserve an existing message-specific destination. Reference links have no underline, including on hover. The component retains title/ID information and does not change any enclosing ID copy action.

Native references are tokenized before sanitization. Code, escaped syntax and link destinations remain literal. Parsed Markdown is sanitized and mapped to controlled Vue nodes; metadata labels are text. Avatar hosts are restricted to Discord CDN hosts; failed custom/default images ultimately use a bundled SVG fallback. Cold requests show compact static skeletons with translated accessible loading labels and optional user-avatar placeholders; completed unavailable/missing requests show a typed reference with its identifier. Metadata names never replace platform chat author names or avatars.

All coloured role references share a theme-aware contrast policy.
Readable identity colours are preserved; other colours move toward black in light mode or white in dark mode until text meets 4.5:1 against the supported portal surfaces, including selected and hovered options.
The calculation includes the chip's shared translucent tint, which stays stable on hover; an inset outline supplies hover feedback.
This applies equally to default black and custom colours without role-specific rules.

`plainText(text, client.peek, substitutions)` supports notifications without fetching or waiting. Supply existing RSI substitutions keyed by Discord ID. `createMetadataClient` batches at 100 distinct references and shares pending work; it caches up to 2,000 results for one minute. This browser cache is a presentation optimization; the API owns stale-while-revalidate and record-agnostic metadata lookup. Do not copy API credentials into the browser.

Mounted reference components register lookups with one app-scoped client. A shared macrotask scheduler collects siblings and Vue post-flush updates, deduplicates in-flight references, and sends chunks of at most 100. Re-renders and fresh-cache remounts send no requests. The in-memory cache defaults to 60-second freshness, 15-minute resolved retention, 15-second missing/unsupported caching, two-second transient-failure backoff and 2,000 entries. Stale resolved names stay visible during refresh failures. Nothing is persisted to browser storage. Optional third-argument `MetadataCacheOptions` adjusts these bounds.

`createChatWindow(read, changed)` owns one contiguous source-navigation window. It
replaces the window when opening another source, pages only adjacent stable
cursors, and discards late results after scope changes or returning to live chat.
Pass message-update notifications to `update` so visible replies reflect edits and
redact deleted source contents. Keep this window separate from the live tail.

`useChatConversation` accepts injected authorized SDK reads, a transport factory,
scope/account/access getters and diagnostic callbacks. It owns event/pin paging,
source windows, per-message invalidation ordering, a single watch/report sequence,
expiring snapshots and composition lifecycle. The portal owns credentials and its
normal emergency-notification subscriptions. Each mounted surface owns exactly
one chat transport; hide, account/scope/access changes and unmount dispose it.

Document PiP adopts the existing chat DOM. Message action listeners and scroll
frames follow the current owner document. Native Discord elements use their
normal Lit rendering in the opener; adopted/new elements in PiP receive literal
local shadow styles because constructed stylesheets cannot cross documents.
This compatibility adapter is scoped to the Discord elements used by the package.


## Portal runtime diagnostics

The `./diagnostics` entry provides the shared error presentation, bounded local
records, runtime ownership filter and bootstrap fallback. `./telemetry` installs
the authenticated, analytics-consent-gated PostHog reporter. Consumers supply their
portal/version, entry-module URL, public project token/ingestion host and reactive
session accessor. Global failures require an owned script location; an extension
frame followed by a portal frame is still external. Explicit portal catch and Vue
component boundaries keep their owned failures. Unknown global failures keep the
native browser console and do not display a portal popup.

Error reports keep types, static script locations and cause types, with no
free-form messages or URL parameters. PostHog auto-exception capture, click and
pageview capture, surveys and replay are disabled; the outgoing property allowlist
also excludes SDK session-entry/referring URLs. Tests verify consent, logout,
identity, matching IDs and the sanitized payload boundary. The `./sourcemaps`
build helper supports private source-map upload and deletion from public output;
configure build-only service-account credentials separately from browser tokens.
These source-only entries require the portals' Node 26/Vite toolchain.
