import { useState } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import FormHead from '@shared/components/FormHead';
import InfoTip from '@shared/components/InfoTip';
import { DateTimeField } from '@shared/components/DatePicker';
import { mutate } from '@shared/auth';

/** Creating a session is its own task, so it gets its own page rather than a corner of the console. */
export default function SessionCreate() {
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    const data = new FormData(event.currentTarget);
    try {
      const startsAt = new Date(String(data.get('startsAt'))).toISOString();
      const gateOpensRaw = String(data.get('gateOpensAt') || '');
      const response = await mutate('/api/admin/sessions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: data.get('name'),
          venue: data.get('venue'),
          startsAt,
          gateOpensAt: gateOpensRaw ? new Date(gateOpensRaw).toISOString() : null,
        }),
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error || '이벤트를 만들지 못했어요.');
      navigate('/tickets', { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : '이벤트를 만들지 못했어요.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="page-section page-wide form-page">
      <FormHead title="이벤트 추가">
        이름과 시작 시각만 있으면 만들 수 있어요. 재입장·얼굴 정책과 발급 항목은 만든 뒤 이벤트 설정에서 정해요.
      </FormHead>

      <form className="form-card" onSubmit={submit}>
        <div className="form-grid">
          <div className="field form-wide">
            <label htmlFor="name">이벤트 이름</label>
            <input id="name" name="name" required placeholder="2026 봄 콘서트 1회차" />
          </div>
          <div className="field form-wide">
            <label htmlFor="venue">장소 <span className="form-optional">선택</span></label>
            <input id="venue" name="venue" placeholder="서울 데모홀" />
          </div>
          <div className="field">
            <label htmlFor="startsAt">시작 시각</label>
            <DateTimeField id="startsAt" name="startsAt" required label="시작 시각 고르기" defaultTime="19:00" />
          </div>
          <div className="field">
            <label htmlFor="gateOpensAt">개찰 시각 <span className="form-optional">선택</span>
              <InfoTip label="개찰 시각">
                개찰 시각을 지정하면 그 전에는 입장이 거부됩니다.
              </InfoTip></label>
            <DateTimeField id="gateOpensAt" name="gateOpensAt" label="개찰 시각 고르기" placeholder="언제든 입장" defaultTime="18:00" />
          </div>
        </div>
        {error && <p className="error-text" role="alert">{error}</p>}
        <div className="form-submit">
          <div className="form-submit-buttons">
            <Link className="btn-secondary" to="/tickets">취소</Link>
            <button className="btn-primary" type="submit" disabled={busy}>
              {busy ? '만드는 중…' : '이벤트 만들기'}
            </button>
          </div>
        </div>
      </form>
    </section>
  );
}
