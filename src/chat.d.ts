import type { DefineComponent } from 'vue';
export type ChatTimestamp = Date | string | number;
export interface ChatMessageRow {
  kind: 'message'; id: string; created: ChatTimestamp; senderId: string; author: string; staff: boolean; contents: string;
  updated?: ChatTimestamp; edited?: boolean; deleted?: boolean; pinned?: boolean; local?: boolean; error?: boolean; sendError?: string;
  reply?: { id: string; author?: string | null; contents?: string | null; deleted: boolean };
}
export interface ChatSystemRow { kind: 'system'; id: string; created: ChatTimestamp; label: string; icon?: 'join' | 'leave' | 'alert' | 'pin' | 'edit' | 'upgrade'; tone?: 'positive' | 'negative' | 'info' | 'muted' }
export interface ChatNoticeRow { kind: 'notice'; id: string; created: ChatTimestamp; contents: string; dismissible?: boolean }
export type ChatRow = ChatMessageRow | ChatSystemRow | ChatNoticeRow;
export interface ChatAction { id: string; label: string; pending?: boolean; disabled?: boolean }
export interface ChatLabels {
  more: string; pinned: string; pins: string; morePins: string; loadMore: string; deletedSource: string;
  onlyYou: string; edited: string; readMore: string; dismiss: string; deleted: string; unread: string; latest: string; empty: string; sending?: string; sendFailed?: string; retrySend?: string;
}
export interface ChatFeedHandle { jumpTo(id: string): Promise<boolean>; latest(): void }
export const ChatActions: DefineComponent<{ actions: ChatAction[]; label: string }>;
export const ChatTypingIndicator: DefineComponent<{ label: string }>;
export const ChatFeed: DefineComponent<{
  items: ChatRow[]; pins?: ChatMessageRow[]; pinCount?: number; morePins?: boolean; loadingPins?: boolean; contextMode?: boolean;
  lightTheme?: boolean; transcript?: boolean; readOnly?: boolean; labels: ChatLabels; actions?: (message: ChatMessageRow) => ChatAction[];
  highlightId?: string; highlightName?: string; firstUnreadId?: string; unreadCount?: number;
}>;
