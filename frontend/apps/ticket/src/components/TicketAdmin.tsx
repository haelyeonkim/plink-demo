import Icon from '@shared/components/Icon';
import { scrollToElement } from '@shared/scrollTo';
import { DateTimeField } from '@shared/components/DatePicker';
import InfoTip from '@shared/components/InfoTip';
import { Fragment, useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { mutate } from '@shared/auth';
import IssuedLink from './IssuedLink';
import ConfirmDialog from '@shared/components/ConfirmDialog';
import CatalogEditor from './CatalogEditor';
import RevenueReport, { PriceDialog, PriceSettings, fetchPrices, won, type PriceList } from './Revenue';
import type { ImportResult } from '@shared/components/BulkImport';
import IssuePanel, { type IssueInput, type IssueMode, type MailedResult } from './IssuePanel';
import EventTable from './EventTable';
import EventNav, { type ConsoleTab } from './EventNav';
import EventBar from './EventBar';
import EventOverview, { crowdLevel, outcomeTone } from './EventOverview';
import EventStats from './EventStats';
import { openLive, type LiveState } from '../ticket/live';
import { EMPTY_PAGE, ListFilter, Pager, useDebounced, type Paged } from './ListTools';
import RowMenu from './RowMenu';
import GateSetupQr, { type SetupTarget } from './GateSetupQr';
import { GateNameDialog, type FirstManager } from './GateDialogs';
import ConsoleChat from './ConsoleChat';
import ConsoleAds from './ConsoleAds';
import ConsoleVenue from './ConsoleVenue';
import ScheduleSettings from './ScheduleSettings';
import ConsoleCoupons from './ConsoleCoupons';
import { BoothManagerExtras, InviteManagerButton, TerminalManagers, useBoothManagers } from './BoothManagers';
import Toast from '@shared/components/Toast';
import {
  BoothRow, DIRECTION_LABEL, ScheduleView, dayShort, GateRow, INVITE_STATUS_LABEL, InviteStatus, IssuedTicket, MAX_PER_TICKET, OUTCOMES, Occupancy, PAGE_SIZE, SessionRow, TicketFieldRow, TicketFilter, TicketGroup, TicketGroupMember, TicketRow, TicketHistory, TicketSummary, UNMATCHED_LABEL, movementDirection, movementPlace, admitsPeople, clock, count, dayTime, eventTime, DELIVERY, eventWhen, hourLabel, localInput, percent, presenceState, read, shortTime, text, ticketState, validity,
} from '../console/model';

type Tab = ConsoleTab;
/** Each screen's title, which is also its entry in the event's menu. */
const SETTINGS_NAMES: Record<string, string> = { details: '이벤트 정보', policy: '재입장·퇴장', crowd: '혼잡도', invite: '초대' };

/** The overview has no name of its own to repeat from the menu: it says where the event stands. */
function overviewTitle(session: SessionRow): string {
  const when = eventWhen(session.startsAt, session.scheduleEndsAt, session.dayCloseHour);
  if (when === 'today') return '오늘 진행 중이에요';
  if (when === 'past') return '종료된 이벤트예요';
  const days = Math.ceil((new Date(session.startsAt).getTime() - Date.now()) / 86400000);
  return days > 0 ? `행사까지 ${days}일 남았어요` : '곧 시작해요';
}

const TAB_TITLES: Record<Tab, string> = {
  overview: '개요', stats: '관람 통계', tickets: '발급 현황', issue: '입장권 발급', revenue: '매출', movements: '실시간 입·퇴장',
  gates: '게이트', booths: '부스', coupons: '쿠폰', chat: '장내 채팅', ads: '알림판', venue: '행사장 정보', settings: '이벤트 설정',
};
/** What a screen's actions mean, behind an "i" beside its title. */
const TAB_HELP: Partial<Record<Tab, ReactNode>> = {
  revenue: <>
    <p>입장권마다 기록된 입장료를 더한 매출이에요. Passlink는 결제를 받지 않아요. 가격은 이벤트 설정 › 입장료에서 정하고, 할인처럼 다르게 받은 금액은 발급 현황에서 골라 기록해요.</p>
    <p>입장 기준 매출은 게이트를 한 번이라도 통과한 입장권만, 노쇼 금액은 한 번도 오지 않은 입장권만 더한 값이에요.</p>
  </>,
  stats: <>
    <p>이 이벤트에서 쌓인 숫자만 모아 보여요. 연락처 같은 개인정보는 들어 있지 않아요.</p>
    <p>입장한 사람은 한 번이라도 입장한 입장권 수예요. 평균 체류는 입장해서 퇴장할 때까지 한 번 머문 시간의 평균이고, 아직 장내에 있는 사람은 빼고 계산해요.</p>
  </>,
  tickets: <>
    <p><b>링크 다시 보내기</b>는 처음 보낸 링크를 그대로 다시 보냅니다. <b>새 링크로 재발급</b>은 새 링크를 만들고 그 순간
      이전 링크를 닫아요.</p>
    <p>비활성화해도 이미 장내에 있는 사람을 내보내지는 않아요.</p>
  </>,
  gates: <>
    <p>태블릿에서 설정 링크를 열고 인증번호를 입력하면 연결됩니다 - 긴 토큰을 직접 입력할 일은 없어요.</p>
    <p>게이트 하나는 단말 한 대에만 연결됩니다. 두 대가 같은 ID를 쓰면 각자 절반의 기록만 보게 되어
      장내 상태가 어긋나기 때문이에요. 단말을 교체하려면 연결을 해제해 주세요.</p>
    <p>단말 토큰에는 유효기간이 있고, <b>유효기간 갱신</b>은 토큰과 연결을 그대로 둔 채 날짜만 미룹니다 -
      현장에서 쓰는 태블릿은 기간이 얼마 남지 않으면 스스로 갱신합니다. 건물에 붙박이로 설치한
      단말이라면 <b>무제한</b>으로 두고, 필요할 때 다시 기간을 줄 수 있어요.</p>
  </>,
  ads: <>
    <p>부스는 자기 부스 글만 올리고 고칠 수 있고, 올리거나 고친 글은 여기서 승인해야 게시돼요.</p>
    <p>운영 글과 운영팀이 고친 글은 바로 게시되고, 맨 위에 고정할 수 있어요.</p>
  </>,
};
/** Settings is one page of sections; these are its sections, in order. */
type SettingsTab = 'event' | 'schedule' | 'policy' | 'face' | 'crowd' | 'invite' | 'fields' | 'price';
/** The settings forms that wait for the save bar, in the order they are saved. */
type SettingsKey = 'details' | 'policy' | 'face' | 'crowd' | 'invite';
const SETTINGS_ORDER: SettingsKey[] = ['details', 'policy', 'face', 'crowd', 'invite'];
const SETTINGS_TABS: Array<[SettingsTab, string]> = [
  ['event', '이벤트 정보'], ['schedule', '일정'], ['policy', '재입장 · 퇴장'], ['face', '얼굴 입장'], ['crowd', '혼잡도'], ['invite', '초대'],
  ['fields', '발급 항목'], ['price', '입장료'],
];
/**
 * The settings page is one long scroll; this is its table of contents. It stays at the top
 * and marks the section being read, so a long page never leaves you wondering where you are.
 */
function SettingsQuickNav() {
  const ids = [...SETTINGS_TABS.map(([key]) => `settings-${key}`), 'settings-delete'];
  const [current, setCurrent] = useState(ids[0]);
  useEffect(() => {
    const targets = ids.map(id => document.getElementById(id)).filter((el): el is HTMLElement => el !== null);
    if (typeof IntersectionObserver === 'undefined' || targets.length === 0) return;
    // A section counts as read once its top passes the upper fifth of the window.
    const seen = new Set<string>();
    const observer = new IntersectionObserver(entries => {
      for (const entry of entries) {
        if (entry.isIntersecting) seen.add(entry.target.id); else seen.delete(entry.target.id);
      }
      const first = ids.find(id => seen.has(id));
      if (first) setCurrent(first);
    }, { rootMargin: '-20% 0px -65% 0px' });
    targets.forEach(el => observer.observe(el));
    return () => observer.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <nav className="settings-quick" aria-label="설정 항목">
      {SETTINGS_TABS.map(([key, label]) => (
        <button key={key} type="button" aria-current={current === `settings-${key}` ? 'true' : undefined}
          onClick={() => scrollToElement(document.getElementById(`settings-${key}`))}>{label}</button>
      ))}
      <button type="button" className="danger" aria-current={current === 'settings-delete' ? 'true' : undefined}
        onClick={() => scrollToElement(document.getElementById('settings-delete'))}>이벤트 삭제</button>
    </nav>
  );
}

/** What each choice of who sees a group's entry status means, in one line. */
const INVITE_STATUS_HINT: Record<InviteStatus, string> = {
  OFF: '초대는 그대로 되지만, 입장 상태는 아무에게도 보여주지 않아요.',
  INVITER: '초대한 사람만 자기가 초대한 사람들의 입장 상태를 봐요.',
  GROUP: '일행 모두 서로의 입장 상태를 봐요.',
};

/** One line beside a ticket's address: who invited it, or how many it has invited of how many. */
function inviteNote(row: TicketRow): string | null {
  if (row.invitee) return row.invitedBy ? `초대: ${row.invitedBy.email}` : '초대';
  const used = row.invitesUsed ?? 0;
  const quota = row.inviteQuotaEffective;
  if (quota === undefined) return used ? `초대 ${used}명` : null;
  return used || quota ? `초대 ${used}/${quota}` : null;
}

const GROUP_STATE: Record<TicketGroupMember['state'], string> = { NOT_ENTERED: '미입장', INSIDE: '입장', OUTSIDE: '퇴장' };

/** One person's state in the console's group block: the same rules as the holder's screen. */
function groupPill(member: TicketGroupMember): { label: string; tone: string } {
  if (member.revoked) return { label: '비활성', tone: 'off' };
  if (!member.registered) return { label: '미등록', tone: 'pending' };
  if (member.state === 'INSIDE') return { label: `${clock(member.since)} 입장`, tone: 'in' };
  if (member.state === 'OUTSIDE') return { label: `${clock(member.since)} 퇴장`, tone: 'out' };
  return { label: GROUP_STATE.NOT_ENTERED, tone: 'wait' };
}

function sentDay(value: string): string {
  const d = new Date(value);
  return `${d.getMonth() + 1}/${d.getDate()} 보냄`;
}

/**
 * The group in a ticket's detail: its inviter and everyone they invited, with what the
 * inviter calls them and where each is. A row opens that ticket's own detail.
 */
function GroupBlock({ group, onOpen }: { group: TicketGroup; onOpen: (member: TicketGroupMember) => void }) {
  const cancelsQuota = group.quotaEffective;
  return (
    <section className="ticket-detail-part console-group" aria-labelledby="console-group-title">
      <div className="console-group-head">
        <h4 id="console-group-title">일행 {group.members.length}명
          <InfoTip label="일행">줄을 누르면 그 입장권 상세로 가요.</InfoTip></h4>
        {group.inviterId !== null && (
          <small>초대 {group.used}/{group.quotaEffective} · 취소 {group.cancelsUsed}/{cancelsQuota}</small>
        )}
      </div>
      <ul className="console-group-list">
        {group.members.map(member => {
          const pill = groupPill(member);
          const note = [
            member.role === 'INVITER' ? '초대한 사람' : member.name,
            member.role === 'INVITER' ? member.tier : null,
            member.revoked ? '비활성화함' : null,
            member.current ? '지금 보는 입장권' : null,
            !member.registered && !member.revoked && member.sentAt ? sentDay(member.sentAt) : null,
          ].filter(Boolean).join(' · ');
          return (
            <li key={member.ticketId} className={`${member.current ? 'is-current' : ''}${member.revoked ? ' is-off' : ''}`}>
              <button type="button" disabled={member.current} onClick={() => onOpen(member)}
                aria-label={member.current ? undefined : `${member.email} 상세 보기`}>
                <span className="console-group-who">
                  <b>{member.email}</b>
                  {note && <small>{note}</small>}
                </span>
                <span className={`pill pill-${pill.tone}`}>{pill.label}</span>
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/**
 * A ticket's invite count in its detail: its tier's, or one of its own, which can be set
 * here and taken back. Not shown for an invitee, who never invites.
 */
function InviteQuotaControl({ row, busy, onSave }: {
  row: TicketRow; busy: boolean; onSave: (quota: number | null) => Promise<boolean>;
}) {
  const own = row.inviteQuota ?? null;
  const effective = row.inviteQuotaEffective ?? 0;
  const used = row.invitesUsed ?? 0;
  const [value, setValue] = useState(String(effective));
  useEffect(() => { setValue(String(effective)); }, [row.ticketId, effective]);
  const parsed = value.trim() === '' ? NaN : Number(value);
  const valid = Number.isInteger(parsed) && parsed >= 0 && parsed <= 100;
  return (
    <div className="invite-quota">
      <dt>초대 인원</dt>
      <dd>
        {own === null ? `등급 기본값 ${effective}명` : `개별 ${own}명`}
        {used > 0 ? ` · ${used}명 초대함` : ''}
        <form className="invite-quota-form" onSubmit={e => { e.preventDefault(); if (valid) void onSave(parsed); }}>
          <input type="number" min={0} max={100} step={1} inputMode="numeric" required aria-label="이 입장권의 초대 인원"
            value={value} onChange={e => setValue(e.target.value)} />
          <span>명</span>
          <button type="submit" className="btn-tiny" disabled={busy || !valid || parsed === own}>저장</button>
          {own !== null && (
            <button type="button" className="btn-tiny" disabled={busy} onClick={() => void onSave(null)}>기본값으로</button>
          )}
        </form>
        {used > effective && <small className="invite-quota-note">이미 {used}명을 초대해서 더 초대할 수 없어요. 보낸 초대는 그대로예요.</small>}
      </dd>
    </div>
  );
}


export default function TicketAdmin() {
  const { sessionId } = useParams<{ sessionId: string }>();
  const navigate = useNavigate();
  const [sessions, setSessions] = useState<SessionRow[]>([]);
  const [sessionsLoaded, setSessionsLoaded] = useState(false);
  // The event is the address: a console someone opened can be handed to a colleague.
  const selected = Number(sessionId) || null;
  // 발급 현황 is read a page at a time; the counts and taken values come separately so
  // the rest of the console never needs every row.
  const [ticketPage, setTicketPage] = useState<Paged<TicketRow>>(EMPTY_PAGE);
  const [ticketQuery, setTicketQuery] = useState('');
  const [ticketFilter, setTicketFilter] = useState<TicketFilter>('ALL');
  // The day whose visitors the list shows, for an event over several days; '' is every ticket.
  const [ticketDay, setTicketDay] = useState('');
  // The event's days and passes; empty for an event of one day.
  const [schedule, setSchedule] = useState<ScheduleView | null>(null);
  // The schedule lands only for the event still open, and only as its newest read: one
  // for the event before, arriving after a switch, would put that event's days on this
  // one - and 일정 저장 would then write them here.
  const openEvent = useRef<number | null>(selected);
  openEvent.current = selected;
  const scheduleSeq = useRef(0);
  const loadSchedule = useCallback(async (id: number) => {
    const seq = ++scheduleSeq.current;
    const current = () => seq === scheduleSeq.current && openEvent.current === id;
    try {
      const next = await read(await fetch(`/api/admin/sessions/${id}/schedule`)) as ScheduleView;
      if (current()) setSchedule(next);
    } catch {
      if (current()) setSchedule(null);
    }
  }, []);
  useEffect(() => { setTicketDay(''); setSchedule(null); if (selected !== null) void loadSchedule(selected); }, [selected, loadSchedule]);
  // The event's price list, for the 입장료 column and the issue form's hint.
  const [prices, setPrices] = useState<PriceList | null>(null);
  useEffect(() => {
    setPrices(null);
    if (selected === null) return;
    let live = true;
    fetchPrices(selected).then(next => { if (live) setPrices(next); }).catch(() => {});
    return () => { live = false; };
  }, [selected]);
  const [priceFor, setPriceFor] = useState<number[] | null>(null);
  // The page number belongs to one search: it is kept with the search it was chosen in,
  // so a new search reads its first page at once instead of the old page number first.
  const [ticketPaging, setTicketPaging] = useState({ key: '', page: 0 });
  const [summary, setSummary] = useState<TicketSummary | null>(null);
  // Tickets ticked for a bulk action, and the one whose detail is open beside the list.
  const [checked, setChecked] = useState<Set<number>>(new Set());
  const [openTicket, setOpenTicket] = useState<TicketRow | null>(null);
  const [history, setHistory] = useState<TicketHistory | null>(null);
  // The open ticket's group, when it was invited or has invited anyone.
  const [group, setGroup] = useState<TicketGroup | null>(null);
  // Bumped after anything that changes a list, so the page on screen is read again.
  const [revision, setRevision] = useState(0);
  const [occupancy, setOccupancy] = useState<Occupancy | null>(null);
  // Whether the numbers on screen are live, and when they last changed.
  const [liveState, setLiveState] = useState<LiveState>('connecting');
  const [updatedAt, setUpdatedAt] = useState<Date | null>(null);
  // Bumped whenever the room's chat or board changes, so their screens read again.
  const [roomTick, setRoomTick] = useState(0);
  const [shownCodes, setShownCodes] = useState<Set<string>>(new Set());
  // The settings page saves once, from a bar that shows while anything is changed.
  const settingsForms = {
    details: useRef<HTMLFormElement>(null), policy: useRef<HTMLFormElement>(null), face: useRef<HTMLFormElement>(null),
    crowd: useRef<HTMLFormElement>(null), invite: useRef<HTMLFormElement>(null),
  };
  // Whether the face form shows its options: they mean nothing while face entry is off.
  const [faceOn, setFaceOn] = useState<boolean | null>(null);
  useEffect(() => { setFaceOn(null); }, [selected]);
  const [settingsDirty, setSettingsDirty] = useState<Set<SettingsKey>>(new Set());
  const [savingSettings, setSavingSettings] = useState(false);
  // Whether any tier input grants invites before the save; null means as saved.
  const [inviteQuotaAny, setInviteQuotaAny] = useState<boolean | null>(null);
  useEffect(() => { setInviteQuotaAny(null); }, [selected]);
  // Counts edits per form, so a change typed while its save is on the way is not
  // marked saved along with it.
  const settingsEdits = useRef<Record<SettingsKey, number>>({ details: 0, policy: 0, face: 0, crowd: 0, invite: 0 });
  const markSettingsDirty = (key: SettingsKey) => {
    settingsEdits.current[key] += 1;
    setSettingsDirty(current => (current.has(key) ? current : new Set(current).add(key)));
  };
  const revertSettings = () => {
    settingsDirty.forEach(key => settingsForms[key].current?.reset());
    setInviteQuotaAny(null);
    setFaceOn(null);
    setSettingsDirty(new Set());
  };
  const [gateSetup, setGateSetup] = useState<{ gateId: string; setupUrl: string; setupCode: string; expiresAt?: string } | null>(null);
  // A setup link shown as a QR code for the tablet's camera.
  const [setupQr, setSetupQr] = useState<SetupTarget | null>(null);
  // A terminal is named when it is added, and can be renamed from its card.
  const [naming, setNaming] = useState<{ booth: BoothRow } | { gate: GateRow } | null>(null);
  const [issued, setIssued] = useState<IssuedTicket | null>(null);
  const [gates, setGates] = useState<GateRow[]>([]);
  const [booths, setBooths] = useState<BoothRow[]>([]);
  // Booth notices waiting for approval: the 알림판 entry in the menu says how many.
  const [adsPending, setAdsPending] = useState(0);
  // The hand-out sheet: open with a ticket to give to that one person, or with null to
  // choose the recipients inside. `pickTickets` is that choice - everybody, or a few.
  const [couponSheet, setCouponSheet] =
    useState<{ only: TicketRow | null; boothId?: number; ids?: number[] } | null>(null);
  const [pickTickets, setPickTickets] = useState(false);
  // "Everybody whose 등급 is VIP": a field and one of its values, found on the server.
  const [matchMode, setMatchMode] = useState(false);
  const [matchField, setMatchField] = useState('');
  const [matchValue, setMatchValue] = useState('');
  // Chosen recipients survive a new search: the list below the box changes, the choice
  // does not.
  const [chosen, setChosen] = useState<Map<number, TicketRow>>(new Map());
  const [pickQuery, setPickQuery] = useState('');
  const [pickPage, setPickPage] = useState<Paged<TicketRow>>(EMPTY_PAGE);
  const [sheetBooth, setSheetBooth] = useState<number | null>(null);
  const [sheetOffer, setSheetOffer] = useState<number | null>(null);
  // How many of the offer each recipient should end up holding.
  const [sheetQuantity, setSheetQuantity] = useState(1);
  // The sheet covers the page, so its own complaint has to be on the sheet.
  const [sheetError, setSheetError] = useState('');
  // The terminal whose coupon list is being edited, and the draft: offer -> gives on entry.
  const [grantGate, setGrantGate] = useState<GateRow | null>(null);
  const [grantDraft, setGrantDraft] = useState<Map<number, boolean>>(new Map());
  // Which tab is open is part of the address, so the browser's back button walks back
  // through the tabs the way it walks back through the pages.
  const [params, setParams] = useSearchParams();
  const requestedTab = params.get('tab');
  const tab: Tab = requestedTab !== null && requestedTab in TAB_TITLES ? (requestedTab as Tab) : 'overview';
  // An older link may still name a settings section; the page scrolls to it.
  const requestedSection = params.get('sec');

  function setTab(next: Tab) {
    setParams({ tab: next });
  }
  // Leaving settings unmounts its forms, which takes the unsaved values with them; the
  // bar must not come back claiming changes that are no longer on screen.
  useEffect(() => { if (tab !== 'settings') setSettingsDirty(new Set()); }, [tab]);
  useEffect(() => {
    if (tab !== 'settings' || !requestedSection) return;
    document.getElementById(`settings-${requestedSection}`)?.scrollIntoView({ block: 'start' });
  }, [tab, requestedSection, sessions.length]);
  // Which booth the 쿠폰 tab is looking at. It lives in the address like the other
  // tabs do, so the back button walks back through the stands.
  const boothTab = params.get('booth') === null ? null : Number(params.get('booth'));
  function setBoothTab(next: number | null) {
    setParams(next === null ? { tab: 'coupons' } : { tab: 'coupons', booth: String(next) });
  }
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [confirmField, setConfirmField] = useState<TicketFieldRow | null>(null);
  // Minting a link puts the old one out of use, so the row's button asks first rather
  // than doing it under a name that sounds like reading.
  const [confirmReissue, setConfirmReissue] = useState<{ row: TicketRow; notify: boolean } | null>(null);
  const [confirmTicket, setConfirmTicket] = useState<TicketRow | null>(null);
  const [confirmBulkOff, setConfirmBulkOff] = useState<number[] | null>(null);
  const [confirmBooth, setConfirmBooth] = useState<BoothRow | null>(null);
  // Both of these cut a working tablet off at the door, so the gate menu asks first.
  const [confirmGate, setConfirmGate] = useState<{ gate: GateRow; action: 'rotate' | 'release' | 'delete' } | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const loadSessions = useCallback(async () => {
    try { setSessions(await read(await fetch('/api/admin/sessions'))); }
    catch (err) { setError(err instanceof Error ? err.message : '이벤트를 불러오지 못했어요.'); }
    finally { setSessionsLoaded(true); }
  }, []);

  // Only the newest read may land: an older one still on its way - for the event that
  // was open before, or overtaken by a newer read - is cancelled and its answer dropped.
  // A read for an event that is no longer open is not started at all: an action that
  // finishes after the operator moved on would otherwise cancel the new event's read and
  // put the old event's numbers, gates and booths under the new one's name.
  const sessionLoad = useRef<AbortController | null>(null);
  const loadSession = useCallback(async (id: number) => {
    if (openEvent.current !== id) return;
    sessionLoad.current?.abort();
    const controller = new AbortController();
    sessionLoad.current = controller;
    const get = (path: string) =>
      fetch(`/api/admin/sessions/${id}/${path}`, { signal: controller.signal }).then(read);
    try {
      const [nextSummary, nextOccupancy, nextGates, nextBooths, nextAds] =
        await Promise.all([get('tickets/summary'), get('occupancy'), get('gates'), get('booths'), get('ads/summary')]);
      if (controller.signal.aborted || openEvent.current !== id) return;
      setAdsPending((nextAds as { pending: number }).pending ?? 0);
      setSummary(nextSummary);
      setOccupancy(nextOccupancy);
      setGates(nextGates);
      setBooths(nextBooths);
      setRevision(value => value + 1);
      setUpdatedAt(new Date());
    } catch (err) {
      if (controller.signal.aborted || openEvent.current !== id) return;
      setError(err instanceof Error ? err.message : '이벤트 정보를 불러오지 못했어요.');
    }
  }, []);

  // A new search or filter starts from the first page; a new event starts clean.
  const ticketSearch = useDebounced(ticketQuery.trim());
  const pagingKey = `${selected}|${ticketFilter}|${ticketSearch}|${ticketDay}`;
  const ticketPageNo = ticketPaging.key === pagingKey ? ticketPaging.page : 0;
  const setTicketPageNo = (page: number) => setTicketPaging({ key: pagingKey, page });
  // A choice is about the rows on screen: a new search, filter or page starts it over.
  useEffect(() => { setChecked(new Set()); }, [ticketSearch, ticketFilter, ticketPageNo, selected]);
  // Nothing of the event that was open before may stay on screen under the new one's name.
  useEffect(() => {
    setOpenTicket(null);
    // The issued card, a terminal's setup link and the coupon sheets all belong to the
    // event they were opened in.
    setIssued(null);
    setGateSetup(null);
    setSetupQr(null);
    setCouponSheet(null);
    setChosen(new Map());
    setGrantGate(null);
    setSettingsDirty(new Set());
    setSummary(null);
    setOccupancy(null);
    setGates([]);
    setBooths([]);
    setAdsPending(0);
    setTicketPage(EMPTY_PAGE);
    return () => { sessionLoad.current?.abort(); };
  }, [selected]);
  // The open ticket follows the list: after an action its row is read again.
  useEffect(() => {
    setOpenTicket(current => current
      ? ticketPage.items.find(row => row.ticketId === current.ticketId) ?? current : null);
  }, [ticketPage]);
  useEffect(() => {
    if (!openTicket) { setHistory(null); return; }
    let current = true;
    fetch(`/api/admin/tickets/${openTicket.ticketId}/history`).then(read)
      .then(data => { if (current) setHistory(data); })
      .catch(() => { if (current) setHistory(null); });
    return () => { current = false; };
  }, [openTicket?.ticketId, revision]);
  const inGroup = openTicket !== null && (openTicket.invitee === true || (openTicket.invitesUsed ?? 0) > 0);
  useEffect(() => {
    if (!openTicket || !inGroup) { setGroup(null); return; }
    let current = true;
    fetch(`/api/admin/tickets/${openTicket.ticketId}/group`).then(read)
      .then(data => { if (current) setGroup(data); })
      .catch(() => { if (current) setGroup(null); });
    return () => { current = false; };
  }, [openTicket?.ticketId, inGroup, revision]);

  /**
   * Opens another ticket's detail - the inviter, or someone in the group - whether or not
   * it is on the page of the list on screen: if not, it is found by its reference.
   */
  const openById = async (ticketId: number, ticketRef: string) => {
    const shown = ticketPage.items.find(row => row.ticketId === ticketId);
    if (shown) { setOpenTicket(shown); return; }
    if (selected === null) return;
    try {
      const query = new URLSearchParams({ page: '0', size: '20', filter: 'ALL', q: ticketRef });
      const found: { items: TicketRow[] } = await read(await fetch(`/api/admin/sessions/${selected}/tickets?${query}`));
      const row = found.items.find(item => item.ticketId === ticketId);
      if (row) setOpenTicket(row);
      else setError('그 입장권을 찾지 못했어요. 삭제되었을 수 있어요.');
    } catch (err) {
      setError(err instanceof Error ? err.message : '입장권을 불러오지 못했어요.');
    }
  };

  useEffect(() => {
    if (selected === null) return;
    const query = new URLSearchParams({
      page: String(ticketPageNo), size: String(PAGE_SIZE), filter: ticketFilter });
    if (ticketSearch) query.set('q', ticketSearch);
    if (ticketDay) query.set('day', ticketDay);
    let current = true;
    fetch(`/api/admin/sessions/${selected}/tickets?${query}`).then(read)
      .then(page => { if (current) setTicketPage(page); })
      .catch(err => { if (current) setError(err instanceof Error ? err.message : '입장권을 불러오지 못했어요.'); });
    return () => { current = false; };
  }, [selected, ticketPageNo, ticketFilter, ticketSearch, ticketDay, revision]);


  useEffect(() => { void loadSessions(); }, [loadSessions]);
  useEffect(() => { if (selected !== null) void loadSession(selected); }, [selected, loadSession]);
  useEffect(() => {
    if (selected === null) return;
    // Scans arrive as they happen; what follows is the fallback for a network that will
    // not carry the socket, which is why it can afford to be slow.
    // A busy door sends a movement for every scan; each one used to read the whole event
    // again. They are gathered into at most one read a second.
    let queuedReload: number | null = null;
    let lastReload = 0;
    const reloadSoon = () => {
      if (queuedReload !== null) return;
      queuedReload = window.setTimeout(() => {
        queuedReload = null;
        lastReload = Date.now();
        void loadSession(selected);
      }, Math.max(0, lastReload + 1000 - Date.now()));
    };
    // Set false when this event is left: a read it started may not land on the next one.
    let current = true;
    const live = openLive(`/ws/admin/sessions/${selected}`, message => {
      if (message.type === 'OCCUPANCY') { setOccupancy(message as unknown as Occupancy); setUpdatedAt(new Date()); }
      if (message.type === 'MOVEMENT') reloadSoon();
      if (['CHAT', 'CHAT_REPORT', 'CHAT_HIDE', 'CHAT_LIKE', 'ADS'].includes(message.type)) setRoomTick(value => value + 1);
      // A booth sent a notice in, or one was answered: only the badge's count is read again.
      if (message.type === 'ADS') {
        fetch(`/api/admin/sessions/${selected}/ads/summary`).then(read)
          .then(next => { if (current) setAdsPending((next as { pending: number }).pending ?? 0); })
          .catch(() => { /* the next full read brings it */ });
      }
    }, setLiveState);
    const timer = window.setInterval(() => { void loadSession(selected); }, 30000);
    return () => {
      current = false;
      live.close();
      window.clearInterval(timer);
      if (queuedReload !== null) window.clearTimeout(queuedReload);
    };
  }, [selected, loadSession]);

  // How many actions are on their way. The buttons that change something wait for them,
  // so a second click does not send the same thing twice.
  const [pending, setPending] = useState(0);
  const busy = pending > 0;

  /** Runs one console action; says whether it went through, having shown why if not. */
  async function act(action: () => Promise<void>): Promise<boolean> {
    setError(''); setNotice('');
    setPending(value => value + 1);
    try { await action(); return true; }
    catch (err) { setError(err instanceof Error ? err.message : '요청을 처리하지 못했어요.'); return false; }
    finally { setPending(value => value - 1); }
  }

  // Booth managers are looked after from the terminal each one runs, so the booth screen
  // reads them once per booth and every card draws from that.
  const managerDesk = useBoothManagers({
    booths, terminals: gates.filter(gate => gate.role === 'BOOTH'),
    enabled: selected != null && tab === 'booths', busy, act,
    onNotice: setNotice, onError: setError, onChanged: () => loadSession(selected!),
  });

  const issueTicket = (input: IssueInput) => act(async () => {
    const id = selected;
    const result = await read(await mutate(`/api/admin/sessions/${selected}/tickets`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: input.email, phone: input.phone, values: input.values, notify: input.notify, pass: input.pass, price: input.price }),
    }));
    // The result card says what happened, so no toast repeats it - but only under the
    // event it was issued in.
    if (openEvent.current === id) {
      setIssued({ ...(result as IssuedTicket), from: 'issue', values: input.values, notify: input.notify });
    }
    await loadSession(selected!);
  });

  const issueBulk = async (rows: Array<Record<string, string>>, notify: boolean): Promise<ImportResult> => {
    const result = await read(await mutate(`/api/admin/sessions/${selected}/tickets/bulk`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ notify, rows }),
    }));
    await loadSession(selected!);
    return result;
  };

  /** Mails a list issued without mail, once the operator has looked at it. */
  const mailIssued = async (ticketIds: number[]): Promise<MailedResult> => {
    const result = await read(await mutate(`/api/admin/sessions/${selected}/tickets/resend`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ticketIds, first: true }),
    }));
    await loadSession(selected!);
    return result as MailedResult;
  };

  /** 발급 or 일괄 발급 is chosen in the address, so a reload stays on it. */
  const issueMode: IssueMode = params.get('mode') === 'bulk' ? 'bulk' : 'single';
  const setIssueMode = (next: IssueMode) => setParams(next === 'bulk' ? { tab: 'issue', mode: 'bulk' } : { tab: 'issue' });

  /** From the issue screen to the list, with the ticket just issued open when there is one. */
  const showIssued = (ticket?: { ticketId: number; ticketRef: string }) => {
    setParams({ tab: 'tickets' });
    if (ticket) void openById(ticket.ticketId, ticket.ticketRef);
  };

  /**
   * Sends the chosen tickets their existing links again; nothing is rotated. Every send
   * is a mail or a text in somebody's inbox, so a second click while the first is on its
   * way sends nothing.
   */
  const resending = useRef(false);
  const resendLinks = async (ticketIds: number[]) => {
    if (resending.current) return false;
    resending.current = true;
    try { return await act(() => sendLinksAgain(ticketIds)); }
    finally { resending.current = false; }
  };
  const sendLinksAgain = async (ticketIds: number[]) => {
    const result = await read(await mutate(`/api/admin/sessions/${selected}/tickets/resend`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ticketIds }),
    }));
    const skipped = result.skipped as Array<{ ticketRef: string | null; reason: string }>;
    setNotice(`${result.sent}장에 입장권 링크를 다시 보냈어요.`
      + (skipped.length > 0 ? ` ${skipped.length}장은 건너뜀: ${skipped[0].reason}` : ''));
    setChecked(new Set());
    await loadSession(selected!);
  };

  /** Which addresses in a list already hold a ticket here, before the list is sent. */
  const checkTaken = useCallback(async (emails: string[]) => {
    const result = await read(await mutate(`/api/admin/sessions/${selected}/tickets/check`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ emails }),
    }));
    return new Set<string>(result.issued as string[]);
  }, [selected]);

  const setManyRevoked = (ticketIds: number[], revoked: boolean) => act(async () => {
    const result = await read(await mutate(`/api/admin/sessions/${selected}/tickets/status`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ticketIds, revoked }),
    }));
    setNotice(revoked
      ? `${result.changed}장을 비활성화했어요. 링크가 열리지 않고 게이트도 거부합니다.`
      : `${result.changed}장을 다시 사용할 수 있어요.`);
    setChecked(new Set());
    setConfirmBulkOff(null);
    await loadSession(selected!);
  });

  /** Records what the chosen tickets sold for; null leaves them unrecorded. */
  const setManyPrice = (ticketIds: number[], amount: number | null) => act(async () => {
    const result = await read(await mutate(`/api/admin/sessions/${selected}/tickets/price`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ticketIds, amount }),
    }));
    setNotice(amount == null ? `${result.changed}장의 입장료를 미기록으로 바꿨어요.`
      : `${result.changed}장의 입장료를 ${won(amount)}으로 기록했어요.`);
    setChecked(new Set());
    setPriceFor(null);
    await loadSession(selected!);
  });

  /** One ticket's own invite count, or with null its tier's again. */
  const setInviteQuota = (ticketId: number, quota: number | null) => act(async () => {
    const result = await read(await mutate(`/api/admin/tickets/${ticketId}/invite-quota`, {
      method: 'PUT', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ quota }),
    }));
    setNotice(quota === null
      ? `초대 인원을 등급 기본값 ${result.inviteQuotaEffective}명으로 되돌렸어요.`
      : `이 입장권의 초대 인원을 ${quota}명으로 정했어요.`);
    // The settings page counts tickets with their own count, so the events are read again too.
    await Promise.all([loadSession(selected!), loadSessions()]);
  });

  const setRevoked = (ticketId: number, revoked: boolean) => act(async () => {
    const result = await read(await mutate(`/api/admin/tickets/${ticketId}/status`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ revoked }),
    }));
    setNotice(revoked
      ? `${result.ticketRef} 비활성화했어요. 링크가 열리지 않고 게이트도 거부합니다.`
      : `${result.ticketRef} 다시 사용할 수 있어요.`);
    await loadSession(selected!);
  });

  /**
   * Walks a ticket in or out by hand. Only a test event offers it: a rehearsal may have
   * no terminal yet, and the server refuses it anywhere else.
   */
  const staffMove = (row: TicketRow, direction: 'IN' | 'OUT') => act(async () => {
    await read(await mutate(`/api/admin/tickets/${row.ticketId}/movement`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ direction, reason: direction === 'IN' ? '콘솔 입장 처리 (테스트)' : '콘솔 퇴장 처리 (테스트)' }),
    }));
    setNotice(direction === 'IN' ? `${row.ticketRef} 입장 처리했어요.` : `${row.ticketRef} 퇴장 처리했어요.`);
    await loadSession(selected!);
  });

  /**
   * Removes a ticket outright. A ticket that has been through a gate takes its ledger
   * rows with it, so that one is only sent with the operator's explicit say-so.
   */
  const deleteTicket = (row: TicketRow) => act(async () => {
    const force = row.entryCount > 0;
    const result = await read(await mutate(
      `/api/admin/tickets/${row.ticketId}?force=${force}`, { method: 'DELETE' }));
    setNotice(`${result.ticketRef} 입장권을 삭제했어요.`
      + (result.movements > 0 ? ` 게이트 기록 ${result.movements}건도 함께 지웠습니다.` : '')
      + ` 이제 ${row.issuedToEmail} 주소로 다시 발급할 수 있어요.`);
    await loadSession(selected!);
  });

  const saveField = (fieldId: number, values: string[]) => act(async () => {
    await read(await mutate(`/api/admin/fields/${fieldId}`, {
      method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ values }),
    }));
    await loadSessions();
  });

  const addField = (form: HTMLFormElement) => act(async () => {
    const data = new FormData(form);
    await read(await mutate(`/api/admin/sessions/${selected}/fields`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ label: data.get('label'), kind: 'CUSTOM' }),
    }));
    form.reset();
    setNotice('항목을 추가했어요. 발급 화면에서 바로 쓸 수 있습니다.');
    await loadSessions();
  });

  /**
   * Tier and seat are always on the settings screen; the field behind each is made the
   * first time a value goes in, so nobody has to create "등급" before typing VIP.
   */
  const saveFixedField = (kind: 'TIER' | 'SEAT', existing: TicketFieldRow | undefined, values: string[]) => act(async () => {
    if (existing) {
      await read(await mutate(`/api/admin/fields/${existing.id}`, {
        method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ values }),
      }));
    } else {
      await read(await mutate(`/api/admin/sessions/${selected}/fields`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ label: kind === 'TIER' ? '등급' : '좌석', kind, values }),
      }));
    }
    await loadSessions();
  });

  const removeField = (field: TicketFieldRow) => act(async () => {
    await read(await mutate(`/api/admin/fields/${field.id}`, { method: 'DELETE' }));
    setConfirmField(null);
    setNotice(`'${field.label}' 항목을 지웠어요. 이미 발급된 입장권은 그대로입니다.`);
    await loadSessions();
  });

  /** Shows the link that was issued. Nothing is minted and nothing is invalidated. */
  const showLink = (ticketId: number) => act(async () => {
    const id = selected;
    const result = await read(await fetch(`/api/admin/tickets/${ticketId}/link`));
    if (openEvent.current === id) setIssued({ ...(result as IssuedTicket), from: 'row' });
  });

  const reissueLink = (ticketId: number, notify: boolean) => act(async () => {
    const id = selected;
    const result = await read(await mutate(`/api/admin/tickets/${ticketId}/link`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ notify }),
    }));
    if (openEvent.current === id) setIssued({ ...(result as IssuedTicket), from: 'row' });
    setNotice('새 링크를 발급했어요. 이전 링크는 더 이상 열리지 않습니다.');
    await loadSession(selected!);
  });

  const deleteSession = (id: number) => act(async () => {
    // The dialog has already shown what goes with it and taken a typed confirmation,
    // so this is the deliberate force rather than a retry after a refusal.
    await read(await mutate(`/api/admin/sessions/${id}?force=true`, { method: 'DELETE' }));
    setConfirmDelete(false);
    setIssued(null);
    setNotice('이벤트를 삭제했어요.');
    await loadSessions();
    navigate('/tickets');
  });

  const registerGate = (form: HTMLFormElement) => act(async () => {
    const data = new FormData(form);
    const gate = await read(await mutate(`/api/admin/sessions/${selected}/gates`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        gateId: data.get('gateId'), label: data.get('label'),
        zone: data.get('zone'), direction: data.get('direction'),
        role: data.get('role'), boothId: data.get('boothId'),
      }),
    }));
    form.reset();
    setGateSetup(gate);
    await loadSession(selected!);
  });

  /** A booth's terminal: named after the booth, placed where the booth says it is. */
  /** A booth's terminal under the name staff will tell it by; its QR opens straight away. */
  const addBoothTerminal = (booth: BoothRow, label: string, manager?: FirstManager) => act(async () => {
    const terminal = await read(await mutate(`/api/admin/sessions/${selected}/gates`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ label, zone: booth.note || booth.name, role: 'BOOTH', boothId: booth.boothId }),
    }));
    setGateSetup(terminal);
    setSetupQr({ name: label, url: terminal.setupUrl, code: terminal.setupCode, expiresAt: terminal.expiresAt ?? null });
    // The terminal stands whether or not its manager could be invited, so a refusal is
    // told rather than thrown: the dialog closes, and the card's own invite is there to retry.
    let refused = '';
    if (manager) {
      try {
        const invited = await managerDesk.invite(booth.boothId, terminal.gateId, manager.email, manager.notify);
        managerDesk.reveal({ boothId: booth.boothId, managerId: invited.managerId,
          email: invited.email || manager.email, link: invited.link, mailed: manager.notify });
      } catch (err) {
        refused = err instanceof Error ? err.message : '초대하지 못했어요.';
      }
    }
    await loadSession(selected!);
    if (refused) setError(`단말은 만들었지만 ${manager!.email} 님을 초대하지 못했어요. ${refused}`);
    else if (manager) setNotice(manager.notify ? `${manager.email} 로 초대 메일을 보냈어요.` : `${manager.email} 의 초대 링크를 만들었어요.`);
  });

  /** The next free "부스 이름 N", so terminals of one booth never share a name by default. */
  /** The booth this terminal is the only one of, if it is: that terminal goes with its booth. */
  const lastOfBooth = (gate: GateRow) => gate.role !== 'BOOTH' || gate.boothId == null ? null
    : gates.filter(other => other.role === 'BOOTH' && other.boothId === gate.boothId).length > 1 ? null
      : booths.find(booth => booth.boothId === gate.boothId) ?? null;

  const nextTerminalName = (booth: BoothRow) => {
    const taken = new Set(gates.map(gate => gate.label));
    let n = gates.filter(gate => gate.role === 'BOOTH' && gate.boothId === booth.boothId).length + 1;
    while (taken.has(`${booth.name} ${n}`)) n++;
    return `${booth.name} ${n}`;
  };

  const renameGate = (gate: GateRow, label: string) => act(async () => {
    await read(await mutate(`/api/admin/gates/${gate.gateId}`, {
      method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ label }),
    }));
    setNotice(`이름을 바꿨어요 · ${label}`);
    await loadSession(selected!);
  });

  const addBooth = (form: HTMLFormElement) => act(async () => {
    const data = new FormData(form);
    await read(await mutate(`/api/admin/sessions/${selected}/booths`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: data.get('name'), note: data.get('note') }),
    }));
    form.reset();
    setNotice(`${data.get('name')} 부스를 만들었어요.`);
    await loadSession(selected!);
  });

  const reopenSetup = (gateId: string) => act(async () => {
    const result = await read(await mutate(`/api/admin/gates/${gateId}/setup`, { method: 'POST' }));
    setGateSetup(result);
    setNotice(`${gateId}의 설정 링크를 새로 발급했어요.`);
    await loadSession(selected!);
  });

  const openGrantSheet = (gate: GateRow) => {
    setGrantDraft(new Map((gate.grants ?? []).map(grant => [grant.offerId, grant.auto])));
    setGrantGate(gate);
  };

  const saveGrants = () => {
    const gate = grantGate;
    if (!gate) return;
    // A terminal that admits nobody cannot give on entry, whatever it was set to before.
    const items = [...grantDraft.entries()]
      .map(([offerId, auto]) => ({ offerId, auto: auto && admitsPeople(gate) }));
    void act(async () => {
      await read(await mutate(`/api/admin/gates/${gate.gateId}/grants`, {
        method: 'PUT', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ items }),
      }));
      // Closed only once it has saved: a refusal leaves the choices where they were.
      setGrantGate(null);
      setNotice(items.length === 0
        ? `${gate.label || gate.gateId} 단말은 이제 쿠폰을 부여하지 않아요.`
        : `${gate.label || gate.gateId} 단말이 쿠폰 ${items.length}종을 부여할 수 있어요.`);
      await loadSession(selected!);
    });
  };

  useEffect(() => {
    if (!grantGate) return;
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') setGrantGate(null); };
    window.addEventListener('keydown', onKey);
    const kept = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = kept;
    };
  }, [grantGate]);

  const rotateGateToken = (gateId: string) => act(async () => {
    await read(await mutate(`/api/admin/gates/${gateId}/token`, { method: 'POST' }));
    setNotice(`${gateId} 토큰을 새로 발급했어요. 단말은 설정 링크로 다시 연결해야 합니다.`);
    await loadSession(selected!);
  });

  /**
   * Moves a terminal's end date without touching its token, so the tablet carries on.
   * Zero days means no end date at all, for a terminal wired into a venue.
   */
  const renewGate = (gateId: string, days?: number) => act(async () => {
    const result = await read(await mutate(
      `/api/admin/gates/${gateId}/renew${days === undefined ? '' : `?days=${days}`}`,
      { method: 'POST' }));
    setNotice(result.tokenExpiresAt === null
      ? `${gateId}의 유효기간을 없앴어요. 관리 화면에서 다시 기간을 줄 수 있습니다.`
      : `${gateId}의 유효기간을 ${new Date(result.tokenExpiresAt).toLocaleDateString('ko-KR')}까지 `
        + '연장했어요. 단말은 그대로 쓰면 됩니다.');
    await loadSession(selected!);
  });

  const removeBooth = (booth: BoothRow) => act(async () => {
    await read(await mutate(`/api/admin/booths/${booth.boothId}`, { method: 'DELETE' }));
    setNotice(`${booth.name} 부스와 그 쿠폰을 지웠어요.`);
    await loadSession(selected!);
  });

  /** Gives one of a booth's offers to everybody, or to the people the operator picked. */
  const giveCoupons = (offerId: number, ticketIds: number[], quantity: number,
      match?: { field: string; value: string }) =>
    act(async () => {
      const result = await read(await mutate(`/api/admin/sessions/${selected}/coupons`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ offerId, ticketIds, quantity, ...(match ? { match } : {}) }),
      }));
      const each = quantity > 1 ? ` (1인당 ${quantity}장까지)` : '';
      setNotice(result.given > 0
        ? `${result.title} 쿠폰을 입장권 ${result.tickets}장에 모두 ${result.given}장 발급했어요${each}`
          + (result.already > 0 ? ` · 이미 다 가진 ${result.already}명은 그대로예요.` : '.')
        : `모두 이미 ${result.title} 쿠폰을 ${quantity}장 이상 가지고 있어 새로 발급하지 않았어요.`);
      await loadSession(selected!);
    });

  // A dialog that covers the screen has to answer Escape, and the page behind it should
  // not scroll while it is open.
  useEffect(() => {
    if (!couponSheet) return;
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') setCouponSheet(null); };
    window.addEventListener('keydown', onKey);
    const kept = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = kept;
    };
  }, [couponSheet]);

  /** Only booths with something switched on can be picked in the sheet. */
  const givingBooths = booths.filter(booth => booth.offers.some(offer => offer.active));

  /** Opens the sheet, for one named person or for a choice made inside it. */
  const openCouponSheet = (only: TicketRow | null, boothId?: number, ids?: number[]) => {
    const booth = givingBooths.find(row => row.boothId === boothId) ?? givingBooths[0] ?? null;
    setPickTickets(false);
    setMatchMode(false);
    setMatchField('');
    setMatchValue('');
    setChosen(new Map());
    setPickQuery('');
    setSheetError('');
    setSheetBooth(booth?.boothId ?? null);
    setSheetOffer(booth?.offers.find(offer => offer.active)?.offerId ?? null);
    setSheetQuantity(1);
    setCouponSheet({ only, boothId, ids });
  };

  const issueCoupons = () => {
    const only = couponSheet?.only;
    if (sheetOffer === null) {
      setSheetError('발급할 쿠폰을 골라 주세요.');
      return;
    }
    const given = couponSheet?.ids;
    const ids = only ? [only.ticketId] : given ? given : pickTickets ? [...chosen.keys()] : [];
    if (!only && !given && pickTickets && ids.length === 0) {
      setSheetError('쿠폰을 받을 입장권을 선택해 주세요.');
      return;
    }
    const match = !only && !given && matchMode ? { field: matchField, value: matchValue } : undefined;
    if (match && (!match.field || !match.value)) {
      setSheetError('조건으로 쓸 항목과 값을 골라 주세요.');
      return;
    }
    if (!Number.isInteger(sheetQuantity) || sheetQuantity < 1 || sheetQuantity > MAX_PER_TICKET) {
      setSheetError(`1인당 장수는 1장부터 ${MAX_PER_TICKET}장까지예요.`);
      return;
    }
    setCouponSheet(null);
    void giveCoupons(sheetOffer, ids, sheetQuantity, match);
  };

  // The recipient list in the sheet is a search, not the whole event: it reads the
  // first matches for what was typed, and only live tickets.
  const pickSearch = useDebounced(pickQuery.trim());
  useEffect(() => {
    if (!couponSheet || couponSheet.only || !pickTickets || selected === null) return;
    const query = new URLSearchParams({ page: '0', size: '30', filter: 'LIVE' });
    if (pickSearch) query.set('q', pickSearch);
    let current = true;
    fetch(`/api/admin/sessions/${selected}/tickets?${query}`).then(read)
      .then(page => { if (current) setPickPage(page); })
      .catch(() => { /* the box stays as it was; the operator can type again */ });
    return () => { current = false; };
  }, [couponSheet, pickTickets, pickSearch, selected]);

  const togglePick = (row: TicketRow) => {
    setSheetError('');
    setChosen(current => {
      const next = new Map(current);
      if (next.has(row.ticketId)) next.delete(row.ticketId); else next.set(row.ticketId, row);
      return next;
    });
  };

  const releaseGate = (gateId: string) => act(async () => {
    await read(await mutate(`/api/admin/gates/${gateId}/release`, { method: 'POST' }));
    setNotice(`${gateId}의 단말 연결을 해제했어요.`);
    await loadSession(selected!);
  });

  const deleteGate = (gate: GateRow) => act(async () => {
    await read(await mutate(`/api/admin/gates/${gate.gateId}`, { method: 'DELETE' }));
    setNotice(`${gate.role === 'BOOTH' ? '단말을' : '게이트를'} 삭제했어요 · ${gate.label || gate.gateId}`);
    await loadSession(selected!);
  });

  /** Copies a setup link, and says whether it worked: an insecure page has no clipboard. */
  const copyLink = async (url: string) => {
    try {
      await navigator.clipboard.writeText(url);
      setError('');
      setNotice('설정 링크를 복사했어요.');
    } catch {
      setError('링크를 복사하지 못했어요. 링크를 직접 선택해 복사해 주세요.');
    }
  };

  const saveCatalog = (patch: { seats?: string[]; tiers?: string[] }) => act(async () => {
    await read(await mutate(`/api/admin/sessions/${selected}/policy`, {
      method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(patch),
    }));
    await loadSessions();
  });

  /**
   * The crowding numbers: where the two lines sit, and how many each place holds.
   *
   * Sent as one action because that is how the operator thinks of it, though the lines
   * belong to the event and the capacities to its places.
   */
  const saveCrowding = (data: FormData) => act(async () => {
    const zones: Record<string, number> = {};
    for (const [key, value] of data.entries()) {
      if (!key.startsWith('zone:')) continue;
      zones[key.slice(5)] = Number(value || 0);
    }
    await read(await mutate(`/api/admin/sessions/${selected}/policy`, {
      method: 'PUT', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        crowdBusyPercent: Number(data.get('crowdBusyPercent')),
        crowdSteadyPercent: Number(data.get('crowdSteadyPercent')),
      }),
    }));
    // Two requests, one after the other: when only the first lands, the operator is told
    // which half stuck, and the form stays changed so saving again sends both.
    try {
      await read(await mutate(`/api/admin/sessions/${selected}/zones`, {
        method: 'PUT', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ zones }),
      }));
    } catch (err) {
      void loadSessions();
      throw new Error('혼잡 기준(%)은 저장했지만 장소별 정원은 저장하지 못했어요. '
        + (err instanceof Error ? err.message : ''));
    }
    setNotice('혼잡도 기준을 저장했어요.');
    await loadSessions();
  });

  // Turning an event into a test shows every recipient's address in full, so it asks;
  // the save waits on the answer, and a cancel leaves the form unsaved.
  const [confirmTest, setConfirmTest] = useState<{ data: FormData; answer: (saved: boolean) => void } | null>(null);
  const submitDetails = (data: FormData): Promise<boolean> => {
    const turningOn = data.get('testEvent') === 'on' && !session?.testEvent;
    if (!turningOn) return saveDetails(data);
    return new Promise(answer => setConfirmTest({ data, answer }));
  };

  const saveDetails = (data: FormData) => act(async () => {
    const startsAt = String(data.get('startsAt') || '');
    const gateOpensAt = String(data.get('gateOpensAt') || '');
    await read(await mutate(`/api/admin/sessions/${selected}`, {
      method: 'PUT', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: data.get('name'),
        venue: data.get('venue'),
        // The input speaks local time; the API speaks instants.
        startsAt: startsAt ? new Date(startsAt).toISOString() : null,
        gateOpensAt: gateOpensAt ? new Date(gateOpensAt).toISOString() : null,
        testEvent: data.get('testEvent') === 'on' ? 'true' : 'false',
      }),
    }));
    setNotice('이벤트 정보를 저장했어요. 발급된 입장권에도 바로 반영됩니다.');
    await loadSessions();
  });

  const savePolicy = (data: FormData) => act(async () => {
    // An emptied box is not 0: Number('') is, and would quietly turn 재입장 횟수 into
    // "none" or the scan cooldown into "off". It is refused and the saved value stays.
    const whole = (name: string, label: string) => {
      const raw = String(data.get(name) ?? '').trim();
      const value = raw === '' ? NaN : Number(raw);
      if (!Number.isInteger(value) || value < 0) throw new Error(`${label}에는 0 이상의 숫자를 입력해 주세요.`);
      return value;
    };
    const reentryMax = whole('reentryMax', '재입장 횟수');
    const reentryGraceMinutes = whole('reentryGraceMinutes', '퇴장 후 유효(분)');
    const reentryCooldownSeconds = whole('reentryCooldownSeconds', '중복 스캔 무시(초)');
    await read(await mutate(`/api/admin/sessions/${selected}/policy`, {
      method: 'PUT', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        reentryMode: data.get('reentryMode'),
        reentryMax,
        reentryGraceMinutes,
        reentryCooldownSeconds,
        exitScanRequired: data.get('exitScanRequired') === 'on',
        unmatchedExit: data.get('unmatchedExit'),
        dayCloseExit: data.get('dayCloseExit') === 'on',
        dayCloseHour: Number(data.get('dayCloseHour') ?? 0),
      }),
    }));
    setNotice('정책을 저장했어요. 다음 스캔부터 적용됩니다.');
    await loadSessions();
  });

  /**
   * Face entry, on or off for the event, and what it requires. Turning it off deletes the
   * faces holders enrolled, so that asks first and says how many.
   */
  const saveFace = (data: FormData) => {
    const enabled = data.get('faceEnabled') === 'on';
    const enrolled = session?.faceEnrolled ?? 0;
    if (!enabled && session?.faceEnabled && enrolled > 0 && !window.confirm(
      `얼굴 입장을 끄면 관람객 ${enrolled.toLocaleString()}명이 등록한 얼굴 정보가 바로 삭제되고 되돌릴 수 없어요. 끌까요?`)) {
      return Promise.resolve(false);
    }
    return act(async () => {
      await read(await mutate(`/api/admin/sessions/${selected}/policy`, {
        method: 'PUT', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          faceEnabled: enabled,
          faceRequired: enabled && data.get('faceRequired') === 'on',
          reentryRequiresFace: enabled && data.get('reentryRequiresFace') === 'on',
        }),
      }));
      setNotice(enabled ? '얼굴 입장을 켰어요. 입장권에 얼굴 등록이 보여요.'
        : enrolled > 0 ? `얼굴 입장을 껐어요. 등록된 얼굴 ${enrolled.toLocaleString()}건을 삭제했어요.` : '얼굴 입장을 껐어요.');
      setFaceOn(null);
      await loadSessions();
    });
  };

  /** Who sees a group's entry status, and how many each tier may invite: all of it, every save. */
  const saveInvites = (data: FormData) => act(async () => {
    const inviteQuotas: Record<string, number> = {};
    for (const [key, value] of data.entries()) {
      if (key.startsWith('quota:')) inviteQuotas[key.slice(6)] = Number(value || 0);
    }
    await read(await mutate(`/api/admin/sessions/${selected}/policy`, {
      method: 'PUT', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ inviteStatus: data.get('inviteStatus'), inviteQuotas }),
    }));
    setNotice('초대 설정을 저장했어요.');
    await loadSessions();
  });

  /**
   * The save bar: every changed form, checked first and then saved one at a time. A form
   * is marked saved only once the server has taken it, so a refusal leaves both the bar
   * and the operator's values where they were, and the first refusal stops the rest.
   */
  const settingsSavers: Record<SettingsKey, (data: FormData) => Promise<boolean>> = {
    details: submitDetails, policy: savePolicy, face: saveFace, crowd: saveCrowding, invite: saveInvites,
  };
  const saveSettings = async () => {
    if (savingSettings) return;
    const keys = SETTINGS_ORDER.filter(key => settingsDirty.has(key));
    for (const key of keys) {
      if (settingsForms[key].current?.reportValidity() === false) return;
    }
    setSavingSettings(true);
    try {
      for (const key of keys) {
        const form = settingsForms[key].current;
        if (!form) continue;
        const edits = settingsEdits.current[key];
        if (!await settingsSavers[key](new FormData(form))) break;
        if (settingsEdits.current[key] !== edits) continue;
        setSettingsDirty(current => {
          const next = new Set(current);
          next.delete(key);
          return next;
        });
      }
    } finally { setSavingSettings(false); }
  };

  const session = sessions.find(s => s.id === selected) ?? null;
  // A seat is spoken for as soon as a ticket carries it; the database enforces the same.
  const takenSeats = new Set(summary?.seats ?? []);
  const usedTiers = new Set(summary?.tiers ?? []);
  // Every tier a quota can be set for: the catalogue, what tickets already carry, and any
  // tier that still has a quota. '' - no tier - comes last.
  const inviteTiers = [...new Set([...(session?.tiers ?? []), ...usedTiers,
    ...Object.keys(session?.inviteQuotas ?? {}).filter(Boolean)])].concat('');
  // Who sees the group only matters once someone can invite: a tier that grants some, or a
  // ticket given its own count. Until then the choice is dimmed, though still saved.
  const invitesInUse = (inviteQuotaAny ?? Object.values(session?.inviteQuotas ?? {}).some(n => n > 0))
    || (session?.ticketsWithInviteOverride ?? 0) > 0;
  const counts = summary?.counts ?? { all: 0, unclaimed: 0, bound: 0, inside: 0, revoked: 0, live: 0 };
  const fieldList = session?.fields ?? [];

  /** What a ticket says for one field, wherever that field is stored. */
  function valueOf(row: TicketRow, field: TicketFieldRow): string | null {
    if (field.kind === 'SEAT') return row.seat;
    if (field.kind === 'TIER') return row.tier;
    return row.attributes?.[field.label] ?? null;
  }

  function valuesInUse(field: TicketFieldRow): Set<string> {
    if (field.kind === 'SEAT') return takenSeats;
    if (field.kind === 'TIER') return usedTiers;
    return new Set(summary?.attributes?.[field.label] ?? []);
  }

  // Places come from the gates; a booth's terminal hands out coupons and counts no one in,
  // so its booth is not a place to set a capacity for. A capacity left over from a gate
  // that has since been renamed still shows, so the operator can see it and clear it.
  const zoneNames = [...new Set([
    ...gates.filter(gate => gate.role !== 'BOOTH').map(gate => gate.zone).filter((zone): zone is string => !!zone),
    ...Object.keys(session?.zoneCapacity ?? {}),
  ])].sort((a, b) => a.localeCompare(b, 'ko'));
  return (
    <section className="page-section page-wide console">
      {!session && (<>
        <div className="page-head">
          <h2><span aria-current="page">이벤트 관리</span><span className="count">{sessions.length}</span>
            <InfoTip label="이벤트 목록">행을 누르면 들어갑니다. 오늘·예정 이벤트가 위에, 종료된 이벤트는 아래에 놓입니다.</InfoTip></h2>
          <span className="page-actions">
            <Link className="btn-primary" to="/tickets/sessions/new">이벤트 추가</Link>
          </span>
        </div>
        <EventTable sessions={sessions} loading={!sessionsLoaded} />
      </>)}

      {selected !== null && !session && sessionsLoaded && (
        <p className="console-none">이 이벤트를 찾을 수 없어요. <Link to="/tickets">이벤트 목록</Link>으로 돌아가세요.</p>
      )}

      {session && (
      <div className="console-layout">
        <EventBar session={session} sessions={sessions} tab={tab} issued={counts.all}
          inside={occupancy?.inside ?? counts.inside}
          gatesUp={gates.filter(gate => gate.role !== 'BOOTH' && gate.boundDevice).length}
          gatesAll={gates.filter(gate => gate.role !== 'BOOTH').length}
          liveState={liveState} />
        <EventNav session={session} tab={tab} issued={counts.all}
          inside={occupancy?.inside ?? counts.inside}
          gatesUp={gates.filter(gate => gate.role !== 'BOOTH' && gate.boundDevice).length}
          gatesAll={gates.filter(gate => gate.role !== 'BOOTH').length}
          terminalsUp={gates.filter(gate => gate.role === 'BOOTH' && gate.boundDevice).length}
          terminalsAll={gates.filter(gate => gate.role === 'BOOTH').length}
          adsPending={adsPending} />
        <div className="console-main">
          <div className="console-head">
            <div>
              <h2>{tab === 'overview' ? overviewTitle(session) : TAB_TITLES[tab]}{TAB_HELP[tab] && <InfoTip label={TAB_TITLES[tab]}>{TAB_HELP[tab]}</InfoTip>}</h2>

            </div>
            <div className="console-actions">
              {tab === 'overview' && eventWhen(session.startsAt, session.scheduleEndsAt, session.dayCloseHour) === 'today' && (
                <Link className="btn-primary" to="?tab=movements">실시간 입·퇴장 보기</Link>
              )}
              {/* With nothing on offer the button cannot do anything; say what it is waiting for. */}
              {tab === 'coupons' && givingBooths.length === 0 && (
                <span className="console-actions-note" id="coupon-issue-why">사용 중인 쿠폰 종류를 먼저 추가하세요</span>
              )}
              {tab === 'coupons' && (
                <button className="btn-primary" type="button" disabled={givingBooths.length === 0}
                  aria-describedby={givingBooths.length === 0 ? 'coupon-issue-why' : undefined}
                  onClick={() => openCouponSheet(null, boothTab ?? undefined)}>쿠폰 발급</button>
              )}
            </div>
          </div>


          {tab === 'overview' && (
            <EventOverview session={session} summary={summary} occupancy={occupancy} gates={gates} />
          )}
          {tab === 'stats' && <EventStats session={session} refresh={summary} />}
          {tab === 'revenue' && <RevenueReport session={session} />}
          {tab === 'chat' && (
            <ConsoleChat sessionId={session.id} tick={roomTick} onNotice={setNotice} onError={setError} />
          )}
          {tab === 'ads' && (
            <ConsoleAds sessionId={session.id} booths={booths} tick={roomTick} onNotice={setNotice} onError={setError} />
          )}
          {tab === 'venue' && (
            <ConsoleVenue sessionId={session.id} onNotice={setNotice} onError={setError} />
          )}

      {session && tab === 'issue' && (
        <IssuePanel session={session} fields={fieldList} prices={prices} passes={schedule?.passes ?? []} days={schedule?.days ?? []} takenSeats={takenSeats} counts={counts} busy={busy}
          mode={issueMode} onMode={setIssueMode}
          issued={issued?.from === 'issue' ? issued : null} onIssue={issueTicket} onContinue={() => setIssued(null)}
          onBulk={issueBulk} onMail={mailIssued} checkTaken={checkTaken} onShowTickets={showIssued} />
      )}

      {session && tab === 'tickets' && (() => {
        const rows = ticketPage.items;
        const allOn = rows.length > 0 && rows.every(row => checked.has(row.ticketId));
        const toggle = (id: number) => setChecked(current => {
          const next = new Set(current);
          if (next.has(id)) next.delete(id); else next.add(id);
          return next;
        });
        const picked = rows.filter(row => checked.has(row.ticketId));
        const ids = picked.map(row => row.ticketId);
        const anyOff = picked.some(row => row.status === 'REVOKED');
        const anyOn = picked.some(row => row.status !== 'REVOKED');
        const hasPasses = (schedule?.passes.length ?? 0) > 0;
        const openDays = (schedule?.days ?? []).filter(day => !day.closed);
        // A spreadsheet can give tickets a seat or a tier without the event listing that
        // field; what the tickets carry is still shown, in a column of its own.
        const looseSeat = takenSeats.size > 0 && !fieldList.some(field => field.kind === 'SEAT');
        const looseTier = usedTiers.size > 0 && !fieldList.some(field => field.kind === 'TIER');
        // The amount column shows once the event prices its tickets, or a ticket carries one.
        const hasPrices = (prices != null && (prices.base != null || Object.keys(prices.tiers).length > 0))
          || rows.some(row => row.priceAmount != null);
        const columns = 7 + fieldList.length + (hasPasses ? 1 : 0) + (looseSeat ? 1 : 0) + (looseTier ? 1 : 0) + (hasPrices ? 1 : 0);
        const open = openTicket;
        return (
        <div className="console-stack">
          {/* The chips are the labels on the rows: choosing one shows exactly the rows
              wearing it, and each says how many there are before it is chosen. */}
          <ListFilter<TicketFilter>
            query={ticketQuery} onQuery={setTicketQuery}
            placeholder="참조·좌석·등급·이메일·휴대폰으로 찾기"
            filter={ticketFilter} onFilter={setTicketFilter}
            filters={[
              ['ALL', '전체', counts.all],
              ['UNCLAIMED', '미등록', counts.unclaimed],
              ['BOUND', '등록 완료', counts.bound],
              ['INSIDE', '장내', counts.inside],
              ['REVOKED', '비활성', counts.revoked],
              ...((counts.invited ?? 0) > 0 || ticketFilter === 'INVITED'
                ? [['INVITED', '초대받은 입장권', counts.invited ?? 0] as [TicketFilter, string, number]] : []),
            ]} />
          {openDays.length > 1 && (
            <div className="chip-row ticket-days" role="group" aria-label="입장 가능한 날로 보기">
              <button type="button" className={ticketDay === '' ? 'on' : ''} aria-pressed={ticketDay === ''}
                onClick={() => setTicketDay('')}>모든 날</button>
              {openDays.map(day => (
                <button key={day.date} type="button" className={ticketDay === day.date ? 'on' : ''} aria-pressed={ticketDay === day.date}
                  onClick={() => setTicketDay(day.date)}>{day.label} {dayShort(day)} 입장 가능</button>
              ))}
            </div>
          )}

          {checked.size > 0 && (
            <div className="bulk-bar" role="region" aria-label="선택한 입장권 작업">
              <b>{checked.size.toLocaleString()}장 선택됨</b>
              <button type="button" disabled={!anyOn || busy} onClick={() => resendLinks(ids.filter(id =>
                picked.find(row => row.ticketId === id)?.status !== 'REVOKED'))}>링크 다시 보내기</button>
              <button type="button" disabled={!anyOn || givingBooths.length === 0}
                onClick={() => openCouponSheet(null, undefined, picked.filter(row => row.status !== 'REVOKED').map(row => row.ticketId))}>
                쿠폰 주기</button>
              <button type="button" disabled={busy} onClick={() => setPriceFor(ids)}>입장료 기록</button>
              {anyOff && (
                <button type="button" onClick={() => setManyRevoked(picked.filter(row => row.status === 'REVOKED').map(row => row.ticketId), false)}>
                  다시 사용하기</button>
              )}
              <span className="bulk-gap" />
              <button type="button" className="danger" disabled={!anyOn}
                onClick={() => setConfirmBulkOff(picked.filter(row => row.status !== 'REVOKED').map(row => row.ticketId))}>
                비활성화</button>
              <button type="button" className="quiet" onClick={() => setChecked(new Set())}>선택 해제</button>
            </div>
          )}

          <div className={`tickets-layout${open ? ' with-detail' : ''}`}>
            <div className="console-table-box">
              <table className="console-table ticket-list">
                <thead>
                  <tr>
                    <th className="check">
                      <input type="checkbox" aria-label="이 페이지 전체 선택" checked={allOn}
                        onChange={() => setChecked(allOn ? new Set() : new Set(rows.map(row => row.ticketId)))} />
                    </th>
                    <th>입장권</th>
                    {hasPasses && <th>입장권 종류</th>}
                    {looseSeat && <th>좌석</th>}
                    {looseTier && <th>등급</th>}
                    {fieldList.map(field => <th key={field.id}>{field.label}</th>)}
                    {hasPrices && <th className="num">입장료</th>}
                    <th>상태</th><th>입장 상태</th><th>받는 사람</th><th>전달</th><th className="link-col" aria-label="링크" />
                  </tr>
                </thead>
                <tbody>
                  {rows.map(row => {
                    const state = ticketState(row);
                    const presence = presenceState(row);
                    const isOpen = open?.ticketId === row.ticketId;
                    return (
                      <tr key={row.ticketId} className={`${row.status === 'REVOKED' ? 'is-off' : ''}${isOpen ? ' is-open' : ''}${checked.has(row.ticketId) ? ' is-checked' : ''}`}>
                        <td className="check">
                          <input type="checkbox" aria-label={`${row.ticketRef} 선택`} checked={checked.has(row.ticketId)}
                            onChange={() => toggle(row.ticketId)} />
                        </td>
                        <td className="ref-col">
                          <button type="button" className="ticket-ref" aria-expanded={isOpen}
                            onClick={() => setOpenTicket(isOpen ? null : row)}>{row.ticketRef}</button>
                        </td>
                        {hasPasses && <td className="field-col">{row.pass ?? '전 일정'}</td>}
                        {looseSeat && <td className="field-col">{row.seat ?? '–'}</td>}
                        {looseTier && <td className="field-col">{row.tier ?? '–'}</td>}
                        {fieldList.map(field => <td key={field.id} className="field-col">{valueOf(row, field) ?? '–'}</td>)}
                        {hasPrices && <td className="num price-col">{row.priceAmount == null ? <span className="muted">미기록</span> : won(row.priceAmount)}</td>}
                        <td className="state-col"><span className={`pill pill-${state.tone}`}>{state.label}</span></td>
                        {/* One line: where the holder is and since when, so a row stays one row high. */}
                        <td className="presence-col">
                          <span className={`pill pill-${presence.tone}`}>
                            {presence.label}{presence.since ? ` · ${clock(presence.since)}` : ''}</span>
                        </td>
                        <td className="muted email-col">{row.holderEmail ?? row.issuedToEmail}
                          {inviteNote(row) && <small className="cell-note invite-note">{inviteNote(row)}</small>}</td>
                        <td className="muted delivery-col">{DELIVERY[row.deliveredVia ?? ''] ?? row.deliveredVia ?? '–'}</td>
                        <td className="row-actions link-col">
                          <button type="button" className="btn-tiny" onClick={() => { setOpenTicket(row); void showLink(row.ticketId); }}>
                            링크 보기</button>
                        </td>
                      </tr>
                    );
                  })}
                  {rows.length === 0 && (
                    <tr>
                      <td colSpan={columns} className="console-none">
                        {ticketSearch || ticketFilter !== 'ALL' ? '조건에 맞는 입장권이 없어요.'
                          : <>아직 발급한 입장권이 없어요. <Link to="?tab=issue">입장권 발급</Link>에서 시작하세요.</>}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
              <Pager page={ticketPage} unit="장" onPage={setTicketPageNo} />
            </div>

            {open && <div className="ticket-detail-scrim" aria-hidden="true" onClick={() => setOpenTicket(null)} />}
            {open && (
              <aside className="ticket-detail" aria-label={`${open.ticketRef} 상세`}>
                <div className="ticket-detail-head">
                  <div>
                    <small>{open.ticketRef}</small>
                    <h3>{fieldList.map(field => valueOf(open, field)).filter(Boolean).join(' · ') || '입장권'}</h3>
                  </div>
                  <button type="button" className="sheet-close" aria-label="상세 닫기" onClick={() => setOpenTicket(null)}>✕</button>
                </div>
                <div className="ticket-detail-tags">
                  <span className={`pill pill-${ticketState(open).tone}`}>{ticketState(open).label}</span>
                  <span className={`pill pill-${presenceState(open).tone}`}>
                    {presenceState(open).label}{presenceState(open).since ? ` · ${clock(presenceState(open).since)}부터` : ''}</span>
                </div>
                <dl className="ticket-detail-facts">
                  <div><dt>받는 사람</dt><dd>{open.holderEmail ?? open.issuedToEmail}</dd></div>
                  <div><dt>등록</dt><dd>{history?.boundAt ? shortTime(history.boundAt) : open.holderEmail ? '등록됨' : '아직 안 함'}</dd></div>
                  <div><dt>전달</dt><dd>{DELIVERY[open.deliveredVia ?? ''] ?? open.deliveredVia ?? '–'}
                    {open.reissueCount > 0 ? ` · 재발급 ${open.reissueCount}회` : ''}</dd></div>
                  {open.phone && <div><dt>휴대폰</dt><dd>{open.phone}</dd></div>}
                  {open.invitee && (
                    <div><dt>초대한 사람</dt><dd>{open.invitedBy ? (
                      <button type="button" className="link-button"
                        onClick={() => { const by = open.invitedBy!; void openById(by.ticketId, by.ticketRef); }}>
                        {open.invitedBy.email} ({open.invitedBy.ticketRef.slice(0, 4)}…)</button>
                    ) : '삭제된 입장권'}</dd></div>
                  )}
                  {open.invitee && (
                    <div><dt>부를 이름</dt><dd>{open.inviteName ?? <span className="muted">없음 · 가린 이메일로 보여요</span>}</dd></div>
                  )}
                  {!open.invitee && (
                    <InviteQuotaControl row={open} busy={busy} onSave={quota => setInviteQuota(open.ticketId, quota)} />
                  )}
                  <div><dt>입장</dt><dd>{open.entryCount}회{open.reentryCount > 0 ? ` (재입장 ${open.reentryCount})` : ''}</dd></div>
                </dl>

                {group && group.ticketId === open.ticketId && (
                  <GroupBlock group={group} onOpen={member => { void openById(member.ticketId, member.ticketRef); }} />
                )}

                {issued?.from === 'row' && issued.ticketId === open.ticketId && (
                  <IssuedLink url={issued.url} note="이 입장권의 링크입니다. 보는 것만으로는 아무것도 바뀌지 않아요." />
                )}

                <section className="ticket-detail-part">
                  <h4>입·퇴장 기록</h4>
                  {(history?.movements ?? []).length === 0 ? <p className="console-none">기록이 없어요.</p> : (
                    <ol className="timeline">
                      {history!.movements.slice(0, 8).map((move, index) => (
                        <li key={index}>
                          <span className="muted">{clock(move.occurredAt)}</span>
                          <span className={`pill pill-${outcomeTone(move.result)}`}>{OUTCOMES[move.result] ?? move.result}</span>
                          <span>{move.gateLabel || move.gateId || '–'}</span>
                          {move.reason && <small className="cell-note">{move.reason}</small>}
                        </li>
                      ))}
                    </ol>
                  )}
                </section>

                <section className="ticket-detail-part">
                  <h4>쿠폰</h4>
                  {(history?.coupons ?? []).length === 0 ? <p className="console-none">받은 쿠폰이 없어요.</p> : (
                    <ul className="timeline">
                      {history!.coupons.map(coupon => (
                        <li key={coupon.couponId}>
                          <span>{coupon.title}</span>
                          <span className={`pill pill-${coupon.status === 'REDEEMED' ? 'ok' : coupon.status === 'VOID' ? 'off' : 'wait'}`}>
                            {coupon.status === 'REDEEMED' ? '사용함' : coupon.status === 'VOID' ? '무효' : '미사용'}</span>
                          {coupon.booth && <small className="cell-note">{coupon.booth}</small>}
                        </li>
                      ))}
                    </ul>
                  )}
                </section>

                <div className="ticket-detail-actions">
                  <button type="button" className="btn-secondary" onClick={() => showLink(open.ticketId)}>링크 보기</button>
                  <button type="button" className="btn-secondary" disabled={busy || open.status === 'REVOKED'}
                    onClick={() => resendLinks([open.ticketId])}>링크 다시 보내기</button>
                  {session.testEvent && (open.inside ? (
                    <button type="button" className="btn-secondary" disabled={busy}
                      onClick={() => staffMove(open, 'OUT')}>퇴장 처리</button>
                  ) : (
                    <button type="button" className="btn-secondary"
                      disabled={busy || open.status === 'REVOKED'}
                      onClick={() => staffMove(open, 'IN')}>입장 처리</button>
                  ))}
                  {givingBooths.length > 0 && open.status !== 'REVOKED' && (
                    <button type="button" className="btn-secondary" onClick={() => openCouponSheet(open)}>쿠폰 주기</button>
                  )}
                </div>
                <div className="ticket-detail-danger">
                  <h4>되돌리기 어려운 작업</h4>
                  <button type="button" onClick={() => setConfirmReissue({ row: open, notify: true })}>
                    새 링크로 재발급 <small>이전 링크와 등록한 기기가 끊겨요</small></button>
                  {open.status === 'REVOKED' ? (
                    <button type="button" onClick={() => setRevoked(open.ticketId, false)}>
                      다시 사용하기 <small>링크와 게이트가 다시 받아들여요</small></button>
                  ) : (
                    <button type="button" onClick={() => setRevoked(open.ticketId, true)}>
                      비활성화 <small>링크가 열리지 않고 게이트가 거부해요</small></button>
                  )}
                  <button type="button" className="danger" onClick={() => setConfirmTicket(open)}>
                    삭제 <small>같은 이메일로 다시 발급할 수 있게 돼요</small></button>
                </div>
              </aside>
            )}
          </div>
        </div>
        );
      })()}

      {session && (tab === 'gates' || tab === 'booths') && (() => {
        // A terminal that needs someone goes first: no tablet, then a date about to run out.
        const rank = (gate: GateRow) => !gate.boundDevice ? 0 : ['warn', 'off'].includes(validity(gate).tone) ? 1 : 2;
        const byNeed = (list: GateRow[]) => [...list].sort((a, b) => rank(a) - rank(b));
        // A door admits people; a booth's terminal hands coupons over. They are set up the
        // same way but looked after by different people, so each has its own screen.
        const doors = gates.filter(gate => gate.role !== 'BOOTH');
        const terminals = gates.filter(gate => gate.role === 'BOOTH');
        const card = (gate: GateRow) => {
          const valid = validity(gate);
          const problem = rank(gate);
          return (
                  <article key={gate.gateId} className={`gate-card${problem === 0 ? ' is-offline' : problem === 1 ? ' is-expiring' : ''}`}>
                    <div className="gate-card-head">
                      <div>
                        <h3>{gate.label || gate.gateId}</h3>
                        <div className="gate-card-tags">
                          <span className={`pill pill-${gate.role === 'BOOTH' ? 'warn' : gate.direction === 'OUT' ? 'out' : 'ok'}`}>
                            {gate.role === 'BOOTH' ? '부스 단말' : DIRECTION_LABEL[gate.direction] ?? gate.direction}</span>
                          <span className="muted">
                            {gate.role === 'BOOTH'
                              ? booths.find(booth => booth.boothId === gate.boothId)?.name ?? '부스 없음'
                              : gate.zone || '장소 없음'}
                          </span>
                        </div>
                      </div>
                      <RowMenu label={`${gate.label || gate.gateId} 관리`} items={[
                        { label: '이름 바꾸기', onSelect: () => setNaming({ gate }) },
                        { label: '쿠폰 부여 설정', onSelect: () => openGrantSheet(gate) },
                        'separator',
                        { label: '설정 링크 재발급', onSelect: () => reopenSetup(gate.gateId) },
                        { label: '유효기간 연장', onSelect: () => renewGate(gate.gateId) },
                        ...(gate.tokenExpiresAt !== null
                          ? [{ label: '유효기간 없애기', onSelect: () => renewGate(gate.gateId, 0) }] : []),
                        { label: '단말 연결 해제', onSelect: () => setConfirmGate({ gate, action: 'release' }), disabled: !gate.boundDevice },
                        'separator',
                        { label: '토큰 폐기', onSelect: () => setConfirmGate({ gate, action: 'rotate' }), danger: true },
                        // A booth keeps at least one terminal: the last one goes by deleting the booth.
                        ...(lastOfBooth(gate)
                          ? [{ label: '부스 삭제 (마지막 단말)', onSelect: () => setConfirmBooth(lastOfBooth(gate)!), danger: true }]
                          : [{ label: gate.role === 'BOOTH' ? '단말 삭제' : '게이트 삭제', onSelect: () => setConfirmGate({ gate, action: 'delete' }), danger: true }]),
                      ]} />
                    </div>
                    <div className={`gate-status${gate.boundDevice ? ' on' : ''}`}>
                      <span className="gate-dot" aria-hidden="true" />
                      <b>{gate.boundDevice ? '연결됨' : '연결 안 됨'}</b>
                      <span className="muted">
                        {gate.boundDevice
                          ? `단말 ${gate.boundDevice}…${gate.lastSeenAt ? ` · 최근 ${clock(gate.lastSeenAt)}` : ''}`
                          : '태블릿에서 설정 링크를 열어 주세요'}
                      </span>
                    </div>
                    <dl className="gate-facts">
                      <div><dt>유효기간</dt><dd className={`tone-${valid.tone}`}>
                        {gate.tokenExpiresAt ? `${new Date(gate.tokenExpiresAt).toLocaleDateString('ko-KR')}까지` : '기한 없음'}
                        <small>{valid.label.replace('유효기간 ', '')}</small></dd></div>
                      <div><dt>쿠폰</dt><dd>{(gate.grants ?? []).length === 0 ? '없음'
                        : `${gate.grants.length}종${gate.grants.some(grant => grant.auto) ? ` · 입장 시 자동 ${gate.grants.filter(grant => grant.auto).length}` : ''}`}</dd></div>
                      {gate.role === 'BOOTH' && (
                        /* Who answers for it: their phone records as this terminal, and can become it. */
                        gate.boothId != null && booths.some(booth => booth.boothId === gate.boothId)
                          ? <TerminalManagers gate={gate} desk={managerDesk} />
                          : (gate.managers ?? []).length > 0 && (
                            <div className="gate-fact-wide"><dt>담당</dt><dd>
                              {gate.managers!.map(manager => (
                                <span key={manager.managerId} className="gate-manager" title={manager.email}>{manager.email}</span>
                              ))}</dd></div>
                          )
                      )}
                      {!gate.boundDevice && gate.setupCode && (
                        <div><dt>인증번호</dt><dd className="mono setup-code">
                          {/* Hidden until asked for: with the link, this number makes a tablet a gate,
                              and a shared screen or a screenshot should not hand that out. */}
                          {shownCodes.has(gate.gateId) ? gate.setupCode : '••• •••'}
                          <button type="button" className="btn-tiny" aria-pressed={shownCodes.has(gate.gateId)}
                            onClick={() => setShownCodes(current => {
                              const next = new Set(current);
                              if (next.has(gate.gateId)) next.delete(gate.gateId); else next.add(gate.gateId);
                              return next;
                            })}>{shownCodes.has(gate.gateId) ? '가리기' : '보기'}</button>
                        </dd></div>
                      )}
                    </dl>
                    <div className="gate-card-actions">
                      {!gate.boundDevice ? (<>
                        <button className="btn-primary" type="button" disabled={!gate.setupUrl}
                          onClick={() => setSetupQr({ name: gate.label || gate.gateId, url: gate.setupUrl!,
                            code: gate.setupCode, expiresAt: gate.setupExpiresAt })}>QR로 연결</button>
                        <button className="btn-secondary" type="button" disabled={!gate.setupUrl}
                          onClick={() => void copyLink(gate.setupUrl ?? '')}>링크 복사</button>
                      </>) : problem === 1 ? (
                        <button className="btn-secondary" type="button" onClick={() => renewGate(gate.gateId)}>유효기간 연장</button>
                      ) : null}
                      {!gate.boundDevice && !gate.setupUrl && (
                        <button className="btn-secondary" type="button" onClick={() => reopenSetup(gate.gateId)}>설정 링크 재발급</button>
                      )}
                      {/* The same on every card, connected or not: which coupons this terminal
                          hands over is settled before a tablet is, as often as after. */}
                      <button className="btn-secondary" type="button" onClick={() => openGrantSheet(gate)}>쿠폰 부여 설정</button>
                      {gate.role === 'BOOTH' && gate.boothId != null && booths.some(booth => booth.boothId === gate.boothId) && (
                        <InviteManagerButton gate={gate} desk={managerDesk} />
                      )}
                    </div>
                  </article>
          );
        };
        const setupPanel = gateSetup && (
                  <div className="issued-link">
                    <p className="hint-text">
                      <b>{gateSetup.gateId}</b> · 이 링크를 태블릿에서 열고 아래 인증번호를 입력하면 연결됩니다.
                    </p>
                    <code title={gateSetup.setupUrl}>{gateSetup.setupUrl}</code>
                    <p className="code-timer">인증번호 {gateSetup.setupCode}</p>
                    <div className="share-row">
                      <button type="button" onClick={() => setSetupQr({ name: gateSetup.gateId, url: gateSetup.setupUrl,
                        code: gateSetup.setupCode, expiresAt: gateSetup.expiresAt ?? null })}>QR로 연결</button>
                      <button type="button" onClick={() => void copyLink(gateSetup.setupUrl)}>
                        링크 복사
                      </button>
                    </div>
                  </div>
        );

        if (tab === 'gates') {
          const offline = doors.filter(gate => !gate.boundDevice).length;
          const expiring = doors.filter(gate => ['warn', 'off'].includes(validity(gate).tone)).length;
          return (
          <div className="console-stack">
            {doors.length > 0 && (
              <p className="console-summary">
                연결됨 {doors.length - offline} · 연결 안 됨 {offline} · 유효기간 임박 {expiring}
              </p>
            )}
            <div className="gate-grid">{byNeed(doors).map(card)}</div>
            {/* Outside the add card: adding the first gate folds that card away, and the
                link and code just made must stay in view. */}
            {setupPanel && doors.some(gate => gate.gateId === gateSetup?.gateId) && setupPanel}
            <details className="console-card add-card" open={doors.length === 0}>
              <summary>{doors.length === 0 ? '첫 게이트 추가' : '게이트 추가'}
                <InfoTip label="게이트 추가">
                  이름, 장소, 방향만 정하면 설정 링크와 인증번호가 만들어져요.
                  쿠폰을 주는 부스 단말은 <Link to="?tab=booths">부스</Link>에서 추가해요.
                </InfoTip></summary>
              {doors.length === 0 && (
                <p className="add-card-lead">입구마다 게이트를 하나씩 만들면 태블릿을 연결할 링크가 생겨요.</p>
              )}
              <form onSubmit={e => { e.preventDefault(); registerGate(e.currentTarget); }}>
                <input type="hidden" name="role" value="ADMISSION" />
                <div className="form-row">
                  <div className="field">
                    <label htmlFor="gate-new-label">이름</label>
                    <input id="gate-new-label" name="label" />
                  </div>
                  <div className="field">
                    <label htmlFor="gate-new-zone">장소</label>
                    <input id="gate-new-zone" name="zone" required placeholder="예: 메인홀" />
                  </div>
                    <div className="field">
                      <label htmlFor="gate-new-direction">방향</label>
                      <select id="gate-new-direction" name="direction" defaultValue="BIDIRECTIONAL">
                        <option value="BIDIRECTIONAL">입장·퇴장 겸용</option>
                        <option value="IN">입장 전용</option>
                        <option value="OUT">퇴장 전용</option>
                      </select>
                    </div>
                </div>
                <details className="more-fields">
                  <summary>게이트 ID 직접 정하기</summary>
                  <div className="field">
                    <label htmlFor="gate-new-id">게이트 ID
                      <InfoTip label="게이트 ID">비워 두면 자동으로 만들어요.</InfoTip></label>
                    <input id="gate-new-id" name="gateId" pattern="[A-Za-z0-9_\-]{1,32}"
                      placeholder="예: main-door-1" />
                  </div>
                </details>
                <button className="btn-secondary" type="submit" disabled={busy}>게이트 추가</button>
              </form>
            </details>
          </div>
          );
        }

        const connected = terminals.filter(gate => gate.boundDevice).length;
        // A terminal whose booth was deleted still holds a token; it stays in view until released.
        const orphans = terminals.filter(gate => !booths.some(booth => booth.boothId === gate.boothId));
        return (
          <div className="console-stack">
            {booths.length > 0 && (
              <p className="console-summary">
                부스 {booths.length} · 단말 연결됨 {connected} · 연결 안 됨 {terminals.length - connected}
              </p>
            )}
            {booths.map(booth => {
              const mine = byNeed(terminals.filter(gate => gate.boothId === booth.boothId));
              const given = booth.offers.reduce((sum, offer) => sum + offer.issued, 0);
              return (
                <section key={booth.boothId} className="console-card booth-card" aria-labelledby={`booth-${booth.boothId}`}>
                  <div className="booth-card-head">
                    <div>
                      <h3 id={`booth-${booth.boothId}`}>{booth.name}</h3>
                      <p className="muted">
                        {booth.note || '위치 안내 없음'} · 쿠폰 {booth.offers.length}종 · 지급 {given.toLocaleString()}
                        {booth.managers ? ` · 관리자 ${booth.managers}명` : ''}
                      </p>
                    </div>
                    <div className="booth-card-actions">
                      <Link className="btn-tiny" to={`?tab=coupons&booth=${booth.boothId}`}>쿠폰 보기</Link>
                      <button type="button" className="btn-tiny" disabled={busy}
                        onClick={() => setNaming({ booth })}>단말 추가</button>
                      <button type="button" className="btn-tiny btn-tiny-danger"
                        onClick={() => setConfirmBooth(booth)}>삭제</button>
                    </div>
                  </div>
                  {mine.length > 0
                    ? <div className="gate-grid booth-terminals">{mine.map(card)}</div>
                    : <p className="console-none">아직 단말이 없어요. <b>단말 추가</b>를 누르고 태블릿에서 설정 링크를 열어 주세요.</p>}
                  {setupPanel && mine.some(gate => gate.gateId === gateSetup?.gateId) && setupPanel}
                  <BoothManagerExtras booth={booth} desk={managerDesk} />
                </section>
              );
            })}
            {orphans.length > 0 && (
              <section className="console-card booth-card" aria-labelledby="booth-orphans">
                <div className="booth-card-head">
                  <div>
                    <h3 id="booth-orphans">부스가 지워진 단말</h3>
                    <p className="muted">더 이상 쿠폰을 주지 않아요. 연결을 해제하거나 토큰을 폐기하세요.</p>
                  </div>
                </div>
                <div className="gate-grid booth-terminals">{orphans.map(card)}</div>
              </section>
            )}
            {booths.length === 0 && (
              <p className="console-none">아직 부스가 없어요. 아래에서 첫 부스를 만드세요.</p>
            )}
            <details className="console-card add-card" open={booths.length === 0}>
              <summary>부스 추가
                <InfoTip label="부스 추가">
                  부스를 만들고 단말을 연결하면, 그 태블릿으로 관람객의 QR을 읽어 쿠폰을 주고 사용 처리해요.
                  부스가 줄 쿠폰은 <Link to="?tab=coupons">쿠폰</Link>에서 만들어요.
                </InfoTip></summary>
              <form className="inline-form" onSubmit={e => { e.preventDefault(); addBooth(e.currentTarget); }}>
                <label>이름<input name="name" required maxLength={80} placeholder="예: 커피 스탠드" /></label>
                <label>위치 안내<input name="note" maxLength={120} placeholder="예: 로비 왼쪽" /></label>
                <button className="btn-secondary" type="submit" disabled={busy}>부스 추가</button>
              </form>
            </details>
          </div>
        );
      })()}

      {session && tab === 'settings' && (() => {
        return (
          <div className="settings-page">
            <SettingsQuickNav />
            <section id="settings-event" className="settings-section" aria-labelledby="settings-event-title">
              <div className="settings-side">
                <h3 id="settings-event-title">이벤트 정보
                  <InfoTip label="이벤트 정보">관람객 입장권과 안내 메일에 그대로 보이는 정보입니다.</InfoTip></h3>
              </div>
              <div className="settings-body">
            <form key={`details-${session.id}`} id="settings-details" className="settings-form" ref={settingsForms.details}
              onChange={() => markSettingsDirty('details')}
              onSubmit={e => { e.preventDefault(); void saveSettings(); }}>
              <div className="field">
                <label htmlFor="event-name">이름</label>
                <input id="event-name" name="name" required defaultValue={session.name} />
              </div>
              <div className="field">
                <label htmlFor="event-venue">장소</label>
                <input id="event-venue" name="venue" defaultValue={session.venue ?? ''} />
              </div>
              <label className="field-inline">
                <input name="testEvent" type="checkbox" defaultChecked={session.testEvent} />
                테스트 이벤트
                <InfoTip label="테스트 이벤트">
                  테스트 이벤트는 발급 현황과 쿠폰 목록에서 이메일을 가리지 않고 전부 보여주고, 입장권 상세에서
                  게이트 없이 입장·퇴장 처리를 할 수 있습니다. 실제 관람객 명단이 들어간 이벤트에는 켜지 마세요.
                </InfoTip>
              </label>
            </form>
              </div>
            </section>
            <section id="settings-schedule" className="settings-section" aria-labelledby="settings-schedule-title">
              <div className="settings-side">
                <h3 id="settings-schedule-title">일정
                  <InfoTip label="일정">
                    <p>이벤트가 언제 열리는지 정해요. 하루짜리는 시작 시각과 입장 시작 시각을, 여러 날은 날짜별 입장 시간과 휴관일을 정해요.</p>
                    <p>여러 날이면 첫 운영일의 입장 시작이 이벤트 시작, 마지막 운영일의 입장 마감이 이벤트 끝이에요.
                      입장권 종류를 만들면 토요일권, 주말권처럼 들어올 수 있는 날을 입장권마다 정할 수 있어요.</p>
                  </InfoTip></h3>
              </div>
              <div className="settings-body">
                <ScheduleSettings key={`schedule-${session.id}`} sessionId={session.id} startsAt={localInput(session.startsAt)}
                  gateOpensAt={localInput(session.gateOpensAt)}
                  schedule={schedule} onChanged={async () => { await loadSchedule(session.id); await loadSessions(); }}
                  onNotice={setNotice} onError={setError}>
                  {/* One day: its times belong to the event's details and save with them. */}
                  <div className="form-row">
                    <div className="field">
                      <label htmlFor="event-starts">시작 시각</label>
                      <DateTimeField id="event-starts" name="startsAt" required form="settings-details" label="시작 시각 고르기"
                        defaultValue={localInput(session.startsAt)} defaultTime="19:00" onChange={() => markSettingsDirty('details')} />
                    </div>
                    <div className="field">
                      <label htmlFor="event-gate">입장 시작 (선택)
                        <InfoTip label="입장 시작">
                          정하면 그 전에는 게이트가 입장을 거부해요. 비워 두면 언제든 입장할 수 있어요.
                          시각을 바꿔도 이미 발급한 입장권은 그대로 쓰여요.
                        </InfoTip></label>
                      <DateTimeField id="event-gate" name="gateOpensAt" form="settings-details" label="입장 시작 고르기"
                        placeholder="언제든 입장" defaultValue={localInput(session.gateOpensAt)} defaultTime="18:00"
                        onChange={() => markSettingsDirty('details')} />
                    </div>
                  </div>
                </ScheduleSettings>
              </div>
            </section>
            <section id="settings-policy" className="settings-section" aria-labelledby="settings-policy-title">
              <div className="settings-side">
                <h3 id="settings-policy-title">재입장 · 퇴장
                  <InfoTip label="재입장 · 퇴장">
                    입장한 사람이 다시 들어올 수 있는지, 퇴장을 찍지 않은 사람을 언제 내보낼지 정합니다. 저장하면 다음 스캔부터 바로 적용돼요.
                  </InfoTip></h3>
              </div>
              <div className="settings-body">
            <form key={`policy-${session.id}`} className="settings-form" ref={settingsForms.policy}
              onChange={() => markSettingsDirty('policy')}
              onSubmit={e => { e.preventDefault(); void saveSettings(); }}>
              <div className="form-row">
                <div className="field">
                  <label htmlFor="policy-mode">재입장
                    <InfoTip label="재입장">
                      장내 상태에서의 재입장은 {session.autoExitAfterMinutes}분이 지나야 보정됩니다. 그 전에는
                      어떤 정책이든 거부되어 QR 공유가 통하지 않습니다.
                    </InfoTip></label>
                  <select id="policy-mode" name="reentryMode" defaultValue={session.reentryMode}>
                    <option value="DISABLED">불가</option>
                    <option value="LIMITED">횟수 제한</option>
                    <option value="UNLIMITED">무제한</option>
                  </select>
                </div>
                <div className="field">
                  <label htmlFor="policy-max">재입장 횟수</label>
                  <input id="policy-max" name="reentryMax" type="number" min={0} step={1} required
                    defaultValue={session.reentryMax} />
                </div>
              </div>
              <div className="form-row">
                <div className="field">
                  <label htmlFor="policy-grace">퇴장 후 유효(분)</label>
                  <input id="policy-grace" name="reentryGraceMinutes" type="number" min={0} step={1} required
                    defaultValue={session.reentryGraceMinutes} />
                </div>
                <div className="field">
                  <label htmlFor="policy-cooldown">중복 스캔 무시(초)</label>
                  <input id="policy-cooldown" name="reentryCooldownSeconds" type="number" min={0} step={1} required
                    defaultValue={session.reentryCooldownSeconds} />
                </div>
              </div>
              <div className="field">
                <label htmlFor="policy-unmatched">퇴장 미스캔</label>
                <select id="policy-unmatched" name="unmatchedExit" defaultValue={session.unmatchedExit}>
                  {Object.entries(UNMATCHED_LABEL).map(([value, label]) => (
                    <option key={value} value={value}>{label}</option>
                  ))}
                </select>
              </div>
              <label className="field-inline">
                <input name="exitScanRequired" type="checkbox" defaultChecked={session.exitScanRequired} />
                퇴장 스캔 필수
              </label>
              {/* The hour a day turns over: it decides when the automatic exit runs and where a
                  day of a multi-day schedule ends, so it reads first and the exit hangs off it. */}
              <div className="day-close-group">
                <div className="field">
                  <label htmlFor="day-close-hour">날짜 기준 시각</label>
                  <select id="day-close-hour" name="dayCloseHour" defaultValue={session.dayCloseHour}>
                    {Array.from({ length: 24 }, (_, hour) => (
                      <option key={hour} value={hour}>{hourLabel(hour)}</option>
                    ))}
                  </select>
                  <p className="hint-text">하루가 바뀌는 시각이에요. 자정을 넘겨 계속되는 이벤트라면 새벽으로 늦추세요.</p>
                </div>
                <label className="field-inline">
                  <input name="dayCloseExit" type="checkbox" defaultChecked={session.dayCloseExit} />
                  이 시각이 지나면 자동 퇴장
                  <InfoTip label="이 시각이 지나면 자동 퇴장">
                    켜 두면 퇴장을 찍지 않은 사람을 날짜 기준 시각(한국 시간)이 지난 뒤 몇 분 안에 퇴장 처리합니다.
                  </InfoTip>
                </label>
              </div>
            </form>
              </div>
            </section>
            <section id="settings-face" className="settings-section" aria-labelledby="settings-face-title">
              <div className="settings-side">
                <h3 id="settings-face-title">얼굴 입장
                  <InfoTip label="얼굴 입장">
                    <p>켜면 관람객이 입장권에서 얼굴을 등록하고, 게이트 카메라를 보고 QR 없이 지나갈 수 있어요.</p>
                    <p>끄면 입장권과 게이트에 얼굴 관련 내용이 나타나지 않아요. 얼굴은 민감한 개인정보라서, 끄는 순간
                      이미 등록된 얼굴도 함께 삭제돼요.</p>
                  </InfoTip></h3>
              </div>
              <div className="settings-body">
            <form key={`face-${session.id}`} className="settings-form" ref={settingsForms.face}
              onChange={() => markSettingsDirty('face')}
              onSubmit={e => { e.preventDefault(); void saveSettings(); }}>
              <label className="field-inline">
                <input name="faceEnabled" type="checkbox" defaultChecked={session.faceEnabled}
                  onChange={e => setFaceOn(e.target.checked)} />
                얼굴 입장 사용
              </label>
              {(faceOn ?? session.faceEnabled) ? (<>
                <label className="field-inline">
                  <input name="faceRequired" type="checkbox" defaultChecked={session.faceRequired} />
                  얼굴로만 입장
                  <InfoTip label="얼굴로만 입장">켜면 QR로는 들어올 수 없어요. 현장 직원 처리는 예외예요.</InfoTip>
                </label>
                <label className="field-inline">
                  <input name="reentryRequiresFace" type="checkbox" defaultChecked={session.reentryRequiresFace} />
                  재입장은 얼굴로만
                  <InfoTip label="재입장은 얼굴로만">첫 입장은 QR도 되지만, 다시 들어올 때는 얼굴로만 들어올 수 있어요.
                    입장 사이에 입장권을 돌려 쓰는 것을 막아요.</InfoTip>
                </label>
                {session.faceEnabled && (
                  <p className="muted settings-note">지금 얼굴을 등록한 관람객 {session.faceEnrolled.toLocaleString()}명</p>
                )}
              </>) : (
                <p className="muted settings-note">꺼져 있어요. 입장권과 게이트에 얼굴 등록·인식이 나타나지 않아요.
                  {session.faceEnabled && session.faceEnrolled > 0
                    && ` 저장하면 등록된 얼굴 ${session.faceEnrolled.toLocaleString()}건이 삭제돼요.`}</p>
              )}
            </form>
              </div>
            </section>
            <section id="settings-crowd" className="settings-section" aria-labelledby="settings-crowd-title">
              <div className="settings-side">
                <h3 id="settings-crowd-title">혼잡도
                  <InfoTip label="혼잡도">
                    <p>장소별 수용 인원과 혼잡 기준입니다. 관람객 입장권 화면에도 같은 단계가 보여요.</p>
                    <p>정원을 적은 장소는 정원 대비로, 비워 둔 장소는 가장 붐비는 곳과 비교해 표시됩니다.</p>
                  </InfoTip></h3>
              </div>
              <div className="settings-body">
            <form key={`crowd-${session.id}`} className="settings-form" ref={settingsForms.crowd}
              onChange={() => markSettingsDirty('crowd')}
              onSubmit={e => { e.preventDefault(); void saveSettings(); }}>
              <div className="form-row">
                <div className="field">
                  <label htmlFor="crowd-busy">'혼잡' 기준 (%)</label>
                  <input id="crowd-busy" name="crowdBusyPercent" type="number" min={1} max={100}
                    required defaultValue={session.crowdBusyPercent} />
                </div>
                <div className="field">
                  <label htmlFor="crowd-steady">'보통' 기준 (%)</label>
                  <input id="crowd-steady" name="crowdSteadyPercent" type="number" min={1} max={100}
                    required defaultValue={session.crowdSteadyPercent} />
                </div>
              </div>
              {zoneNames.length === 0 ? (
                <p className="hint-text">
                  게이트에 장소를 지정하면 여기에서 장소별 정원을 정할 수 있어요.
                </p>
              ) : (
                <div className="zone-capacity">
                  {zoneNames.map(zone => (
                    <div className="field" key={zone}>
                      <label htmlFor={`zone-${zone}`}>{zone} 정원</label>
                      <input id={`zone-${zone}`} name={`zone:${zone}`} type="number" min={0}
                        placeholder="비워 두면 상대 표시"
                        defaultValue={session.zoneCapacity?.[zone] ?? ''} />
                    </div>
                  ))}
                </div>
              )}
            </form>
              </div>
            </section>
            <section id="settings-invite" className="settings-section" aria-labelledby="settings-invite-title">
              <div className="settings-side">
                <h3 id="settings-invite-title">초대
                  <InfoTip label="초대">
                    <p>입장권을 등록한 사람이 정한 인원만큼 다른 사람에게 입장권을 보낼 수 있어요.
                      받은 사람은 자기 입장권으로 등록·입장하고, 다시 초대할 수는 없어요.</p>
                    <p>일행은 초대한 사람과 그 사람이 초대한 사람들이에요.</p>
                  </InfoTip></h3>
              </div>
              <div className="settings-body">
            <form key={`invite-${session.id}`} className="settings-form" ref={settingsForms.invite}
              onChange={e => {
                markSettingsDirty('invite');
                setInviteQuotaAny(Array.from(e.currentTarget.querySelectorAll<HTMLInputElement>('input[name^="quota:"]'))
                  .some(input => Number(input.value) > 0));
              }}
              onSubmit={e => { e.preventDefault(); void saveSettings(); }}>
              <fieldset className="settings-group">
                <legend>등급별 초대 인원
                  <InfoTip label="등급별 초대 인원">
                    <p>0명이면 그 등급은 초대할 수 없어요. 입장권마다 따로 정하려면 입장권 상세에서 바꿔요.</p>
                    <p>초대받은 사람이 등록하기 전에는 취소할 수 있고, 취소는 초대 인원만큼만 할 수 있어요.</p>
                  </InfoTip></legend>
                {inviteTiers.length === 1 && (
                  /* No tiers yet: every ticket reads the one count below, and where tiers come from is not obvious. */
                  <p className="hint-text tier-none-hint">
                    이 이벤트에는 등급이 없어서, 모든 입장권이 아래 인원을 따라요. 등급을 나누려면{' '}
                    <button type="button" className="link-button"
                      onClick={() => document.getElementById('settings-fields')?.scrollIntoView({ block: 'start' })}>
                      발급 항목</button>의 등급에 VIP, 일반처럼 값을 넣어 주세요.
                  </p>
                )}
                <div className="zone-capacity">
                  {inviteTiers.map(tier => (
                    <div className="field" key={tier || '(none)'}>
                      <label htmlFor={`quota-${tier || 'none'}`}>
                        {tier ? `${tier} 등급` : inviteTiers.length === 1 ? '모든 입장권' : '등급 없는 입장권'}
                        {summary?.tierCounts && (
                          <span className="label-note">입장권 {summary.tierCounts[tier] ?? 0}장</span>
                        )}
                      </label>
                      <input id={`quota-${tier || 'none'}`} name={`quota:${tier}`} type="number" min={0} max={100}
                        defaultValue={session.inviteQuotas?.[tier] ?? 0} />
                    </div>
                  ))}
                </div>
              </fieldset>
              <fieldset className={`settings-group${invitesInUse ? '' : ' is-dimmed'}`}>
                <legend>일행끼리 입장 상태 보기
                  <InfoTip label="일행끼리 입장 상태 보기">
                    {(Object.keys(INVITE_STATUS_LABEL) as InviteStatus[]).map(value => (
                      <p key={value}><b>{INVITE_STATUS_LABEL[value]}</b> · {INVITE_STATUS_HINT[value]}</p>
                    ))}
                  </InfoTip></legend>
                <div className="field">
                  <label htmlFor="invite-status" className="visually-hidden">일행끼리 입장 상태 보기</label>
                  <select id="invite-status" name="inviteStatus" defaultValue={session.inviteStatus ?? 'GROUP'}>
                    {(Object.keys(INVITE_STATUS_LABEL) as InviteStatus[]).map(value => (
                      <option key={value} value={value}>{INVITE_STATUS_LABEL[value]}</option>
                    ))}
                  </select>
                  {!invitesInUse && (
                    <p className="hint-text">초대 인원을 정하면 쓸 수 있어요. 지금은 모든 등급이 0명이고, 따로 정한 입장권도 없어요.</p>
                  )}
                </div>
              </fieldset>
            </form>
              </div>
            </section>
            <section id="settings-fields" className="settings-section" aria-labelledby="settings-fields-title">
              <div className="settings-side">
                <h3 id="settings-fields-title">발급 항목
                  <InfoTip label="발급 항목">
                    <p>입장권마다 붙는 정보예요. 등급과 좌석은 값만 넣으면 되고, 다른 정보는 항목을 추가해요.</p>
                    <p>등급과 좌석은 비워 두면 그 이벤트에서 쓰지 않아요. 구역·트랙·식사처럼 다른 정보는 아래 추가 항목으로 만들어요.</p>
                  </InfoTip></h3>
              </div>
              <div className="settings-body">
            <div className="settings-form">

              {([['TIER', '등급', 'VIP, 일반처럼 입장권을 나누는 단계예요. 초대 인원을 등급마다 정할 수 있어요.', '예: VIP'],
                ['SEAT', '좌석', '한 좌석은 한 장에만 발급돼요.', '예: A-12']] as const).map(([kind, name, note, placeholder]) => {
                const field = fieldList.find(row => row.kind === kind);
                return (
                  <div className="field-card fixed-field" key={kind}>
                    <CatalogEditor label={field && field.label !== name ? `${name} (${field.label})` : name}
                      placeholder={`${placeholder} · 입력하고 추가`} info={note}
                      items={field?.values ?? []} inUse={kind === 'SEAT' ? takenSeats : usedTiers} busy={busy}
                      onChange={next => saveFixedField(kind, field, next)} />
                    {field && field.values.length === 0 && (
                      <p className="hint-text">지금은 값 목록이 없어 발급할 때 직접 입력해요.</p>
                    )}
                    {field && (
                      <button type="button" className="btn-tiny" onClick={() => setConfirmField(field)}>
                        {name} 쓰지 않기</button>
                    )}
                  </div>
                );
              })}

              <h3 className="fields-subhead">추가 항목</h3>
              {fieldList.filter(field => field.kind === 'CUSTOM').length === 0 && (
                <p className="hint-text">아직 추가한 항목이 없어요.</p>
              )}
              {fieldList.filter(field => field.kind === 'CUSTOM').map(field => (
                <div className="field-card" key={field.id}>
                  <div className="panel-head">
                    <span className="pill pill-wait">추가 항목</span>
                    <button className="btn-tiny" onClick={() => setConfirmField(field)}>항목 삭제</button>
                  </div>
                  <CatalogEditor label={field.label} placeholder="값을 입력하고 추가"
                    items={field.values} inUse={valuesInUse(field)} busy={false}
                    onChange={next => saveField(field.id, next)} />
                </div>
              ))}

              <form key={`add-field-${session.id}`} className="field-card"
                onSubmit={e => { e.preventDefault(); addField(e.currentTarget); }}>
                <h3>항목 추가
                  <InfoTip label="항목 추가">
                    항목을 만든 뒤 값 목록을 넣으면 발급할 때 그중에서 고르고, 비워 두면 직접 입력해요.
                  </InfoTip></h3>
                <div className="field">
                  <label htmlFor="field-label">이름</label>
                  <input id="field-label" name="label" required maxLength={40}
                    placeholder="구역, 트랙, 식사…" />
                </div>
                <button className="btn-primary" type="submit">항목 추가</button>
              </form>
            </div>
              </div>
            </section>
            <section id="settings-price" className="settings-section" aria-labelledby="settings-price-title">
              <div className="settings-side">
                <h3 id="settings-price-title">입장료
                  <InfoTip label="입장료">
                    <p>입장권 한 장이 얼마에 팔렸는지 기록해 매출 보고서를 만들어요. 결제는 지금처럼 예매처·현장에서 받아요.</p>
                    <p>발급할 때 등급 가격이, 없으면 기본 입장료가 기록돼요. 발급 화면이나 발급 현황에서 장마다 다른 금액을 적을 수도 있어요.</p>
                  </InfoTip></h3>
              </div>
              <div className="settings-body">
                <PriceSettings sessionId={session.id} tiers={fieldList.find(field => field.kind === 'TIER')?.values ?? []}
                  onNotice={text => { setNotice(text); void fetchPrices(session.id).then(setPrices).catch(() => {}); }} onError={setError} />
              </div>
            </section>
            <section id="settings-delete" className="settings-section danger" aria-labelledby="settings-delete-title">
              <div className="settings-side">
                <h3 id="settings-delete-title">이벤트 삭제</h3>
                <p>입장권, 입·퇴장 기록, 등록된 단말이 함께 사라지고 되돌릴 수 없어요.</p>
              </div>
              <div className="settings-body">
                {eventWhen(session.startsAt, session.scheduleEndsAt, session.dayCloseHour) === 'today' && (
                  <p className="error-text">오늘 진행 중인 이벤트입니다. 이벤트가 끝난 뒤에 지우는 것을 권해요.</p>
                )}
                <button className="btn-danger" type="button" onClick={() => setConfirmDelete(true)}>이 이벤트 삭제</button>
              </div>
            </section>
            {settingsDirty.size > 0 && (
              <div className="save-bar" role="region" aria-label="저장하지 않은 변경">
                <span>저장하지 않은 변경 · {[...settingsDirty].map(key => SETTINGS_NAMES[key]).join(', ')}</span>
                <button type="button" className="btn-secondary" disabled={savingSettings}
                  onClick={revertSettings}>되돌리기</button>
                <button type="button" className="btn-primary" disabled={savingSettings}
                  onClick={() => void saveSettings()}>{savingSettings ? '저장 중…' : '변경 사항 저장'}</button>
              </div>
            )}
          </div>
        );
      })()}

      {grantGate && (
        <div className="modal-backdrop sheet-backdrop" role="presentation" onClick={() => setGrantGate(null)}>
          <div className="modal modal-sheet" role="dialog" aria-modal="true" aria-labelledby="grant-sheet"
            onClick={event => event.stopPropagation()}>
            <form onSubmit={e => { e.preventDefault(); saveGrants(); }}>
              <header className="sheet-head">
                <div className="sheet-title">
                  <h3 id="grant-sheet">쿠폰 부여 설정
                    <InfoTip label="쿠폰 부여 설정">
                      <p>고른 쿠폰은 단말의 <b>쿠폰 부여</b> 모드에서 QR을 찍어 종류와 장수를 정해 줄 수 있어요.</p>
                      <p>{admitsPeople(grantGate)
                        ? <><b>입장 시 자동</b>을 켜면 이 단말로 입장할 때마다 1장이 되도록 채워 줍니다. 다시 들어와도 더 주지 않아요.</>
                        : '입장 시 자동 지급은 입장을 처리하는 단말에서만 쓸 수 있어요.'}</p>
                      <p>발급을 중지한 쿠폰은 골라 두어도 단말에 보이지 않아요.</p>
                    </InfoTip></h3>
                  <p>
                    {grantGate.label || grantGate.gateId} ·{' '}
                    {grantGate.role === 'BOOTH' ? '부스 단말' : DIRECTION_LABEL[grantGate.direction] ?? grantGate.direction}
                  </p>
                </div>
                <button type="button" className="sheet-close" aria-label="닫기"
                  onClick={() => setGrantGate(null)}>✕</button>
              </header>
              <div className="sheet-body">
                <div className="sheet-inner">
                  {booths.every(booth => booth.offers.length === 0) ? (
                    <div className="sheet-empty">
                      <b>정해 둔 쿠폰이 없어요.</b>
                      <p className="hint-text">쿠폰 탭에서 부스를 열고 <b>쿠폰 종류</b>를 먼저 추가하세요.</p>
                    </div>
                  ) : booths.filter(booth => booth.offers.length > 0).map(booth => (
                    <fieldset className="grant-group" key={booth.boothId}>
                      <legend>{booth.name}</legend>
                      {booth.offers.map(offer => {
                        const on = grantDraft.has(offer.offerId);
                        const auto = grantDraft.get(offer.offerId) === true;
                        const toggle = (next: boolean, nextAuto: boolean) => setGrantDraft(current => {
                          const copy = new Map(current);
                          if (next) copy.set(offer.offerId, nextAuto); else copy.delete(offer.offerId);
                          return copy;
                        });
                        return (
                          <div className={`grant-offer${offer.active ? '' : ' offer-off'}`} key={offer.offerId}>
                            <label className="check-line">
                              <input type="checkbox" checked={on} onChange={e => toggle(e.target.checked, false)} />
                              <span>
                                <b>{offer.title}</b>
                                {!offer.active && <span className="pill pill-off">발급 중지</span>}
                                {offer.detail && <small>{offer.detail}</small>}
                              </span>
                            </label>
                            {admitsPeople(grantGate) && (
                              <label className="check-line grant-auto">
                                <input type="checkbox" checked={auto} disabled={!on}
                                  onChange={e => toggle(true, e.target.checked)} />
                                <span>입장 시 자동</span>
                              </label>
                            )}
                          </div>
                        );
                      })}
                    </fieldset>
                  ))}
                </div>
              </div>
              <footer className="sheet-foot">
                <button type="button" className="btn-secondary" onClick={() => setGrantGate(null)}>취소</button>
                <button type="submit" className="btn-primary">저장</button>
              </footer>
            </form>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={confirmTest != null}
        title="테스트 이벤트로 바꿀까요?"
        message={`발급 현황과 쿠폰 목록에 받는 사람의 이메일이 가리지 않고 전부 보이고, `
          + `콘솔에서 게이트 없이 입장·퇴장 처리를 할 수 있게 됩니다. `
          + `실제 관람객 명단이 들어 있는 이벤트라면 취소하세요.`
          + (session?.ticketCount ? ` 지금 입장권 ${session.ticketCount.toLocaleString()}장이 발급되어 있어요.` : '')}
        confirmLabel="테스트 이벤트로 저장"
        onConfirm={() => {
          if (!confirmTest) return;
          const { data, answer } = confirmTest;
          setConfirmTest(null);
          void saveDetails(data).then(answer);
        }}
        onCancel={() => { confirmTest?.answer(false); setConfirmTest(null); }}
      />

      <ConfirmDialog
        open={confirmField != null}
        title={`'${confirmField?.label}' 항목을 지울까요?`}
        message={'발급 화면과 목록에서 이 항목이 사라집니다. 이미 발급된 입장권은 받은 값을 그대로 '
          + '유지하고, 항목을 다시 만들면 값 목록부터 새로 정하게 됩니다.'}
        confirmLabel="항목 삭제"
        busy={busy}
        onConfirm={() => confirmField && removeField(confirmField)}
        onCancel={() => setConfirmField(null)}
      />

      <ConfirmDialog
        open={confirmReissue != null}
        title={confirmReissue?.notify ? '새 링크로 재발급하고 보낼까요?' : '새 링크를 발급할까요?'}
        message={'이미 보낸 링크는 이 순간부터 열리지 않고, 등록된 기기도 함께 풀립니다. '
          + '보유자는 새 링크로 다시 등록해야 해요. 같은 링크를 한 번 더 보내려면 \'링크 다시 보내기\'를 쓰세요.'}
        details={confirmReissue ? [
          ['입장권', confirmReissue.row.ticketRef],
          ['받는 사람', confirmReissue.row.holderEmail ?? confirmReissue.row.issuedToEmail ?? '-'],
          ['상태', ticketState(confirmReissue.row).label],
        ] : undefined}
        confirmLabel={confirmReissue?.notify ? '재발급하고 보내기' : '재발급'}
        onConfirm={() => {
          if (!confirmReissue) return;
          const { row, notify } = confirmReissue;
          setConfirmReissue(null);
          reissueLink(row.ticketId, notify);
        }}
        onCancel={() => setConfirmReissue(null)}
      />

      {/* Handing out an offer is its own screen: the recipients can be a list as long as
          the event, and a panel-sized dialog would make choosing them a scroll in a box. */}
      {couponSheet && (
        <div className="modal-backdrop sheet-backdrop" role="presentation"
          onClick={() => setCouponSheet(null)}>
          <div className="modal modal-sheet" role="dialog" aria-modal="true" aria-labelledby="coupon-sheet"
            onClick={event => event.stopPropagation()}>
            <form onSubmit={e => { e.preventDefault(); issueCoupons(); }}>
              <header className="sheet-head">
                <div className="sheet-title">
                  <h3 id="coupon-sheet">쿠폰 발급
                    <InfoTip label="쿠폰 발급">
                      관람객은 쿠폰마다 <b>쿠폰 QR</b>을 열어 그 부스 단말에 비추면 한 장씩 사용됩니다. 같은 사람에게 같은 쿠폰을
                      두 번 주면 한 장만 남습니다.
                    </InfoTip></h3>
                  <p>
                    {couponSheet.only
                      ? `${couponSheet.only.ticketRef}`
                        + `${couponSheet.only.seat ? ` · ${couponSheet.only.seat}` : ''} · `
                        + `${couponSheet.only.holderEmail ?? couponSheet.only.issuedToEmail}`
                      : couponSheet.ids ? `선택한 입장권 ${couponSheet.ids.length.toLocaleString()}장`
                      : '부스에 정해 둔 쿠폰 중 발급 중인 것만 줄 수 있어요.'}
                  </p>
                </div>
                <button type="button" className="sheet-close" aria-label="닫기"
                  onClick={() => setCouponSheet(null)}>✕</button>
              </header>

              <div className="sheet-body">
                <div className="sheet-inner">
                  {givingBooths.length === 0 ? (
                    <div className="sheet-empty">
                      <b>발급할 수 있는 쿠폰이 없어요.</b>
                      <p className="hint-text">
                        쿠폰 탭에서 부스를 열고 <b>쿠폰 종류</b>를 먼저 추가하세요. 중지한 쿠폰은 발급할 수 없어요.
                      </p>
                    </div>
                  ) : (() => {
                    const booth = givingBooths.find(row => row.boothId === sheetBooth) ?? givingBooths[0];
                    const choices = booth.offers.filter(offer => offer.active);
                    const offer = choices.find(row => row.offerId === sheetOffer) ?? null;
                    return (<>
                      <div className="form-row">
                        <div className="field">
                          <label htmlFor="give-booth">부스</label>
                          <select id="give-booth" value={booth.boothId}
                            onChange={e => {
                              const next = givingBooths.find(row => row.boothId === Number(e.target.value));
                              setSheetBooth(next?.boothId ?? null);
                              setSheetOffer(next?.offers.find(row => row.active)?.offerId ?? null);
                            }}>
                            {givingBooths.map(row => (
                              <option key={row.boothId} value={row.boothId}>{row.name}</option>
                            ))}
                          </select>
                        </div>
                        <div className="field">
                          <label htmlFor="give-offer">쿠폰</label>
                          {/* Only what this booth has, and only what is switched on: a
                              name typed here could not be handed over anywhere. */}
                          <select id="give-offer" value={offer?.offerId ?? ''}
                            onChange={e => { setSheetOffer(Number(e.target.value)); setSheetError(''); }}>
                            {choices.map(row => (
                              <option key={row.offerId} value={row.offerId}>
                                {row.title} · 발급 {row.issued.toLocaleString()}
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>
                      {offer && (
                        <div className="offer-preview">
                          <span>받는 사람에게 보이는 안내</span>
                          <p>{offer.detail || '상세 안내 없음'}</p>
                        </div>
                      )}
                      <div className="field quantity-field">
                        {/* A total, not an increment: sending the same batch again for
                            latecomers must not give everybody else a second helping. */}
                        <label htmlFor="give-quantity">1인당 장수
                          <InfoTip label="1인당 장수">
                            입장권마다 이 쿠폰이 {Number.isFinite(sheetQuantity) && sheetQuantity > 0 ? sheetQuantity : 1}장이
                            되도록 채워요. 이미 받은 쿠폰(사용한 것 포함)도 장수에 들어가요.
                          </InfoTip></label>
                        <input id="give-quantity" type="number" inputMode="numeric" min={1} max={MAX_PER_TICKET}
                          value={sheetQuantity}
                          onChange={e => { setSheetQuantity(Number(e.target.value)); setSheetError(''); }} />
                      </div>
                    </>);
                  })()}

                  {!couponSheet.only && !couponSheet.ids && givingBooths.length > 0 && (<>
                    <div className="field">
                      <label htmlFor="coupon-scope">받는 사람</label>
                      <select id="coupon-scope" value={pickTickets ? 'some' : matchMode ? 'match' : 'all'}
                        onChange={e => {
                          setPickTickets(e.target.value === 'some');
                          setMatchMode(e.target.value === 'match');
                          setSheetError('');
                        }}>
                        <option value="all">사용 중인 입장권 전체 ({counts.live.toLocaleString()}장)</option>
                        <option value="match" disabled={fieldList.length === 0}>
                          {fieldList.length === 0 ? '조건에 맞는 입장권 (발급 항목이 없어요)' : '조건에 맞는 입장권'}
                        </option>
                        <option value="some">골라서 주기</option>
                      </select>
                    </div>
                    {matchMode && (() => {
                      const field = fieldList.find(row => row.label === matchField) ?? null;
                      const values = field
                        ? (field.values.length > 0 ? field.values : [...valuesInUse(field)].sort())
                        : [];
                      return (
                        <div className="form-row">
                          <div className="field">
                            <label htmlFor="match-field">항목</label>
                            <select id="match-field" value={matchField}
                              onChange={e => { setMatchField(e.target.value); setMatchValue(''); setSheetError(''); }}>
                              <option value="">항목 고르기</option>
                              {fieldList.map(row => <option key={row.id} value={row.label}>{row.label}</option>)}
                            </select>
                          </div>
                          <div className="field">
                            <label htmlFor="match-value">값</label>
                            <select id="match-value" value={matchValue} disabled={!field}
                              onChange={e => { setMatchValue(e.target.value); setSheetError(''); }}>
                              <option value="">값 고르기</option>
                              {values.map(value => <option key={value} value={value}>{value}</option>)}
                            </select>
                          </div>
                        </div>
                      );
                    })()}
                    {pickTickets && (<>
                      <div className="pick-search">
                        <input type="search" value={pickQuery} placeholder="참조·좌석·이메일로 찾기"
                          aria-label="받을 입장권 찾기" onChange={e => setPickQuery(e.target.value)} />
                        <span className="pick-count">{chosen.size.toLocaleString()}장 선택</span>
                      </div>
                      {chosen.size > 0 && (
                        <div className="pick-chosen">
                          {[...chosen.values()].map(row => (
                            <button key={row.ticketId} type="button" className="pick-chip"
                              onClick={() => togglePick(row)} aria-label={`${row.ticketRef} 선택 해제`}>
                              {row.seat ?? row.ticketRef} ✕
                            </button>
                          ))}
                        </div>
                      )}
                      <div className="pick-list">
                        {pickPage.items.length === 0 && (
                          <p className="hint-text">{pickSearch ? '찾는 입장권이 없어요.' : '사용 중인 입장권이 없어요.'}</p>
                        )}
                        {pickPage.items.map(row => (
                          <label key={row.ticketId} className="pick-row">
                            <input type="checkbox" checked={chosen.has(row.ticketId)}
                              onChange={() => togglePick(row)} />
                            <b>{row.ticketRef}</b>
                            {row.seat && <span className="pick-seat">{row.seat}</span>}
                            <small>{row.holderEmail ?? row.issuedToEmail}</small>
                          </label>
                        ))}
                        {pickPage.total > pickPage.items.length && (
                          <p className="hint-text pick-more">
                            {pickPage.total.toLocaleString()}장 중 {pickPage.items.length}장만 보여요. 더 찾으려면 검색하세요.
                          </p>
                        )}
                      </div>
                    </>)}
                  </>)}
                </div>
              </div>

              <footer className="sheet-foot">
                {sheetError && <p className="sheet-error" role="alert">{sheetError}</p>}
                <button type="button" className="btn-secondary"
                  onClick={() => setCouponSheet(null)}>취소</button>
                <button type="submit" className="btn-primary"
                  disabled={givingBooths.length === 0}>쿠폰 발급</button>
              </footer>
            </form>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={confirmBooth != null}
        title={`'${confirmBooth?.name}' 부스를 지울까요?`}
        message={'이 부스의 단말과 쿠폰이 모두 함께 사라집니다. 이미 사용한 기록도 같이 지워지니, '
          + '기록을 남겨야 한다면 쿠폰을 무효화하는 쪽을 쓰세요.'}
        details={confirmBooth ? [
          ['부스', confirmBooth.name],
          ['단말', gates.filter(gate => gate.role === 'BOOTH' && gate.boothId === confirmBooth.boothId).length],
          ['쿠폰 종류', confirmBooth.offers.length],
          ['발급', confirmBooth.offers.reduce((sum, offer) => sum + offer.issued, 0)],
          ['사용', confirmBooth.offers.reduce((sum, offer) => sum + offer.redeemed, 0)],
        ] : undefined}
        confirmLabel="부스 삭제"
        onConfirm={() => {
          if (!confirmBooth) return;
          const booth = confirmBooth;
          setConfirmBooth(null);
          removeBooth(booth);
        }}
        onCancel={() => setConfirmBooth(null)}
      />

      {managerDesk.dialogs}
      {setupQr && <GateSetupQr target={setupQr} onClose={() => setSetupQr(null)} />}
      {naming && (
        <GateNameDialog busy={busy}
          title={'booth' in naming ? `${naming.booth.name} · 단말 추가` : '이름 바꾸기'}
          initial={'booth' in naming ? nextTerminalName(naming.booth) : naming.gate.label || naming.gate.gateId}
          confirmLabel={'booth' in naming ? '추가하고 연결 QR 보기' : '저장'}
          askManager={'booth' in naming}
          onSave={(label, manager) => {
            const done = 'booth' in naming ? addBoothTerminal(naming.booth, label, manager) : renameGate(naming.gate, label);
            void done.then(ok => { if (ok) setNaming(null); });
          }}
          onClose={() => setNaming(null)} />
      )}

      <ConfirmDialog
        open={confirmGate != null}
        title={confirmGate?.action === 'rotate'
          ? `'${confirmGate.gate.label || confirmGate.gate.gateId}' 토큰을 폐기할까요?`
          : confirmGate?.action === 'delete'
            ? (confirmGate.gate.role === 'BOOTH' ? '이 단말을 삭제할까요?' : '이 게이트를 삭제할까요?')
            : `'${confirmGate?.gate.label || confirmGate?.gate.gateId}' 단말 연결을 해제할까요?`}
        message={confirmGate?.action === 'rotate'
          ? '지금 연결된 단말은 이 순간부터 스캔하지 못합니다. 다시 쓰려면 새 설정 링크로 연결해야 해요.'
          : confirmGate?.action === 'delete'
            ? '목록에서 사라지고, 연결된 태블릿은 바로 스캔하지 못해요. 지금까지의 입·퇴장과 쿠폰 기록은 그대로 남아요. 되돌릴 수 없어요.'
            : '연결된 태블릿이 이 게이트에서 풀려 더 이상 스캔하지 못합니다. 같은 태블릿이나 다른 단말을 설정 링크로 다시 연결할 수 있어요.'}
        details={confirmGate ? [
          [confirmGate.gate.role === 'BOOTH' ? '부스 단말' : '게이트', confirmGate.gate.label || confirmGate.gate.gateId],
          ['ID', confirmGate.gate.gateId],
          ['연결된 태블릿', confirmGate.gate.boundDevice ? `${confirmGate.gate.boundDevice}…` : '없음'],
        ] : undefined}
        confirmLabel={confirmGate?.action === 'rotate' ? '토큰 폐기' : confirmGate?.action === 'delete' ? '삭제' : '연결 해제'}
        busy={busy}
        onConfirm={() => {
          if (!confirmGate) return;
          const { gate, action } = confirmGate;
          void (action === 'rotate' ? rotateGateToken(gate.gateId)
            : action === 'delete' ? deleteGate(gate) : releaseGate(gate.gateId))
            .then(done => { if (done) setConfirmGate(null); });
        }}
        onCancel={() => setConfirmGate(null)}
      />

      <PriceDialog count={priceFor?.length ?? null} busy={busy}
        onSave={amount => { if (priceFor) setManyPrice(priceFor, amount); }} onCancel={() => setPriceFor(null)} />

      <ConfirmDialog
        open={confirmBulkOff != null}
        title={`입장권 ${confirmBulkOff?.length ?? 0}장을 비활성화할까요?`}
        message={'링크가 열리지 않고 게이트도 입장을 거부합니다. 이미 장내에 있는 사람을 내보내지는 않아요. '
          + '선택한 입장권에서 다시 사용하기로 되돌릴 수 있어요.'}
        confirmLabel="비활성화"
        busy={busy}
        onConfirm={() => { if (confirmBulkOff) setManyRevoked(confirmBulkOff, true); }}
        onCancel={() => setConfirmBulkOff(null)}
      />

      <ConfirmDialog
        open={confirmTicket != null}
        title="입장권을 삭제할까요?"
        message={confirmTicket && confirmTicket.entryCount > 0
          ? '이 입장권과 게이트를 지난 기록까지 함께 사라집니다. 되돌릴 수 없어요. 기록을 남겨야 한다면 '
            + '삭제 대신 비활성화를 쓰세요.'
          : '이 입장권이 사라지고 링크는 더 이상 열리지 않습니다. 같은 이메일로 다시 발급할 수 있어요.'}
        details={confirmTicket ? [
          ['입장권', confirmTicket.ticketRef],
          ['받는 사람', confirmTicket.holderEmail ?? confirmTicket.issuedToEmail],
          ['상태', ticketState(confirmTicket).label],
          ['입장 이력', `${confirmTicket.entryCount}회`],
        ] : undefined}
        /* Gate history is the one thing here that cannot be reissued, so removing it
           asks for the reference to be typed. */
        requireText={confirmTicket && confirmTicket.entryCount > 0 ? confirmTicket.ticketRef : undefined}
        confirmLabel="입장권 삭제"
        busy={busy}
        onConfirm={() => {
          if (!confirmTicket) return;
          const row = confirmTicket;
          void deleteTicket(row).then(done => { if (done) setConfirmTicket(null); });
        }}
        onCancel={() => setConfirmTicket(null)}
      />

      <ConfirmDialog
        open={confirmDelete && session != null}
        title="이벤트를 삭제할까요?"
        message={`"${session?.name}" 과 여기에 속한 모든 기록이 사라집니다. 되돌릴 수 없습니다.`}
        details={[
          ['발급된 입장권', occupancy?.tickets ?? 0],
          ['등록 완료', occupancy?.bound ?? 0],
          ['입장 이력', occupancy?.everEntered ?? 0],
          ['현재 장내', occupancy?.inside ?? 0],
          ['등록된 단말', gates.length],
        ]}
        requireText={session?.name}
        confirmLabel="영구 삭제"
        busy={busy}
        onConfirm={() => session && deleteSession(session.id)}
        onCancel={() => setConfirmDelete(false)}
      />

      {session && tab === 'coupons' && (
        <ConsoleCoupons key={session.id} sessionId={session.id} booths={booths} boothId={boothTab} onBooth={setBoothTab}
          onChanged={() => loadSession(session.id)}
          onNotice={setNotice} onError={setError} />
      )}

      {session && tab === 'movements' && (() => {
        const zones = (occupancy?.byZone ?? []).map(row => {
          const now = Math.max(0, count(row.admitted) - count(row.exited));
          const zone = text(row.zone);
          const cap = session.zoneCapacity?.[zone];
          return { row, zone, now, cap, level: crowdLevel(session, now, cap) };
        });
        const busiest = Math.max(1, ...zones.map(z => z.now));
        const unplaced = Math.max(0, (occupancy?.inside ?? 0) - zones.reduce((sum, z) => sum + z.now, 0));
        const capacity = Object.values(session.zoneCapacity ?? {}).reduce((sum, n) => sum + n, 0);
        const denied = (occupancy?.byGate ?? []).reduce((sum, row) => sum + count(row.denied), 0);
        return (
          <div className="console-stack">
            {occupancy && (
              <div className="kpi-grid">
                <div className="kpi kpi-accent">
                  <span className="kpi-label">지금 장내</span>
                  <strong className="kpi-num">{occupancy.inside.toLocaleString()}</strong>
                  <span className="kpi-note">{capacity > 0 ? `수용 ${capacity.toLocaleString()} 중 ${percent(occupancy.inside, capacity)}%` : '장소별 수용 인원 미설정'}</span>
                </div>
                <div className="kpi">
                  <span className="kpi-label">입장한 사람</span>
                  <strong className="kpi-num">{occupancy.everEntered.toLocaleString()}</strong>
                  <span className="kpi-note">등록 완료 {occupancy.bound.toLocaleString()}명 중</span>
                </div>
                <div className="kpi">
                  <span className="kpi-label">발급</span>
                  <strong className="kpi-num">{occupancy.tickets.toLocaleString()}</strong>
                  <span className="kpi-note">미입장 {Math.max(0, occupancy.tickets - occupancy.everEntered).toLocaleString()}</span>
                </div>
                <div className="kpi">
                  <span className="kpi-label">입장 거부</span>
                  <strong className={`kpi-num${denied > 0 ? ' tone-off' : ''}`}>{denied.toLocaleString()}</strong>
                  <span className="kpi-note">게이트별 표에서 확인</span>
                </div>
              </div>
            )}

            <div className="console-two">
              <section className="console-card" aria-labelledby="live-zones">
                <h3 id="live-zones">장소별 혼잡도
                  <InfoTip label="장소별 혼잡도">
                    관람객 입장권 화면에도 같은 단계가 보입니다. 수용 인원은 <Link to="?tab=settings&sec=crowd">이벤트 설정</Link>에서 바꿔요.
                  </InfoTip></h3>
                {zones.length === 0 && unplaced === 0 ? (
                  <p className="console-none">등록된 게이트가 없어요.</p>
                ) : zones.map(z => (
                  <div className="zone-meter" key={z.zone}>
                    <div className="zone-meter-head">
                      <b>{z.zone}</b>
                      <span>{z.now.toLocaleString()}{z.cap ? ` / ${z.cap.toLocaleString()}` : '명'}
                        {z.level && <em className={`level level-${z.level.tone}`}>{z.level.label}</em>}</span>
                    </div>
                    <span className={`meter-track meter-lg level-${z.level?.tone ?? 'none'}`}>
                      <span style={{ width: `${z.level ? Math.min(100, z.level.pct) : percent(z.now, busiest)}%` }} />
                    </span>
                    <div className="zone-meter-foot">
                      입장 {count(z.row.admitted)} · 퇴장 {count(z.row.exited)}
                      {count(z.row.denied) > 0 && ` · 거부 ${count(z.row.denied)}`}
                      {text(z.row.last_at) !== '' && ` · 마지막 ${clock(text(z.row.last_at))}`}
                    </div>
                  </div>
                ))}
                {unplaced > 0 && (
                  <div className="zone-meter unplaced">
                    <div className="zone-meter-head">
                      <b>장소 미지정<InfoTip label="장소 미지정">게이트를 거치지 않고 관리자가 처리한 입장이에요.</InfoTip></b>
                      <span>{unplaced.toLocaleString()}명</span>
                    </div>
                    <span className="meter-track meter-lg level-none"><span style={{ width: `${percent(unplaced, Math.max(busiest, unplaced))}%` }} /></span>
                  </div>
                )}
              </section>

              <section className="console-card" aria-labelledby="live-gates">
                <h3 id="live-gates">게이트별</h3>
                {(occupancy?.byGate ?? []).length === 0 ? (
                  <p className="console-none">아직 게이트를 지난 기록이 없어요.</p>
                ) : (
                  <div className="console-table-box flat">
                    <table className="console-table">
                      <thead><tr><th>게이트</th><th className="num">입장</th><th className="num">퇴장</th><th className="num">거부</th><th className="num">마지막</th></tr></thead>
                      <tbody>
                        {occupancy?.byGate.map((row, index) => (
                          <tr key={index}>
                            <td className="strong">{text(row.gate_label) || text(row.gate_id)}</td>
                            <td className="num">{count(row.admitted)}</td>
                            <td className="num">{count(row.exited)}</td>
                            <td className={`num${count(row.denied) > 0 ? ' tone-off' : ''}`}>{count(row.denied)}</td>
                            <td className="num muted">{clock(text(row.last_at) || null) || '–'}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>
            </div>

            <section className="console-card" aria-labelledby="live-log">
              <h3 id="live-log">최근 기록</h3>
              {(occupancy?.recent ?? []).length === 0 ? (
                <p className="console-none">기록이 없어요.</p>
              ) : (
                <div className="console-table-box flat">
                  <table className="console-table recent-table">
                    <thead><tr><th>시각</th><th>구분</th><th>입장권</th><th className="recent-wide">게이트</th><th className="recent-wide">비고</th></tr></thead>
                    <tbody>
                      {occupancy?.recent.map((row, index) => (
                        <tr key={index}>
                          <td className="muted"><span className="recent-wide">{shortTime(text(row.occurred_at) || null)}</span>
                            <span className="recent-narrow">{clock(text(row.occurred_at) || null)}</span></td>
                          <td><span className={`pill pill-${outcomeTone(text(row.result))}`}>
                            {OUTCOMES[text(row.result)] ?? text(row.result)}</span>
                            {movementDirection(row) && <small className="cell-note recent-wide">{movementDirection(row)}</small>}</td>
                          <td className="strong">{text(row.ticket_ref)}{row.seat ? ` · ${text(row.seat)}` : ''}
                            <small className="recent-under">
                              {[movementPlace(row), text(row.reason)].filter(Boolean).join(' · ')}</small></td>
                          <td className="recent-wide">{movementPlace(row) || '–'}</td>
                          <td className="muted recent-wide">{text(row.reason)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          </div>
        );
      })()}
        </div>
      </div>
      )}
      <Toast notice={notice} error={error} onNotice={setNotice} onError={setError} />
    </section>
  );
}
