import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import FormHead from '@shared/components/FormHead';
import { deadlineInstant, fetchInvitations, fetchLink, fetchLinks, saveInvitation } from '../api';
import type { ProtectedLink } from '../types';

/** An instant as a datetime-local input shows it, in this browser's zone. */
function localInput(value: string | null | undefined): string {
  if (!value) return '';
  const date = new Date(value);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

const EMPTY = { eventTitle: '', startsAt: '', place: '', message: '', replyBy: '' };

type Draft = typeof EMPTY;

/**
 * 초대장 만들기 / 초대장 수정: its own page, on the same frame as 링크 추가, rather than a
 * box opened inside the list. A new invitation is put on a link that has none yet.
 */
export default function InviteEdit() {
  const { linkId: param } = useParams();
  const editing = param !== undefined;
  const linkId = editing ? Number(param) : null;
  const navigate = useNavigate();
  const [links, setLinks] = useState<ProtectedLink[]>([]);
  const [target, setTarget] = useState<number | ''>(linkId ?? '');
  const [linkTitle, setLinkTitle] = useState('');
  const [form, setForm] = useState<Draft>(EMPTY);
  /** The dates as loaded: one already set may have passed, and stays allowed unchanged. */
  const [loaded, setLoaded] = useState<Draft>(EMPTY);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let live = true;
    (async () => {
      try {
        if (linkId !== null) {
          const detail = await fetchLink(linkId);
          if (!live) return;
          setLinkTitle(detail.title || detail.contentTitle || detail.shortCode);
          const invitation = detail.invitation;
          if (invitation) {
            const draft = {
            eventTitle: invitation.eventTitle, startsAt: localInput(invitation.startsAt), place: invitation.place ?? '',
            message: invitation.message ?? '', replyBy: localInput(invitation.replyBy),
          };
            setForm(draft); setLoaded(draft);
          }
        } else {
          const [invitations, all] = await Promise.all([fetchInvitations(), fetchLinks()]);
          if (!live) return;
          const invited = new Set(invitations.map(row => row.linkId));
          const free = all.filter(link => !invited.has(link.id));
          setLinks(free);
          if (free.length === 1) setTarget(free[0].id);
        }
      } catch { if (live) setError(editing ? '초대장을 불러오지 못했어요.' : '링크 목록을 불러오지 못했어요.'); }
      finally { if (live) setLoading(false); }
    })();
    return () => { live = false; };
  }, [linkId, editing]);

  const set = (key: keyof Draft) => (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
    setForm(current => ({ ...current, [key]: event.target.value }));

  const now = localInput(new Date().toISOString());
  const startsError = form.startsAt && form.startsAt !== loaded.startsAt && form.startsAt < now
    ? '행사 일시는 지금 이후로 골라 주세요.' : '';
  const replyError = form.replyBy && form.replyBy !== loaded.replyBy && form.replyBy < now
    ? '응답 마감은 지금 이후로 골라 주세요.'
    : form.replyBy && form.startsAt && form.replyBy > form.startsAt ? '응답 마감은 행사 일시 전으로 골라 주세요.' : '';

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (busy) return;
    if (target === '') { setError('초대장을 붙일 링크를 골라 주세요.'); return; }
    if (!form.eventTitle.trim()) { setError('행사 이름을 입력해 주세요.'); document.getElementById('invite-title')?.focus(); return; }
    if (startsError || replyError) { setError(''); document.getElementById(startsError ? 'invite-starts' : 'invite-reply-by')?.focus(); return; }
    setBusy(true); setError('');
    try {
      await saveInvitation(target, {
        eventTitle: form.eventTitle, place: form.place, message: form.message,
        startsAt: deadlineInstant(form.startsAt), replyBy: deadlineInstant(form.replyBy),
      });
      navigate(`/links/invites?open=${target}`, { state: {
        notice: editing ? '초대장을 저장했어요. 이미 보낸 메일은 다시 나가지 않아요.' : '초대장을 만들었어요.',
      } });
    } catch (err) {
      setError(err instanceof Error ? err.message : '저장하지 못했어요.');
      setBusy(false);
    }
  }

  const page = editing ? '초대장 수정' : '초대장 만들기';
  return (
    <section className="page-section page-wide form-page">
      <FormHead title={page}>
        {editing
          ? `${linkTitle || '이 링크'}에 붙은 초대장이에요. 고쳐도 이미 보낸 메일은 다시 나가지 않아요.`
          : '보호 링크에 초대장을 붙이면, 받는 분이 링크를 열 때 참석 여부를 알려 줘요.'}
      </FormHead>

      {loading ? <p className="console-none" role="status">불러오고 있어요.</p>
        : !editing && links.length === 0 && !error ? (
          <div className="form-card empty-state">
            <p>초대장을 붙일 링크가 없어요. 모든 링크에 이미 초대장이 있거나, 아직 링크를 만들지 않았어요.</p>
            <Link className="btn-secondary" to="/links/new">링크 추가</Link>
          </div>
        ) : (
      <form className="form-card" onSubmit={submit} noValidate>
        <div className="form-grid">
        {!editing && (
          <div className="field form-wide">
            <label htmlFor="invite-link">보호 링크</label>
            <select id="invite-link" value={target} onChange={event => setTarget(event.target.value ? Number(event.target.value) : '')} required>
              <option value="">링크를 골라 주세요</option>
              {links.map(link => <option key={link.id} value={link.id}>{link.title || link.shortCode}</option>)}
            </select>
          </div>
        )}
        <div className="field form-wide">
          <label htmlFor="invite-title">행사 이름</label>
          <input id="invite-title" value={form.eventTitle} onChange={set('eventTitle')} maxLength={80} required placeholder="2027 봄 컬렉션 프리뷰" />
        </div>
          <div className="field">
            <label htmlFor="invite-starts">일시 <span className="form-optional">선택</span></label>
            <input id="invite-starts" type="datetime-local" value={form.startsAt} onChange={set('startsAt')}
              min={now} aria-invalid={!!startsError} aria-describedby="invite-starts-error" />
            <p id="invite-starts-error" className="error-text" role="alert" hidden={!startsError}>{startsError}</p>
          </div>
          <div className="field">
            <label htmlFor="invite-place">장소 <span className="form-optional">선택</span></label>
            <input id="invite-place" value={form.place} onChange={set('place')} maxLength={120} placeholder="성수 갤러리 2층" />
          </div>
        <div className="field form-wide">
          <label htmlFor="invite-message">안내 문구 <span className="form-optional">선택</span></label>
          <textarea id="invite-message" value={form.message} onChange={set('message')} maxLength={500} rows={3}
            placeholder="먼저 보시고, 오실 수 있는지 알려 주세요." />
        </div>
        <div className="field form-wide">
          <label htmlFor="invite-reply-by">응답 마감 <span className="form-optional">선택</span></label>
          <input id="invite-reply-by" type="datetime-local" value={form.replyBy} onChange={set('replyBy')}
            min={now} max={form.startsAt || undefined} aria-invalid={!!replyError} aria-describedby="invite-reply-error" />
          <p id="invite-reply-error" className="error-text" role="alert" hidden={!replyError}>{replyError}</p>
          {!replyError && <p className="hint-text">지금 이후, 행사 일시 전으로 정해요. 마감이 지나면 받는 분이 응답할 수 없어요.</p>}
        </div>
        </div>
        {error && <p className="error-text" role="alert">{error}</p>}
        <div className="form-submit">
          <div className="form-submit-buttons">
            <Link className="btn-secondary" to="/links/invites">취소</Link>
            <button className="btn-primary" type="submit" disabled={busy}>{busy ? '저장하고 있어요…' : editing ? '저장' : '초대장 만들기'}</button>
          </div>
        </div>
      </form>
        )}
    </section>
  );
}
