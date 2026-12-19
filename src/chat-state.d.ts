import type { ChatSystemRow } from './chat.js';
import type { ChatTimestamp, ChatRow } from './chat.js';
export const STAFF_AVATAR: string;
export const CLIENT_AVATAR: string;
export function messageTime(value: ChatTimestamp): number;
export function compareMessages(a: { created: ChatTimestamp; id: string }, b: { created: ChatTimestamp; id: string }): number;
export function conversationRows(items: ChatRow[]): Array<{ item: ChatRow; continuation: boolean }>;
export interface ReadStorage { getItem(key: string): string | null; setItem(key: string, value: string): void }
export interface UnreadState {
  enter(conversation: string, messages: ChatRow[]): string | undefined;
  unread(conversation: string, messages: ChatRow[]): ChatRow[];
  reached(conversation: string, messages: ChatRow[], visible: boolean, active: boolean): void;
}
export function createUnreadState(accountId: string, storage?: ReadStorage, maxConversations?: number): UnreadState;
export interface CompositionPolicy { refreshMilliseconds: number; leaseMilliseconds: number }
export interface CompositionClock { now(): number; setTimeout(callback: () => void, delay: number): unknown; clearTimeout(timer: unknown): void }
export interface CompositionController { activity(text: string): void; stop(): void; reconnect(): void; dispose(): void }
export function createCompositionController(report: (active: boolean) => void | Promise<void>, policy: CompositionPolicy, clock?: CompositionClock): CompositionController;
export interface ChatScrollController { update(): void; latest(): void; jump(id: string): boolean; dispose(): void }
export function createChatScroll(container: HTMLElement, content: HTMLElement, callbacks?: {
  top?(): void; viewport?(keys: string[], following: boolean): void;
}): ChatScrollController;

export function conversationEventPresentation(name: string): Pick<ChatSystemRow, 'icon' | 'tone'>;

export function chatTimestamp(value: ChatTimestamp, now?: number, locale?: string, absoluteLabel?: string): string;
