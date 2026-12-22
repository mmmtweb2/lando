import type { ReactNode } from 'react';
import type { LeadFeedItem, LeadsSummary } from '../../components/LeadsTable';
import type { SeoOverview } from '../useSeoOverview';
import type { Autopilot } from '../v3/autopilot/useAutopilot';
import type { HomeMode } from '../v3/autopilot/mode';
import type { AccountKind } from '../shell/areas';
import type { IncludedPage } from '../shell/bridge';
import type { Product } from './ia';
import type { Route } from './routing';
import type { MeStatus } from './me';

/** One of the account's sites, as /api/landing/my-pages returns it (root pages only). */
export interface V4Page {
  id: string;
  slug: string;
  subdomain?: string | null;
  business_name: string;
  created_at: string;
  logo_url: string | null;
  status: 'draft' | 'published' | 'frozen' | null;
  published_at: string | null;
  expires_at: string | null;
  frozen_at: string | null;
  renewal_opt_out_at?: string | null;
  view_count: number | null;
  cta_click_count: number | null;
  card_refresh?: boolean;
  /** GX-06 (README part 175): when this unpublished site is deleted if nothing changes; null = it is kept (published, or the promotion product). */
  delete_at?: string | null;
  /** README part 176 (migration 067): the owner hid this site from customers ("האתר בהפסקה קצרה"); null = open */
  paused_at?: string | null;
}

/** An inquiry with the owner's "חזרתי ללקוח" mark (migration 066; null = still new). */
export type V4Lead = LeadFeedItem & { contacted_at?: string | null };

/** What the page (pages/Dashboard.tsx) hands the new dashboard: its data, and its billing flows, unchanged. */
export interface V4Props {
  email: string;
  kind: AccountKind;
  /** a team member working in someone else's account */
  member: boolean;
  /** "אתם מנהלים עכשיו את …" with a way back (team access) */
  memberNote: ReactNode | null;
  pages: V4Page[];
  dataError: boolean;
  onRetry: () => void;
  includedPage: IncludedPage | null;
  /** page credits (pages product) and the white-label flag */
  plan: { pageCredits: number; whiteLabel: boolean } | null;
  renewalPrice: number;
  renewingId: string | null;
  optOutBusyId: string | null;
  onDeletePage: (id: string, name: string) => void;
  onRenewPage: (id: string) => void;
  onToggleOptOut: (id: string, optOut: boolean) => void;
  openCredits: () => void;
  openBundles: () => void;
  onLogout: () => void;
  /** the first-visit cards ("איך זה עובד") */
  onIntro: () => void;
  /** team access: the account switcher, when this person can open another account */
  switcher: ReactNode | null;
  /** the existing settings content (subscription, password), as it is */
  settingsScreen: ReactNode;
  /** README part 179: "מחיקת החשבון" with its existing confirmation, shown under "עוד אפשרויות" in the settings (null for a member) */
  deleteAccount?: ReactNode | null;
  /** the existing credits content (balance, credits, white label, referral), as it is */
  creditsScreen: ReactNode;
  /** referral card (pages product) */
  referral: ReactNode | null;
  /** fixed overlays the page owns (payment notice, purchase and delete-account dialogs, intro cards, banners) */
  overlays: ReactNode;
  /** the automatic product is not open for this account: the page shows the earlier dashboard instead */
  onLegacy: () => void;
  /** a site changed on the server (e.g. "להשאיר" restarted a draft's deletion clock): patch it in the list */
  onPagePatched?: (id: string, patch: Partial<V4Page>) => void;
}

/** The promotion product's data, loaded once for every area. */
export interface SeoData {
  data: SeoOverview;
  auto: Autopilot;
  hmode: HomeMode;
  preview: boolean;
  /** the reviews cards' fetcher (the sample in the preview) */
  reviewsFetch: (input: string, init?: RequestInit) => Promise<Response>;
  pendingReplies: number;
  /** the short setup's last screen is showing ("from here we work") */
  finishing: boolean;
  endFinishing: () => void;
}

export interface V4Ctx extends V4Props {
  product: Product;
  route: Route;
  go: (r: Partial<Route> & { tab: Route['tab'] }) => void;
  /** correct the address in place (no new history entry) */
  replace: (r: Route) => void;
  seo: SeoData | null;
  leads: V4Lead[] | null;
  leadsSummary: LeadsSummary | null;
  leadsFailed: boolean;
  reloadLeads: () => void;
  setLeadContacted: (lead: V4Lead, contacted: boolean) => Promise<string | null>;
  /** the site the "האתר שלי" area is about (the chosen one, the included one, or the only one) */
  site: V4Page | null;
  /** GET /api/me/status (README part 175); null while loading or when it did not answer */
  me: MeStatus | null;
  reloadMe: () => void;
  large: boolean;
  setLarge: (on: boolean) => void;
  /** "לדשבורד הקודם" */
  toOld: () => void;
}
