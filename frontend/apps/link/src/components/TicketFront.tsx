import { useEffect, useMemo, useState, type ReactNode } from 'react';
import QRCode from 'qrcode';
import { useLocation } from 'react-router-dom';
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

function Feature({ id, pain, title, body, ba, points, visual, flip }: {
  id?: string; pain: string; title: string; body: string; ba: [string, string]; points: string[]; visual: ReactNode; flip?: boolean;
}) {
  return (
    <section className={`ft-feature${flip ? ' flip' : ''}`} id={id}>
      <div className="ft-feature-copy">
        <p className="ft-pain">{pain}</p>
        <h3>{title}</h3>
        <p>{body}</p>
        <div className="ft-ba">
          <div className="before"><i>전</i><span>{ba[0]}</span></div>
          <div className="after"><i>후</i><span>{ba[1]}</span></div>
        </div>
        <ul>{points.map(point => <li key={point}>{point}</li>)}</ul>
      </div>
      <div className="ft-feature-visual" aria-hidden="true"><span className="ft-example">예시 화면</span>{visual}</div>
    </section>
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
  const qr = useMemo(() => QRCode.create('passlink-ticket-example', { errorCorrectionLevel: 'M' }).modules, []);
  const size = qr.size;
  let path = '';
  for (let y = 0; y < size; y += 1) for (let x = 0; x < size; x += 1) if (qr.get(x, y)) path += `M${x} ${y}h1v1h-1z`;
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
        <div><small>등록 대기</small><b>62</b><span>발급 240장 중</span></div>
        <div className="hi"><small>등록 완료</small><b>178</b><span>74% · 미등록 62</span></div>
        <div><small>지금 장내</small><b>131</b><span>실시간으로 보여요</span></div>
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
          <small>정원의 {pct}%</small>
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
  const stops: Array<[string, string, string, string, string]> = [
    ['입장 전', '게이트부터 확인', '개요에서 모든 게이트가 연결됐는지 먼저 봐요.', '게이트 3/3', 'ok'],
    ['입장 시작', '줄이 흘러요', '태블릿이 한 색으로 판정하고, 기록은 장부에 남아요.', '통과', 'ok'],
    ['행사 중', '쿠폰이 쓰여요', '부스에서 쿠폰 QR을 읽으면 한 장이 사용 처리돼요.', '쿠폰 사용', 'in'],
    ['공지', '공지는 맨 위에', '입장 전인 사람에게도 공지가 보여요.', '공지 고정', 'in'],
    ['퇴장', '나가는 것도 기록', '재입장 규칙대로 퇴장과 재입장이 판정돼요.', '퇴장', 'out'],
  ];
  return (
    <ol className="ft2-timeline">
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
  const yes = <span className="ft2-yes" aria-label="가능">✓</span>;
  const no = <span className="ft2-no" aria-label="불가">—</span>;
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
      <div className="ft2-matrix-head" role="row"><span /><b>운영자</b><b>부스 관리자</b><b>관람객</b></div>
      {rows.map(([label, a, b, c]) => (
        <div className="ft2-matrix-row" role="row" key={label}><span>{label}</span><span>{a}</span><span>{b}</span><span>{c}</span></div>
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
function FlowStrip() {
  const stroke = { fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round' } as const;
  const nodes: Array<[string, string, ReactNode]> = [
    ['명단 올리기', '복사, 붙여넣기. 끝이에요', <svg viewBox="0 0 24 24" key="a" {...stroke}><rect x="4" y="3" width="16" height="18" rx="3" /><path d="M8 8h8M8 12h8M8 16h5" /></svg>],
    ['입장권 받기', '관람객 휴대폰으로 쏙', <svg viewBox="0 0 24 24" key="b" {...stroke}><rect x="7" y="2.5" width="10" height="19" rx="3" /><path d="M11 18.5h2" /></svg>],
    ['게이트에서 확인', '태블릿 한 대로 척척', <svg viewBox="0 0 24 24" key="c" {...stroke}><rect x="3" y="4" width="18" height="13" rx="2.5" /><path d="M9 21h6M12 17v4M8.5 10.5l2.5 2.5 4.5-5" /></svg>],
    ['한 화면에서 보기', '지금 몇 명인지 한눈에', <svg viewBox="0 0 24 24" key="d" {...stroke}><path d="M4 20V10M10 20V4M16 20v-7M22 20H2" /></svg>],
  ];
  return (
    <ol className="ft-flow">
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

const WORRIES: Array<{ worry: string; answer: string; chips: Array<[string, string]> }> = [
  {
    worry: '캡처해서 친구한테 보내면 어쩌죠?',
    answer: '그래도 들어갈 수 없어요. 처음 등록한 휴대폰에서만 열리고, QR은 10초마다 바뀌어요.',
    chips: [['캡처한 QR', 'off'], ['내 휴대폰', 'ok']],
  },
  {
    worry: '입구 줄이 끝없이 길어지면요?',
    answer: '앱도 가입도 없으니 등록은 금방, 게이트는 태블릿 한 대, 결과는 색 하나로 바로 보여요.',
    chips: [['통과', 'ok'], ['중복', 'warn'], ['거부', 'off']],
  },
  {
    worry: '지금 몇 명 들어왔는지 모르겠어요',
    answer: '무전은 이제 그만. 장내 인원과 게이트 상태, 입·퇴장 기록이 한 화면에 실시간으로 떠요.',
    chips: [['지금 장내 131', 'in'], ['게이트 2/3', 'ok']],
  },
  {
    worry: '관람객 개인정보, 책임지기 부담돼요',
    answer: '비밀번호도, 생체정보도 서버엔 없어요. 가진 것과 안 가진 것을 아래에 다 적어 뒀어요.',
    chips: [['개인키', 'wait'], ['생체정보', 'wait'], ['얼굴 사진', 'wait']],
  },
];

type FeatureSpec = { id?: string; pain: string; title: string; body: string; ba: [string, string]; points: string[]; visual: ReactNode };
const PHASES: Array<{ name: string; lead: string; items: FeatureSpec[] }> = [
  {
    name: '준비, 가볍게 시작해요',
    lead: '명단만 있으면 입장권은 금방 나가요.',
    items: [
      {
        pain: '명단은 엑셀에 있는데, 입장권은 한 명씩 만들어 보냈어요',
        title: '명단 붙여넣기 한 번이면, 입장권 발송 끝',
        body: '엑셀에서 복사한 명단이나 CSV를 올리면 열 이름도 알아서 맞춰요. 보내기 전에 한 번 더 확인하니까 잘못 나갈 걱정도 없어요.',
        ba: ['한 명씩 메일 주소를 적어 가며 발급', '붙여넣고, 확인하고, 발송하면 끝'],
        points: ['등급, 좌석, 추가 항목을 행사에 맞게 정해요', '메일 대신 링크나 QR로 직접 전달해도 돼요'],
        visual: <IssuedVisual />,
      },
      {
        pain: '일행 입장권, 일일이 만들어 주느라 바빴어요',
        title: '일행은 주인이 직접 초대해요. 운영자는 쉬세요',
        body: '정해 둔 인원까지 입장권 주인이 초대하면, 일행은 메일을 받아 직접 등록해요. 일행의 입장 상태를 누구에게 보일지는 이벤트가 정해요.',
        ba: ['일행 한 명 한 명의 입장권을 대신 만들어 주기', '주인이 초대하면, 일행이 알아서 등록'],
        points: ['초대할 수 있는 인원은 이벤트에서 정해요', '초대받은 사람은 자기 휴대폰에 직접 등록해요'],
        visual: <InviteVisual />,
      },
      {
        pain: '3일짜리 행사, 날마다 입장권을 따로 만들었어요',
        title: 'DAY 1만, DAY 3만, 전 일정까지. 한 장에 담아요',
        body: '입장권마다 들어올 수 있는 날을 정하거나 전 일정으로 발급해요. 일정은 한 번 정해 두면 길게는 2년까지 이어 갈 수 있어요.',
        ba: ['날짜마다 입장권을 다시 발급', '한 장에 입장일까지 쏙'],
        points: ['날짜를 골라 DAY 1, DAY 3처럼 발급해요', '전 일정 입장권도 한 번에 만들어요'],
        visual: <DaysVisual />,
      },
      {
        pain: '앱 설치부터 회원가입까지, 관람객 안내가 일이었어요',
        title: '앱 설치도, 가입도, 비밀번호도 없어요',
        body: '링크를 열고 한 번 등록하면 끝이에요. 평소 쓰는 지문이나 얼굴 잠금이 열쇠라서, "비밀번호 까먹었어요" 문의가 아예 생기지 않아요.',
        ba: ['앱 깔고 가입하는 법부터 안내', '링크 열고, 등록하고, 끝'],
        points: ['휴대폰 브라우저에서 바로 열려요', '먼저 등록한 기기에 묶여서 링크를 넘겨도 열리지 않아요'],
        visual: <PasskeyVisual />,
      },
    ],
  },
  {
    name: '입장, 막힘없이',
    lead: '줄은 짧게, 대리 입장은 어렵게.',
    items: [
      {
        id: 'qr',
        pain: '입장권 화면을 캡처해 보내면 그대로 들어올 수 있었어요',
        title: '캡처해도 소용없어요. QR은 10초마다 새로 바뀌어요',
        body: '본인 확인을 마친 사람에게만 QR이 열리고, 10초마다 바뀌어요. 이전 QR은 바로 무효라서 입구에서 신분 확인에 매달리지 않아도 돼요.',
        ba: ['복사한 QR로도 통과', '캡처본은 10초 뒤 쓸모없어요'],
        points: ['스크린샷을 보내도 대신 들어갈 수 없어요', '본인 확인을 마친 사람에게만 QR이 열려요'],
        visual: <QrVisual />,
      },
      {
        pain: 'QR 꺼내고 화면 밝기 올리다 줄이 멈췄어요',
        title: 'QR 꺼낼 필요 없이, 얼굴로 쓱',
        body: '원하는 관람객만 동의하고 얼굴을 등록해요. 거절해도 불이익은 없고, 철회하면 얼굴 정보는 바로 삭제돼요.',
        ba: ['다 같이 QR 꺼내고 밝기 올리느라 정체', '등록한 분은 멈추지 않고 통과'],
        points: ['얼굴 사진 원본은 저장하지 않아요', '얼굴 등록은 선택이고, 언제든 철회할 수 있어요'],
        visual: <FaceVisual />,
      },
      {
        pain: '게이트용 단말을 빌리고 설치하느라 입장 준비에 하루가 들었어요',
        title: '태블릿 한 대면, 게이트 완성',
        body: '연결 링크를 열고 인증번호만 넣으면 준비 끝이에요. 스캔하면 화면 전체가 한 색, 한 단어로 결과를 알려 줘서 안내 인력이 따로 익힐 게 없어요.',
        ba: ['전용 단말 빌리고, 설치하고, 교육까지', '링크 열고 인증번호 입력, 끝'],
        points: ['입구마다 이름, 장소, 방향을 정해요', '연결 상태와 유효기간이 카드마다 보여요', '유효기간은 현장에서 스스로 갱신해요'],
        visual: <GateVisual />,
      },
      {
        pain: '화장실 다녀온다고 나가면 못 들어오거나, 한 장으로 여럿이 들어왔어요',
        title: '나갔다 와도, 규칙대로 척척',
        body: '재입장 횟수와 퇴장 스캔 여부를 이벤트마다 정하면 모든 게이트가 같은 기준으로 판정해요. 남은 재입장 횟수는 관람객 입장권에 보여서 입구 설명도 줄어요.',
        ba: ['입구마다 다른 안내', '한 번 정한 규칙을 모든 게이트가 똑같이'],
        points: ['입장, 퇴장, 거부, 중복이 실시간 기록에 남아요', '이미 쓴 입장권은 중복으로 걸러내요'],
        visual: <MovementsVisual />,
      },
    ],
  },
  {
    name: '당일 운영, 한눈에',
    lead: '현장은 한 화면으로 보고, 소식은 한 번에 전해요.',
    items: [
      {
        pain: '몇 명 들어왔는지, 어느 입구가 막혔는지 무전으로 물어봤어요',
        title: '무전 대신, 화면 하나',
        body: '행사까지 남은 날과 해야 할 일은 개요가 먼저 알려 주고, 당일엔 지금 장내 인원과 게이트 연결이 실시간으로 떠요. 아직 등록 안 한 관람객도 바로 찾아 다시 안내할 수 있어요.',
        ba: ['현장에 무전 치며 상황 파악', '개요 한 화면에서 실시간 확인'],
        points: ['등록 대기와 등록 완료를 한눈에 봐요', '게이트가 끊기면 해야 할 일에 바로 떠요'],
        visual: <LiveVisual />,
      },
      {
        pain: '어디가 붐비는지는 직접 돌아봐야 알 수 있었어요',
        title: '붐비는 곳은 색이 먼저 알려 줘요',
        body: '게이트 출입으로 장소별 인원을 계산해요. 정원을 정해 두면 얼마나 찼는지까지 보여서, 안내 인력을 어디로 보낼지 바로 알 수 있어요.',
        ba: ['발로 뛰며 붐비는 곳 찾기', '혼잡한 곳이 색으로 먼저 표시'],
        points: ['장소마다 정원을 정할 수 있어요', '붐비는 곳은 앰버색으로 먼저 보여요'],
        visual: <CrowdVisual />,
      },
      {
        pain: '공지는 단톡방에 흩어지고, 악성 글은 막을 방법이 없었어요',
        title: '입장한 사람끼리의 대화, 공지는 맨 위에',
        body: '장내 채팅은 입장한 관람객만 읽고, 장내에 있는 동안만 쓸 수 있어요. 공지는 맨 위에 고정돼서 입장 전인 사람에게도 보여요.',
        ba: ['단톡방에 묻히는 공지, 막기 어려운 악성 글', '공지는 맨 위에 고정, 도배는 간격으로 차단'],
        points: ['입력 간격을 정해 도배를 막아요', '채팅 제한은 쓰기만 막고, 차단은 메시지까지 가려요. 풀면 다시 보여요', '관람객에게는 자동 별명만 보이고, 입장권 번호는 운영자만 봐요'],
        visual: <ChatVisual />,
      },
      {
        pain: '"화장실 어디예요?" 문의가 계속 들어왔어요',
        title: '"화장실 어디예요?"는 입장권이 대답해요',
        body: '지도, 장소 목록, 주차·교통 안내, 타임테이블을 올리면 지도 위에 핀이 찍히고 지금 진행 중인 일정까지 표시돼요.',
        ba: ['같은 질문에 계속 답하기', '관람객이 입장권에서 바로 찾기'],
        points: ['장소 목록과 지도 위 핀이 함께 보여요', '진행 중인 일정이 따로 표시돼요'],
        visual: <MapVisual />,
      },
    ],
  },
  {
    name: '부스·협력사, 함께',
    lead: '권한은 나누고, 성과는 숫자로 보여 줘요.',
    items: [
      {
        pain: '부스 담당자에게 운영 권한을 다 주긴 불안했어요',
        title: '부스에는 자기 부스만 열어 주세요',
        body: '부스마다 관리자를 지정하면 메일 확인과 패스키 등록을 거쳐 자기 부스 화면만 열려요. 다른 부스와 행사 정보는 보이지 않으니 운영 권한을 통째로 넘길 일이 없어요.',
        ba: ['운영 권한을 통째로 주거나, 대신 처리', '부스는 자기 화면만, 나머지는 잠금'],
        points: ['메일 확인과 패스키 등록을 거쳐요', '다른 부스와 입장권 명단은 보이지 않아요'],
        visual: <BoothVisual />,
      },
      {
        pain: '부스 홍보 글, 검수 없이 올라가거나 대신 올려 줬어요',
        title: '부스가 쓰고, 운영자는 승인만',
        body: '부스가 알림판에 직접 글을 올리고, 운영자가 승인한 글만 관람객 화면에 나가요. 사진도 붙이고, 15:00까지처럼 게시 기간도 정할 수 있어요.',
        ba: ['홍보 글을 전달받아 대신 올리기', '직접 쓰고, 승인한 글만 게시'],
        points: ['승인하기 전에는 관람객에게 보이지 않아요', '게시 기간이 지나면 자동으로 내려가요'],
        visual: <AdsVisual />,
      },
      {
        pain: '종이 쿠폰은 복사돼서 쓰이고, 부스마다 몇 장 나갔는지 몰랐어요',
        title: '쿠폰은 한 장에 딱 한 번, 성과는 숫자로',
        body: '부스 단말이 쿠폰 QR을 읽는 순간 한 장이 사용 처리되고, 관람객 휴대폰에도 바로 반영돼요. 쿠폰 종류별 발급·사용 수가 콘솔에 바로 쌓여서 협력사에 보여 줄 근거가 돼요.',
        ba: ['복사돼도 모르는 종이 쿠폰', '한 장은 한 번만, 사용량은 자동 집계'],
        points: ['입장할 때 자동으로 1장씩 줄 수 있어요', '쿠폰 종류는 부스별로 정해요', '발급을 중지해도 이미 받은 쿠폰은 그대로 쓸 수 있어요'],
        visual: <CouponVisual />,
      },
    ],
  },
];

export default function TicketFront() {
  const { hash } = useLocation();
  // A link to the guide (/ticketmain#guide) lands on its section once the page is drawn.
  useEffect(() => {
    if (!hash) return;
    // After the fonts and pictures have taken their space, or the section lands too high.
    const timer = window.setTimeout(() => scrollToElement(document.getElementById(hash.slice(1))), 250);
    return () => window.clearTimeout(timer);
  }, [hash]);

  let index = 0;
  return (
    <>
      <section className="ft-section ft-flowband" aria-labelledby="flow-title">
        <header className="ft-head">
          <h2 id="flow-title">명단 하나로, 입구까지</h2>
          <p>올리고, 보내고, 확인하고, 지켜보세요. 행사 준비의 전부예요.</p>
        </header>
        <FlowStrip />
      </section>

      <section className="ft-section" aria-labelledby="scene-title">
        <header className="ft-head">
          <h2 id="scene-title">줄 서는 풍경이 달라져요</h2>
          <p>같은 인원, 다른 입구. 이해를 돕기 위한 그림이에요.</p>
        </header>
        <DoorScene />
      </section>

      <section className="ft-section ft-worries" aria-labelledby="worries-title">
        <header className="ft-head ft-head-left">
          <h2 id="worries-title">행사마다 따라오던 걱정, 이제 내려놓으세요</h2>
          <p>주최하는 분들께 가장 자주 듣는 네 가지 고민이에요.</p>
        </header>
        <div className="ft-cards ft-cards-4">
          {WORRIES.map(({ worry, answer, chips }) => (
            <article key={worry}>
              <p className="ft-pain">{worry}</p>
              <div className="ft-mini">{chips.map(([text, kind]) => <span key={text} className={`ft-pill ${kind}`}>{text}</span>)}</div>
              <p>{answer}</p>
            </article>
          ))}
        </div>
      </section>

      <section className="ft-section" id="how">
        <header className="ft-head">
          <h2>관람객은 링크 열고, 한 번 등록. 그게 전부예요</h2>
          <p>안내할 게 거의 없어요. 직접 눌러서 따라가 보세요.</p>
        </header>
        <Walkthrough tool="ticket" />
      </section>

      <div className="ft-features" id="features">
        <header className="ft-head ft-head-left">
          <h2>하던 일은 줄이고, 놓치던 건 챙기고</h2>
          <p>행사 한 번에 필요한 것들을 하나씩 짚어 볼게요. 화면은 모두 예시예요.</p>
        </header>
        {PHASES.map(({ name, lead, items }) => (
          <div className="ft-phase-block" key={name}>
            <h3 className="ft-phase"><span>{name}</span><small>{lead}</small></h3>
            {items.map(item => (
              <Feature key={item.title} flip={index++ % 2 === 1} {...item} />
            ))}
          </div>
        ))}
      </div>

      <section className="ft-section" aria-labelledby="day-title">
        <header className="ft-head">
          <h2 id="day-title">행사 당일, 이렇게 흘러가요</h2>
          <p>운영 화면 하나로 하루가 이어져요.</p>
        </header>
        <DayTimeline />
      </section>

      <section className="ft-section" aria-labelledby="role-title">
        <header className="ft-head">
          <h2 id="role-title">필요한 사람에게, 필요한 만큼만</h2>
          <p>운영팀, 부스, 관람객이 각자 필요한 것만 봐요.</p>
        </header>
        <RoleMatrix />
      </section>

      <section className="ft-section ft-guide" id="guide" aria-labelledby="guide-title">
        <header className="ft-head">
          <h2 id="guide-title">시작은 이렇게 가볍게</h2>
          <p>운영하는 분이 할 일과, 관람객에게 알려 줄 내용을 나눠 적었어요.</p>
        </header>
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

      <section className="ft-trust" aria-labelledby="trust-title">
        <h2 id="trust-title">관람객 정보는, 꼭 필요한 만큼만</h2>
        <TrustDiagram />
      </section>

      <section className="ft-section ft-faq" aria-labelledby="faq-title">
        <header className="ft-head ft-head-left">
          <h2 id="faq-title">궁금한 점, 미리 답해 드려요</h2>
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

      <section className="ft-final">
        <h2>다음 행사는, 입구부터 달라져요</h2>
        <Link className="front-start" to="/tickets">첫 이벤트 만들어 보기<Icon name="arrow-right" /></Link>
      </section>
    </>
  );
}
