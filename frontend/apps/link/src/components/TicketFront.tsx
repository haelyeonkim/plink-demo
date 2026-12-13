import { createContext, useContext, useEffect, useId, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react';
import QRCode from 'qrcode';
import { useLocation, useNavigate } from 'react-router-dom';
import { AppLink as Link } from '@shared/scope';
import Icon from '@shared/components/Icon';
import { scrollToElement } from '@shared/scrollTo';
import Walkthrough from './Walkthrough';

/**
 * The ticket front door below the hero: what the service does and what the organiser and the
 * visitor each get, laid out as one long page in the order somebody asks the questions. It is
 * also the guide - there is no separate guide page to open. The pictures are drawn with the
 * product's own pieces and are examples, not live data.
 */

const ROLE_STEPS: Array<{ role: string; lead: string; steps: Array<[string, string]> }> = [
  {
    role: '운영하는 분은',
    lead: '이벤트 만들고 명단 올리면 거의 끝이에요. 당일엔 화면만 보세요.',
    steps: [
      ['이벤트 만들고 발급하기', '이벤트를 만들고 좌석·등급을 정한 뒤 이메일로 입장권을 발급해요. 명단은 CSV로 한 번에 올릴 수 있어요.'],
      ['게이트 만들기', '입구마다 이름, 장소, 방향(입장 전용·퇴장 전용·입·퇴장 겸용)을 정하면 태블릿에 열 링크가 생겨요. 링크를 열고 인증번호를 넣으면 그 태블릿 한 대에만 묶여요.'],
      ['당일 현장 보기', '개요에서 등록 대기와 지금 장내 인원을 보고, 실시간 입·퇴장에서 누가 들어오고 나갔는지 확인해요.'],
      ['공지하고 안내하기', '장내 채팅과 알림판으로 공지하고, 행사장 정보에 지도와 타임테이블을 올려요. 부스에는 쿠폰과 관리자를 정해 주세요.'],
    ],
  },
  {
    role: '관람객에게는 한 줄이면 돼요',
    lead: '"메일의 링크를 열고, 한 번만 등록하세요."',
    steps: [
      ['입장권 등록', '메일로 받은 링크를 열고 지문이나 얼굴 잠금으로 등록해요. 앱 설치도, 새 비밀번호도 필요 없어요.'],
      ['입장', '본인 확인을 하면 10초마다 바뀌는 QR이 열려요. 얼굴을 등록했다면 QR 없이 지나가요.'],
      ['쿠폰과 장내 소식', '입장하면 입장권 화면 아래 탭에서 쿠폰, 장내 채팅, 알림판이 열려요.'],
    ],
  },
];

const FAQ: Array<[string, string]> = [
  ['관람객이 앱을 깔아야 하나요?', '아니요. 메일로 받은 링크를 휴대폰 브라우저에서 열면 돼요.'],
  ['게이트에 어떤 장비가 필요해요?', '브라우저가 열리는 태블릿이면 돼요. 게이트 링크를 열고 인증번호를 넣으면 그 태블릿 한 대에만 묶이고, 유효기간이 얼마 남지 않으면 스스로 갱신해요. 기간이 지났다면 관리 화면에서 유효기간 갱신을 눌러 주세요.'],
  ['링크를 친구에게 넘기면 어떻게 되나요?', '처음 등록한 사람의 기기에서만 열려요. 링크나 QR 화면을 캡처해서 넘겨도 대신 들어갈 수 없고, QR은 10초마다 바뀌어서 이전 QR은 바로 무효가 돼요.'],
  ['나갔다가 다시 들어올 수 있나요?', '이벤트마다 재입장 횟수와 퇴장 스캔 여부를 정해요. 관람객 입장권에는 남은 재입장 횟수가 보여요.'],
  ['부스에서 쿠폰은 어떻게 쓰나요?', '단말을 부스로 등록하면 관람객이 쿠폰마다 여는 쿠폰 QR을 읽어서, 그 쿠폰 한 장을 사용 처리해요. 입장 QR은 부스에서, 쿠폰 QR은 입구에서 쓰이지 않아요.'],
  ['채팅에서 관람객 이메일이 보이나요?', '아니요. 관람객에게는 자동 별명만 보이고, 입장권 번호는 운영자 화면에서만 함께 볼 수 있어요.'],
  ['얼굴 사진이 저장되나요?', '아니요. 얼굴 사진 원본은 저장하지 않아요. 서버에는 암호화한 얼굴 특징값만 남고, 얼굴 입장은 동의하고 등록한 관람객만 쓸 수 있어요.'],
];

/* ---- Motion: things move when they come into view, and stop when asked or when the visitor prefers less ---- */

const reducedMotion = () => typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** True while the element is in view (replays each time it comes back). Always true when motion is reduced. */
function useSeen<T extends HTMLElement>(threshold = 0.4): [RefObject<T | null>, boolean] {
  const ref = useRef<T>(null);
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (typeof IntersectionObserver === 'undefined' || reducedMotion()) { setSeen(true); return; }
    const observer = new IntersectionObserver(([entry]) => setSeen(entry.isIntersecting), { threshold });
    observer.observe(el);
    return () => observer.disconnect();
  }, [threshold]);
  return [ref, seen];
}

/**
 * True from the first time any part of the element is well inside the view, and from then on.
 * A fraction of the element's own height would never be reached when it is taller than the
 * view (a zoomed-in window, a phone held sideways), and a block that went blank again on the
 * way out would be blank in print.
 */
function useRevealed<T extends HTMLElement>(): [RefObject<T | null>, boolean] {
  const ref = useRef<T>(null);
  const [revealed, setRevealed] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (typeof IntersectionObserver === 'undefined' || reducedMotion()) { setRevealed(true); return; }
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) { setRevealed(true); observer.disconnect(); }
    }, { threshold: 0, rootMargin: '0px 0px -10% 0px' });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  return [ref, revealed];
}

/** Tells the pictures inside a tile that their tile is in view. */
const SeenContext = createContext(true);

/** A number that counts up to its value each time its picture comes into view. */
function CountUp({ to }: { to: number }) {
  const seen = useContext(SeenContext);
  const [n, setN] = useState(to);
  useEffect(() => {
    if (!seen || reducedMotion()) { setN(to); return; }
    let frame = 0;
    const start = performance.now();
    const step = (now: number) => {
      const k = Math.min(1, (now - start) / 1000);
      setN(Math.round(to * (1 - (1 - k) ** 3)));
      if (k < 1) frame = requestAnimationFrame(step);
    };
    setN(0);
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [seen, to]);
  return <>{n}</>;
}

const TAB_MS = 5600;

/**
 * One chapter's features as a list you open one at a time, beside a single picture. The open one
 * fills a thin bar and hands over to the next; the picture changes with it and plays. It runs only
 * while on screen and not hovered, stops for good when someone picks one or pauses it, and never
 * starts when motion is reduced.
 */
function FeatureTabs({ label, tiles, flip }: { label: string; tiles: TileSpec[]; flip?: boolean }) {
  const uid = useId();
  const [active, setActive] = useState(0);
  const [playing, setPlaying] = useState(() => !reducedMotion());
  const [hover, setHover] = useState(false);
  const [rootRef, inView] = useSeen<HTMLDivElement>(0.3);
  const running = playing && inView && !hover;
  const pick = (i: number) => { setPlaying(false); setActive(i); };

  return (
    <div className={`ft2-tabs${flip ? ' flip' : ''}`} ref={rootRef} onMouseEnter={() => setHover(true)} onMouseLeave={() => setHover(false)}>
      <div className="ft2-tablist" role="group" aria-label={label}>
        {tiles.map((tile, i) => {
          const open = i === active;
          return (
            <div className={`ft2-tab${open ? ' open' : ''}`} key={tile.name}>
              <h3>
                <button type="button" id={`${uid}-t${i}`} aria-expanded={open} aria-controls={`${uid}-p${i}`} onClick={() => pick(i)}>{tile.name}</button>
              </h3>
              <div className="ft2-tab-body" id={`${uid}-p${i}`} role="region" aria-labelledby={`${uid}-t${i}`}>
                <div>
                  <p>{tile.text}</p>
                  <div className="ft-ba">
                    <div className="before"><i>전</i><span>{tile.ba[0]}</span></div>
                    <div className="after"><i>후</i><span>{tile.ba[1]}</span></div>
                  </div>
                  {open && playing && (
                    <i className="ft2-progress" aria-hidden="true" style={{ animationDuration: `${TAB_MS}ms`, animationPlayState: running ? 'running' : 'paused' }}
                      onAnimationEnd={() => setActive((i + 1) % tiles.length)} />
                  )}
                </div>
              </div>
            </div>
          );
        })}
        {/* The hand-over runs on the bar's animation, which reduced motion turns off: no toggle that would do nothing. */}
        {!reducedMotion() && <button type="button" className="ft2-play" onClick={() => setPlaying(value => !value)}>
          <svg viewBox="0 0 24 24" aria-hidden="true">{playing ? <path d="M9 6v12M15 6v12" /> : <path d="M8 5l11 7-11 7z" />}</svg>
          {playing ? '자동 넘김 멈추기' : '자동 넘김 켜기'}
        </button>}
      </div>
      <div className="ft2-stage">
        <SeenContext.Provider value={inView}>
          <div className="ft-feature-visual" key={active} data-seen={inView ? 'true' : undefined} aria-hidden="true">
            <span className="ft-example">예시 화면</span>{tiles[active].visual}
          </div>
        </SeenContext.Provider>
      </div>
    </div>
  );
}

/*
 * Every picture below is the product's own screen, drawn small: the same words, the same
 * state colours (green = done, blue = in progress or inside, grey = waiting, amber = needs
 * someone) and one event throughout - 240 issued, 178 registered, 62 waiting, 131 inside.
 */

/** The console's issued-tickets list: filter chips, then one row per ticket. */
function IssuedVisual() {
  const rows: Array<[string, string, string, string, string, string]> = [
    ['T3XQV7O3TGPO', 't***@example.com', '등록 완료', 'ok', '장내', 'in'],
    ['NNUJMTHT6JMZ', 'h***@example.com', '등록 완료', 'ok', '미입장', 'wait'],
    ['TSTFLRVYUXXX', 'v***@example.com', '미등록', 'wait', '미입장', 'wait'],
    ['E73NWEIR5EBK', 'd***@example.com', '등록 완료', 'ok', '퇴장', 'out'],
  ];
  return (
    <div className="ft-panel">
      <div className="ft-chips"><b>전체 240</b><span>미등록 62</span><span>등록 완료 178</span><span>장내 131</span></div>
      <div className="ft-thead"><span>입장권</span><span>상태</span><span>입장 상태</span></div>
      {rows.map(([ref, mail, state, kind, presence, pKind]) => (
        <div className="ft-row ft-ticket-row" key={ref}>
          <span className="ft-row-main"><b className="ft-ref">{ref}</b><small>{mail}</small></span>
          <span className={`ft-pill ${kind}`}>{state}</span>
          <span className={`ft-pill ${pKind}`}>{presence}</span>
        </div>
      ))}
    </div>
  );
}

/** What the holder sees before registering: the ticket, and the one thing to do. */
function PasskeyVisual() {
  return (
    <div className="ft-phone">
      <div className="ft-hold-top">
        <small>2027 봄 아트페어</small>
        <b>입장권</b>
        <dl><dt>일시</dt><dd>2027. 3. 20. 오전 10:00</dd><dt>등록 이메일</dt><dd>h***@example.com</dd></dl>
      </div>
      <div className="ft-hold-body">
        <b>입장권 등록</b>
        <p>입장권을 받은 이메일을 입력하면 이 휴대폰 하나에 입장권을 등록합니다. 먼저 등록한 기기에 묶이니 링크를 공유하지 마세요.</p>
        <span className="ft-field">you@example.com</span>
        <span className="ft-phone-btn">이 휴대폰에 등록하기</span>
      </div>
    </div>
  );
}

/** The ticket's entry code, drawn as the real thing: a QR in a ring that runs down with its code. */
function QrVisual() {
  const [left, setLeft] = useState(8);
  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const timer = window.setInterval(() => setLeft(value => (value <= 1 ? 10 : value - 1)), 1000);
    return () => window.clearInterval(timer);
  }, []);
  // The picture never changes, so its path is drawn once, not on every tick of the countdown.
  const { size, path } = useMemo(() => {
    const qr = QRCode.create('passlink-ticket-example', { errorCorrectionLevel: 'M' }).modules;
    let d = '';
    for (let y = 0; y < qr.size; y += 1) for (let x = 0; x < qr.size; x += 1) if (qr.get(x, y)) d += `M${x} ${y}h1v1h-1z`;
    return { size: qr.size, path: d };
  }, []);
  return (
    <div className="ft-qrcard">
      <div className="ft-qrcard-top"><small>입장</small><b>게이트 단말에 비춰 주세요</b></div>
      <div className="ft-qrcard-body">
        <div className="ft-qrframe">
          <svg className="ft-qrring" viewBox="0 0 100 100" preserveAspectRatio="none">
            <rect x="2" y="2" width="96" height="96" rx="14" className="track" />
            <rect x="2" y="2" width="96" height="96" rx="14" pathLength="100" className="run" />
          </svg>
          <svg viewBox={`0 0 ${size} ${size}`} className="ft-qrsvg" shapeRendering="crispEdges"><path d={path} /></svg>
        </div>
        <b>{left}초 후 갱신</b>
        <p>캡처한 QR은 다음 코드가 만들어지는 순간 무효가 됩니다.</p>
      </div>
    </div>
  );
}

/** The console's gate cards: what each terminal is, whether a tablet is on it, how long it is good for. */
function GateVisual() {
  return (
    <div className="ft-gates">
      <article>
        <header><b>정문 게이트</b><span className="ft-pill ok">입·퇴장 겸용</span><small>메인홀</small></header>
        <p className="ft-status on"><i />연결됨<small>최근 10:42</small></p>
        <dl><dt>유효기간</dt><dd>14일 남음</dd></dl>
      </article>
      <article>
        <header><b>음료 부스 단말</b><span className="ft-pill warn">부스 단말</span><small>음료 부스</small></header>
        <p className="ft-status on"><i />연결됨<small>최근 10:38</small></p>
        <dl><dt>쿠폰</dt><dd>2종 · 입장 시 자동 1</dd></dl>
      </article>
      <article className="off">
        <header><b>후문 게이트</b><span className="ft-pill ok">입장 전용</span><small>후문</small></header>
        <p className="ft-status"><i />연결 안 됨<small>태블릿에서 설정 링크를 열어 주세요</small></p>
        <span className="ft-btn-mock">QR로 연결</span>
      </article>
    </div>
  );
}

/** The overview: where the event stands, then what is left to do. */
function LiveVisual() {
  return (
    <div className="ft-overview">
      <b className="ft-overview-title">행사 중이에요</b>
      <div className="ft-kpis">
        <div><small>등록 대기</small><b><CountUp to={62} /></b><span>발급 240장 중</span></div>
        <div className="hi"><small>등록 완료</small><b><CountUp to={178} /></b><span>74% · 미등록 62</span></div>
        <div><small>지금 장내</small><b><CountUp to={131} /></b><span>실시간으로 보여요</span></div>
        <div><small>게이트 연결</small><b>2/3</b><span>후문 게이트 미연결</span></div>
      </div>
      <div className="ft-todo"><i>i</i><span><b>등록하지 않은 입장권 62장</b><small>안내 메일을 다시 보내거나 링크를 직접 전해 주세요.</small></span></div>
    </div>
  );
}

/** The movement log, with the rule it is judged by. */
function MovementsVisual() {
  const rows: Array<[string, string, string, string, string]> = [
    ['10:42', 'T3XQV7O3TGPO', '입장', 'ok', '정문 게이트'],
    ['10:39', 'NNUJMTHT6JMZ', '퇴장', 'out', '정문 게이트'],
    ['10:37', 'E73NWEIR5EBK', '중복', 'wait', 'VIP 입구'],
    ['10:31', 'CQQTCIQHYFF6', '거부', 'off', '후문 게이트'],
  ];
  return (
    <div className="ft-panel">
      <div className="ft-panel-bar"><b>실시간 입·퇴장</b><span className="ft-note">재입장 최대 3회 · 퇴장 스캔 필수</span></div>
      {rows.map(([time, ref, result, kind, gate]) => (
        <div className="ft-row ft-move" key={ref}>
          <span className="ft-time">{time}</span>
          <span className="ft-row-main"><b className="ft-ref">{ref}</b><small>{gate}</small></span>
          <span className={`ft-pill ${kind}`}>{result}</span>
        </div>
      ))}
    </div>
  );
}

/** The coupon kinds each booth gives, and how far each has gone. */
function CouponVisual() {
  const rows: Array<[string, string, string, string, string, string]> = [
    ['음료 교환권', '음료 부스', '발급 중', 'ok', '178', '74'],
    ['굿즈 10% 할인', '굿즈 부스', '발급 중', 'ok', '120', '41'],
    ['포토존 인화권', '포토 부스', '중지', 'off', '60', '60'],
  ];
  return (
    <div className="ft-panel">
      <div className="ft-panel-bar"><b>쿠폰 종류</b><span className="ft-btn-mock">쿠폰 종류 추가</span></div>
      <div className="ft-thead ft-coupon-head"><span>쿠폰</span><span>발급</span><span>사용</span></div>
      {rows.map(([name, booth, state, kind, issued, used]) => (
        <div className="ft-row ft-coupon" key={name}>
          <span className="ft-row-main"><b>{name}</b><small>{booth} <i className={`ft-pill ${kind}`}>{state}</i></small></span>
          <span className="ft-num">{issued}</span>
          <span className="ft-num">{used}</span>
        </div>
      ))}
    </div>
  );
}

/** The chat as a holder reads it: the pinned notice first, then people under their nicknames. */
function ChatVisual() {
  return (
    <div className="ft-chat">
      <div className="ft-chat-top"><b>장내 채팅</b><small>입장한 관람객만 읽고 써요</small></div>
      <p className="ft-pin"><b>공지</b>오후 2시 라이브 드로잉이 메인홀 무대에서 시작해요.</p>
      <div className="ft-msg"><i style={{ background: '#2740f0' }}>파</i><span><b>파란고래</b>메인홀 줄 지금 긴가요?</span></div>
      <div className="ft-msg"><i style={{ background: '#0e8f5f' }}>초</i><span><b>초록여우</b>방금 들어왔는데 바로 입장했어요.</span></div>
      <div className="ft-chat-input"><span>메시지를 입력하세요</span><em>5초 뒤에 쓸 수 있어요</em></div>
    </div>
  );
}



/** Family and friends: the ticket's owner invites them, up to the number the event allows. */
function InviteVisual() {
  return (
    <div className="ft-panel">
      <div className="ft-panel-bar"><b>일행 초대</b><span className="ft-note">3명 중 2명 초대함</span></div>
      <div className="ft-row ft-ticket-row">
        <span className="ft-row-main"><b>이서*</b><small>l***@example.com</small></span>
        <span className="ft-pill ok">등록 완료</span><span className="ft-pill in">장내</span>
      </div>
      <div className="ft-row ft-ticket-row">
        <span className="ft-row-main"><b>박도*</b><small>p***@example.com</small></span>
        <span className="ft-pill wait">등록 대기</span><span className="ft-pill wait">미입장</span>
      </div>
      <div className="ft2-slot"><span>일행 1명을 더 초대할 수 있어요</span><span className="ft-btn-mock">초대하기</span></div>
    </div>
  );
}

/** Multi-day events: each ticket says which days it opens. */
function DaysVisual() {
  const rows: Array<[string, boolean[], string]> = [
    ['김**', [true, false, true], '이틀 선택'],
    ['이**', [true, true, true], '전 일정'],
    ['박**', [false, true, false], '하루만'],
  ];
  return (
    <div className="ft-panel">
      <div className="ft-panel-bar"><b>입장일</b><span className="ft-note">3월 20일 – 22일</span></div>
      <div className="ft-thead ft2-days-head"><span>입장권</span><span>DAY 1</span><span>DAY 2</span><span>DAY 3</span></div>
      {rows.map(([name, days, label]) => (
        <div className="ft-row ft2-days-row" key={name}>
          <span className="ft-row-main"><b>{name}</b><small>{label}</small></span>
          {days.map((on, i) => <span key={i} className={`ft2-day ${on ? 'on' : ''}`}>{on ? '입장 가능' : '—'}</span>)}
        </div>
      ))}
    </div>
  );
}

/** A face-entry enrolment: consent first, a scan ring, and the way back out. */
function FaceVisual() {
  return (
    <div className="ft-phone ft2-face">
      <div className="ft-hold-top"><small>2027 봄 아트페어</small><b>얼굴 입장</b></div>
      <div className="ft-hold-body">
        <div className="ft2-scan" aria-hidden="true"><i /><i /><i /><i /><span /></div>
        <p>동의한 분만 등록해요. 거절해도 QR로 똑같이 입장할 수 있어요.</p>
        <div className="ft2-toggle"><span>얼굴 입장 사용</span><em><i /></em></div>
        <small className="ft2-fine">철회하면 얼굴 정보가 바로 삭제돼요.</small>
      </div>
    </div>
  );
}

/** How full each part of the venue is, drawn from gate traffic. */
function CrowdVisual() {
  const rows: Array<[string, number, string, string]> = [
    ['메인홀', 82, '붐벼요', 'warn'], ['전시홀 B', 46, '여유로워요', 'ok'], ['야외 광장', 21, '한산해요', 'in'],
  ];
  return (
    <div className="ft-panel">
      <div className="ft-panel-bar"><b>장소별 혼잡도</b><span className="ft-note">게이트 출입으로 계산</span></div>
      {rows.map(([place, pct, label, kind]) => (
        <div className="ft2-crowd" key={place}>
          <span className="ft2-crowd-top"><b>{place}</b><span className={`ft-pill ${kind}`}>{label}</span></span>
          <span className="ft2-bar"><i className={kind} style={{ width: `${pct}%` }} /></span>
          <small>정원의 <CountUp to={pct} />%</small>
        </div>
      ))}
    </div>
  );
}

/** The venue guide: a plan with pins, and what is on right now. */
function MapVisual() {
  return (
    <div className="ft2-map">
      <svg viewBox="0 0 320 190" role="presentation">
        <rect x="10" y="12" width="190" height="104" rx="12" className="hall" />
        <rect x="212" y="12" width="98" height="104" rx="12" className="hall" />
        <rect x="10" y="128" width="300" height="50" rx="12" className="hall soft" />
        <text x="26" y="36">메인홀</text><text x="228" y="36">전시홀 B</text><text x="26" y="152">로비 · 야외 광장</text>
        <g className="pin a"><circle cx="70" cy="70" r="9" /><circle cx="70" cy="70" r="16" className="halo" /></g>
        <g className="pin b"><circle cx="150" cy="84" r="9" /></g>
        <g className="pin c"><circle cx="262" cy="72" r="9" /></g>
        <g className="pin d"><circle cx="250" cy="152" r="9" /></g>
      </svg>
      <ul>
        <li><i className="a" />음료 부스</li><li><i className="b" />화장실</li><li><i className="c" />굿즈 부스</li><li><i className="d" />주차·교통 안내</li>
      </ul>
      <p className="ft2-now"><b>지금 진행 중</b>라이브 드로잉 · 메인홀 무대</p>
    </div>
  );
}

/** What a booth manager can reach: their own booth, and nothing of the others. */
function BoothVisual() {
  const lock = <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><rect x="5" y="11" width="14" height="9" rx="2" /><path d="M8 11V8a4 4 0 018 0v3" /></svg>;
  return (
    <div className="ft-panel">
      <div className="ft-panel-bar"><b>음료 부스 관리자로 로그인했어요</b></div>
      <div className="ft-row ft2-booth mine"><span className="ft-row-main"><b>음료 부스</b><small>쿠폰 · 알림판 글쓰기</small></span><span className="ft-pill ok">내 부스</span></div>
      <div className="ft-row ft2-booth locked"><span className="ft-row-main"><b>굿즈 부스</b><small>{lock} 접근 권한이 없어요</small></span></div>
      <div className="ft-row ft2-booth locked"><span className="ft-row-main"><b>포토 부스</b><small>{lock} 접근 권한이 없어요</small></span></div>
      <div className="ft-row ft2-booth locked"><span className="ft-row-main"><b>입장권 명단 · 게이트</b><small>{lock} 운영자만 볼 수 있어요</small></span></div>
    </div>
  );
}

/** The board: a booth writes, the organiser approves, then visitors see it. */
function AdsVisual() {
  return (
    <div className="ft-panel">
      <div className="ft-panel-bar"><b>알림판</b><span className="ft-note">승인한 글만 관람객에게 보여요</span></div>
      <div className="ft-row ft2-ad"><span className="ft-row-main"><b>오후 3시 시음 이벤트</b><small>음료 부스 · 사진 1장 · 15:00까지</small></span><span className="ft-pill warn">승인 대기</span></div>
      <div className="ft2-ad-actions"><span className="ft-btn-mock">승인</span><span className="ft-btn-mock ghost">반려</span></div>
      <div className="ft-row ft2-ad"><span className="ft-row-main"><b>한정 굿즈 입고 안내</b><small>굿즈 부스 · 사진 2장</small></span><span className="ft-pill ok">게시 중</span></div>
      <div className="ft-row ft2-ad"><span className="ft-row-main"><b>포토존 대기 안내</b><small>포토 부스</small></span><span className="ft-pill off">반려</span></div>
    </div>
  );
}

/** Before and after at the door: the same crowd, drawn two ways. An illustration, not a measurement. */
function Dots({ n, kind }: { n: number; kind: string }) {
  return <span className="ft2-dots" aria-hidden="true">{Array.from({ length: n }, (_, i) => <i key={i} className={kind} style={{ animationDelay: `${(i % 7) * 0.12}s` }} />)}</span>;
}
function DoorScene() {
  return (
    <div className="ft2-scene">
      <article className="before">
        <header><span className="ft-pill off">이전</span><b>명단 넘기고, 무전 치고</b></header>
        <div className="ft2-door"><Dots n={30} kind="slow" /><span className="ft2-gate">입구</span></div>
        <ul>
          <li>명단 넘기며 이름 찾느라 줄이 길어져요</li>
          <li>복사한 QR이 들어와도 알아챌 수 없어요</li>
          <li>몇 명 들어왔는지 무전으로 물어봐야 해요</li>
        </ul>
      </article>
      <svg className="ft2-arrow" viewBox="0 0 48 48" aria-hidden="true"><circle cx="24" cy="24" r="22" /><path d="M16 24h16M26 17l7 7-7 7" /></svg>
      <article className="after">
        <header><span className="ft-pill ok">이후</span><b>스캔 한 번, 통과</b></header>
        <div className="ft2-door"><Dots n={9} kind="flow" /><span className="ft2-gate ok">통과</span></div>
        <ul>
          <li>스캔하면 색 하나, 단어 하나로 끝나요</li>
          <li>캡처한 QR은 10초 뒤 쓸모없어요</li>
          <li>장내 인원이 화면에 실시간으로 떠요</li>
        </ul>
      </article>
    </div>
  );
}

/** One event day, in the order things come up. */
function DayTimeline() {
  const [ref, seen] = useRevealed<HTMLOListElement>();
  const stops: Array<[string, string, string, string, string]> = [
    ['입장 전', '게이트부터 확인', '개요에서 모든 게이트가 연결됐는지 먼저 봐요.', '게이트 3/3', 'ok'],
    ['입장 시작', '줄이 흘러요', '태블릿이 한 색으로 판정하고, 기록은 장부에 남아요.', '통과', 'ok'],
    ['행사 중', '쿠폰이 쓰여요', '부스에서 쿠폰 QR을 읽으면 한 장이 사용 처리돼요.', '쿠폰 사용', 'in'],
    ['공지', '공지는 맨 위에', '입장 전인 사람에게도 공지가 보여요.', '공지 고정', 'in'],
    ['퇴장', '나가는 것도 기록', '재입장 규칙대로 퇴장과 재입장이 판정돼요.', '퇴장', 'out'],
  ];
  return (
    <ol className="ft2-timeline" ref={ref} data-seen={seen}>
      {stops.map(([when, title, text, chip, kind]) => (
        <li key={when}>
          <span className="ft2-dot" />
          <small>{when}</small>
          <b>{title}</b>
          <p>{text}</p>
          <span className={`ft-pill ${kind}`}>{chip}</span>
        </li>
      ))}
    </ol>
  );
}

/** Who can see and do what: three roles, one row per thing. */
function RoleMatrix() {
  const yes = <span className="ft2-yes" role="img" aria-label="가능">✓</span>;
  const no = <span className="ft2-no" role="img" aria-label="불가">—</span>;
  const rows: Array<[string, ReactNode, ReactNode, ReactNode]> = [
    ['전체 입장권과 명단 보기', yes, no, no],
    ['게이트 만들기·연결', yes, no, no],
    ['자기 부스 화면 열기', yes, yes, no],
    ['알림판에 글 올리기', yes, yes, no],
    ['알림판 글 승인하기', yes, no, no],
    ['채팅에서 입장권 번호 보기', yes, no, no],
    ['내 입장권과 QR 열기', no, no, yes],
  ];
  return (
    <div className="ft2-matrix" role="table" aria-label="역할별 권한">
      <div className="ft2-matrix-head" role="row">
        <span role="columnheader"><span className="visually-hidden">할 수 있는 일</span></span>
        <b role="columnheader">운영자</b><b role="columnheader">부스 관리자</b><b role="columnheader">관람객</b>
      </div>
      {rows.map(([label, a, b, c]) => (
        <div className="ft2-matrix-row" role="row" key={label}>
          <span role="rowheader">{label}</span><span role="cell">{a}</span><span role="cell">{b}</span><span role="cell">{c}</span>
        </div>
      ))}
    </div>
  );
}

/** What stays on the phone and what the server holds, as two boxes and one thin line. */
function TrustDiagram() {
  return (
    <div className="ft2-trustmap">
      <div className="box phone">
        <h3>관람객의 휴대폰</h3>
        <ul><li>패스키 개인키</li><li>지문·얼굴 인증</li></ul>
        <small>기기를 떠나지 않아요</small>
      </div>
      <div className="wire" aria-hidden="true"><i /><span>서명만 전달</span></div>
      <div className="box server">
        <h3>서버</h3>
        <ul><li>패스키 공개키</li><li>등록·입장 기록</li><li>암호화한 얼굴 특징값 <em>얼굴 입장을 쓸 때만</em></li></ul>
        <small>비밀번호·생체정보·얼굴 사진은 없어요</small>
      </div>
    </div>
  );
}

/** The whole event as one line: a list in, tickets out, a gate that decides, a screen that knows. */
const stroke = { fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round' } as const;
export type FlowNode = [string, string, ReactNode];
const TICKET_FLOW: FlowNode[] = [
  ['명단 올리기', '복사, 붙여넣기. 끝이에요', <svg viewBox="0 0 24 24" key="a" {...stroke}><rect x="4" y="3" width="16" height="18" rx="3" /><path d="M8 8h8M8 12h8M8 16h5" /></svg>],
  ['입장권 받기', '관람객 휴대폰으로 쏙', <svg viewBox="0 0 24 24" key="b" {...stroke}><rect x="7" y="2.5" width="10" height="19" rx="3" /><path d="M11 18.5h2" /></svg>],
  ['게이트에서 확인', '태블릿 한 대로 척척', <svg viewBox="0 0 24 24" key="c" {...stroke}><rect x="3" y="4" width="18" height="13" rx="2.5" /><path d="M9 21h6M12 17v4M8.5 10.5l2.5 2.5 4.5-5" /></svg>],
  ['한 화면에서 보기', '지금 몇 명인지 한눈에', <svg viewBox="0 0 24 24" key="d" {...stroke}><path d="M4 20V10M10 20V4M16 20v-7M22 20H2" /></svg>],
];

/** The tool's work in four steps, one line each, joined left to right. */
export function FlowStrip({ nodes = TICKET_FLOW }: { nodes?: FlowNode[] }) {
  const [ref, seen] = useRevealed<HTMLOListElement>();
  return (
    <ol className="ft-flow" ref={ref} data-seen={seen}>
      {nodes.map(([title, sub, icon], i) => (
        <li key={title}>
          <span className="ft-flow-icon">{icon}</span>
          <b>{title}</b>
          <small>{sub}</small>
          {i < nodes.length - 1 && <i className="ft-flow-dot" aria-hidden="true" />}
        </li>
      ))}
    </ol>
  );
}

export type Worry = { worry: string; answer: string; chips: Array<[string, string]> };
const WORRIES: Worry[] = [
  {
    worry: '캡처해서 친구한테 보내면 어쩌죠?',
    answer: '그래도 들어갈 수 없어요. 처음 등록한 휴대폰에서만 열리고, QR은 10초마다 바뀌니까요.',
    chips: [['캡처한 QR', 'off'], ['내 휴대폰', 'ok']],
  },
  {
    worry: '입구 줄이 끝없이 길어지면요?',
    answer: '앱도 가입도 없으니 등록은 금방이에요. 게이트는 태블릿 한 대, 결과는 색 하나로 바로 보이죠.',
    chips: [['통과', 'ok'], ['중복', 'warn'], ['거부', 'off']],
  },
  {
    worry: '지금 몇 명 들어왔는지 모르겠어요',
    answer: '무전은 이제 그만. 장내 인원과 게이트 상태, 입·퇴장 기록이 한 화면에 실시간으로 떠요.',
    chips: [['지금 장내 131', 'in'], ['게이트 2/3', 'ok']],
  },
  {
    worry: '관람객 개인정보, 책임지기 부담돼요',
    answer: '비밀번호도, 생체정보도 서버엔 없어요. 가진 것과 안 가진 것을 아래에 그대로 적어 뒀죠.',
    chips: [['개인키', 'wait'], ['생체정보', 'wait'], ['얼굴 사진', 'wait']],
  },
];

/** A device the picture sits in: a window with its three dots, or a tablet's dark bezel. */
function Frame({ kind = 'mac', children }: { kind?: 'mac' | 'tablet'; children: ReactNode }) {
  return (
    <div className={`ft2-frame ${kind}`}>
      {kind === 'mac' && <span className="ft2-frame-bar"><i /><i /><i /></span>}
      <div className="ft2-frame-body">{children}</div>
    </div>
  );
}

type TileSpec = { name: string; text: ReactNode; ba: [string, string]; visual: ReactNode };
type ChapterSpec = { id?: string; title: [string, string]; lead: string; dark?: boolean; tiles: TileSpec[] };

/** Footnote marker: the number links to the note at the foot of the page. */
const Note = ({ n }: { n: number }) => (
  <sup className="ft2-fn">
    <button type="button" aria-label={`각주 ${n}`}
      onClick={() => scrollToElement(document.getElementById(`fn${n}`), 'center')}>{n}</button>
  </sup>
);

const CHAPTERS: ChapterSpec[] = [
  {
    id: 'features',
    title: ['준비는 가볍게.', '시작은 빠르게.'],
    lead: '명단만 있으면 입장권은 금방 나가요.',
    tiles: [
      {
        name: '명단 발급.',
        text: '엑셀에서 복사해 붙여넣기만 하세요. 열 이름은 알아서 맞추고, 보내기 전에 한 번 더 확인하니 잘못 나갈 일도 없죠.',
        ba: ['한 명씩 메일 주소를 적어 발급', '붙여넣고, 확인하고, 발송'],
        visual: <Frame><IssuedVisual /></Frame>,
      },
      {
        name: '일행 초대.',
        text: '일행의 입장권은 주인이 직접 초대해요. 일행은 메일을 받아 알아서 등록하니, 운영자가 한 장씩 대신 만들 필요가 없죠.',
        ba: ['일행마다 입장권을 대신 발급', '주인이 초대하면 일행이 등록'],
        visual: <Frame><InviteVisual /></Frame>,
      },
      {
        name: '입장일 지정.',
        text: <>DAY 1만, DAY 3만, 아니면 전 일정까지. 입장권 한 장에 입장할 수 있는 날을 담아요.<Note n={2} /></>,
        ba: ['날짜마다 입장권을 다시 발급', '한 장에 입장일까지 쏙'],
        visual: <Frame><DaysVisual /></Frame>,
      },
      {
        name: '간편 등록.',
        text: '앱 설치도, 가입도, 비밀번호도 없어요. 링크를 열고 평소 쓰는 지문이나 얼굴 잠금으로 한 번 등록하면 끝이죠.',
        ba: ['앱 깔고 가입하는 법부터 안내', '링크 열고, 등록하고, 끝'],
        visual: <PasskeyVisual />,
      },
    ],
  },
  {
    title: ['입구는 막힘없이.', '안전하게, 든든하게.'],
    lead: '줄은 짧게, 대리 입장은 어렵게.',
    dark: true,
    tiles: [
      {
        name: '10초 QR.',
        text: '캡처해서 보내도 소용없어요. 본인 확인을 마친 사람에게만 열리고, 10초마다 새로 바뀌니까요.',
        ba: ['복사한 QR로도 통과', '캡처본은 10초 뒤 쓸모없어요'],
        visual: <QrVisual />,
      },
      {
        name: '얼굴 입장.',
        text: <>원하는 관람객은 QR 없이 얼굴로 지나가요. 동의는 선택이고, 철회하면 얼굴 정보는 바로 삭제되죠.<Note n={3} /></>,
        ba: ['다 같이 QR을 꺼내느라 정체', '등록한 분은 멈추지 않고 통과'],
        visual: <FaceVisual />,
      },
      {
        name: '태블릿 게이트.',
        text: '태블릿에서 링크를 열고 인증번호만 넣으세요. 스캔하면 화면 전체가 한 색, 한 단어로 결과를 알려 줘서 안내 인력도 금방 익숙해지죠.',
        ba: ['전용 단말을 빌려 설치하고 교육', '링크 열고 인증번호 입력, 끝'],
        visual: <Frame kind="tablet"><GateVisual /></Frame>,
      },
      {
        name: '재입장 규칙.',
        text: <>나갔다 와도 규칙대로. 재입장 횟수와 퇴장 스캔 여부를 정하면 모든 게이트가 같은 기준으로 판정해요.<Note n={1} /></>,
        ba: ['입구마다 다른 안내', '한 번 정한 규칙을 모든 게이트가 똑같이'],
        visual: <Frame><MovementsVisual /></Frame>,
      },
    ],
  },
  {
    title: ['현장은 한눈에.', '소식은 한 번에.'],
    lead: '보는 것도, 알리는 것도 한 화면에서 끝내요.',
    tiles: [
      {
        name: '실시간 개요.',
        text: '지금 장내 인원, 게이트 연결, 등록 대기를 한 화면에서. 무전 대신 화면 하나면 충분하죠.',
        ba: ['무전으로 현장 상황 파악', '개요 한 화면에서 실시간 확인'],
        visual: <Frame><LiveVisual /></Frame>,
      },
      {
        name: '장소별 혼잡도.',
        text: '게이트 출입으로 장소별 인원을 계산해요. 정원을 정해 두면 붐비는 곳이 색으로 먼저 알려 주죠.',
        ba: ['발로 뛰며 붐비는 곳 찾기', '혼잡한 곳이 색으로 먼저 표시'],
        visual: <Frame><CrowdVisual /></Frame>,
      },
      {
        name: '장내 채팅.',
        text: '입장한 관람객만 읽고 쓰는 대화예요. 공지는 맨 위에 고정되고, 도배는 입력 간격으로 막죠. 관람객에게는 자동 별명만 보여요.',
        ba: ['단톡방에 묻히는 공지', '공지는 맨 위에 고정'],
        visual: <ChatVisual />,
      },
      {
        name: '행사장 정보.',
        text: '지도, 장소, 주차·교통, 타임테이블까지 입장권 안에. "화장실 어디예요?"는 이제 입장권이 대답하죠.',
        ba: ['같은 질문에 계속 답하기', '관람객이 입장권에서 바로 찾기'],
        visual: <MapVisual />,
      },
    ],
  },
  {
    title: ['부스와 함께.', '성과는 숫자로.'],
    lead: '권한은 나누고, 결과는 바로 보여 줘요.',
    tiles: [
      {
        name: '부스 관리자.',
        text: '부스에는 자기 부스만 열어 줘요. 메일 확인과 패스키 등록을 거친 관리자는 다른 부스와 입장권 명단을 볼 수 없죠.',
        ba: ['운영 권한을 통째로 넘기거나 대신 처리', '부스는 자기 화면만, 나머지는 잠금'],
        visual: <Frame><BoothVisual /></Frame>,
      },
      {
        name: '알림판 승인.',
        text: '부스가 직접 쓰고, 운영자가 승인한 글만 관람객에게 보여요. 사진도 붙이고, 게시 기간도 정할 수 있죠.',
        ba: ['홍보 글을 전달받아 대신 게시', '직접 쓰고, 승인한 글만 게시'],
        visual: <Frame><AdsVisual /></Frame>,
      },
      {
        name: '쿠폰.',
        text: '한 장은 딱 한 번만. 부스 단말이 쿠폰 QR을 읽는 순간 사용 처리되고, 종류별 발급·사용 수는 콘솔에 바로 쌓여요. 협력사에 보여 줄 근거가 되죠.',
        ba: ['복사돼도 모르는 종이 쿠폰', '한 장은 한 번만, 사용량은 자동 집계'],
        visual: <Frame><CouponVisual /></Frame>,
      },
    ],
  },
];

const FOOTNOTES: string[] = [
  '재입장 횟수와 퇴장 스캔 여부는 이벤트마다 정해요. 게이트와 관람객 입장권에 같은 기준이 적용돼요.',
  '일정은 한 번 정해 두면 길게는 2년까지 이어 갈 수 있어요.',
  '얼굴 입장은 관람객이 별도 화면에서 동의한 경우에만 쓸 수 있어요. 얼굴 사진 원본은 저장하지 않고, 서버에는 암호화한 특징값만 남아요.',
];
/** Not a note to any one sentence but to the whole page: it stands under the numbered ones. */
const PAGE_NOTE = '이 페이지의 화면과 숫자는 이해를 돕기 위한 예시예요. 실제 콘솔과 관람객 화면은 이벤트 설정에 따라 달라질 수 있어요.';

/** Brings a section of this page into view. A button, not a link: addresses here carry no #fragment. */
function JumpLink({ to, children }: { to: string; children: ReactNode }) {
  return <button type="button" className="ft-jump" onClick={() => scrollToElement(document.getElementById(to))}>{children}</button>;
}

/** A worry an organiser or sender brings, its answer, and the states that answer it. */
export function WorryCards({ items, className = '' }: { items: Worry[]; className?: string }) {
  const [ref, seen] = useRevealed<HTMLDivElement>();
  return (
    <div className={`ft-cards ${className}`} ref={ref} data-seen={seen}>
      {items.map(({ worry, answer, chips }) => (
        <article key={worry}>
          <p className="ft-pain">{worry}</p>
          <div className="ft-mini">{chips.map(([text, kind]) => <span key={text} className={`ft-pill ${kind}`}>{text}</span>)}</div>
          <p>{answer}</p>
        </article>
      ))}
    </div>
  );
}

/** Two-line centred headline, the page's one voice: short sentences ending in a full stop. */
export function Title({ id, lines, sub }: { id?: string; lines: [string, string]; sub?: string }) {
  return (
    <header className="ft-head">
      <h2 id={id}>{lines[0]}<br />{lines[1]}</h2>
      {sub && <p>{sub}</p>}
    </header>
  );
}

export default function TicketFront({ section }: { section?: string }) {
  const { pathname, hash, key, state } = useLocation() as ReturnType<typeof useLocation> & { state: { section?: string } | null };
  const navigate = useNavigate();
  // An address kept from when sections were #fragments moves to one without: the guide has
  // its own (/ticketguide), and any other section is shown at the page's plain address.
  useEffect(() => {
    if (!hash) return;
    const old = hash.slice(1);
    navigate(old === 'guide' ? '/ticketguide' : pathname, { replace: true, state: old === 'guide' ? undefined : { section: old } });
  }, [hash, pathname, navigate]);
  // /ticketguide lands on the guide once the page is drawn - and again each time it is
  // followed, even from /ticketguide itself (a new key).
  const target = section || state?.section;
  useEffect(() => {
    if (!target) return;
    // After the fonts and pictures have taken their space, or the section lands too high.
    const timer = window.setTimeout(() => scrollToElement(document.getElementById(target)), 250);
    return () => window.clearTimeout(timer);
  }, [target, key]);

  return (
    <>
      <section className="ft-section ft-flowband" aria-labelledby="flow-title">
        <Title id="flow-title" lines={['명단 하나.', '입구까지.']} sub="올리고, 보내고, 확인하고, 지켜보세요. 행사 준비의 전부예요." />
        <FlowStrip />
      </section>

      <section className="ft-section" aria-labelledby="scene-title">
        <Title id="scene-title" lines={['줄은 짧게.', '입구는 든든하게.']} sub="같은 인원, 다른 입구예요. 그림은 이해를 돕기 위한 예시예요." />
        <DoorScene />
      </section>

      <section className="ft-section ft-worries" aria-labelledby="worries-title">
        <Title id="worries-title" lines={['걱정은 덜고.', '확신은 더하고.']} sub="행사를 주최하는 분들께 가장 자주 듣는 네 가지 고민이에요." />
        <WorryCards items={WORRIES} className="ft-cards-4" />
      </section>

      <section className="ft-section" id="how">
        <Title lines={['관람객은 링크 하나.', '등록은 한 번.']} sub="안내할 게 거의 없죠. 직접 눌러서 따라가 보세요." />
        <Walkthrough tool="ticket" />
      </section>

      {CHAPTERS.map(({ id, title, lead, dark, tiles }, ci) => (
        <section className={`ft-section ft2-chapter${dark ? ' dark' : ''}`} id={id} key={title[0]}>
          <Title lines={title} sub={lead} />
          <FeatureTabs label={title.join(' ')} tiles={tiles} flip={ci % 2 === 1} />
        </section>
      ))}

      <section className="ft-section" aria-labelledby="day-title">
        <Title id="day-title" lines={['행사 당일.', '이렇게 흘러가요.']} sub="운영 화면 하나로 하루가 이어지죠." />
        <DayTimeline />
      </section>

      <section className="ft-section" aria-labelledby="role-title">
        <Title id="role-title" lines={['필요한 사람에게.', '필요한 만큼만.']} sub="운영팀, 부스, 관람객이 각자 필요한 것만 봐요." />
        <RoleMatrix />
      </section>

      <section className="ft-section ft-guide" id="guide" aria-labelledby="guide-title">
        <Title id="guide-title" lines={['시작은 이렇게.', '가볍게.']} sub="운영하는 분이 할 일과, 관람객에게 알려 줄 내용을 나눠 적었어요." />
        <div className="ft-roles">
          {ROLE_STEPS.map(({ role, lead, steps }) => (
            <article key={role}>
              <h3>{role}</h3>
              <p className="ft-role-lead">{lead}</p>
              <ol>
                {steps.map(([title, text], i) => (
                  <li key={title}>
                    <span className="ft-step-n">{i + 1}</span>
                    <div><b>{title}</b><p>{text}</p></div>
                  </li>
                ))}
              </ol>
            </article>
          ))}
        </div>
      </section>

      <section className="ft-trust" id="trust" aria-labelledby="trust-title">
        <h2 id="trust-title">관람객 정보는 꼭 필요한 만큼만.<br />그래서 더 안심.</h2>
        <TrustDiagram />
      </section>

      <section className="ft-section ft-faq" aria-labelledby="faq-title">
        <header className="ft-head ft-head-left">
          <h2 id="faq-title">자주 묻는 질문,<br />미리 답해 드려요.</h2>
        </header>
        <div className="ft-faq-list">
          {FAQ.map(([question, answer]) => (
            <details key={question}>
              <summary>{question}</summary>
              <p>{answer}</p>
            </details>
          ))}
        </div>
      </section>

      <section className="ft2-more" aria-label="더 알아보기">
        <article>
          <h3>시작 순서</h3>
          <p>이벤트를 만들고 게이트를 연결하는 순서를 한눈에 볼 수 있어요.</p>
          <JumpLink to="guide">시작 순서 보기</JumpLink>
        </article>
        <article>
          <h3>개인정보 보호</h3>
          <p>서버가 가진 것과 갖지 않는 것을 그대로 적어 두었어요.</p>
          <JumpLink to="trust">더 알아보기</JumpLink>
        </article>
      </section>

      <section className="ft-final">
        <h2>다음 행사는,<br />입구부터 달라져요.</h2>
        <Link className="front-start" to="/tickets">시작하기<Icon name="arrow-right" /></Link>
      </section>

      <footer className="ft2-notes" aria-label="각주">
        <ol>
          {FOOTNOTES.map((note, i) => <li id={`fn${i + 1}`} key={note}>{note}</li>)}
        </ol>
        <p>{PAGE_NOTE}</p>
      </footer>
    </>
  );
}
