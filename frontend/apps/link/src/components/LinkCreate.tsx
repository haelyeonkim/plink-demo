import Icon from '@shared/components/Icon';
import FormHead from '@shared/components/FormHead';
import InfoTip from '@shared/components/InfoTip';
import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { createArtworkDelivery, createLink, deadlineInstant, fetchArtworks, fetchContents } from '../api';
import { mutate } from '@shared/auth';
import { validateRecipients } from '../recipientValidation';
import type { ImportResult } from '@shared/components/BulkImport';
import type { ArtworkRecord, ContentSummary } from '../types';

/** "yyyy-MM-ddTHH:mm" in the operator's own zone, which is what the input speaks. */
function localInput(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
    + `T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

const DEFAULT_HOURS = 72;

/**
 * Registering a link is its own task, so it gets its own page - the same shape as adding
 * an event on the ticket side. Recipients are issued afterwards, in the console.
 */
export default function LinkCreate() {
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [createdLinkId, setCreatedLinkId] = useState<number | null>(null);
  const [issuanceErrors, setIssuanceErrors] = useState<string[]>([]);
  const [expiresAt, setExpiresAt] = useState(
    localInput(new Date(Date.now() + DEFAULT_HOURS * 3600000)));
  const [recipients, setRecipients] = useState('');
  const [notify, setNotify] = useState(false);
  // A link opens an external address, saved content, or a snapshot of selected works.
  const [target, setTarget] = useState<'url' | 'content' | 'artworks'>('url');
  const [contentId, setContentId] = useState('');
  const [contents, setContents] = useState<ContentSummary[]>([]);
  const [artworks, setArtworks] = useState<ArtworkRecord[]>([]);
  const [selectedWorks, setSelectedWorks] = useState<number[]>([]);

  useEffect(() => { fetchContents().then(setContents).catch(() => setContents([])); }, []);
  useEffect(() => { fetchArtworks().then(setArtworks).catch(() => setArtworks([])); }, []);

  // One address per line, or pasted from a sheet. Empty means the link is created and
  // the addresses are issued later in the console.
  const validation = validateRecipients(recipients);
  const addresses = validation.rows.map(row => row.email);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || createdLinkId !== null || validation.errors.length > 0) return;
    setBusy(true);
    setError('');
    const data = new FormData(event.currentTarget);
    try {
      if (target === 'content' && !contentId) throw new Error('연결할 콘텐츠를 선택해 주세요.');
      const options = {
        title: String(data.get('title') || '') || undefined,
        expiresAt: deadlineInstant(expiresAt) ?? undefined,
        maxViews: Number(data.get('maxViews') || 0) || undefined,
      };
      const link = target === 'artworks'
        ? await createArtworkDelivery({ ...options, artworkIds: selectedWorks, notify: false })
        : await createLink({
        originalUrl: target === 'url' ? String(data.get('originalUrl')) : undefined,
        contentId: target === 'content' ? Number(contentId) : undefined,
        ...options,
      });
      setCreatedLinkId(link.id);
      if (addresses.length > 0) {
        const response = await mutate(`/api/links/${link.id}/recipients/bulk`, {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ notify, rows: addresses.map(email => ({ email })) }),
        });
        const result = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(result.error || '수신자를 발급하지 못했어요.');
        const outcome = result as ImportResult;
        if (!Array.isArray(outcome.results) || typeof outcome.failed !== 'number') {
          throw new Error('발급 결과를 확인하지 못했어요. 생성된 링크에서 수신자를 확인해 주세요.');
        }
        if (outcome.failed > 0 || outcome.results.some(row => !row.ok)) {
          setError(`링크는 생성됐지만 수신자 ${outcome.failed}명의 발급에 실패했어요. 생성된 링크에서 실패한 수신자를 추가해 주세요.`);
          setIssuanceErrors(outcome.results.filter(row => !row.ok).map(row =>
            `${validation.rows[row.row - 1]?.line ?? row.row}번째 줄 (${row.email}): ${row.error || '발급 실패'}`));
          return;
        }
        navigate(`/links/${link.id}?tab=links`, { replace: true });
        return;
      }
      navigate(`/links/${link.id}?tab=issue`, { replace: true });
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : '링크를 만들지 못했어요.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="page-section page-wide form-page">
      <FormHead trail={[['링크 관리', '/links']]} title="링크 추가">
        만든 뒤 받는 사람마다 개인 주소를 하나씩 발급해요. 처음 열고 패스키를 등록한 사람에게만 열리고, 다른 사람에게 넘겨도 열리지 않아요.
      </FormHead>

      <form className="form-card" onSubmit={submit}>
        <div className="form-grid">
        <div className="field form-wide">
          <label htmlFor="link-target">무엇을 열까요</label>
          <select id="link-target" value={target}
            onChange={event => setTarget(event.target.value as 'url' | 'content' | 'artworks')}>
            <option value="url">외부 주소 (이미 올려 둔 문서나 페이지)</option>
            <option value="content">여기서 만든 콘텐츠</option>
            <option value="artworks">작품 선택 (수신자별 맞춤 작품 목록)</option>
          </select>
        </div>
        {target === 'url' ? (
          <div className="field form-wide">
            <label htmlFor="originalUrl">원본 주소</label>
            <input id="originalUrl" name="originalUrl" type="url" required
              placeholder="https://example.com/my-document" aria-describedby="original-url-notice" />
            <p id="original-url-notice" className="error-text">
              받는 사람이 문서나 페이지를 열면, 원래 주소도 볼 수 있습니다.
            </p>
          </div>
        ) : target === 'content' ? (
          <div className="field form-wide">
            <label htmlFor="link-content">콘텐츠
              <InfoTip label="콘텐츠">여기서 만든 콘텐츠는 주소가 따로 없고, 수신자의 패스키로만 열립니다.</InfoTip></label>
            <select id="link-content" value={contentId} required
              onChange={event => setContentId(event.target.value)}>
              <option value="">콘텐츠를 선택하세요</option>
              {contents.map(content => (
                <option key={content.id} value={content.id}>{content.title}</option>
              ))}
            </select>
            <p className="hint-text">
              {contents.length === 0 ? '아직 만든 콘텐츠가 없어요. ' : ''}
              <Link to="/links/contents/new">콘텐츠 만들기</Link>
            </p>
          </div>
        ) : <div className="field form-wide">
          <label id="artwork-picker-label">전달할 작품 ({selectedWorks.length}점 선택)</label>
          {artworks.length === 0 ? <p className="hint-text">
            저장된 작품이 없어요. <Link to="/links/contents/new">URL 또는 PDF에서 작품 가져오기</Link>
          </p> : <div className="artwork-picker" role="group" aria-labelledby="artwork-picker-label">
            {artworks.map(artwork => {
              const checked = selectedWorks.includes(artwork.id);
              return <button type="button" key={artwork.id}
                className={`artwork-pick-card${checked ? ' selected' : ''}`} aria-pressed={checked}
                onClick={() => setSelectedWorks(current => current.includes(artwork.id)
                  ? current.filter(id => id !== artwork.id) : [...current, artwork.id])}>
                {artwork.image
                  ? <img src={artwork.image} alt="" loading="lazy" referrerPolicy="no-referrer" />
                  : <span className="artwork-pick-placeholder">이미지 없음</span>}
                <span><b>{artwork.title || '제목 없음'}</b><small>{artwork.artist || '작가 미입력'}
                  {artwork.year ? ` · ${artwork.year}` : ''}</small></span>
              </button>;
            })}
          </div>}
        </div>}
        <div className="field form-wide">
          <label htmlFor="title">제목 <span className="form-optional">선택</span></label>
          <input id="title" name="title" placeholder="예: Q3 브랜드 리뉴얼 제안서" />
        </div>
        <div className="field">
          <label htmlFor="maxViews">최대 열람 <span className="form-optional">선택</span></label>
          <input id="maxViews" name="maxViews" type="number" min={0} placeholder="0 = 제한 없음" />
        </div>
        <div className="field">
          <label htmlFor="expiresAt">만료 일시
            <InfoTip label="만료 일시">비워 두면 만료되지 않습니다.</InfoTip></label>
          <div className="expiry-input">
            <input id="expiresAt" type="datetime-local" value={expiresAt}
              onChange={event => setExpiresAt(event.target.value)} />
            <button type="button" className="expiry-clear" aria-label="만료 일시 지우기"
              title="만료 일시 지우기" disabled={!expiresAt}
              onClick={() => setExpiresAt('')}>
              <Icon name="close" />
            </button>
          </div>
        </div>
        <div className="field form-wide">
          <label htmlFor="recipients">수신자 이메일 <span className="form-optional">선택</span>
            <InfoTip label="수신자 이메일">
              여기에 적으면 링크를 만들면서 <b>사람마다 개인 주소를 하나씩</b> 발급합니다. 비워 두면
              링크만 만들고 나중에 발급할 수 있어요. 엑셀에서 복사한 표도 붙여넣을 수 있습니다.
            </InfoTip></label>
          <textarea id="recipients" rows={4} value={recipients}
            aria-invalid={validation.errors.length > 0} aria-describedby="recipient-errors"
            placeholder={'한 줄에 한 명씩\nkim@example.com\nlee@example.com'}
            onChange={event => setRecipients(event.target.value)} />
          <div id="recipient-errors" aria-live="polite">
            {validation.errors.length > 0 && <ul className="error-text">
              {validation.errors.map(message => <li key={message}>{message}</li>)}
            </ul>}
          </div>
        </div>
        </div>
        {error && <p className="error-text" role="alert">{error}</p>}
        {issuanceErrors.length > 0 && <ul className="error-text">
          {issuanceErrors.map((message, index) => <li key={index}>{message}</li>)}
        </ul>}
        {createdLinkId !== null && !busy && <p className="hint-text">
          링크는 이미 생성되었습니다. 중복 생성하지 않고 수신자 발급 결과를 확인해 주세요.{' '}
          <Link className="crumb-link" to={`/links/${createdLinkId}?tab=links`}>생성된 링크 관리로 이동</Link>
        </p>}
        <div className="form-submit">
          <div className="form-submit-note">
            {addresses.length > 0 && (
              <label className="form-check">
                <input type="checkbox" checked={notify}
                  onChange={event => setNotify(event.target.checked)} />
                발급하면서 {addresses.length}명에게 메일로 보내기
              </label>
            )}
          </div>
          <div className="form-submit-buttons">
            <Link className="btn-secondary" to="/links">취소</Link>
            <button className="btn-primary" type="submit"
              disabled={busy || createdLinkId !== null || validation.errors.length > 0 || (target === 'artworks' && selectedWorks.length === 0)}>
              {busy ? '만드는 중…' : addresses.length > 0 ? `링크 만들고 ${addresses.length}명 발급`
                : target === 'artworks' ? `선택 작품 ${selectedWorks.length}점으로 링크 만들기` : '링크 만들기'}
            </button>
          </div>
        </div>
      </form>
    </section>
  );
}
