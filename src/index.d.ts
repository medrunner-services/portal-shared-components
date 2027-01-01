export { createChatWindow, updateMessageReferences } from './chat-window.js';
import type { App, DefineComponent, MaybeRef } from 'vue';
export * from './chat.js';
export * from './chat-state.js';
export interface EntityReference { kind: string; id: string; guildId?: string | null }
export interface EntityResult { reference: EntityReference; status: string; name?: string | null; avatarUrl?: string | null; color?: string | null; channelType?: number | null }
export interface MetadataClient { peek(reference: EntityReference): EntityResult | undefined; load(reference: EntityReference): Promise<EntityResult | undefined>; prime(results: EntityResult[]): void }
export interface MetadataCacheOptions { freshMs?: number; retentionMs?: number; missingMs?: number; retryMs?: number; maxEntries?: number; now?: () => number }
export function createMetadataClient(resolve: (references: EntityReference[]) => Promise<EntityResult[]>, guildId?: MaybeRef<string | undefined>, options?: MetadataCacheOptions): MetadataClient;
export function referenceKey(reference: EntityReference): string;
export function parseContent(text?: string | null, options?: { legacy?: boolean; timestamp?: (seconds: number, format: string) => { label: string; title: string } }): { html: string; references: EntityReference[] };
export function plainText(text: string | null | undefined, lookup: MetadataClient['peek'], substitutions?: Record<string, string>, options?: object): string;
export function channelPresentation(type?: number | null): string;
export function safeAvatar(url?: string | null): string | undefined;
export function defaultAvatar(id: string): string;
export const DiscordCategory: DefineComponent<{id: string; name?: string; guildId?: string}>;
export const DiscordReference: DefineComponent<{kind: string; id: string; guildId?: string; name?: string; channelType?: number; avatar?: boolean; href?: string; highlight?: boolean; navigate?: boolean; hideId?: boolean; wrap?: boolean; active?: boolean; idActions?: {copy: string; copied: string; failed: string}; lightTheme?: boolean}>;
export const DiscordContent: DefineComponent<{text?: string | null; legacy?: boolean; highlightId?: string; highlightName?: string; lightTheme?: boolean; tag?: string}>;
export const DiscordReferences: { install(app: App, options: { client: MetadataClient; guildId?: MaybeRef<string | undefined>; link(url: string): string; light?(): boolean; locale?(): string; labels: {loading(): string; unavailable(): string}; timestamp?(seconds: number, format: string): {label: string; title: string} }): void };
declare module 'vue' {
  export interface GlobalComponents {
    DiscordContent: typeof DiscordContent;
    DiscordCategory: typeof DiscordCategory;
    DiscordReference: typeof DiscordReference;
  }
}

export function mentionsUser(text: string | null | undefined, id: string | null | undefined): boolean;

export function roleColor(color: string | null | undefined, light: boolean): string | undefined;
export function roleTint(color: string | null | undefined): string | undefined;
export function legacyHtmlMentions(message: string | null | undefined, senderId: string | null | undefined, user: {id?: string | null; discordId?: string | null; rsiHandle?: string | null}, substitutions?: Record<string, string>): string;
export { useChatConversation } from './chat-conversation.js';

export { useChatOutbox } from './chat-outbox.js';
export interface HistoryPresenceFilters { aar?: boolean; feedback?: boolean }
export interface HistoryPresenceLabels { filters: string; aar: string; feedback: string; any: string; present: string; missing: string }
export const HistoryPresenceFilter: DefineComponent<{ modelValue: HistoryPresenceFilters; labels: HistoryPresenceLabels }>;

export function mentionLabel(reference: EntityReference, name: string): string;
