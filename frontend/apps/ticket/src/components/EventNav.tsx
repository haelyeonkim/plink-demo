import ConsoleNav, { NAV_ICONS, type ConsoleNavEntry } from '@shared/components/ConsoleNav';
import { eventWhen, type SessionRow } from '../console/model';

export type ConsoleTab = 'overview' | 'stats' | 'tickets' | 'issue' | 'revenue' | 'movements' | 'gates' | 'booths' | 'coupons' | 'chat' | 'ads' | 'venue' | 'settings';

/** An event's own menu, down the left of its console. */
export default function EventNav({ session, tab, issued, inside, gatesUp, gatesAll, terminalsUp, terminalsAll, adsPending = 0 }: {
  session: SessionRow; tab: ConsoleTab;
  issued: number; inside: number; gatesUp: number; gatesAll: number;
  /** Booth terminals, counted apart from the doors. */
  terminalsUp: number; terminalsAll: number;
  /** Booth notices waiting for the organiser's approval. */
  adsPending?: number;
}) {
  const when = eventWhen(session.startsAt, session.scheduleEndsAt, session.dayCloseHour);
  const groups: Array<[string, ConsoleNavEntry<ConsoleTab>[]]> = [
    ['', [
      { key: 'overview', label: '개요', icon: NAV_ICONS.overview },
    ]],
    ['입장권', [
      { key: 'tickets', label: '발급 현황', icon: NAV_ICONS.list, badge: issued.toLocaleString(), badgeLabel: `발급 ${issued}장` },
      { key: 'issue', label: '발급', icon: NAV_ICONS.add },
    ]],
    ['현장 운영', [
      { key: 'movements', label: '실시간 입·퇴장', icon: NAV_ICONS.movements,
        ...(when === 'today' ? { badge: inside.toLocaleString(), badgeLabel: `지금 장내 ${inside}명` } : {}) },
      { key: 'gates', label: '게이트', icon: NAV_ICONS.gates,
        ...(gatesAll > 0 ? { badge: `${gatesUp}/${gatesAll}`, badgeLabel: `게이트 ${gatesAll}곳 중 ${gatesUp}곳 연결`,
          warn: gatesUp < gatesAll } : {}) },
      { key: 'booths', label: '부스', icon: NAV_ICONS.booths,
        ...(terminalsAll > 0 ? { badge: `${terminalsUp}/${terminalsAll}`, badgeLabel: `부스 단말 ${terminalsAll}대 중 ${terminalsUp}대 연결`,
          warn: terminalsUp < terminalsAll } : {}) },
      { key: 'coupons', label: '쿠폰', icon: NAV_ICONS.coupons },
    ]],
    ['장내 소통', [
      { key: 'chat', label: '장내 채팅', icon: NAV_ICONS.chat },
      { key: 'ads', label: '알림판', icon: NAV_ICONS.ads,
        ...(adsPending > 0 ? { badge: adsPending.toLocaleString(), badgeLabel: `승인 대기 ${adsPending}건`, warn: true } : {}) },
    ]],
    ['관람객 안내', [{ key: 'venue', label: '행사장 정보', icon: NAV_ICONS.venue }]],
    // Looking back rather than running the day: below the screens used on site.
    ['인사이트', [
      { key: 'stats', label: '관람 통계', icon: NAV_ICONS.stats },
      { key: 'revenue', label: '매출', icon: NAV_ICONS.revenue },
    ]],
    ['설정', [{ key: 'settings', label: '이벤트 설정', icon: NAV_ICONS.settings }]],
  ];
  return <ConsoleNav label="이벤트 메뉴" current={tab} groups={groups} />;
}
