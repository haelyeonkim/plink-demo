import { mutate } from '@shared/auth';
import type { ClaimChoice } from '@shared/passkeyClaim';
import type {
  ProtectedLink, LinkDetail, AccessInfo, CreateLinkRequest, LinkRecipient,
  ContentSummary, ContentDocument, ExhibitionBody, ContentImportResult, ArtworkRecord,
  ArtworkDeliveryRequest, ArtworkDelivery, InvitationSummary, InvitationDetail, InvitationGuest, InvitationRequest,
  OwnedInvitation, RecipientInvitation, Rsvp, SavedInvitation,
} from './types';

const BASE = '/api/links';

export async function fetchLinks(): Promise<ProtectedLink[]> {
  const res = await fetch(BASE);
  if (!res.ok) throw new Error('Failed to fetch links');
  return res.json();
}

export async function fetchLink(id: number): Promise<LinkDetail> {
  const res = await fetch(`${BASE}/${id}`);
  if (!res.ok) throw new Error('Link not found');
  return res.json();
}

export async function createLink(req: CreateLinkRequest): Promise<ProtectedLink> {
  const res = await mutate(BASE, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(req),
  });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error(data.error || '링크를 만들지 못했어요.');
  }
  return res.json();
}

export async function deleteLink(id: number): Promise<void> {
  const res = await mutate(`${BASE}/${id}`, { method: 'DELETE' });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error(data.error || '링크를 지우지 못했어요.');
  }
}

/** Issues one more address under a link, to one more person. */
export async function issueRecipient(linkId: number, email: string, label: string, notify: boolean)
    : Promise<LinkRecipient> {
  const res = await mutate(`${BASE}/${linkId}/recipients`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, label, notify }),
  });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error(data.error || '수신자를 발급하지 못했습니다.');
  }
  return res.json();
}

export async function setRecipientRevoked(linkId: number, recipientId: number, revoked: boolean)
    : Promise<LinkRecipient> {
  const res = await mutate(`${BASE}/${linkId}/recipients/${recipientId}/status`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ revoked }),
  });
  if (!res.ok) throw new Error('수신자 상태를 바꾸지 못했습니다.');
  return res.json();
}

export async function deleteRecipient(linkId: number, recipientId: number): Promise<void> {
  const res = await mutate(`${BASE}/${linkId}/recipients/${recipientId}`, { method: 'DELETE' });
  if (!res.ok) throw new Error('수신자를 삭제하지 못했습니다.');
}

export async function accessLink(shortCode: string, slug?: string): Promise<AccessInfo> {
  const res = await fetch(slug ? `${BASE}/s/${slug}/${shortCode}` : `${BASE}/s/${shortCode}`);
  if (!res.ok) throw new Error('Link not found');
  return res.json();
}

/** Documents written here, which a protected link can point at. */
export async function fetchContents(): Promise<ContentSummary[]> {
  const res = await fetch('/api/contents');
  if (!res.ok) throw new Error('콘텐츠를 불러오지 못했어요.');
  return res.json();
}

export async function fetchContent(id: number): Promise<ContentDocument> {
  const res = await fetch(`/api/contents/${id}`);
  if (!res.ok) throw new Error('콘텐츠를 불러오지 못했어요.');
  return res.json();
}

export async function saveContent(
  id: number | null, title: string, body: ExhibitionBody,
  sourceType: 'MANUAL' | 'URL' | 'PDF' = 'MANUAL', sourceRef: string | null = null,
): Promise<ContentDocument> {
  const res = await mutate(id ? `/api/contents/${id}` : '/api/contents', {
    method: id ? 'PUT' : 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ title, body, sourceType, sourceRef }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || '콘텐츠를 저장하지 못했어요.');
  return data;
}

export async function deleteContent(id: number): Promise<void> {
  const res = await mutate(`/api/contents/${id}`, { method: 'DELETE' });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error(data.error || '콘텐츠를 삭제하지 못했어요.');
  }
}

export async function importContentUrl(url: string): Promise<ContentImportResult> {
  const res = await mutate('/api/contents/import/url', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ url }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || '웹페이지에서 작품을 가져오지 못했어요.');
  return data;
}

export async function importContentPdf(file: File): Promise<ContentImportResult> {
  if (file.size > 100 * 1024 * 1024) {
    throw new Error('PDF는 100MB 이하로 줄여서 다시 올려 주세요.');
  }
  const body = new FormData();
  body.append('file', file);
  const res = await mutate('/api/contents/import/pdf', { method: 'POST', body });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401) throw new Error('로그인이 만료됐어요. 다시 로그인해 주세요.');
  if (res.status === 413) throw new Error('파일 업로드 용량을 초과했어요. PDF는 100MB 이하로 줄여서 다시 올려 주세요.');
  if (!res.ok) throw new Error(data.error || 'PDF에서 작품을 가져오지 못했어요.');
  return data;
}

export async function uploadContentImage(file: File): Promise<{ url: string; name: string }> {
  const body = new FormData();
  body.append('file', file);
  const res = await mutate('/api/contents/images', { method: 'POST', body });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || '이미지를 업로드하지 못했어요.');
  return data;
}

export async function fetchArtworks(): Promise<ArtworkRecord[]> {
  const res = await fetch('/api/contents/artworks');
  if (!res.ok) throw new Error('작품 목록을 불러오지 못했어요.');
  return res.json();
}

/**
 * A deadline input's wall-clock value as an instant. The input speaks the operator's own
 * zone and the server is not in it, so the offset has to travel with the time.
 */
export function deadlineInstant(value: string): string | null {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

export async function createArtworkDelivery(request: ArtworkDeliveryRequest): Promise<ArtworkDelivery> {
  const res = await mutate('/api/links/artworks', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(request),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || '작품 링크를 만들지 못했어요.');
  return data;
}

/** Reads the server's reason, or says the given one. */
async function reason(res: Response, fallback: string): Promise<Error> {
  const data = await res.json().catch(() => ({}));
  return new Error(data.error || data.message || fallback);
}

const INVITES = `${BASE}/invitations`;

export async function fetchInvitations(): Promise<InvitationSummary[]> {
  const res = await fetch(INVITES);
  if (!res.ok) throw new Error('초대 목록을 불러오지 못했어요.');
  return res.json();
}

export async function fetchInvitation(id: number): Promise<InvitationDetail> {
  const res = await fetch(`${INVITES}/${id}`);
  if (!res.ok) throw await reason(res, '초대장을 불러오지 못했어요.');
  return res.json();
}

/** Writes a new invitation, or changes the one with this id. */
export async function saveInvitation(id: number | null, req: InvitationRequest): Promise<SavedInvitation> {
  const res = await mutate(id == null ? INVITES : `${INVITES}/${id}`, {
    method: id == null ? 'POST' : 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(req),
  });
  if (!res.ok) throw await reason(res, '초대장을 저장하지 못했어요.');
  return res.json();
}

export async function deleteInvitation(id: number): Promise<void> {
  const res = await mutate(`${INVITES}/${id}`, { method: 'DELETE' });
  if (!res.ok) throw await reason(res, '초대장을 삭제하지 못했어요.');
}

export async function addGuest(id: number, email: string, label: string, notify: boolean): Promise<InvitationGuest> {
  const res = await mutate(`${INVITES}/${id}/guests`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, label, notify }),
  });
  if (!res.ok) throw await reason(res, '받는 분을 추가하지 못했어요.');
  return res.json();
}

export async function setGuestRevoked(id: number, guestId: number, revoked: boolean): Promise<InvitationGuest> {
  const res = await mutate(`${INVITES}/${id}/guests/${guestId}/status`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ revoked }),
  });
  if (!res.ok) throw await reason(res, '상태를 바꾸지 못했어요.');
  return res.json();
}

export async function resendGuest(id: number, guestId: number): Promise<boolean> {
  const res = await mutate(`${INVITES}/${id}/guests/${guestId}/resend`, { method: 'POST' });
  if (!res.ok) throw await reason(res, '메일을 다시 보내지 못했어요.');
  return (await res.json()).delivered === true;
}

export async function deleteGuest(id: number, guestId: number): Promise<void> {
  const res = await mutate(`${INVITES}/${id}/guests/${guestId}`, { method: 'DELETE' });
  if (!res.ok) throw await reason(res, '받는 분을 지우지 못했어요.');
}

/** The guest's address on the server: by code, under the sender's segment when there is one. */
export function guestBase(code: string, slug?: string) {
  return slug ? `${BASE}/i/${encodeURIComponent(slug)}/${encodeURIComponent(code)}` : `${BASE}/i/${encodeURIComponent(code)}`;
}

export interface GuestAccessInfo {
  title: string;
  issuedTo: string | null;
  claimed: boolean;
  suggest?: ClaimChoice;
  revoked: boolean;
  issuer: string | null;
  path: string;
  /** Already opened with the guest's passkey in this browser session. */
  invitation?: RecipientInvitation;
}

export async function accessInvitation(code: string, slug?: string): Promise<GuestAccessInfo> {
  const res = await fetch(guestBase(code, slug));
  if (!res.ok) throw new Error('초대장을 찾을 수 없어요.');
  return res.json();
}

/** A guest's answer, sent from the invitation their passkey has just opened. */
export async function replyInvitation(code: string, slug: string | undefined, answer: Rsvp): Promise<RecipientInvitation> {
  const res = await mutate(`${guestBase(code, slug)}/rsvp`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ answer }),
  });
  if (!res.ok) throw await reason(res, '응답을 보내지 못했어요. 잠시 뒤 다시 시도해 주세요.');
  return res.json();
}

/** A ticket event an invitation can issue entry tickets on. */
export interface TicketEventOption { id: number; name: string; startsAt: string; testEvent?: boolean }

/** The ticket console's events; only an account that may issue tickets can read them. */
export async function fetchTicketEvents(): Promise<TicketEventOption[]> {
  const res = await fetch('/api/admin/sessions');
  if (!res.ok) throw new Error('입장 이벤트 목록을 불러오지 못했어요.');
  return res.json();
}

/** What one press of "issue tickets" came to. */
export interface TicketRun {
  sessionId: number; sessionName: string;
  issued: number; restored: number; linked: number; mailFailed: number; failed: string[];
}

/** Issues entry tickets to every confirmed guest without one, on the chosen or a new event. */
export async function issueInvitationTickets(id: number,
    req: { sessionId?: number; createEvent?: boolean; notify: boolean }): Promise<TicketRun> {
  const res = await mutate(`${INVITES}/${id}/tickets`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(req),
  });
  if (!res.ok) throw await reason(res, '입장권을 발급하지 못했어요.');
  return res.json();
}
