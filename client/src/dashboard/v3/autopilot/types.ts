// Shapes of the automatic product's API (server: src/controllers/autopilot.controller.ts).

export type Day = 'SUNDAY' | 'MONDAY' | 'TUESDAY' | 'WEDNESDAY' | 'THURSDAY' | 'FRIDAY' | 'SATURDAY';
export interface TruthService { name: string; description: string; source?: 'google' | 'customer' }
export interface TruthHours { day: Day; open: string; close: string }
export interface TruthCard {
  name: string; phone: string; website: string; address: string; city: string;
  category: string; categories: string[];
  description: string;
  services: TruthService[];
  areas: string[];
  hours: TruthHours[];
  open: boolean;
  notes: string;
  /** "הצעה קבועה לפוסטים" (README part 168): only the offer posts may state it; absent on an older server */
  postOffer?: string;
  /** Google's own link for writing a review of the listing; empty until the listing was read */
  reviewUrl?: string;
  /** 'manual' (GX-08, README part 177): typed in by hand, no Google listing yet. Absent on a card read from Google. */
  source?: 'manual';
  extraPhones?: string[];
}
export type CheckState = 'ok' | 'weak' | 'missing';
export interface ReadinessCheck { key: string; state: CheckState; required: boolean; title: string; why: string }
export interface Readiness { checks: ReadinessCheck[]; ready: boolean; done: number; total: number }
export interface Truth { card: TruthCard; readiness: Readiness; fetchedAt: string | null; approvedAt: string | null; /** the connected listing the card was read from; null for a card typed in by hand */ location?: string | null }

/** The fields the customer may change here. A save sends only the ones that changed. */
export type TruthPatch = Partial<Pick<TruthCard, 'phone' | 'website' | 'description' | 'notes' | 'areas' | 'postOffer'>> & { services?: { name: string; description: string }[]; hours?: TruthHours[] };

export type PostsMode = 'auto' | 'approve' | 'off';
export type RepliesMode = 'auto_positive' | 'approve' | 'off';
export type WebsiteMode = 'auto' | 'ask' | 'off';
/** `websiteMode` (docs/gbp-sync-spec.md): absent on a server without the Google sync, and then not offered */
export interface Automation {
  postsMode: PostsMode; repliesMode: RepliesMode; websiteMode?: WebsiteMode; consentAt: string | null; live: boolean; editWindowHours: number;
  /** "הפסקה זמנית של Pagey" (README part 177): when everything published by itself was paused; null = not paused; absent on an older server */
  pausedAt?: string | null;
}
export type AutomationPatch = { postsMode?: PostsMode; repliesMode?: RepliesMode; websiteMode?: WebsiteMode; paused?: boolean };

export interface Post {
  id: string; topic: string; body: string;
  status: 'scheduled' | 'published' | 'skipped' | 'failed';
  edited: boolean; publishAfter: string; publishedAt: string | null; createdAt: string;
  /** when it will really go out by itself (never on Shabbat or at night); absent on an older server, null once it is not waiting */
  expectedAt?: string | null;
  problem: null | 'quota_pending' | 'failed';
  /** README part 168 (absent on an older server): an offer post, and the button Google shows under the post */
  kind?: 'offer' | 'regular';
  cta?: 'CALL' | 'LEARN_MORE' | null;
  ctaUrl?: string | null;
}

export type ActivityKind = 'card_synced' | 'card_approved' | 'post_planned' | 'post_published' | 'post_skipped' | 'post_failed' | 'reply_published' | 'reply_drafted' | 'page_created' | 'business_page_set'
  | 'card_field_synced' | 'photo_added' | 'photo_removed' | 'photo_to_page';
export interface Activity { id: string; kind: ActivityKind | (string & {}); title: string; detail: string | null; createdAt: string }

/** `failed`: the status itself could not be read right now (README part 174: shown, never taken as "switched off") */
export interface GbpStatus {
  enabled: boolean; connected: boolean; needsReconnect: boolean; failed?: boolean;
  /** README part 175: Google connect is on, but closed for this account on purpose (GBP_CONNECT_ALLOWED_EMAILS) */
  connectBlocked?: boolean;
}

/** One fetch: still loading, failed (with the sentence to show), or here. */
export type Loadable<T> = { status: 'loading' } | { status: 'error'; error: string } | { status: 'ok'; data: T };

export type AutoScreen = 'card' | 'automation';

/** GET /api/seo/truth/phrases: the search-phrase pages that exist, what we offer next, and how many are left. */
export interface PhrasePage { id: string; phrase: string | null; title: string | null; url: string }
/** `why` (README part 178): the fact that backs this page, shown under its name */
export interface PhraseIdea { phrase: string; service: string; area: string; intent?: string; why?: string }
/** `needDetails` (README part 178): services the owner offers but wrote too little about for a page of their own */
export interface Phrases { hasPage: boolean; parentPublished: boolean; pages: PhrasePage[]; ideas: PhraseIdea[]; cap: number; left: number; needDetails?: Array<{ service: string }> }

/** Clicks from the Google listing in the last 30 days (GET /api/seo/gbp/stats); null when Google has nothing to give. */
export interface GoogleNumbers { calls: number; directions: number; /** times the listing was shown in Search and Maps; 0 when Google gave none */ impressions?: number }

/** "צרו לי דף נחיתה" (POST /api/seo/truth/landing): the new draft, or the page the account already has. */
export type PageStatus = 'draft' | 'published' | 'frozen';
export interface LandingResult { existing: boolean; id: string; slug: string; status: PageStatus | (string & {}) }
/** POST /api/landing/:id/publish from "הדף והחיפושים שלכם": never starts a payment. */
export type PublishState =
  | { phase: 'idle' }
  | { phase: 'busy'; id: string }
  | { phase: 'done'; id: string; slug: string; url: string }
  /** 402: the server's sentence, and the purchase lives on the page itself */
  | { phase: 'payment'; id: string; error: string }
  | { phase: 'error'; id: string; error: string };
export type PublishResult = { ok: true; slug: string; url: string } | { ok: false; needsPayment: true; error: string };
export type LandingState = { phase: 'idle' } | { phase: 'busy' } | { phase: 'done'; page: LandingResult } | { phase: 'error'; error: string };
