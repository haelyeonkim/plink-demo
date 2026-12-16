import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { read, type SessionRow } from '../console/model';
import { duration } from './EventStats';
import { won } from './Revenue';

interface Glance {
  issued: number; admittedPeople: number; avgStayMinutes: number | null; peakInside: number;
}
interface Takings {
  revenue: number; tickets: number; unpriced: number; paid: number;
  admittedRevenue: number; noShowRevenue: number; priced: boolean;
}

const num = (value: number) => value.toLocaleString('ko-KR');
const share = (part: number, whole: number) => whole > 0 ? `${Math.round((part / whole) * 100)}%` : '–';

/**
 * The overview's look at the Insights screens: how many came, how long they stayed and what
 * the tickets brought in. Each figure opens the screen it comes from, so the numbers match.
 */
export default function InsightsCard({ session, upcoming }: { session: SessionRow; upcoming: boolean }) {
  const [glance, setGlance] = useState<Glance | null>(null);
  const [takings, setTakings] = useState<Takings | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let live = true;
    setGlance(null); setTakings(null); setFailed(false);
    fetch(`/api/admin/sessions/${session.id}/stats`).then(read)
      .then(data => { if (live) setGlance((data as { kpis: Glance }).kpis); })
      .catch(() => { if (live) setFailed(true); });
    fetch(`/api/admin/sessions/${session.id}/revenue`).then(read)
      .then(data => {
        if (!live) return;
        const report = data as { totals: Omit<Takings, 'priced'>; prices: { base: number | null; tiers: Record<string, number> } };
        setTakings({ ...report.totals,
          priced: report.prices.base != null || Object.keys(report.prices.tiers).length > 0 || report.totals.paid > 0 });
      })
      .catch(() => { if (live) setFailed(true); });
    return () => { live = false; };
  }, [session.id]);

  const waiting = <strong className="kpi-num kpi-idle">{failed ? '불러오지 못함' : '모으는 중'}</strong>;
  const noneYet = upcoming && (glance?.admittedPeople ?? 0) === 0;

  return (
    <section className="console-card insight-card" aria-labelledby="overview-insights">
      <div className="console-card-head">
        <h3 id="overview-insights">인사이트</h3>
        <span className="insight-links"><Link to="?tab=stats">관람 통계</Link><Link to="?tab=revenue">매출</Link></span>
      </div>
      <div className="insight-grid">
        <Link className="insight" to="?tab=stats">
          <span className="kpi-label">입장률</span>
          {!glance ? waiting : noneYet ? (
            <><strong className="kpi-num kpi-idle">당일 집계</strong><span className="kpi-note">발급 {num(glance.issued)}장 · 입장하면 채워져요</span></>
          ) : (
            <><strong className="kpi-num">{share(glance.admittedPeople, glance.issued)}</strong>
              <span className="kpi-note">입장 {num(glance.admittedPeople)}명 / 발급 {num(glance.issued)}장</span></>
          )}
        </Link>
        <Link className="insight" to="?tab=stats">
          <span className="kpi-label">평균 체류</span>
          {!glance ? waiting : glance.avgStayMinutes == null ? (
            <><strong className="kpi-num kpi-idle">{noneYet ? '당일 집계' : '기록 없음'}</strong>
              <span className="kpi-note">퇴장까지 기록된 방문이 생기면 보여요</span></>
          ) : (
            <><strong className="kpi-num">{duration(glance.avgStayMinutes)}</strong>
              <span className="kpi-note">최대 동시 체류 {num(glance.peakInside)}명</span></>
          )}
        </Link>
        <Link className={`insight${takings && takings.unpriced > 0 && takings.tickets > 0 ? ' insight-warn' : ''}`}
          to={takings && !takings.priced ? '?tab=settings&sec=price' : '?tab=revenue'}>
          <span className="kpi-label">총 매출</span>
          {!takings ? waiting : !takings.priced ? (
            <><strong className="kpi-num kpi-idle">입장료 미설정</strong><span className="kpi-note">이벤트 설정에서 입장료를 정해 주세요</span></>
          ) : (
            <><strong className="kpi-num">{won(takings.revenue)}</strong>
              <span className="kpi-note">{takings.unpriced > 0
                ? `입장료 미기록 ${num(takings.unpriced)}장`
                : noneYet ? `유료 ${num(takings.paid)}장` : `입장 기준 ${won(takings.admittedRevenue)} · 노쇼 ${won(takings.noShowRevenue)}`}</span></>
          )}
        </Link>
      </div>
    </section>
  );
}
