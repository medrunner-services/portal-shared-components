export type ChangeKind = 'feature' | 'change' | 'fix' | 'removal';

interface Evidence {
  version: string;
  asset: string;
  width: number;
  height: number;
}

export interface ChangeNote {
  id: string;
  title: string;
  historical?: false;
  summary: readonly string[];
  images: readonly (Evidence & { alt: string })[];
  diagrams: readonly Evidence[];
}

export interface HistoricalChange {
  id: string;
  title: string;
  historical: true;
}

export interface ReleaseSet {
  id: string;
  from?: string;
  /** 'current' uses build metadata in the active header; evidence retains reviewed versions. */
  to: string;
  reviewedTo?: string;
  dates: Readonly<Record<string, string | undefined>>;
  introduction?: string;
  groups: readonly { kind: ChangeKind; heading: string; changes: readonly (ChangeNote | HistoricalChange)[] }[];
}

export interface WhatsNewCatalog {
  current: string;
  releases: readonly ReleaseSet[];
}

export interface WhatsNewLabels {
  title: string;
  readMore: string;
  close: string;
  dismiss: string;
  back: string;
  previous: string;
  next: string;
  categories: Partial<Record<ChangeKind, string>>;
}

export interface WhatsNewProps {
  announcement?: boolean;
  catalog: WhatsNewCatalog;
  storageKey: string;
  labels: WhatsNewLabels;
  locale: string;
  buildVersion?: string;
  buildDate?: string;
  assetUrl: (path: string) => string;
}
