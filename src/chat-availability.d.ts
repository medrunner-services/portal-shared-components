import type { Ref } from 'vue';

export function useChatAvailability(scope: () => {
  accountId?: string | null;
  id?: string | null;
  open: boolean;
  window?: { serverNow?: Date | string | null; closesAt?: Date | string | null } | null;
}, refresh: () => Promise<void>): { canCompose: Readonly<Ref<boolean>>; refresh(): Promise<void> };
