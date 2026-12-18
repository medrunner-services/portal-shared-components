# Portal Discord references

Shared Vue components for Client and Staff Portals. Consumers pin this repository as a Git submodule at `ref/portal-shared-components`, include it in `pnpm-workspace.yaml`, and declare `"@medrunner/portal-shared-components": "workspace:*"`. The exports point directly to maintained source; there is no package publication or separate library build.

Clone with `--recurse-submodules`, or run `git submodule update --init --recursive` before `pnpm install --frozen-lockfile`. Within this repository, run `pnpm install --frozen-lockfile` and `pnpm test`. Update a consumer by committing a reviewed submodule revision and its pnpm lockfile changes. Keep Vue as a peer dependency so each portal uses one Vue runtime.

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

`plainText(text, client.peek, substitutions)` supports notifications without fetching or waiting. Supply existing RSI substitutions keyed by Discord ID. `createMetadataClient` batches at 100 distinct references and shares pending work; it caches up to 2,000 results for one minute. This browser cache is a presentation optimization; the API owns stale-while-revalidate and record-agnostic metadata lookup. Do not copy API credentials into the browser.

Mounted reference components register lookups with one app-scoped client. A shared macrotask scheduler collects siblings and Vue post-flush updates, deduplicates in-flight references, and sends chunks of at most 100. Re-renders and fresh-cache remounts send no requests. The in-memory cache defaults to 60-second freshness, 15-minute resolved retention, 15-second missing/unsupported caching, two-second transient-failure backoff and 2,000 entries. Stale resolved names stay visible during refresh failures. Nothing is persisted to browser storage. Optional third-argument `MetadataCacheOptions` adjusts these bounds.
