import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { mutate } from '@shared/auth';
import { read, type SessionRow } from '../console/model';

/** The event's price list: a base price for any ticket, and one per tier. Null is "no price". */
export interface PriceList { base: number | null; tiers: Record<string, number> }

interface Tally {
  tickets: number; revenue: number; priced: number; unpriced: number; free: number;
  admitted: number; admittedRevenue: number; noShow: number; noShowRevenue: number;
}
interface Report {
  generatedAt: string;
  prices: PriceList;
  totals: Tally & { paid: number; averagePaid: number | null; invited: number; revoked: number; revokedAmount: number };
  tiers: Array<Tally & { tier: string | null; listPrice: number | null }>;
  passes: Array<Tally & { pass: string }>;
  daily: Array<{ date: string; tickets: number; revenue: number }>;
}

export const won = (value: number | null | undefined) => value == null ? '–' : `${value.toLocaleString()}원`;
const num = (value: number) => value.toLocaleString();
const share = (part: number, whole: number) => whole === 0 ? '–' : `${Math.round((part / whole) * 100)}%`;

export async function fetchPrices(sessionId: number): Promise<PriceList> {
  return await read(await fetch(`/api/admin/sessions/${sessionId}/prices`)) as PriceList;
}

/** "15,000원" for a ticket of this tier, by the event's list; null when the list says nothing. */
export function listPrice(prices: PriceList | null, tier: string | null | undefined): number | null {
  if (!prices) return null;
  if (tier && prices.tiers[tier] != null) return prices.tiers[tier];
  return prices.base;
}

/** Digits only, for an amount box: "15,000" stays readable as it is typed. */
function amountText(raw: string): string {
  const digits = raw.replace(/\D/g, '').slice(0, 9);
  return digits ? Number(digits).toLocaleString() : '';
}

/**
 * 이벤트 설정 › 입장료. A base price and one per tier; a ticket issued afterwards takes its
 * tier's price, or the base price. Tickets already issued keep what they were recorded at.
 */
export function PriceSettings({ sessionId, tiers, onNotice, onError }: {
  sessionId: number; tiers: string[];
  onNotice: (text: string) => void; onError: (text: string) => void;
}) {
  const [base, setBase] = useState('');
  const [byTier, setByTier] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    let live = true;
    setLoaded(false);
    fetchPrices(sessionId).then(prices => {
      if (!live) return;
      setBase(prices.base == null ? '' : prices.base.toLocaleString());
      setByTier(Object.fromEntries(Object.entries(prices.tiers).map(([tier, amount]) => [tier, amount.toLocaleString()])));
      setLoaded(true);
    }).catch(err => onError(err instanceof Error ? err.message : '입장료를 불러오지 못했어요.'));
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionId]);

  // A tier that was priced and has since left the tier list still shows, so it can be cleared.
  const shown = [...tiers, ...Object.keys(byTier).filter(tier => !tiers.includes(tier))];

  async function save() {
    setSaving(true);
    try {
      const strip = (text: string) => text.replace(/,/g, '');
      await read(await mutate(`/api/admin/sessions/${sessionId}/prices`, {
        method: 'PUT', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          base: strip(base) || null,
          tiers: Object.fromEntries(shown.map(tier => [tier, strip(byTier[tier] ?? '') || null])),
        }),
      }));
      onNotice('입장료를 저장했어요. 지금부터 발급하는 입장권에 적용돼요.');
    } catch (err) {
      onError(err instanceof Error ? err.message : '입장료를 저장하지 못했어요.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <form className="settings-form price-form" onSubmit={event => { event.preventDefault(); void save(); }}>
      <div className="field">
        <label htmlFor="price-base">기본 입장료</label>
        <div className="amount-input">
          <input id="price-base" inputMode="numeric" value={base} disabled={!loaded} placeholder="예: 15,000"
            onChange={event => setBase(amountText(event.target.value))} />
          <span>원</span>
        </div>
        <small className="hint-text">등급 가격이 없는 입장권은 이 금액으로 기록돼요. 비워 두면 금액을 기록하지 않아요.</small>
      </div>
      {shown.length > 0 && (
        <div className="price-tiers">
          <span className="price-tiers-head">등급별 입장료</span>
          {shown.map(tier => (
            <div className="field price-tier" key={tier}>
              <label htmlFor={`price-tier-${tier}`}>{tier}{!tiers.includes(tier) && <small> · 등급 목록에 없음</small>}</label>
              <div className="amount-input">
                <input id={`price-tier-${tier}`} inputMode="numeric" disabled={!loaded}
                  value={byTier[tier] ?? ''} placeholder={base ? `기본 ${base}` : '예: 50,000'}
                  onChange={event => setByTier(current => ({ ...current, [tier]: amountText(event.target.value) }))} />
                <span>원</span>
              </div>
            </div>
          ))}
          <small className="hint-text">초대·무료 등급은 0을 넣으면 무료로 기록돼요.</small>
        </div>
      )}
      {tiers.length === 0 && (
        <p className="hint-text">등급을 나누면 등급마다 다른 입장료를 정할 수 있어요. 등급은 위 발급 항목에서 추가해요.</p>
      )}
      <p className="hint-text">입장료는 매출 보고서에 쓰는 기록이에요. Passlink가 결제를 받지는 않아요.
        이미 발급한 입장권의 금액은 바뀌지 않으니, 바꾸려면 발급 현황에서 골라 입장료를 다시 기록하세요.</p>
      <div className="settings-actions">
        <button className="btn-primary" type="submit" disabled={saving || !loaded}>{saving ? '저장 중…' : '입장료 저장'}</button>
      </div>
    </form>
  );
}

/** 발급 현황 › 선택한 입장권 › 입장료 기록: one amount on every chosen ticket, or none. */
export function PriceDialog({ count, busy, onSave, onCancel }: {
  count: number | null; busy: boolean;
  onSave: (amount: number | null) => void; onCancel: () => void;
}) {
  const [text, setText] = useState('');
  useEffect(() => { if (count != null) setText(''); }, [count]);
  useEffect(() => {
    if (count == null || busy) return;
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') onCancel(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [count, busy, onCancel]);
  if (count == null) return null;
  const amount = text ? Number(text.replace(/,/g, '')) : null;
  return (
    <div className="modal-backdrop" role="presentation" onClick={busy ? undefined : onCancel}>
      <form className="modal" role="dialog" aria-modal="true" aria-labelledby="price-dialog-title"
        onClick={event => event.stopPropagation()}
        onSubmit={event => { event.preventDefault(); onSave(amount); }}>
        <h3 id="price-dialog-title">입장권 {num(count)}장의 입장료 기록</h3>
        <p className="modal-message">할인·현장 판매처럼 가격표와 다르게 받은 금액을 적어요. 무료는 0, 비워 두면 '미기록'이 돼요.</p>
        <div className="field">
          <label htmlFor="price-dialog-amount">받은 금액</label>
          <div className="amount-input">
            <input id="price-dialog-amount" inputMode="numeric" autoFocus value={text} placeholder="예: 10,000"
              onChange={event => setText(amountText(event.target.value))} />
            <span>원</span>
          </div>
        </div>
        <div className="modal-actions">
          <button type="button" className="btn-secondary" disabled={busy} onClick={onCancel}>취소</button>
          <button type="submit" className="btn-primary" disabled={busy}>
            {busy ? '기록 중…' : amount == null ? '미기록으로 바꾸기' : `${won(amount)}으로 기록`}</button>
        </div>
      </form>
    </div>
  );
}

function stamp(iso: string): string {
  const at = new Date(iso);
  return `${at.getFullYear()}. ${at.getMonth() + 1}. ${at.getDate()}. ${String(at.getHours()).padStart(2, '0')}:${String(at.getMinutes()).padStart(2, '0')}`;
}

function shortDate(iso: string): string {
  const [, month, day] = iso.split('-');
  return `${Number(month)}. ${Number(day)}.`;
}

/** One row of a breakdown table: tickets, money, and how much of it came through the gate. */
function TallyCells({ row }: { row: Tally }) {
  return (
    <>
      <td className="num">{num(row.tickets)}</td>
      <td className="num strong">{won(row.revenue)}</td>
      <td className="num">{num(row.admitted)} <small className="muted">({share(row.admitted, row.tickets)})</small></td>
      <td className="num">{won(row.admittedRevenue)}</td>
      <td className="num">{num(row.noShow)}</td>
      <td className="num">{won(row.noShowRevenue)}</td>
    </>
  );
}

const TALLY_HEAD = (
  <>
    <th className="num">장수</th><th className="num">매출</th><th className="num">입장</th>
    <th className="num">입장 매출</th><th className="num">노쇼</th><th className="num">노쇼 금액</th>
  </>
);

/**
 * 매출 보고서: what the event's tickets sold for by the amounts recorded on them, set
 * against who came. It reads as a document - one page, printable - so it can be handed to
 * whoever settles the event's accounts.
 */
export default function RevenueReport({ session }: { session: SessionRow }) {
  const [report, setReport] = useState<Report | null>(null);
  const [error, setError] = useState('');

  useEffect(() => { setReport(null); }, [session.id]);
  useEffect(() => {
    let live = true;
    setError('');
    fetch(`/api/admin/sessions/${session.id}/revenue`).then(read)
      .then(data => { if (live) setReport(data as Report); })
      .catch(err => { if (live) setError(err instanceof Error ? err.message : '매출 보고서를 불러오지 못했어요.'); });
    return () => { live = false; };
  }, [session.id]);

  if (error && !report) return <p className="error-text" role="alert">{error}</p>;
  if (!report) return <p className="console-none">매출을 모으고 있어요.</p>;

  const t = report.totals;
  const noPrices = report.prices.base == null && Object.keys(report.prices.tiers).length === 0;
  const dailyMax = Math.max(1, ...report.daily.map(day => day.revenue));
  const tierName = (tier: string | null) => tier ?? '등급 없음';

  return (
    <article className="revenue-report" aria-labelledby="revenue-title">
      <header className="revenue-head">
        <div>
          <p className="revenue-kicker">매출 보고서</p>
          <h3 id="revenue-title">{session.name}</h3>
          <p className="muted">{stamp(report.generatedAt)} 기준 · 입장권에 기록된 입장료로 계산</p>
        </div>
        <button type="button" className="btn-secondary revenue-print" onClick={() => window.print()}>인쇄 · PDF로 저장</button>
      </header>

      {(noPrices || t.unpriced > 0) && t.tickets > 0 && (
        <p className="revenue-warn" role="note">
          {t.unpriced === t.tickets
            ? '아직 입장료가 기록된 입장권이 없어 매출이 0원으로 보여요. '
            : `입장료가 기록되지 않은 입장권 ${num(t.unpriced)}장은 0원으로 계산했어요. `}
          {noPrices && <><Link to="?tab=settings&sec=price">이벤트 설정 › 입장료</Link>에서 가격표를 정하고, </>}
          이미 발급한 입장권은 <Link to="?tab=tickets">발급 현황</Link>에서 골라 입장료를 기록하세요.
        </p>
      )}

      <section className="kpi-grid revenue-kpis" aria-label="요약">
        <div className="kpi">
          <span className="kpi-label">총 매출</span>
          <strong className="kpi-num">{won(t.revenue)}</strong>
          <span className="kpi-note">유효한 입장권 {num(t.tickets)}장{t.revoked > 0 ? ` · 비활성화 ${num(t.revoked)}장 제외` : ''}</span>
        </div>
        <div className="kpi">
          <span className="kpi-label">입장 기준 매출</span>
          <strong className="kpi-num">{won(t.admittedRevenue)}</strong>
          <span className="kpi-note">실제로 들어온 {num(t.admitted)}장 · 매출의 {share(t.admittedRevenue, t.revenue)}</span>
        </div>
        <div className={`kpi${t.noShowRevenue > 0 ? ' kpi-warn' : ''}`}>
          <span className="kpi-label">노쇼 금액</span>
          <strong className="kpi-num">{won(t.noShowRevenue)}</strong>
          <span className="kpi-note">오지 않은 {num(t.noShow)}장 · 노쇼율 {share(t.noShow, t.tickets)}</span>
        </div>
        <div className="kpi">
          <span className="kpi-label">유료 평균 단가</span>
          <strong className="kpi-num">{won(t.averagePaid)}</strong>
          <span className="kpi-note">유료 {num(t.paid)}장 · 무료 {num(t.free)}장{t.unpriced > 0 ? ` · 미기록 ${num(t.unpriced)}장` : ''}</span>
        </div>
      </section>

      <section className="console-card">
        <div className="console-card-head"><h4>등급별</h4></div>
        <div className="console-table-box flat">
          <table className="console-table revenue-table">
            <thead><tr><th>등급</th><th className="num">가격표</th>{TALLY_HEAD}</tr></thead>
            <tbody>
              {report.tiers.map(row => (
                <tr key={row.tier ?? ''}>
                  <td>{tierName(row.tier)}</td>
                  <td className="num muted">{won(row.listPrice)}</td>
                  <TallyCells row={row} />
                </tr>
              ))}
              {report.tiers.length === 0 && <tr><td colSpan={8} className="console-none">아직 발급한 입장권이 없어요.</td></tr>}
            </tbody>
            {report.tiers.length > 1 && (
              <tfoot><tr><td className="strong">합계</td><td /><TallyCells row={t} /></tr></tfoot>
            )}
          </table>
        </div>
      </section>

      {report.passes.length > 0 && (
        <section className="console-card">
          <div className="console-card-head"><h4>입장권 종류별</h4></div>
          <div className="console-table-box flat">
            <table className="console-table revenue-table">
              <thead><tr><th>종류</th>{TALLY_HEAD}</tr></thead>
              <tbody>
                {report.passes.map(row => <tr key={row.pass}><td>{row.pass}</td><TallyCells row={row} /></tr>)}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {report.daily.length > 0 && (
        <section className="console-card">
          <div className="console-card-head"><h4>발급일별</h4></div>
          <ol className="revenue-days">
            {report.daily.map(day => (
              <li key={day.date}>
                <span className="revenue-day">{shortDate(day.date)}</span>
                <span className="revenue-bar" aria-hidden="true"><i style={{ width: `${(day.revenue / dailyMax) * 100}%` }} /></span>
                <span className="num">{won(day.revenue)}</span>
                <span className="num muted">{num(day.tickets)}장</span>
              </li>
            ))}
          </ol>
        </section>
      )}

      <footer className="revenue-foot">
        <p>매출은 각 입장권에 기록된 입장료의 합이에요. Passlink는 결제를 받지 않으므로 실제 입금·환불·수수료와는 다를 수 있어요.</p>
        <p>입장은 게이트를 한 번이라도 통과한 입장권, 노쇼는 한 번도 통과하지 않은 입장권이에요. 비활성화한 입장권은 매출에서 빠져요
          {t.revoked > 0 ? ` (${num(t.revoked)}장, ${won(t.revokedAmount)})` : ''}.
          {t.invited > 0 ? ` 관람객 초대로 발급된 ${num(t.invited)}장은 0원으로 기록돼요.` : ''}</p>
      </footer>
    </article>
  );
}
