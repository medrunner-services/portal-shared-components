import type { ReleaseSet } from './types';

export declare function createWhatsNewSession(storageKey: string): {
  hasDismissed(id: string): boolean;
  dismiss(id: string): void;
};

export declare function createReleaseDateFormatter(locale: string, now: Date):
  (date: string | undefined) => { absolute: string; relative: string } | undefined;

export declare function resolveRecapEndpoint(reviewedVersion: string, buildVersion?: string): string;

export declare function resolveRecapVersions(release: Pick<ReleaseSet, 'from' | 'to' | 'dates'>, buildVersion?: string, buildDate?: string):
  { version: string; date: string | undefined }[];
