import { useCallback, useEffect, useState } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import { deleteInvitation, fetchInvitations, fetchLink, fetchLinks } from '../api';
import type { InvitationSummary, LinkDetail, ProtectedLink } from '../types';
import { formatEventTime } from './InvitationCard';
import { ADMISSION_LABEL } from '../invitationNotices';

/**
 * 초대 관리: the invitations this account's links carry, and how each recipient answered.
 * An invitation is put on a protected link; every address issued under that link carries
 * it, and the recipient answers on the page their passkey opens.
 */
export default function InviteAdmin() {
  const [rows, setRows] = useState<InvitationSummary[]>([]);
  const [links, setLinks] = useState<ProtectedLink[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const location = useLocation();
  const [params] = useSearchParams();
  const [notice, setNotice] = useState<string>((location.state as { notice?: string } | null)?.notice ?? '');
  /** The link whose invitation is open: the one just saved, when coming back from the editor. */
  const [selected, setSelected] = useState<number | null>(params.get('open') ? Number(params.get('open')) : null);

  const load = useCallback(async () => {
    setLoading(true); setError('');
    try {
      const [invitations, allLinks] = await Promise.all([fetchInvitations(), fetchLinks()]);
      setRows(invitations); setLinks(allLinks);
    } catch { setError('초대 목록을 불러오지 못했어요.'); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const invited = new Set(rows.map(row => row.linkId));
  const free = links.filter(link => !invited.has(link.id));

  return (
    <section className="page-section page-wide invite-admin">
      <div className="page-head">
        <h2><span aria-current="page">초대 관리</span><span className="count">{rows.length}</span></h2>
        <span className="page-actions">
          {!loading && free.length === 0
            ? <button className="btn-primary" type="button" disabled>초대장 만들기</button>
            : <Link className="btn-primary" to="/links/invites/new">초대장 만들기</Link>}
        </span>
      </div>
      <div className="picked-bar">
        <span className="picked-meta">보호 링크에 초대장을 붙이면, 받는 분이 링크를 열 때 참석 여부를 알려 줘요. 받는 분은 링크 관리에서 발급해요.</span>
      </div>
      {notice && <p className="notice-text" role="status">{notice}</p>}
      {error && <p className="error-text" role="alert">{error}</p>}

      <div className="tab-panel">
        {loading ? <p role="status">초대 목록을 불러오고 있어요.</p> : rows.length === 0 ? (
          <div className="empty-state">
            <p>{links.length === 0 ? '먼저 보호 링크를 만들어 주세요.' : '아직 만든 초대장이 없어요.'}</p>
            {links.length === 0
              ? <Link className="btn-secondary" to="/links/new">링크 추가</Link>
              : <Link className="btn-secondary" to="/links/invites/new">첫 초대장 만들기</Link>}
          </div>
        ) : (
          <ul className="entity-list">
            {rows.map(row => (
              <li key={row.linkId} className={`openable${selected === row.linkId ? ' is-open' : ''}`}>
                <button type="button" className="invite-row" aria-expanded={selected === row.linkId}
                  onClick={() => { setNotice(''); setSelected(selected === row.linkId ? null : row.linkId); }}>
                  <span className="entity-main">
                    <span className="entity-title">{row.eventTitle}</span>
                    <span className="entity-meta invite-meta">
                      <span><small>링크</small>{row.linkTitle || '제목 없는 링크'}</span>
                      {row.startsAt && <span><small>일시</small>{formatEventTime(row.startsAt)}</span>}
                      {row.place && <span><small>장소</small>{row.place}</span>}
                    </span>
                  </span>
                  <span className="invite-counts">
                    {row.confirmed != null ? <>
                      <span className="pill pill-ok">확정 {row.confirmed}/{row.capacity}</span>
                      {(row.waitlist ?? 0) > 0 && <span className="pill pill-pending">대기 {row.waitlist}</span>}
                    </> : <span className="pill pill-ok">참석 {row.attending}{row.capacity != null ? `/${row.capacity}` : ''}</span>}
                    <span className="pill pill-off">불참 {row.declined}</span>
                    <span className="pill pill-wait">미응답 {row.pending}</span>
                  </span>
                </button>
                {selected === row.linkId && (
                  <InvitationDetail linkId={row.linkId}
                    onDeleted={async () => { setNotice('초대장을 삭제했어요.'); setSelected(null); await load(); }} />
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}

/** One invitation opened: who answered what, and its details to change. */
function InvitationDetail({ linkId, onDeleted }: {
  linkId: number; onDeleted: () => Promise<void>;
}) {
  const [detail, setDetail] = useState<LinkDetail | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try { setDetail(await fetchLink(linkId)); }
    catch { setError('응답을 불러오지 못했어요.'); }
  }, [linkId]);
  useEffect(() => { void load(); }, [load]);

  async function remove() {
    if (!window.confirm('초대장을 삭제할까요? 받은 응답도 함께 지워져요.')) return;
    setBusy(true); setError('');
    try { await deleteInvitation(linkId); await onDeleted(); }
    catch (err) { setError(err instanceof Error ? err.message : '삭제하지 못했어요.'); setBusy(false); }
  }

  if (!detail) return <div className="invite-detail">{error ? <p className="error-text" role="alert">{error}</p> : <p role="status">응답을 불러오고 있어요.</p>}</div>;
  const recipients = detail.recipients.filter(recipient => !recipient.revoked);
  return (
    <div className="invite-detail">
      <div className="invite-detail-head">
        <div className="invite-info">
          {detail.invitation?.message ? <p className="invite-message">{detail.invitation.message}</p>
            : <p className="muted">안내 문구 없음</p>}
          {detail.invitation && (detail.invitation.duration || detail.invitation.fee || detail.invitation.admission || detail.invitation.capacity != null
            || detail.invitation.notices.length > 0 || detail.invitation.contact) && (
            <dl>
              {detail.invitation.duration && <><dt>진행 시간</dt><dd>{detail.invitation.duration}</dd></>}
              {detail.invitation.fee && <><dt>요금</dt><dd>{detail.invitation.fee}</dd></>}
              {detail.invitation.admission && <><dt>참가 방식</dt><dd>{ADMISSION_LABEL[detail.invitation.admission]}</dd></>}
              {detail.invitation.capacity != null && <><dt>정원</dt><dd>{detail.invitation.capacity}명</dd></>}
              {detail.invitation.notices.length > 0 && <><dt>안내 사항</dt><dd>{detail.invitation.notices.length}개</dd></>}
              {detail.invitation.contact && <><dt>문의</dt><dd>{detail.invitation.contact}</dd></>}
            </dl>
          )}
          {detail.invitation?.replyBy && <p className="muted">응답 마감 {formatEventTime(detail.invitation.replyBy)}{detail.invitation.open ? '' : ' · 마감됨'}</p>}
        </div>
        <div className="invite-tools">
          <Link className="btn-tiny" to={`/links/invites/${linkId}/edit`}>수정</Link>
          <Link className="btn-tiny" to={`/links/${linkId}?tab=issue`}>받는 분 발급</Link>
          <button className="btn-tiny btn-danger-text" type="button" disabled={busy} onClick={() => void remove()}>삭제</button>
        </div>
      </div>
      {error && <p className="error-text" role="alert">{error}</p>}
      {recipients.length === 0 ? (
        <p className="muted">아직 발급한 받는 분이 없어요. 링크 관리에서 발급하면 초대장이 함께 나가요.</p>
      ) : (
        <div className="console-table-box">
          <table className="console-table">
            <thead><tr><th>받는 분</th><th>응답</th><th>응답 시각</th></tr></thead>
            <tbody>
              {recipients.map(recipient => (
                <tr key={recipient.id}>
                  <td className="strong">{recipient.email}{recipient.label && <small className="cell-note">{recipient.label}</small>}</td>
                  <td>{recipient.rsvp === 'ATTENDING' && recipient.standing === 'CONFIRMED' ? <span className="pill pill-ok">확정 {recipient.standingPosition}번</span>
                    : recipient.rsvp === 'ATTENDING' && recipient.standing === 'WAITLIST' ? <span className="pill pill-pending">대기 {recipient.standingPosition}번</span>
                    : recipient.rsvp === 'ATTENDING' ? <span className="pill pill-ok">참석</span>
                    : recipient.rsvp === 'DECLINED' ? <span className="pill pill-off">불참</span>
                    : <span className="pill pill-wait">미응답</span>}</td>
                  <td className="muted">{recipient.rsvpAt ? formatEventTime(recipient.rsvpAt) : '-'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
