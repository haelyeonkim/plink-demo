import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import ClaimConsent from '@shared/components/ClaimConsent';
import { alreadyOnDevice, preferredChoice, rememberPasskey, type ClaimChoice } from '@shared/passkeyClaim';
import { accessInvitation, guestBase, type GuestAccessInfo } from '../api';
import { PasskeyCeremonyError, passkeyCeremony, passkeyError, supportsPasskeys } from '../passkey';
import InvitationCard from './InvitationCard';
import type { RecipientInvitation } from '../types';

/** The phone had no passkey to answer with, or the sheet was closed: the platform cannot tell them apart. */
function lockedOut(err: unknown): boolean {
  const cause = err instanceof PasskeyCeremonyError ? err.reason : err;
  return cause instanceof DOMException && (cause.name === 'NotAllowedError' || cause.name === 'AbortError');
}

/**
 * A guest's own invitation address. The passkey opens it as it opens a protected link: the
 * first time binds the guest, every later time asks for that guest's passkey. Only then is
 * the invitation shown, and only then can this browser answer it.
 */
export default function AccessInvite() {
  const { code = '', slug } = useParams<{ code: string; slug?: string }>();
  const navigate = useNavigate();
  const [info, setInfo] = useState<GuestAccessInfo | null>(null);
  const [opened, setOpened] = useState<RecipientInvitation | null>(null);
  const [agreed, setAgreed] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const current = useRef(code);
  current.current = code;

  useEffect(() => {
    let active = true;
    setInfo(null); setOpened(null); setError(''); setAgreed(false); setLoading(true);
    accessInvitation(code, slug).then(data => {
      if (!active) return;
      setInfo(data);
      // Opened with the passkey earlier in this session: show it again rather than ask.
      if (data.invitation) setOpened(data.invitation);
      if (!slug && data.issuer && data.path) navigate(data.path, { replace: true });
    })
      .catch(() => { if (active) setError('초대장을 찾을 수 없어요. 전달받은 주소를 확인해 주세요.'); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [code, slug, navigate]);

  async function open(choice?: ClaimChoice) {
    if (busy) return;
    setBusy(true); setError('');
    const base = `${guestBase(code, slug)}/passkey`;
    try {
      let result: unknown;
      try {
        result = await passkeyCeremony(base, '', choice);
      } catch (err) {
        if (choice !== 'new' || !alreadyOnDevice(err)) throw err;
        result = await passkeyCeremony(base, '', 'existing');
      }
      if (choice) rememberPasskey();
      if (current.current === code) setOpened((result as { invitation: RecipientInvitation }).invitation);
    } catch (err) {
      if (current.current === code) {
        setError(info?.claimed && !choice && lockedOut(err)
          ? '이 초대장에 등록된 패스키가 이 기기에 없어요. 패스키를 지웠거나 휴대폰을 바꿨다면, 보낸 분에게 다시 보내 달라고 요청해 주세요.'
          : passkeyError(err));
        try { const data = await accessInvitation(code, slug); if (current.current === code) setInfo(data); } catch { /* keep the error */ }
      }
    } finally { setBusy(false); }
  }

  if (loading) return <section className="page-section"><p className="loading" role="status">초대장을 확인하고 있어요.</p></section>;
  if (!info) return <section className="page-section"><div className="access-card"><h2>초대장을 열 수 없어요</h2><p role="alert">{error}</p><Link to="/">홈으로</Link></div></section>;
  if (opened) return <section className="page-section"><InvitationCard code={code} slug={slug} initial={opened} /></section>;
  return (
    <section className="page-section"><div className="access-card passkey-card">
      <div className="access-lock"><img src="/logo-small.svg" alt="패스링크" width="36" height="36" /></div>
      <p className="secure-label">INVITATION</p><h2>{info.title}</h2>
      {info.revoked ? <p className="error-text" role="alert">사용할 수 없는 초대장이에요. 보낸 분에게 문의해 주세요.</p> : (
        <>
          <p className="passkey-status">
            {info.claimed ? '본인 확인이 끝난 초대장이에요' : '본인 확인 후 초대장을 볼 수 있어요'}
            {info.issuedTo && <span className="issued-to"> · {info.issuedTo} 님에게 발송</span>}
          </p>
          {info.claimed && (
            <div className="passkey-notice" id="passkey-notice">
              <h3>처음 등록한 패스키로 열어 주세요.</h3>
              <p>이 초대장은 처음 등록한 휴대폰에서만 열려요. 패스키를 지웠거나 휴대폰을 바꿨다면, 보낸 분에게 다시 보내 달라고 요청해 주세요.</p>
            </div>
          )}
          {!supportsPasskeys() ? <p className="error-text" role="alert">패스키를 지원하는 브라우저에서 열어 주세요. Safari 또는 Chrome의 최신 버전을 사용할 수 있어요.</p> : (
            <form onSubmit={e => {
              e.preventDefault();
              if (info.claimed) void open();
              else if (agreed) void open(preferredChoice(info.suggest));
              else setError('먼저 받은 초대장이 맞는지 확인해 주세요.');
            }} aria-busy={busy}>
              {error && <p className="error-text" role="alert">{error}</p>}
              {info.claimed
                ? <button className="btn-primary" type="submit" disabled={busy} aria-describedby="passkey-notice">{busy ? '기기에서 패스키 확인을 완료해 주세요…' : '내 패스키로 초대장 열기'}</button>
                : <ClaimConsent what="초대장" preferred={preferredChoice(info.suggest)} agreed={agreed} onAgreed={setAgreed}
                    busy={busy} onClaim={choice => void open(choice)} />}
            </form>
          )}
        </>
      )}
    </div></section>
  );
}
