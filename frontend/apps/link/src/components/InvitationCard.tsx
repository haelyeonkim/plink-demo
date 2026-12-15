import { useState } from 'react';
import { replyInvitation } from '../api';
import type { RecipientInvitation, Rsvp } from '../types';
import { ADMISSION_LABEL, mapUrl } from '../invitationNotices';

/** A phone number or an email as something to tap: tel: or mailto:, or plain text otherwise. */
export function contactHref(contact: string): string | null {
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contact)) return `mailto:${contact}`;
  const digits = contact.replace(/[\s().-]/g, '');
  return /^\+?\d{7,15}$/.test(digits) ? `tel:${digits}` : null;
}

export function formatEventTime(value: string): string {
  return new Date(value).toLocaleString('ko-KR', {
    year: 'numeric', month: 'long', day: 'numeric', weekday: 'short', hour: '2-digit', minute: '2-digit',
  });
}

const ANSWERS: Array<[Rsvp, string]> = [['ATTENDING', '참석할게요'], ['DECLINED', '이번엔 어려워요']];

/**
 * The invitation, on the page the guest's passkey just opened. They answer here, and may
 * change their answer until the deadline. Material sent along opens on their own link.
 */
export default function InvitationCard({ code, slug, initial, preview = false }: {
  code: string; slug?: string; initial: RecipientInvitation;
  /** Shown to the organiser as they write it: follows what is typed, and answers nothing. */
  preview?: boolean;
}) {
  const [answered_, setInvitation] = useState(initial);
  const invitation = preview ? initial : answered_;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function answer(rsvp: Rsvp) {
    if (preview || busy || rsvp === invitation.rsvp) return;
    setBusy(true); setError('');
    try { setInvitation(await replyInvitation(code, slug, rsvp)); }
    catch (err) { setError(err instanceof Error ? err.message : '응답을 보내지 못했어요.'); }
    finally { setBusy(false); }
  }

  const answered = invitation.rsvp === 'ATTENDING'
    ? invitation.standing === 'CONFIRMED' ? '참석이 확정됐어요.'
      : invitation.standing === 'WAITLIST' ? `정원이 차서 대기 ${invitation.waitlistPosition}번째예요. 자리가 나면 차례대로 확정되고, 메일로 알려 드려요.`
      : '참석으로 알려 드렸어요.'
    : invitation.rsvp === 'DECLINED' ? '불참으로 알려 드렸어요.' : null;
  return (
    <div className={`access-card invitation-card${preview ? ' is-preview' : ''}`} aria-labelledby={preview ? undefined : 'invitation-title'}>
      <p className="secure-label">INVITATION</p>
      <h2 id={preview ? undefined : 'invitation-title'}>{invitation.eventTitle}</h2>
      {(invitation.startsAt || invitation.duration || invitation.place || invitation.fee || invitation.admission || invitation.capacity != null) && (
        <dl className="invitation-meta">
          {invitation.startsAt && <><dt>일시</dt><dd>{formatEventTime(invitation.startsAt)}</dd></>}
          {invitation.duration && <><dt>진행 시간</dt><dd>{invitation.duration}</dd></>}
          {invitation.place && <><dt>장소</dt><dd>{invitation.place}{' '}
            <a className="invitation-map" href={mapUrl(invitation.place)} target="_blank" rel="noopener noreferrer">지도 보기</a></dd></>}
          {invitation.fee && <><dt>요금</dt><dd>{invitation.fee}</dd></>}
          {invitation.admission && <><dt>참가 방식</dt><dd>{ADMISSION_LABEL[invitation.admission]}</dd></>}
          {invitation.capacity != null && <><dt>정원</dt><dd>{invitation.capacity.toLocaleString()}명
            {invitation.seatsLeft != null && <span className="invitation-seats">
              {invitation.seatsLeft > 0 ? ` · 남은 자리 ${invitation.seatsLeft}` : ' · 마감, 대기 접수 중'}</span>}</dd></>}
        </dl>
      )}
      {invitation.message && <p className="invitation-message">{invitation.message}</p>}
      {invitation.notices.length > 0 && (
        <section className="invitation-notices" aria-labelledby={preview ? undefined : 'invitation-notices-title'}>
          <h3 id={preview ? undefined : 'invitation-notices-title'}>안내 사항</h3>
          <ul>{invitation.notices.map((line, index) => <li key={index}>{line}</li>)}</ul>
        </section>
      )}
      {invitation.open ? (
        <>
          <div className="invitation-answers" role="group" aria-label="참석 여부">
            {ANSWERS.map(([value, label]) => (
              <button key={value} type="button" disabled={busy} aria-pressed={invitation.rsvp === value} tabIndex={preview ? -1 : undefined}
                className={invitation.rsvp === value ? 'btn-primary' : 'btn-secondary'}
                onClick={() => void answer(value)}>{label}</button>
            ))}
          </div>
          <p className="invitation-status" role="status">
            {preview ? '받는 분이 여기서 참석 여부를 골라요.' : answered ? `${answered} 마감 전까지는 바꿀 수 있어요.`
              : invitation.seatsLeft === 0 ? '정원이 찼어요. 참석을 누르면 대기로 올려 드려요.' : '참석 여부를 알려 주세요.'}
            {invitation.replyBy && <> 응답 마감은 {formatEventTime(invitation.replyBy)}이에요.</>}
          </p>
        </>
      ) : (
        <p className="invitation-status" role="status">응답 마감이 지났어요.{answered && ` ${answered}`}</p>
      )}
      {error && <p className="error-text" role="alert">{error}</p>}
      {invitation.material && (
        <div className="invitation-material">
          <div>
            <small>함께 보낸 자료</small>
            <strong>{invitation.material.title || '자료'}</strong>
          </div>
          {invitation.material.available
            ? <a className="btn-secondary" href={invitation.material.url} tabIndex={preview ? -1 : undefined}>자료 보기</a>
            : <span className="muted">지금은 열 수 없어요</span>}
        </div>
      )}
      {invitation.ticket && (
        <div className="invitation-material invitation-ticket">
          <div>
            <small>입장권</small>
            <strong>{invitation.ticket.claimed ? '등록한 입장권이 있어요' : '입장권이 발급됐어요'}</strong>
          </div>
          <a className="btn-primary" href={invitation.ticket.url} tabIndex={preview ? -1 : undefined}>
            {invitation.ticket.claimed ? '입장권 열기' : '입장권 받기'}</a>
        </div>
      )}
      {invitation.contact && (
        <p className="invitation-contact">문의{' '}
          {contactHref(invitation.contact) ? <a href={contactHref(invitation.contact)!}>{invitation.contact}</a> : invitation.contact}
        </p>
      )}
    </div>
  );
}
