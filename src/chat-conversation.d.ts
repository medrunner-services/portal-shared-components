import type { Ref, ShallowRef, ComputedRef } from 'vue';
import type { ChatWindowPage, ContextMessage } from './chat-window.js';
export interface ConversationMessage extends ContextMessage { emergencyId: string; pinnedAt?: Date | string | null }
export interface ConversationEvent { id: string; created: Date | string; kind: string | number }
export interface TypingSnapshot { conversationId: string; available: boolean; generation: string; revision: number; validForMilliseconds: number; clientTyping: boolean; respondersTyping: boolean }
export interface ChatTransport {
  hub: { watchConversation(id: string, sequence: number): Promise<{ policy: { refreshMilliseconds: number; leaseMilliseconds: number }; snapshot: TypingSnapshot }>;
    reportTyping(report: { conversationId: string; sequence: number; active: boolean }): Promise<void> };
  register(receiver: { typingChanged(snapshot: TypingSnapshot): Promise<void> }): unknown;
  subscribe(observer: (event: { state: string }) => void): unknown;
  start(): Promise<void>; dispose(): Promise<void>;
}
export function useChatConversation<T extends ConversationMessage>(options: {
  scope(): { id?: string; accountId?: string; accessKey?: unknown; transcript?: boolean; active: boolean };
  transport(): ChatTransport;
  events(id: string, token?: string): Promise<{ data: ConversationEvent[]; paginationToken?: string | null }>;
  pins(id: string, token?: string): Promise<{ data: T[]; paginationToken?: string | null }>;
  message(id: string): Promise<T>; context(id: string, token?: string): Promise<ChatWindowPage<T>>;
  pin(id: string, pinned: boolean): Promise<unknown>; onMessage?(message: T): void; onError(error: unknown): void;
}): {
  events: ShallowRef<ConversationEvent[]>; pins: ShallowRef<T[]>; morePins: ComputedRef<boolean>; moreEvents: ComputedRef<boolean>; loadingPins: Ref<boolean>;
  context: ShallowRef<(ChatWindowPage<T> & { anchor: string }) | undefined>; typing: ShallowRef<TypingSnapshot | undefined>;
  reply: ShallowRef<T | undefined>; pending: Ref<Set<string>>;
  stop(): void; activity(text: string): void; clear(): void; refresh(): Promise<void>;
  loadPins(older?: boolean): Promise<void>; loadEvents(older?: boolean): Promise<void>; messageChanged(id: string): Promise<void>; pin(message: T): Promise<void>;
  source(id: string): Promise<boolean>; page(direction: 'older' | 'newer'): Promise<void>; latest(): void;
};
