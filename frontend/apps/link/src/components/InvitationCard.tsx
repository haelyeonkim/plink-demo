import { useState } from 'react';
import { replyInvitation } from '../api';
import type { RecipientInvitation, Rsvp } from '../types';

export function formatEventTime(value: string): string {
  return new Date(value).toLocaleString('ko-KR', {
    year: 'numeric', month: 'long', day: 'numeric', weekday: 'short', hour: '2-digit', minute: '2-digit',
  });
}

const ANSWERS: Array<[Rsvp, string]> = [['ATTENDING', '참석할게요'], ['DECLINED', '이번엔 어려워요']];

/**
 * The invitation a recipient's link carries, on the page their passkey just opened. They
 * answer here, and may change their answer until the deadline.
 */
export default function InvitationCard({ code, slug, initial }: { code: string; slug?: string; initial: RecipientInvitation }) {
  const [invitation, setInvitation] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function answer(rsvp: Rsvp) {
    if (busy || rsvp === invitation.rsvp) return;
    setBusy(true); setError('');
    try { setInvitation(await replyInvitation(code, slug, rsvp)); }
    catch (err) { setError(err instanceof Error ? err.message : '응답을 보내지 못했어요.'); }
    finally { setBusy(false); }
  }

  const answered = invitation.rsvp === 'ATTENDING' ? '참석으로 알려 드렸어요.'
    : invitation.rsvp === 'DECLINED' ? '불참으로 알려 드렸어요.' : null;
  return (
    <div className="access-card invitation-card" aria-labelledby="invitation-title">
      <p className="secure-label">INVITATION</p>
      <h2 id="invitation-title">{invitation.eventTitle}</h2>
      {(invitation.startsAt || invitation.place) && (
        <dl className="invitation-meta">
          {invitation.startsAt && <><dt>일시</dt><dd>{formatEventTime(invitation.startsAt)}</dd></>}
          {invitation.place && <><dt>장소</dt><dd>{invitation.place}</dd></>}
        </dl>
      )}
      {invitation.message && <p className="invitation-message">{invitation.message}</p>}
      {invitation.open ? (
        <>
          <div className="invitation-answers" role="group" aria-label="참석 여부">
            {ANSWERS.map(([value, label]) => (
              <button key={value} type="button" disabled={busy} aria-pressed={invitation.rsvp === value}
                className={invitation.rsvp === value ? 'btn-primary' : 'btn-secondary'}
                onClick={() => void answer(value)}>{label}</button>
            ))}
          </div>
          <p className="invitation-status" role="status">
            {answered ? `${answered} 마감 전까지는 바꿀 수 있어요.` : '참석 여부를 알려 주세요.'}
            {invitation.replyBy && <> 응답 마감은 {formatEventTime(invitation.replyBy)}이에요.</>}
          </p>
        </>
      ) : (
        <p className="invitation-status" role="status">응답 마감이 지났어요.{answered && ` ${answered}`}</p>
      )}
      {error && <p className="error-text" role="alert">{error}</p>}
    </div>
  );
}
