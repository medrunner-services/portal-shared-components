import type { ChatTimestamp } from './chat.js';
export interface ContextMessage { id: string; created: ChatTimestamp; deleted?: boolean | null; senderRsiHandle?: string | null; contents: string; replyToMessageId?: string | null; replyPreview?: unknown }
export interface ChatWindowPage<T> { data: T[]; olderToken?: string | null; newerToken?: string | null }
export function createChatWindow<T extends ContextMessage>(read: (id: string, token?: string) => Promise<ChatWindowPage<T>>, changed?: (state: (ChatWindowPage<T> & { anchor: string }) | undefined) => void): {
  readonly current: (ChatWindowPage<T> & { anchor: string }) | undefined;
  clear(): void; open(id: string): Promise<boolean>; page(direction: 'older' | 'newer'): Promise<void>; update(message: T): void;
};

export function updateMessageReferences<T extends { id?: string | null; replyToMessageId?: string | null; contents?: string | null; deleted?: boolean | null; senderRsiHandle?: string | null }>(items: T[], message: T): T[];
