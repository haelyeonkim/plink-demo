import { useCallback, useEffect, useState } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import BulkImport, { type ImportResult } from '@shared/components/BulkImport';
import ConfirmDialog from '@shared/components/ConfirmDialog';
import { mutate, useAuth } from '@shared/auth';
import { addGuest, deleteGuest, deleteInvitation, fetchInvitation, fetchInvitations, fetchTicketEvents, issueInvitationTickets, resendGuest, setGuestRevoked, type TicketEventOption } from '../api';
import type { InvitationDetail as Detail, InvitationGuest, InvitationSummary } from '../types';
import { formatEventTime } from './InvitationCard';
import { ADMISSION_LABEL } from '../invitationNotices';

/**
 * 초대 관리: this account's invitations and how each guest answered. An invitation stands
 * on its own: guests are added to it here, each gets their own address by mail, and a
 * protected link can go along as material.
 */
export default function InviteAdmin() {
  const [rows, setRows] = useState<InvitationSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const location = useLocation();
  const [params] = useSearchParams();
  const [notice, setNotice] = useState<string>((location.state as { notice?: string } | null)?.notice ?? '');
  /** The invitation open below its row: the one just saved, when coming back from the editor. */
  const [selected, setSelected] = useState<number | null>(params.get('open') ? Number(params.get('open')) : null);

  const load = useCallback(async () => {
    setError('');
    try { setRows(await fetchInvitations()); }
    catch { setError('초대 목록을 불러오지 못했어요.'); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  return (
    <section className="page-section page-wide invite-admin">
      <div className="page-head">
        <h2><span aria-current="page">초대 관리</span><span className="count">{rows.length}</span></h2>
        <span className="page-actions"><Link className="btn-primary" to="/links/invites/new">초대장 만들기</Link></span>
      </div>
      <div className="picked-bar">
        <span className="picked-meta">초대장을 만들고 받는 분을 추가하면, 한 분씩 본인만 열 수 있는 초대장이 메일로 나가요. 보호 링크를 자료로 함께 보낼 수도 있어요.</span>
      </div>
      {notice && <p className="notice-text" role="status">{notice}</p>}
      {error && <p className="error-text" role="alert">{error}</p>}

      <div className="tab-panel">
        {loading ? <p role="status">초대 목록을 불러오고 있어요.</p> : rows.length === 0 ? (
          <div className="empty-state">
            <p>아직 만든 초대장이 없어요.</p>
            <Link className="btn-secondary" to="/links/invites/new">첫 초대장 만들기</Link>
          </div>
        ) : (
          <ul className="entity-list">
            {rows.map(row => (
              <li key={row.id} className={`openable${selected === row.id ? ' is-open' : ''}`}>
                <button type="button" className="invite-row" aria-expanded={selected === row.id}
                  onClick={() => { setNotice(''); setSelected(selected === row.id ? null : row.id); }}>
                  <span className="entity-main">
                    <span className="entity-title">{row.eventTitle}</span>
                    <span className="entity-meta invite-meta">
                      {row.startsAt && <span><small>일시</small>{formatEventTime(row.startsAt)}</span>}
                      {row.place && <span><small>장소</small>{row.place}</span>}
                      {row.linkTitle && <span><small>자료</small>{row.linkTitle}</span>}
                      <span><small>받는 분</small>{row.guests}명</span>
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
                {selected === row.id && (
                  <InvitationDetail id={row.id} onChanged={load}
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

function answerPill(guest: InvitationGuest) {
  if (guest.rsvp === 'ATTENDING' && guest.standing === 'CONFIRMED') return <span className="pill pill-ok">확정 {guest.standingPosition}번</span>;
  if (guest.rsvp === 'ATTENDING' && guest.standing === 'WAITLIST') return <span className="pill pill-pending">대기 {guest.standingPosition}번</span>;
  if (guest.rsvp === 'ATTENDING') return <span className="pill pill-ok">참석</span>;
  if (guest.rsvp === 'DECLINED') return <span className="pill pill-off">불참</span>;
  return <span className="pill pill-wait">미응답</span>;
}

/** Where a guest's entry ticket stands, as the guest table shows it. */
function ticketCell(guest: InvitationGuest) {
  if (guest.ticket === 'BOUND') return <span className="pill pill-ok">등록함</span>;
  if (guest.ticket === 'ISSUED') return <span className="pill pill-wait">발급함</span>;
  if (guest.ticket === 'REVOKED') return <span className="pill pill-off">무효</span>;
  return <span className="muted">-</span>;
}

/** Confirmed and without a usable ticket: who the next press of the button issues to. */
const awaitingTicket = (guest: InvitationGuest) => !guest.revoked && guest.rsvp === 'ATTENDING'
  && guest.standing !== 'WAITLIST' && guest.ticket !== 'ISSUED' && guest.ticket !== 'BOUND';

/**
 * Entry tickets for the guests who have a place, issued when the organiser presses the
 * button: on a ticket event chosen here, or one made from the invitation itself.
 */
function TicketPanel({ detail, busy, act, onIssued }: {
  detail: Detail; busy: boolean; act: (work: () => Promise<void>) => Promise<void>;
  onIssued: (message: string) => Promise<void>;
}) {
  const { session } = useAuth();
  const allowed = !!session?.user?.canTickets;
  const invitation = detail.invitation;
  const attached = invitation.ticketSessionId ?? null;
  const [events, setEvents] = useState<TicketEventOption[]>([]);
  const [target, setTarget] = useState<string>('new');
  const [notify, setNotify] = useState(true);
  useEffect(() => {
    if (!allowed || attached) return;
    fetchTicketEvents().then(setEvents).catch(() => setEvents([]));
  }, [allowed, attached]);

  const waiting = detail.guests.filter(awaitingTicket).length;
  const held = detail.guests.filter(guest => guest.ticket === 'ISSUED' || guest.ticket === 'BOUND').length;
  // Making a ticket event is not undone by anything on this screen, and once tickets are
  // out the invitation cannot move to another: the organiser says yes to it first. With
  // no date there is nothing to confirm - the press only brings the reason up.
  const createsEvent = !attached && target === 'new';
  const [confirmCreate, setConfirmCreate] = useState(false);
  const issue = () => act(async () => {
    try {
      await issueNow();
    } finally {
      setConfirmCreate(false);
    }
  });
  const issueNow = async () => {
    const run = await issueInvitationTickets(invitation.id, {
      ...(attached ? {} : target === 'new' ? { createEvent: true } : { sessionId: Number(target) }), notify,
    });
    const done = run.issued + run.restored + run.linked;
    const parts = [`${run.sessionName}: 입장권 ${done}장을 발급했어요.`];
    if (run.mailFailed) parts.push(`메일 ${run.mailFailed}건은 보내지 못했어요. 받는 분이 초대장 화면에서 입장권을 열 수 있어요.`);
    if (run.failed.length) parts.push(`${run.failed.length}명은 발급하지 못했어요: ${run.failed.join(' / ')}`);
    await onIssued(parts.join(' '));
  };

  return (
    <section className="invite-tickets" aria-labelledby={`invite-tickets-${invitation.id}`}>
      <h3 id={`invite-tickets-${invitation.id}`}>입장권</h3>
      {!allowed ? <p className="muted">입장권 발급은 입장권 관리 권한이 있는 계정에서 할 수 있어요.</p> : (
        <>
          <p className="hint-text">
            참석이 확정된 분에게 입장권을 발급해요. 받는 분은 초대장 화면에서 바로 입장권을 열 수 있고,
            불참으로 바꾸거나 비활성화하면 입장권도 무효가 돼요.
          </p>
          <div className="invite-tickets-row">
            {attached ? (
              <span>입장 이벤트 <a href={`/tickets/admin/${attached}`}>{invitation.ticketSessionName || '이벤트'}</a>
                {held > 0 && <span className="muted"> · 발급 {held}장</span>}</span>
            ) : (
              <select aria-label="입장 이벤트" value={target} disabled={busy} onChange={event => setTarget(event.target.value)}>
                <option value="new">초대장 내용으로 새 입장 이벤트 만들기</option>
                {events.map(event => <option key={event.id} value={event.id}>{event.name}</option>)}
              </select>
            )}
            <label className="field-inline">
              <input type="checkbox" checked={notify} disabled={busy} onChange={event => setNotify(event.target.checked)} />
              입장권을 메일로도 보내기
            </label>
            <button type="button" className="btn-primary" disabled={busy || waiting === 0}
              onClick={() => createsEvent && invitation.startsAt ? setConfirmCreate(true) : void issue()}>
              {waiting > 0 ? `확정된 ${waiting}명에게 입장권 발급` : '발급할 분이 없어요'}</button>
          </div>
          {createsEvent && !invitation.startsAt && (
            <p className="error-text">새 입장 이벤트를 만들려면 초대장의 행사 일시를 먼저 정해 주세요.</p>
          )}
          <ConfirmDialog
            open={confirmCreate}
            title="새 입장 이벤트를 만들까요?"
            message={`초대장의 이름·일시·장소로 새 입장 이벤트를 만들고, 확정된 ${waiting}명에게 그 이벤트의 입장권을 발급해요. 입장권을 발급한 뒤에는 이 초대장의 이벤트를 바꿀 수 없어요.`}
            details={[
              ['이름', invitation.eventTitle],
              ['일시', invitation.startsAt ? formatEventTime(invitation.startsAt) : '-'],
              ['장소', invitation.place || '-'],
            ]}
            confirmLabel="이벤트 만들고 발급"
            tone="primary"
            busy={busy}
            onConfirm={() => void issue()}
            onCancel={() => setConfirmCreate(false)}
          />
        </>
      )}
    </section>
  );
}

/** One invitation opened: its details, adding guests, and who answered what. */
function InvitationDetail({ id, onChanged, onDeleted }: {
  id: number; onChanged: () => Promise<void>; onDeleted: () => Promise<void>;
}) {
  const [detail, setDetail] = useState<Detail | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [email, setEmail] = useState('');
  const [label, setLabel] = useState('');
  const [notify, setNotify] = useState(true);
  const [added, setAdded] = useState<InvitationGuest | null>(null);
  const [copied, setCopied] = useState<number | null>(null);

  const load = useCallback(async () => {
    try { setDetail(await fetchInvitation(id)); }
    catch { setError('초대장을 불러오지 못했어요.'); }
  }, [id]);
  useEffect(() => { void load(); }, [load]);

  async function act(work: () => Promise<void>) {
    if (busy) return;
    setBusy(true); setError(''); setNotice('');
    try { await work(); }
    catch (err) { setError(err instanceof Error ? err.message : '요청을 처리하지 못했어요.'); }
    finally { setBusy(false); }
  }

  const add = () => act(async () => {
    const guest = await addGuest(id, email.trim(), label.trim(), notify);
    setEmail(''); setLabel(''); setAdded(guest);
    setNotice(guest.deliveredVia === 'EMAIL' ? `${guest.email} 주소로 초대장을 보냈어요.`
      : guest.mailFailed ? '받는 분을 추가했지만 메일을 보내지 못했어요. 아래 주소를 직접 전달해 주세요.'
      : '받는 분을 추가했어요. 아래 주소를 전달해 주세요.');
    await Promise.all([load(), onChanged()]);
  });

  const addBulk = async (rows: Array<Record<string, string>>, notifyAll: boolean): Promise<ImportResult> => {
    const response = await mutate(`/api/links/invitations/${id}/guests/bulk`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ notify: notifyAll, rows }),
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.error || '여러 명을 추가하지 못했어요.');
    setNotice(`${result.issued}명을 추가했어요${result.failed ? ` · ${result.failed}건 실패` : ''}.`
      + (result.mailFailed ? ` 메일 ${result.mailFailed}건은 보내지 못했어요. 표에서 주소를 복사해 직접 전달해 주세요.` : ''));
    await Promise.all([load(), onChanged()]);
    return result;
  };

  async function copy(guest: InvitationGuest) {
    try {
      await navigator.clipboard.writeText(guest.url);
      setCopied(guest.id);
      window.setTimeout(() => setCopied(current => current === guest.id ? null : current), 1500);
    } catch {
      setError('주소를 복사하지 못했어요. 주소를 직접 선택해 복사해 주세요.');
    }
  }

  const toggle = (guest: InvitationGuest) => act(async () => {
    await setGuestRevoked(id, guest.id, !guest.revoked);
    setNotice(guest.revoked ? `${guest.email} 초대장을 다시 열었어요.` : `${guest.email} 초대장을 비활성화했어요.`);
    await Promise.all([load(), onChanged()]);
  });

  const resend = (guest: InvitationGuest) => act(async () => {
    setNotice(await resendGuest(id, guest.id) ? `${guest.email} 주소로 다시 보냈어요.` : '메일을 보내지 못했어요. 주소를 복사해 직접 전달해 주세요.');
  });

  const removeGuest = (guest: InvitationGuest) => act(async () => {
    if (!window.confirm(`${guest.email} 님을 받는 분에서 지울까요? 이 분의 응답과 자료 주소도 함께 지워져요.`)) return;
    await deleteGuest(id, guest.id);
    setNotice('받는 분을 지웠어요.');
    await Promise.all([load(), onChanged()]);
  });

  const remove = () => act(async () => {
    if (!window.confirm('초대장을 삭제할까요? 받는 분과 응답, 받는 분들의 자료 주소도 함께 지워져요.')) return;
    await deleteInvitation(id);
    await onDeleted();
  });

  if (!detail) return <div className="invite-detail">{error ? <p className="error-text" role="alert">{error}</p> : <p role="status">불러오고 있어요.</p>}</div>;
  const invitation = detail.invitation;
  return (
    <div className="invite-detail">
      <div className="invite-detail-head">
        <div className="invite-info">
          {invitation.message ? <p className="invite-message">{invitation.message}</p> : <p className="muted">안내 문구 없음</p>}
          <dl>
            {invitation.duration && <><dt>진행 시간</dt><dd>{invitation.duration}</dd></>}
            {invitation.fee && <><dt>요금</dt><dd>{invitation.fee}</dd></>}
            {invitation.admission && <><dt>참가 방식</dt><dd>{ADMISSION_LABEL[invitation.admission]}</dd></>}
            {invitation.capacity != null && <><dt>정원</dt><dd>{invitation.capacity}명</dd></>}
            {invitation.notices.length > 0 && <><dt>안내 사항</dt><dd>{invitation.notices.length}개</dd></>}
            {invitation.contact && <><dt>문의</dt><dd>{invitation.contact}</dd></>}
            <dt>함께 보낸 자료</dt>
            <dd>{invitation.linkId ? <><Link to={`/links/${invitation.linkId}`}>{invitation.linkTitle || '보호 링크'}</Link>
              {invitation.linkExpired && <span className="error-text"> · 만료됨, 받는 분이 열 수 없어요</span>}</> : '없음'}</dd>
          </dl>
          {invitation.replyBy && <p className="muted">응답 마감 {formatEventTime(invitation.replyBy)}{invitation.open ? '' : ' · 마감됨'}</p>}
        </div>
        <div className="invite-tools">
          <Link className="btn-tiny" to={`/links/invites/${id}/edit`}>수정</Link>
          <button className="btn-tiny btn-danger-text" type="button" disabled={busy} onClick={() => void remove()}>삭제</button>
        </div>
      </div>

      <div className="invite-add">
        <form className="invite-add-one" onSubmit={event => { event.preventDefault(); void add(); }}>
          <h3>받는 분 추가</h3>
          <div className="invite-add-fields">
            <input type="email" aria-label="받는 분 이메일" placeholder="name@example.com" value={email} disabled={busy}
              onChange={event => setEmail(event.target.value)} required />
            <input aria-label="메모" placeholder="메모 (선택)" value={label} disabled={busy} onChange={event => setLabel(event.target.value)} />
            <button className="btn-secondary" type="submit" disabled={busy || !email.trim()}>{notify ? '추가하고 보내기' : '추가'}</button>
          </div>
          <label className="field-inline">
            <input type="checkbox" checked={notify} disabled={busy} onChange={event => setNotify(event.target.checked)} />
            추가하면서 초대장을 메일로 보내기
          </label>
          {added && (
            <div className="issued-link">
              <code title={added.url}>{added.url}</code>
              <button type="button" className="btn-tiny" onClick={() => void copy(added)}>{copied === added.id ? '복사됨' : '복사'}</button>
              {added.mailFailed && <p className="error-text" role="alert">메일을 보내지 못했어요. 메일 설정을 확인하거나, 이 주소를 직접 전달해 주세요.</p>}
              {added.materialSkipped && <p className="error-text" role="alert">자료 링크가 만료돼 이 분의 자료 주소는 만들지 못했어요.</p>}
              <p className="hint-text">이 주소는 받는 분 한 사람의 것입니다.</p>
            </div>
          )}
        </form>
        <details className="invite-add-bulk">
          <summary>명단으로 여러 명 추가</summary>
          <BulkImport
            fields={[
              { key: 'email', label: '이메일', match: ['email', '이메일', '메일'], required: true },
              { key: 'label', label: '메모', match: ['label', '메모', '이름', 'name', '비고'] },
            ]}
            sampleName="초대-받는분-양식.csv"
            notifyLabel="추가하면서 초대장을 메일로 보내기"
            onSubmit={addBulk} />
        </details>
      </div>

      <TicketPanel detail={detail} busy={busy} act={act}
        onIssued={async message => { setNotice(message); await Promise.all([load(), onChanged()]); }} />

      {notice && <p className="notice-text" role="status">{notice}</p>}
      {error && <p className="error-text" role="alert">{error}</p>}

      {detail.guests.length === 0 ? (
        <p className="muted">아직 받는 분이 없어요. 위에서 이메일을 넣어 추가하면 초대장이 나가요.</p>
      ) : (
        <div className="console-table-box">
          <table className="console-table">
            <thead><tr><th>받는 분</th><th>응답</th><th>응답 시각</th><th>열람</th><th>입장권</th><th><span className="visually-hidden">관리</span></th></tr></thead>
            <tbody>
              {detail.guests.map(guest => (
                <tr key={guest.id} className={guest.revoked ? 'is-off' : undefined}>
                  <td className="strong">{guest.email}{guest.label && <small className="cell-note">{guest.label}</small>}</td>
                  <td>{guest.revoked ? <span className="pill pill-off">비활성</span> : answerPill(guest)}</td>
                  <td className="muted">{guest.rsvpAt ? formatEventTime(guest.rsvpAt) : '-'}</td>
                  <td className="muted">{guest.claimed ? '본인 확인' : guest.openedAt ? '열어 봄' : '아직'}</td>
                  <td>{ticketCell(guest)}</td>
                  <td className="row-actions">
                    <button type="button" className="btn-tiny" onClick={() => void copy(guest)}>{copied === guest.id ? '복사됨' : '주소 복사'}</button>
                    {!guest.revoked && <button type="button" className="btn-tiny" disabled={busy} onClick={() => void resend(guest)}>다시 보내기</button>}
                    <button type="button" className="btn-tiny" disabled={busy} onClick={() => void toggle(guest)}>{guest.revoked ? '다시 사용' : '비활성화'}</button>
                    <button type="button" className="btn-tiny btn-danger-text" disabled={busy} onClick={() => void removeGuest(guest)}>삭제</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
