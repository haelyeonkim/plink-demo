import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { deadlineInstant, deleteInvitation, fetchInvitations, fetchLink, fetchLinks, saveInvitation } from '../api';
import type { InvitationSummary, LinkDetail, ProtectedLink } from '../types';
import { formatEventTime } from './InvitationCard';

/** An instant as a datetime-local input shows it, in this browser's zone. */
function localInput(value: string | null | undefined): string {
  if (!value) return '';
  const date = new Date(value);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

const EMPTY = { eventTitle: '', startsAt: '', place: '', message: '', replyBy: '' };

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
  const [notice, setNotice] = useState('');
  /** The link whose invitation is open, or 'new' for one being written. */
  const [selected, setSelected] = useState<number | 'new' | null>(null);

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
          <button className="btn-primary" type="button" onClick={() => { setNotice(''); setSelected('new'); }}
            disabled={!loading && free.length === 0}>초대장 만들기</button>
        </span>
      </div>
      <div className="picked-bar">
        <span className="picked-meta">보호 링크에 초대장을 붙이면, 받는 분이 링크를 열 때 참석 여부를 알려 줘요. 받는 분은 링크 관리에서 발급해요.</span>
      </div>
      {notice && <p className="notice-text" role="status">{notice}</p>}
      {error && <p className="error-text" role="alert">{error}</p>}

      {selected === 'new' && (
        <InvitationEditor links={free} onCancel={() => setSelected(null)}
          onSaved={async linkId => { setNotice('초대장을 만들었어요.'); await load(); setSelected(linkId); }} />
      )}

      <div className="tab-panel">
        {loading ? <p role="status">초대 목록을 불러오고 있어요.</p> : rows.length === 0 ? selected === 'new' ? null : (
          <div className="empty-state">
            <p>{links.length === 0 ? '먼저 보호 링크를 만들어 주세요.' : '아직 만든 초대장이 없어요.'}</p>
            {links.length === 0
              ? <Link className="btn-secondary" to="/links/new">링크 추가</Link>
              : <button className="btn-secondary" type="button" onClick={() => setSelected('new')}>첫 초대장 만들기</button>}
          </div>
        ) : (
          <ul className="entity-list">
            {rows.map(row => (
              <li key={row.linkId} className={`openable${selected === row.linkId ? ' is-open' : ''}`}>
                <button type="button" className="invite-row" aria-expanded={selected === row.linkId}
                  onClick={() => { setNotice(''); setSelected(selected === row.linkId ? null : row.linkId); }}>
                  <span className="entity-main">
                    <span className="entity-title">{row.eventTitle}</span>
                    <span className="entity-meta">
                      <span>{row.linkTitle || '제목 없는 링크'}</span>
                      {row.startsAt && <span>{formatEventTime(row.startsAt)}</span>}
                      {row.place && <span>{row.place}</span>}
                    </span>
                  </span>
                  <span className="invite-counts">
                    <span className="pill pill-ok">참석 {row.attending}</span>
                    <span className="pill pill-off">불참 {row.declined}</span>
                    <span className="pill pill-wait">미응답 {row.pending}</span>
                  </span>
                </button>
                {selected === row.linkId && (
                  <InvitationDetail linkId={row.linkId}
                    onChanged={async message => { setNotice(message); await load(); }}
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
function InvitationDetail({ linkId, onChanged, onDeleted }: {
  linkId: number; onChanged: (message: string) => Promise<void>; onDeleted: () => Promise<void>;
}) {
  const [detail, setDetail] = useState<LinkDetail | null>(null);
  const [editing, setEditing] = useState(false);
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
      {editing && detail.invitation ? (
        <InvitationEditor linkId={linkId} initial={detail.invitation} onCancel={() => setEditing(false)}
          onSaved={async () => { setEditing(false); await load(); await onChanged('초대장을 저장했어요. 이미 보낸 메일은 다시 나가지 않아요.'); }} />
      ) : (
        <div className="invite-actions">
          {detail.invitation?.message && <p className="invite-message">{detail.invitation.message}</p>}
          {detail.invitation?.replyBy && <p className="muted">응답 마감 {formatEventTime(detail.invitation.replyBy)}{detail.invitation.open ? '' : ' · 마감됨'}</p>}
          <span className="button-row">
            <button className="btn-secondary" type="button" onClick={() => setEditing(true)}>초대장 수정</button>
            <Link className="btn-secondary" to={`/links/${linkId}`}>받는 분 발급하기</Link>
            <button className="btn-secondary btn-danger-text" type="button" disabled={busy} onClick={() => void remove()}>삭제</button>
          </span>
        </div>
      )}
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
                  <td>{recipient.rsvp === 'ATTENDING' ? <span className="pill pill-ok">참석</span>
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

/** Writes an invitation: on a link chosen here when new, on its own link when changed. */
function InvitationEditor({ linkId, links, initial, onCancel, onSaved }: {
  linkId?: number; links?: ProtectedLink[]; initial?: { eventTitle: string; startsAt: string | null; place: string | null; message: string | null; replyBy: string | null };
  onCancel: () => void; onSaved: (linkId: number) => Promise<void>;
}) {
  const [target, setTarget] = useState<number | ''>(linkId ?? (links && links.length === 1 ? links[0].id : ''));
  const [form, setForm] = useState(initial ? {
    eventTitle: initial.eventTitle, startsAt: localInput(initial.startsAt), place: initial.place ?? '',
    message: initial.message ?? '', replyBy: localInput(initial.replyBy),
  } : EMPTY);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (key: keyof typeof EMPTY) => (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
    setForm(current => ({ ...current, [key]: event.target.value }));

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (busy) return;
    if (target === '') { setError('초대장을 붙일 링크를 골라 주세요.'); return; }
    setBusy(true); setError('');
    try {
      await saveInvitation(target, {
        eventTitle: form.eventTitle, place: form.place, message: form.message,
        startsAt: deadlineInstant(form.startsAt), replyBy: deadlineInstant(form.replyBy),
      });
      await onSaved(target);
    } catch (err) { setError(err instanceof Error ? err.message : '저장하지 못했어요.'); }
    finally { setBusy(false); }
  }

  return (
    <form className="console-card invite-form" onSubmit={submit}>
      <h3>{initial ? '초대장 수정' : '새 초대장'}</h3>
      {!linkId && (
        <div className="field">
          <label htmlFor="invite-link">보호 링크</label>
          <select id="invite-link" value={target} onChange={event => setTarget(event.target.value ? Number(event.target.value) : '')} required>
            <option value="">링크를 골라 주세요</option>
            {links?.map(link => <option key={link.id} value={link.id}>{link.title || link.shortCode}</option>)}
          </select>
        </div>
      )}
      <div className="field">
        <label htmlFor="invite-title">행사 이름</label>
        <input id="invite-title" value={form.eventTitle} onChange={set('eventTitle')} maxLength={80} required placeholder="2027 봄 컬렉션 프리뷰" />
      </div>
      <div className="invite-form-row">
        <div className="field">
          <label htmlFor="invite-starts">일시 (선택)</label>
          <input id="invite-starts" type="datetime-local" value={form.startsAt} onChange={set('startsAt')} />
        </div>
        <div className="field">
          <label htmlFor="invite-place">장소 (선택)</label>
          <input id="invite-place" value={form.place} onChange={set('place')} maxLength={120} placeholder="성수 갤러리 2층" />
        </div>
      </div>
      <div className="field">
        <label htmlFor="invite-message">안내 문구 (선택)</label>
        <textarea id="invite-message" value={form.message} onChange={set('message')} maxLength={500} rows={3}
          placeholder="먼저 보시고, 오실 수 있는지 알려 주세요." />
      </div>
      <div className="field">
        <label htmlFor="invite-reply-by">응답 마감 (선택)</label>
        <input id="invite-reply-by" type="datetime-local" value={form.replyBy} onChange={set('replyBy')} />
      </div>
      {error && <p className="error-text" role="alert">{error}</p>}
      <span className="button-row">
        <button className="btn-primary" type="submit" disabled={busy}>{busy ? '저장하고 있어요…' : '저장'}</button>
        <button className="btn-secondary" type="button" onClick={onCancel}>취소</button>
      </span>
    </form>
  );
}
