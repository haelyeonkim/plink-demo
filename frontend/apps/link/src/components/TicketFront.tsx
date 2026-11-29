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
    role: '운영하는 분이 할 일',
    lead: '이벤트를 만들고, 명단을 올리면 대부분 끝나요. 당일엔 화면만 보세요.',
    steps: [
      ['이벤트 만들고 발급하기', '이벤트를 만들고 좌석·등급을 정한 뒤 이메일로 입장권을 발급해요. 명단은 CSV로 한 번에 올릴 수 있어요.'],
      ['게이트 만들기', '입구마다 이름, 장소, 방향(입장 전용·퇴장 전용·입·퇴장 겸용)을 정하면 태블릿에 열 링크가 생겨요. 링크를 열고 인증번호를 넣으면 그 태블릿 한 대에만 묶여요.'],
      ['당일 현장 보기', '개요에서 등록 대기와 지금 장내 인원을 보고, 실시간 입·퇴장에서 누가 들어오고 나갔는지 확인해요.'],
      ['공지하고 안내하기', '장내 채팅과 알림판으로 공지하고, 행사장 정보에 지도와 타임테이블을 올려요. 부스에는 쿠폰과 관리자를 정해 주세요.'],
    ],
  },
  {
    role: '관람객에게 이렇게 알려 주세요',
    lead: '"메일의 링크를 열고, 한 번만 등록하세요." 이 한 줄이면 충분해요.',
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

const MORE: Array<[string, string, string]> = [
  ['일행 입장권, 일일이 만들어 주느라 바빴어요', '일행은 입장권 주인이 직접 초대해요',
    '정해 둔 인원만큼 입장권 주인이 초대하면, 초대받은 분이 메일로 받아 직접 등록해요. 일행의 입장 상태를 누구에게 보일지는 이벤트가 정해요.'],
  ['3일짜리 행사, 날마다 입장권을 따로 만들었어요', '입장일은 입장권마다 정해요',
    'DAY 1, DAY 3처럼 입장일을 정하거나 전 일정으로 발급해요. 일정은 한 번 정해 두면 길게는 2년까지 이어 갈 수 있어요.'],
  ['부스 담당자에게 운영 권한을 다 주긴 불안했어요', '부스 관리자는 자기 부스만 열어요',
    '부스마다 관리자를 지정하면 메일 확인과 패스키 등록을 거쳐 자기 부스 화면만 열려요. 다른 부스나 행사 정보는 보이지 않아요.'],
  ['부스 홍보 글, 검수 없이 올라가거나 대신 올려 줬어요', '부스가 쓰고, 운영자가 승인해요',
    '부스가 알림판에 직접 글을 올리고, 운영자가 승인해야 관람객 화면에 보여요. 사진을 붙이고, 15:00까지처럼 게시 기간도 정해요.'],
  ['"화장실 어디예요?" 문의가 계속 들어왔어요', '행사장 정보를 입장권 안에 담아요',
    '지도, 화장실 같은 장소 목록, 주차·교통 안내, 타임테이블을 올리면 지도 위에 핀이 찍히고 진행 중인 일정이 표시돼요.'],
  ['QR 꺼내다 줄이 멈췄어요', '원하는 관람객은 얼굴로 지나가요',
    '동의한 관람객만 얼굴을 등록해요. 동의는 별도 화면에서 받고, 거절해도 불이익이 없어요. 철회하면 얼굴 정보가 바로 삭제돼요.'],
];

function Feature({ id, pain, title, body, points, visual, flip }: {
  id?: string; pain: string; title: string; body: string; points: string[]; visual: ReactNode; flip?: boolean;
}) {
  return (
    <section className={`ft-feature${flip ? ' flip' : ''}`} id={id}>
      <div className="ft-feature-copy">
        <p className="ft-pain">{pain}</p>
        <h3>{title}</h3>
        <p>{body}</p>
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


/** The whole event as one line: a list in, tickets out, a gate that decides, a screen that knows. */
function FlowStrip() {
  const stroke = { fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round' } as const;
  const nodes: Array<[string, string, ReactNode]> = [
    ['명단 올리기', '엑셀 그대로 붙여 넣어요', <svg viewBox="0 0 24 24" key="a" {...stroke}><rect x="4" y="3" width="16" height="18" rx="3" /><path d="M8 8h8M8 12h8M8 16h5" /></svg>],
    ['입장권 받기', '관람객 휴대폰에 열려요', <svg viewBox="0 0 24 24" key="b" {...stroke}><rect x="7" y="2.5" width="10" height="19" rx="3" /><path d="M11 18.5h2" /></svg>],
    ['게이트에서 확인', '태블릿이 바로 판정해요', <svg viewBox="0 0 24 24" key="c" {...stroke}><rect x="3" y="4" width="18" height="13" rx="2.5" /><path d="M9 21h6M12 17v4M8.5 10.5l2.5 2.5 4.5-5" /></svg>],
    ['한 화면에서 보기', '장내 인원이 실시간으로 떠요', <svg viewBox="0 0 24 24" key="d" {...stroke}><path d="M4 20V10M10 20V4M16 20v-7M22 20H2" /></svg>],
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
    worry: '입장권을 캡처해서 친구한테 보내면요?',
    answer: '처음 등록한 휴대폰에서만 열리고, QR은 10초마다 바뀌어요. 넘겨도 대신 들어갈 수 없어요.',
    chips: [['캡처한 QR', 'off'], ['내 휴대폰', 'ok']],
  },
  {
    worry: '입구 줄이 끝없이 길어지면 어떡하죠?',
    answer: '앱도 가입도 필요 없어서 등록이 금방이에요. 게이트는 태블릿 한 대면 되고, 결과는 한 색으로 바로 보여요.',
    chips: [['통과', 'ok'], ['중복', 'warn'], ['거부', 'off']],
  },
  {
    worry: '지금 몇 명 들어왔는지 모르겠어요',
    answer: '장내 인원, 게이트 상태, 입·퇴장 기록이 한 화면에 실시간으로 떠요. 무전으로 묻지 않아도 돼요.',
    chips: [['지금 장내 131', 'in'], ['게이트 2/3', 'ok']],
  },
  {
    worry: '관람객 개인정보, 책임지기 부담돼요',
    answer: '비밀번호도 생체정보도 서버에 두지 않아요. 가진 것과 가지지 않은 것을 아래에 그대로 적어 뒀어요.',
    chips: [['개인키', 'wait'], ['생체정보', 'wait'], ['얼굴 사진', 'wait']],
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

  return (
    <>
      <section className="ft-section ft-flowband" aria-labelledby="flow-title">
        <header className="ft-head">
          <h2 id="flow-title">명단 한 장이면, 나머지는 알아서 흘러가요</h2>
          <p>행사 준비부터 당일 운영까지, 해야 할 일이 이 네 단계로 줄어요.</p>
        </header>
        <FlowStrip />
      </section>

      <section className="ft-section ft-worries" aria-labelledby="worries-title">
        <header className="ft-head ft-head-left">
          <h2 id="worries-title">행사마다 하던 걱정, 이렇게 덜어요</h2>
          <p>주최하는 분들이 가장 자주 하는 네 가지 고민부터 풀었어요.</p>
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
          <h2>관람객은 링크 열고, 한 번 등록하면 끝이에요</h2>
          <p>설명할 게 거의 없어요. 관람객 화면을 직접 눌러서 따라가 보세요.</p>
        </header>
        <Walkthrough tool="ticket" />
      </section>

      <div className="ft-features" id="features">
        <header className="ft-head ft-head-left">
          <h2>준비부터 당일까지, 하던 일이 눈에 띄게 줄어요</h2>
          <p>아래 화면은 운영 콘솔과 관람객 화면을 줄여 그린 예시예요.</p>
        </header>

        <h3 className="ft-phase">준비는 가볍게</h3>
        <Feature
          pain="명단은 엑셀에 있는데, 입장권은 한 명씩 만들어 보냈어요"
          title="명단을 붙여 넣으면 한 사람에 한 장씩 발급돼요"
          body="엑셀에서 복사한 명단이나 CSV 파일을 올리면 열 이름을 알아서 맞춰 입장권을 만들어요. 명단이 맞는지 확인한 뒤에 메일을 보내니까, 잘못 나가는 일도 없어요."
          points={['등급, 좌석, 추가 항목을 행사에 맞게 정해요', '메일 대신 링크나 QR로 직접 전달해도 돼요', '여러 날 행사는 입장일을 나눠서 발급해요']}
          visual={<IssuedVisual />} />
        <Feature flip
          pain="앱 설치부터 회원가입까지, 관람객 안내가 일이었어요"
          title="앱도 비밀번호도 없이, 휴대폰 하나로 등록해요"
          body="받은 링크를 열고 입장권을 받은 이메일이나 휴대폰 번호로 등록하면 끝이에요. 평소 쓰는 지문이나 얼굴 잠금이 열쇠라서, 비밀번호를 잊어버려 문의하는 일이 없어요."
          points={['휴대폰 브라우저에서 바로 열려요', '개인키와 생체정보는 기기를 떠나지 않아요', '먼저 등록한 기기에 묶여서 링크를 넘겨도 열리지 않아요']}
          visual={<PasskeyVisual />} />

        <h3 className="ft-phase">입장은 매끄럽게</h3>
        <Feature
          pain="입장권 화면을 캡처해 보내면 그대로 들어올 수 있었어요"
          title="캡처해서 넘겨도 소용없는 QR이에요"
          body="본인 확인을 마친 사람에게만 10초마다 바뀌는 QR이 열려요. 화면이 바뀐 이전 QR은 바로 무효라서, 입구에서 신분을 일일이 확인하지 않아도 돼요."
          points={['스크린샷을 보내도 대신 들어갈 수 없어요', '얼굴을 등록한 관람객은 QR 없이 지나가요']}
          visual={<QrVisual />} />
        <Feature flip
          pain="게이트용 단말을 빌리고 설치하느라 입장 준비에 하루가 들었어요"
          title="태블릿 한 대가 게이트가 돼요"
          body="게이트를 만들면 연결 링크가 생겨요. 태블릿에서 열고 인증번호만 넣으면 준비 끝이에요. 스캔하면 화면 전체가 한 색과 한 단어로 결과를 알려 줘서, 안내 인력이 따로 익힐 것도 없어요."
          points={['입구마다 이름, 장소, 방향을 정해요', '연결 상태와 유효기간이 카드마다 보여요', '유효기간은 현장에서 스스로 갱신해요']}
          visual={<GateVisual />} />
        <Feature
          pain="화장실 다녀온다고 나가면 못 들어오거나, 한 장으로 여럿이 들어왔어요"
          title="나가고 들어오는 규칙을 행사에 맞게 정해요"
          body="재입장 횟수와 퇴장 스캔 여부를 정하면 게이트가 그 규칙대로 판정해요. 관람객 입장권에 남은 재입장 횟수가 보여서, 입구에서 설명할 일도 줄어요."
          points={['입장, 퇴장, 거부, 중복이 실시간 기록에 남아요', '이미 쓴 입장권은 중복으로 걸러내요']}
          visual={<MovementsVisual />} />

        <h3 className="ft-phase">당일 운영은 든든하게</h3>
        <Feature flip
          pain="몇 명 들어왔는지, 어느 입구가 막혔는지 무전으로 물어봤어요"
          title="행사 중인 상황이 한 화면에 보여요"
          body="개요가 행사까지 남은 날과 해야 할 일을 먼저 알려 주고, 당일에는 지금 장내 인원과 게이트 연결을 실시간으로 보여 줘요. 아직 등록하지 않은 관람객도 바로 확인해서 다시 안내할 수 있어요."
          points={['등록 대기와 등록 완료를 한눈에 봐요', '장소별 혼잡도는 게이트 출입으로 계산돼요. 정원을 정하면 얼마나 찼는지도 보여요']}
          visual={<LiveVisual />} />
        <Feature
          pain="공지는 단톡방에 흩어지고, 악성 글은 막을 방법이 없었어요"
          title="입장한 사람만 쓰는 채팅, 맨 위에 고정되는 공지예요"
          body="장내 채팅은 입장한 관람객만 읽고, 장내에 있을 때만 쓸 수 있어요. 공지는 채팅 맨 위에 고정돼서 입장 전인 사람에게도 보여요."
          points={['입력 간격을 정해 도배를 막아요', '채팅 제한은 쓰기만 막고, 차단은 메시지까지 가려요. 풀면 다시 보여요', '관람객에게는 자동 별명만 보이고, 입장권 번호는 운영자만 봐요']}
          visual={<ChatVisual />} />
        <Feature flip
          pain="종이 쿠폰은 복사돼서 쓰이고, 부스마다 몇 장 나갔는지 몰랐어요"
          title="쿠폰 QR은 한 장에 딱 한 번, 사용량은 바로 집계돼요"
          body="부스 단말이 쿠폰 QR을 읽으면 그 한 장이 사용 처리되고, 관람객 휴대폰에도 바로 반영돼요. 쿠폰 종류별로 몇 장 나가고 몇 장 쓰였는지 콘솔에서 바로 확인해요."
          points={['입장할 때 자동으로 1장씩 줄 수 있어요', '쿠폰 종류는 부스별로 정해요', '발급을 중지해도 이미 받은 쿠폰은 그대로 쓸 수 있어요']}
          visual={<CouponVisual />} />
      </div>

      <section className="ft-section ft-more" aria-labelledby="more-title">
        <header className="ft-head ft-head-left">
          <h2 id="more-title">이런 것까지 챙겼어요</h2>
          <p>운영하다 보면 꼭 부딪히는 일들이에요.</p>
        </header>
        <div className="ft-cards">
          {MORE.map(([pain, title, body]) => (
            <article key={title}>
              <p className="ft-pain">{pain}</p>
              <h3>{title}</h3>
              <p>{body}</p>
            </article>
          ))}
        </div>
      </section>

      <section className="ft-section ft-guide" id="guide" aria-labelledby="guide-title">
        <header className="ft-head">
          <h2 id="guide-title">시작은 이렇게 해요</h2>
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
        <h2 id="trust-title">관람객 정보는 꼭 필요한 만큼만 가져요</h2>
        <div className="ft-trust-grid">
          <div>
            <h3>서버가 가진 것</h3>
            <ul>
              <li>패스키의 공개키</li>
              <li>암호화한 얼굴 특징값 (얼굴 입장을 쓸 때만)</li>
              <li>등록과 입장 기록</li>
            </ul>
          </div>
          <div>
            <h3>서버가 갖지 않는 것</h3>
            <ul>
              <li>패스키의 개인키 — 기기를 떠나지 않아요</li>
              <li>지문·얼굴 같은 생체정보</li>
              <li>얼굴 사진 원본</li>
            </ul>
          </div>
        </div>
      </section>

      <section className="ft-section ft-faq" aria-labelledby="faq-title">
        <header className="ft-head ft-head-left">
          <h2 id="faq-title">궁금한 점이 있으세요?</h2>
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
        <h2>다음 행사는 입구부터 편하게 시작해 볼까요?</h2>
        <Link className="front-start" to="/tickets">이벤트 만들어 보기<Icon name="arrow-right" /></Link>
      </section>
    </>
  );
}
