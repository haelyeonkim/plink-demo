import type { PriceData } from './artworkPrice';
export interface ProtectedLink {
  id: number;
  shortCode: string;
  /** Null when the link opens a document written here instead of an address. */
  originalUrl: string | null;
  contentId: number | null;
  contentTitle: string | null;
  /** SELECTION: the link's own snapshot of chosen artworks, which it cannot be moved off. */
  contentKind?: string | null;
  title: string | null;
  hasPassword: boolean;
  expiresAt: string | null;
  recipientNames: string | null;
  maxViews: number;
  viewCount: number;
  createdAt: string;
  /** How many people this link was issued to, and how many have registered. */
  recipientCount: number;
  claimedCount: number;
}

/** One person's address under a link: issued to an email, which the passkey binds to. */
export interface LinkRecipient {
  id: number;
  shortCode: string;
  /** Full address to hand out: https://host/s/{issuer}/{code}. */
  url: string;
  email: string | null;
  label: string | null;
  status: string;
  revoked: boolean;
  claimed: boolean;
  holderEmail: string | null;
  viewCount: number;
  createdAt: string;
  claimedAt: string | null;
  /** Set on the issue response: EMAIL when the address was mailed, LINK when not. */
  deliveredVia?: string;
  /** Asked to mail it, and the mail did not go. */
  mailFailed?: boolean;
}

export type Rsvp = 'ATTENDING' | 'DECLINED';
export type Admission = 'FIRST_COME' | 'LOTTERY';

/** An event its owner invites people to, standing on its own. */
export interface Invitation {
  eventTitle: string;
  startsAt: string | null;
  place: string | null;
  message: string | null;
  replyBy: string | null;
  duration: string | null;
  fee: string | null;
  /** How places are given: first come, or by draw. */
  admission: 'FIRST_COME' | 'LOTTERY' | null;
  /** Notes for the guest, one per entry. */
  notices: string[];
  /** Who to ask: a phone number or an email, shown at the foot of the invitation. */
  contact: string | null;
  /** How many guests it takes, or null for no limit. */
  capacity: number | null;
  /** Whether answers are still taken. */
  open: boolean;
}

/** The invitation as its owner edits it, with the link that goes along as material. */
export interface OwnedInvitation extends Invitation {
  id: number;
  linkId: number | null;
  linkTitle: string | null;
  linkExpired: boolean;
  updatedAt?: string;
  /** The ticket event its confirmed guests are issued entry tickets for. */
  ticketSessionId?: number | null;
  ticketSessionName?: string | null;
}

export type Standing = 'CONFIRMED' | 'WAITLIST';

/** What a guest sees of the invitation, with their own answer. */
export interface RecipientInvitation extends Invitation {
  rsvp: Rsvp | null;
  rsvpAt: string | null;
  /** First-come with a capacity only: places still free, and where this guest stands. */
  seatsLeft?: number;
  standing?: Standing | null;
  waitlistPosition?: number | null;
  /** Their own address on the material, when a link goes along. */
  material?: { title: string | null; url: string; available: boolean } | null;
  /** Their entry ticket, once the organiser has issued one: where it opens, and whether it is registered. */
  ticket?: { url: string; claimed: boolean } | null | null;
}

/** One person invited, as the console lists them. */
export interface InvitationGuest {
  id: number;
  email: string;
  label: string | null;
  url: string;
  revoked: boolean;
  claimed: boolean;
  openedAt: string | null;
  rsvp: Rsvp | null;
  rsvpAt: string | null;
  hasMaterial: boolean;
  standing?: Standing | null;
  standingPosition?: number | null;
  /** Their entry ticket: issued, registered, or switched off; null before one is issued. */
  ticket?: 'ISSUED' | 'BOUND' | 'REVOKED' | null;
  /** Set on the add response. */
  deliveredVia?: string;
  mailFailed?: boolean;
  materialSkipped?: boolean;
}

export interface InvitationDetail {
  invitation: OwnedInvitation;
  guests: InvitationGuest[];
}

/** One invitation in the console's list, with its recipients' answers counted. */
export interface InvitationSummary {
  id: number;
  linkId: number | null;
  linkTitle: string | null;
  eventTitle: string;
  startsAt: string | null;
  place: string | null;
  replyBy: string | null;
  guests: number;
  attending: number;
  declined: number;
  pending: number;
  admission: 'FIRST_COME' | 'LOTTERY' | null;
  capacity: number | null;
  /** First-come with a capacity only. */
  confirmed?: number;
  waitlist?: number;
}

export interface InvitationRequest {
  eventTitle: string;
  startsAt: string | null;
  place: string;
  message: string;
  replyBy: string | null;
  duration: string;
  fee: string;
  admission: 'FIRST_COME' | 'LOTTERY' | null;
  notices: string[];
  contact: string;
  capacity: number | null;
  /** The link that goes along as material, or null. */
  linkId: number | null;
  /** On a change: mail everyone still invited what changed. */
  notifyGuests?: boolean;
}

/** A saved change, with what telling the guests came to. */
export interface SavedInvitation extends OwnedInvitation {
  changed?: boolean;
  notified?: number;
  notifyFailed?: number;
}

export interface LinkDetail extends ProtectedLink {
  views: LinkViewRecord[];
  recipients: LinkRecipient[];
}

export interface LinkViewRecord {
  viewerName: string | null;
  viewedAt: string;
  /** INITIAL_OPEN: the address was opened. PASSKEY_AUTHENTICATED: it was proven. */
  eventType?: string;
}

export interface AccessInfo {
  shortCode: string;
  title: string | null;
  hasPassword: boolean;
  claimed: boolean;
  expired: boolean;
  exhausted: boolean;
  /** Masked form of the address this was issued to, e.g. k***@example.com. */
  issuedTo: string | null;
  /** The account that issued it, and the canonical path it lives at. */
  issuer: string | null;
  path: string;
  /** Whether the visitor still has to prove which address this was sent to. */
  /** For an unclaimed link, which way to offer first; only a hint, the passkey decides. */
  suggest?: 'new' | 'existing';
  /** The material of an invitation this browser's passkey just opened: no second ceremony. */
  granted?: boolean;
  expiresAt?: string | null;
  maxViews?: number;
  viewCount?: number;
}

export interface CreateLinkRequest {
  /** One of the two: an address elsewhere, or a document written here. */
  originalUrl?: string;
  contentId?: number;
  title?: string;
  password?: string;
  expiresAt?: string;
  maxViews?: number;
}

/** A document written in the studio, which a link can point at. */
export interface ContentSummary {
  id: number;
  title: string;
  kind: string;
  linkCount: number;
  updatedAt: string | null;
  sourceType: 'MANUAL' | 'URL' | 'PDF' | 'SELECTION';
  sourceRef: string | null;
  sourceImportedAt: string | null;
}

export interface ContentDocument extends ContentSummary {
  body: ExhibitionBody;
}

export interface ExhibitionBody {
  intro?: string;
  columns?: '1' | '2';
  /** One row per work; the studio decides the keys, the reader renders what it finds. */
  artworks?: Array<Record<string, string>>;
}

/** A parsed draft is deliberately not persisted until the operator reviews it. */
export interface ContentImportResult {
  id: number;
  title: string;
  body: ExhibitionBody;
  artworkCount: number;
  warnings: string[];
  sourceType: 'URL' | 'PDF';
  /** Original URL (legacy rows may contain a SHA-256); base filename for PDF imports. */
  sourceRef: string;
}

/** One reusable work saved from an authored or imported content document. */
export interface ArtworkRecord extends PriceData {
  id: number;
  sourceContentId: number;
  saleStatus: 'hold' | 'sold' | null;
  image: string;
  artist: string;
  title: string;
  year: string;
  medium: string;
  width: string;
  height: string;
  depth: string;
  unit: string;
  description: string;
  price: string;
}

export interface ArtworkDeliveryRequest {
  artworkIds: number[];
  email?: string;
  label?: string;
  title?: string;
  password?: string;
  expiresAt?: string;
  maxViews?: number;
  notify: boolean;
}

export interface ArtworkDelivery extends ProtectedLink {
  recipient?: LinkRecipient;
}
