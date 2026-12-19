import type { Ref } from 'vue';
export type OutgoingMessage<T> = T & { id: string; created: Date; updated: Date; local: true; error: boolean; sendError?: string };
export function useChatOutbox<T, R>(options: {
  scope(): string;
  send(draft: T): Promise<R>;
  onDelivered(message: R): void;
  failure(error: unknown): string;
}): { messages: Ref<OutgoingMessage<T>[]>; send(draft: T): Promise<void>; retry(id: string): Promise<void> };
