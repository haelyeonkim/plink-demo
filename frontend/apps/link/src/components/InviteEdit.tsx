import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import FormHead from '@shared/components/FormHead';
import { DateTimeField } from '@shared/components/DatePicker';
import InvitationCard from './InvitationCard';
import { deadlineInstant, fetchInvitation, fetchLinks, saveInvitation } from '../api';
import { useAuth } from '@shared/auth';
import type { ProtectedLink, SavedInvitation } from '../types';
import { ADMISSION_LABEL, NOTICE_PRESETS, mapUrl, type Admission } from '../invitationNotices';

/** An instant as a datetime-local input shows it, in this browser's zone. */
function localInput(value: string | null | undefined): string {
  if (!value) return '';
  const date = new Date(value);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/** The same wall-clock time some days earlier, as a datetime-local value. */
function daysBefore(value: string, days: number): string {
  const date = new Date(value);
  date.setDate(date.getDate() - days);
  return localInput(date.toISOString());
}
/** Reply deadlines most invitations use, counted back from the event. */
const REPLY_BEFORE: [string, number][] = [['행사 하루 전', 1], ['3일 전', 3], ['1주 전', 7]];

const EMPTY = { eventTitle: '', startsAt: '', place: '', message: '', replyBy: '', duration: '', fee: '', contact: '', capacity: '' };

type Draft = typeof EMPTY;

/**
 * 초대장 만들기 / 초대장 수정: its own page, on the same frame as 링크 추가. An invitation
 * stands on its own; a protected link can go along with it as material.
 */
/** What the list says after a save: made, saved, and - when asked - how telling the guests went. */
function savedNotice(editing: boolean, asked: boolean, saved: SavedInvitation): string {
  if (!editing) return '초대장을 만들었어요. 이제 받는 분을 추가해 보내 주세요.';
  if (!asked) return '초대장을 저장했어요. 받은 분께 따로 알리지 않았어요.';
  if (saved.changed === false) return '바뀐 내용이 없어서 알림 메일을 보내지 않았어요.';
  const failed = saved.notifyFailed ?? 0;
  if (failed > 0) {
    const sent = saved.notified ?? 0;
    return `초대장을 저장했어요. ${sent > 0 ? `변경 알림 메일 ${sent}건을 보냈고, ${failed}건은` : `변경 알림 메일 ${failed}건을`} 보내지 못했어요. 메일 설정을 확인하거나 받는 분께 직접 알려 주세요.`;
  }
  return `초대장을 저장하고, 받은 분 ${saved.notified ?? 0}명에게 변경 알림 메일을 보냈어요.`;
}

export default function InviteEdit() {
  const { inviteId: param } = useParams();
  const editing = param !== undefined;
  const inviteId = editing ? Number(param) : null;
  const navigate = useNavigate();
  const [links, setLinks] = useState<ProtectedLink[]>([]);
  /** The link sent along as material, or '' for none. */
  const [material, setMaterial] = useState<number | ''>('');
  const [loadedMaterial, setLoadedMaterial] = useState<number | null>(null);
  const [form, setForm] = useState<Draft>(EMPTY);
  /** The dates as loaded: one already set may have passed, and stays allowed unchanged. */
  const [loaded, setLoaded] = useState<Draft>(EMPTY);
  const [admission, setAdmission] = useState<Admission | null>(null);
  /** Ticked notes from the presets, and lines typed in, kept apart until saved. */
  const [picked, setPicked] = useState<string[]>([]);
  const [custom, setCustom] = useState<string[]>([]);
  const { session } = useAuth();
  const accountEmail = session?.user?.email ?? '';
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  // Guests still invited, who a change could be mailed to; whether to mail them is asked each time.
  const [invited, setInvited] = useState(0);
  const [notifyGuests, setNotifyGuests] = useState(false);

  useEffect(() => {
    let live = true;
    (async () => {
      try {
        const [all, detail] = await Promise.all([fetchLinks(), inviteId !== null ? fetchInvitation(inviteId) : null]);
        if (!live) return;
        setLinks(all);
        if (detail) {
          const invitation = detail.invitation;
          setInvited(detail.guests.filter(guest => !guest.revoked).length);
          const draft = {
            eventTitle: invitation.eventTitle, startsAt: localInput(invitation.startsAt), place: invitation.place ?? '',
            message: invitation.message ?? '', replyBy: localInput(invitation.replyBy),
            duration: invitation.duration ?? '', fee: invitation.fee ?? '', contact: invitation.contact ?? '',
            capacity: invitation.capacity == null ? '' : String(invitation.capacity),
          };
          setForm(draft); setLoaded(draft);
          setAdmission(invitation.admission);
          setMaterial(invitation.linkId ?? '');
          setLoadedMaterial(invitation.linkId);
          const presets: readonly string[] = NOTICE_PRESETS;
          setPicked(invitation.notices.filter(line => presets.includes(line)));
          setCustom(invitation.notices.filter(line => !presets.includes(line)));
        } else {
          setForm(current => current.contact ? current : { ...current, contact: accountEmail });
        }
      } catch { if (live) setError(editing ? '초대장을 불러오지 못했어요.' : '링크 목록을 불러오지 못했어요.'); }
      finally { if (live) setLoading(false); }
    })();
    return () => { live = false; };
  }, [inviteId, editing, accountEmail]);

  const expired = (link: ProtectedLink) => !!link.expiresAt && new Date(link.expiresAt).getTime() < Date.now();
  // An expired link cannot newly go along; the one already attached stays listed so the form shows it.
  const choosable = links.filter(link => !expired(link) || link.id === loadedMaterial);
  const chosen = links.find(link => link.id === material);

  const set = (key: keyof Draft) => (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
    setForm(current => ({ ...current, [key]: event.target.value }));

  const setValue = (key: keyof Draft) => (value: string) => setForm(current => ({ ...current, [key]: value }));

  const now = localInput(new Date().toISOString());
  const startsError = form.startsAt && form.startsAt !== loaded.startsAt && form.startsAt < now
    ? '행사 일시는 지금 이후로 골라 주세요.' : '';
  const replyError = form.replyBy && form.replyBy !== loaded.replyBy && form.replyBy < now
    ? '응답 마감은 지금 이후로 골라 주세요.'
    : form.replyBy && form.startsAt && form.replyBy > form.startsAt ? '응답 마감은 행사 일시 전으로 골라 주세요.' : '';

  const capacity = form.capacity.trim() ? Number(form.capacity) : undefined;
  const capacityError = capacity !== undefined && (!Number.isInteger(capacity) || capacity < 1 || capacity > 100000)
    ? '정원은 1명 이상의 숫자로 입력해 주세요.' : '';

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (busy) return;
    if (!form.eventTitle.trim()) { setError('행사 이름을 입력해 주세요.'); document.getElementById('invite-title')?.focus(); return; }
    if (capacityError) { setError(''); document.getElementById('invite-capacity')?.focus(); return; }
    if (startsError || replyError) { setError(''); document.getElementById(startsError ? 'invite-starts' : 'invite-reply-by')?.focus(); return; }
    setBusy(true); setError('');
    try {
      const saved = await saveInvitation(inviteId, {
        eventTitle: form.eventTitle, place: form.place, message: form.message,
        startsAt: deadlineInstant(form.startsAt), replyBy: deadlineInstant(form.replyBy),
        duration: form.duration, fee: form.fee, contact: form.contact, admission, capacity: capacity ?? null,
        notices, linkId: material === '' ? null : material,
        notifyGuests: editing && invited > 0 && notifyGuests,
      });
      navigate(`/links/invites?open=${saved.id}`, { state: { notice: savedNotice(editing, notifyGuests && invited > 0, saved) } });
    } catch (err) {
      setError(err instanceof Error ? err.message : '저장하지 못했어요.');
      setBusy(false);
    }
  }

  const notices = [...NOTICE_PRESETS.filter(line => picked.includes(line)), ...custom.map(line => line.trim()).filter(Boolean)];
  const previewed = {
    eventTitle: form.eventTitle.trim() || '행사 이름', startsAt: deadlineInstant(form.startsAt),
    place: form.place.trim() || null, message: form.message.trim() || null, replyBy: deadlineInstant(form.replyBy),
    duration: form.duration.trim() || null, fee: form.fee.trim() || null, admission, notices,
    contact: form.contact.trim() || null, capacity: capacity ?? null, open: true, rsvp: null, rsvpAt: null,
    seatsLeft: admission === 'FIRST_COME' && capacity ? capacity : undefined,
    material: chosen ? { title: chosen.title || chosen.shortCode, url: '#', available: true } : null,
  };

  const page = editing ? '초대장 수정' : '초대장 만들기';
  return (
    <section className="page-section page-wide form-page">
      <FormHead title={page}>
        {editing
          ? '고쳐도 이미 보낸 메일은 다시 나가지 않아요. 받는 분이 초대장을 다시 열면 바뀐 내용이 보여요.'
          : '행사를 적고 저장한 뒤 받는 분을 추가하면, 한 분씩 본인만 열 수 있는 초대장이 메일로 나가요.'}
      </FormHead>

      {loading ? <p className="console-none" role="status">불러오고 있어요.</p>
        : (
      <div className="invite-edit-layout">
      <form className="form-card" onSubmit={submit} noValidate>
        <div className="form-grid">
        <div className="field form-wide">
          <label htmlFor="invite-title">행사 이름</label>
          <input id="invite-title" value={form.eventTitle} onChange={set('eventTitle')} maxLength={80} required placeholder="2027 봄 컬렉션 프리뷰" />
        </div>
          <div className="field">
            <label htmlFor="invite-starts">일시 <span className="form-optional">선택</span></label>
            <DateTimeField id="invite-starts" label="행사 일시 고르기" value={form.startsAt} onChange={setValue('startsAt')}
              min={form.startsAt && form.startsAt === loaded.startsAt && form.startsAt < now ? undefined : now} defaultTime="19:00"
              placeholder="날짜와 시작 시간" invalid={!!startsError} describedBy="invite-starts-error" />
            <p id="invite-starts-error" className="error-text" role="alert" hidden={!startsError}>{startsError}</p>
          </div>
          <div className="field">
            <label htmlFor="invite-duration">진행 시간 <span className="form-optional">선택</span></label>
            <input id="invite-duration" value={form.duration} onChange={set('duration')} maxLength={60} placeholder="약 2시간" />
          </div>
          <div className="field">
            <label htmlFor="invite-place">장소 <span className="form-optional">선택</span></label>
            <input id="invite-place" value={form.place} onChange={set('place')} maxLength={120} placeholder="성수 갤러리 2층" />
            {form.place.trim() && <p className="hint-text">받는 분에겐 <a href={mapUrl(form.place)} target="_blank" rel="noopener noreferrer">네이버 지도 검색</a> 링크가 함께 나가요. 눌러서 맞는 곳이 나오는지 확인해 보세요.</p>}
          </div>
          <div className="field">
            <label htmlFor="invite-fee">요금 <span className="form-optional">선택</span></label>
            <input id="invite-fee" value={form.fee} onChange={set('fee')} maxLength={60} placeholder="무료 / 20,000원" />
          </div>
          <fieldset className="field invite-choice">
            <legend>참가 방식 <span className="form-optional">선택</span></legend>
            <div className="segmented" role="radiogroup" aria-label="참가 방식">
              {([null, 'FIRST_COME', 'LOTTERY'] as const).map(value => (
                <label key={value ?? 'none'} className={admission === value ? 'on' : ''}>
                  <input type="radio" name="invite-admission" checked={admission === value} onChange={() => setAdmission(value)} />
                  {value ? ADMISSION_LABEL[value] : '정하지 않음'}
                </label>
              ))}
            </div>
          </fieldset>
          <div className="field">
            <label htmlFor="invite-capacity">정원 <span className="form-optional">선택</span></label>
            <div className="input-unit">
              <input id="invite-capacity" type="number" inputMode="numeric" min={1} max={100000} value={form.capacity}
                onChange={set('capacity')} placeholder="제한 없음" aria-invalid={!!capacityError} aria-describedby="invite-capacity-note" />
              <span>명</span>
            </div>
          </div>
          <p id="invite-capacity-note" className={`form-wide ${capacityError ? 'error-text' : 'hint-text'} invite-capacity-note`} role={capacityError ? 'alert' : undefined}>
            {capacityError || (admission === 'FIRST_COME' && capacity
              ? `먼저 참석을 누른 ${capacity}명까지 확정되고, 그 뒤는 대기로 받아요. 확정된 분이 불참으로 바꾸면 대기 1번이 바로 확정되고, 확정 메일이 가요.`
              : admission === 'LOTTERY' && capacity ? '추첨은 아직 시스템이 하지 않아요. 정원은 받는 분에게 안내로만 보여요.'
              : '선착순을 고르고 정원을 넣으면, 정원까지 확정하고 나머지는 대기로 받아요.')}
          </p>
        <div className="field form-wide">
          <label htmlFor="invite-message">안내 문구 <span className="form-optional">선택</span></label>
          <textarea id="invite-message" value={form.message} onChange={set('message')} maxLength={500} rows={3}
            placeholder="먼저 보시고, 오실 수 있는지 알려 주세요." />
        </div>
        <fieldset className="field form-wide invite-notices">
          <legend>안내 사항 <span className="form-optional">선택 · 여러 개 고를 수 있어요</span></legend>
          {NOTICE_PRESETS.map(line => (
            <label key={line} className="form-check invite-notice">
              <input type="checkbox" checked={picked.includes(line)}
                onChange={event => setPicked(current => event.target.checked ? [...current, line] : current.filter(item => item !== line))} />
              <span>{line}</span>
            </label>
          ))}
          {custom.map((line, index) => (
            <div key={index} className="invite-notice-custom">
              <input aria-label={`직접 입력한 안내 사항 ${index + 1}`} value={line} maxLength={180} placeholder="안내 사항을 적어 주세요"
                onChange={event => setCustom(current => current.map((item, at) => at === index ? event.target.value : item))} />
              <button type="button" className="btn-tiny" onClick={() => setCustom(current => current.filter((_, at) => at !== index))}>빼기</button>
            </div>
          ))}
          {picked.length + custom.length < 10 && (
            <button type="button" className="btn-tiny invite-notice-add" onClick={() => setCustom(current => [...current, ''])}>+ 직접 입력</button>
          )}
        </fieldset>
        <div className="field form-wide">
          <label htmlFor="invite-reply-by">응답 마감 <span className="form-optional">선택</span></label>
          <DateTimeField id="invite-reply-by" label="응답 마감 고르기" value={form.replyBy} onChange={setValue('replyBy')}
            min={form.replyBy && form.replyBy === loaded.replyBy && form.replyBy < now ? undefined : now} max={form.startsAt || undefined}
            defaultTime="18:00" placeholder="마감 없음" invalid={!!replyError} describedBy="invite-reply-error" />
          {form.startsAt && (
            <div className="dp-chips" role="group" aria-label="행사 일시 기준으로 고르기">
              {REPLY_BEFORE.map(([label, days]) => {
                const value = daysBefore(form.startsAt, days);
                return <button key={days} type="button" className={form.replyBy === value ? 'dp-chip on' : 'dp-chip'} aria-pressed={form.replyBy === value}
                  disabled={value < now} onClick={() => setForm(current => ({ ...current, replyBy: value }))}>{label}</button>;
              })}
            </div>
          )}
          <p id="invite-reply-error" className="error-text" role="alert" hidden={!replyError}>{replyError}</p>
          {!replyError && <p className="hint-text">지금 이후, 행사 일시 전으로 정해요. 마감이 지나면 받는 분이 응답할 수 없어요.</p>}
        </div>
        <div className="field form-wide">
          <label htmlFor="invite-material">함께 보낼 자료 <span className="form-optional">선택</span></label>
          <select id="invite-material" value={material} onChange={event => setMaterial(event.target.value ? Number(event.target.value) : '')}>
            <option value="">보내지 않음</option>
            {choosable.map(link => <option key={link.id} value={link.id}>{link.title || link.shortCode}{expired(link) ? ' (만료됨)' : ''}</option>)}
          </select>
          <p className="hint-text">{chosen && expired(chosen)
            ? '이 링크는 만료됐어요. 받는 분이 자료를 열 수 없으니, 링크 관리에서 만료일을 늘려 주세요.'
            : '보호 링크를 고르면 받는 분마다 그 링크의 개인 주소가 만들어지고, 초대장에 "자료 보기" 버튼이 생겨요.'}</p>
        </div>
        <div className="field form-wide">
          <label htmlFor="invite-contact">문의 <span className="form-optional">선택</span></label>
          <input id="invite-contact" value={form.contact} onChange={set('contact')} maxLength={120} placeholder="전화번호 또는 이메일" />
          <p className="hint-text">초대장 맨 아래에 보여요. 처음엔 내 계정 이메일이 들어가 있어요.</p>
        </div>
        </div>
        {error && <p className="error-text" role="alert">{error}</p>}
        <div className="form-submit">
          <div className="form-submit-note">
            {editing && invited > 0 && (
              <label className="form-check">
                <input type="checkbox" checked={notifyGuests} disabled={busy}
                  onChange={event => setNotifyGuests(event.target.checked)} />
                받은 분 {invited}명에게 변경 사항을 메일로 알리기
              </label>
            )}
          </div>
          <div className="form-submit-buttons">
            <Link className="btn-secondary" to="/links/invites">취소</Link>
            <button className="btn-primary" type="submit" disabled={busy}>{busy ? '저장하고 있어요…' : editing ? '저장' : '초대장 만들기'}</button>
          </div>
        </div>
      </form>
      <aside className="invite-preview" aria-label="받는 분이 보게 될 초대장">
        <p className="invite-preview-label">미리보기 · 받는 분이 보게 될 초대장</p>
        <InvitationCard code="" initial={previewed} preview />
      </aside>
      </div>
        )}
    </section>
  );
}
