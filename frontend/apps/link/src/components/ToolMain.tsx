import { useEffect, useState } from 'react';
import { AppLink as Link, useBrand } from '@shared/scope';
import Icon from '@shared/components/Icon';
import { scrollToElement } from '@shared/scrollTo';
import Guilloche, { Serial, editionStyle } from '@shared/components/Guilloche';
import { WALK, type Tool } from './Walkthrough';
import TicketFront, { FlowStrip, Title, WorryCards, type FlowNode, type Worry } from './TicketFront';

/** Each tool's front door: what it promises, the way in, and what to know. */
const MAIN: Record<Tool, {
  title: [string, string];
  lead: string;
  start: string;
  guide: string;
  facts: Array<[string, string]>;
}> = {
  link: {
    title: ['보내기는 가볍게.', '열기는 받은 사람만.'],
    lead: '받는 사람마다 링크를 하나씩 보내세요. 주소가 넘어가도 열리지 않고, 누가 언제 열었는지 바로 보여요.',
    start: '시작하기',
    guide: '/linkguide',
    facts: [
      ['앱 설치 없이', '받는 사람은 휴대폰 브라우저에서 바로 열어요.'],
      ['비밀번호 없이', '평소 쓰는 지문·얼굴 잠금이 열쇠가 돼요.'],
      ['누가 열었는지 보여요', '수신 확정과 열람 시각이 관리 화면에 바로 남아요.'],
    ],
  },
  ticket: {
    title: ['입구는 가볍게.', '행사는 든든하게.'],
    lead: '명단만 올리세요. 입장권은 알아서 나가고, 대리 입장은 막고, 당일 현장은 한 화면에서 보여요.',
    start: '시작하기',
    guide: '/ticketguide',
    facts: [
      ['앱 설치 없이', '관람객은 휴대폰 브라우저에서 입장권을 열어요.'],
      ['비밀번호 없이', '평소 쓰는 지문·얼굴 잠금이 열쇠가 돼요.'],
      ['누가 들어왔는지 보여요', '등록과 게이트 입장이 관리 화면에 바로 남아요.'],
    ],
  },
};


/** A gate terminal's verdict, one colour and one word, cycling through what a gate can say. */
const VERDICTS: Array<[string, string, string]> = [['통과', 'ok', '정문 게이트'], ['이미 입장', 'warn', '정문 게이트'], ['입장 불가', 'off', '후문 게이트'], ['퇴장', 'in', '정문 게이트']];
function GateTile() {
  const [i, setI] = useState(0);
  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const timer = window.setInterval(() => setI(value => (value + 1) % VERDICTS.length), 2400);
    return () => window.clearInterval(timer);
  }, []);
  const [word, kind, gate] = VERDICTS[i];
  return (
    <div className="front-float front-gate" aria-hidden="true">
      <small>{gate}</small>
      <b className={`front-verdict ${kind}`} key={word}>{word}</b>
    </div>
  );
}

/**
 * A real ticket, drawn with the holder's own components and styles, so the front door shows
 * the thing it is promising instead of describing it. Fixed values: it is a specimen.
 */
function Specimen() {
  return (
    <div className="front-specimen" role="img" aria-label="관람객이 받는 입장권 예시: 2027 봄 아트페어, 코엑스 컨퍼런스룸 300">
      <div className="access-card ticket-card" style={editionStyle('7KQH2M9XT4WB')}>
        <div className="ticket-top">
          <Guilloche seed="7KQH2M9XT4WB" />
          <p className="eyebrow center"><span></span> 2027 봄 아트페어</p>
          <h2>입장권<span className="pill pill-out">장외</span></h2>
          <dl className="ticket-meta">
            <dt>일시</dt><dd>2027. 3. 20. 오전 10:00</dd>
            <dt>장소</dt><dd>코엑스 컨퍼런스룸 300</dd>
            <dt>등록 이메일</dt><dd>h***@example.com</dd>
            <dt>남은 재입장</dt><dd>3회</dd>
          </dl>
        </div>
        <div className="ticket-stub">
          <p className="front-specimen-note">입장권을 등록했어요.</p>
          <span className="front-specimen-cta">입장하기</span>
          <Serial value="7KQH2M9XT4WB" />
        </div>
      </div>
    </div>
  );
}

const line = { fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round' } as const;
/** The link tool's four steps, in the ticket front door's strip. */
const LINK_FLOW: FlowNode[] = [
  ['링크 보내기', '받는 사람마다 하나씩', <svg viewBox="0 0 24 24" key="a" {...line}><path d="M21 3 10 14M21 3l-7 18-4-7-7-4z" /></svg>],
  ['휴대폰으로 받기', '지문 한 번이면 내 것', <svg viewBox="0 0 24 24" key="b" {...line}><rect x="7" y="2.5" width="10" height="19" rx="3" /><path d="M11 18.5h2" /></svg>],
  ['언제든 열기', '잠금만 풀면 바로', <svg viewBox="0 0 24 24" key="c" {...line}><rect x="5" y="11" width="14" height="10" rx="2.5" /><path d="M8 11V8a4 4 0 0 1 7.5-2" /></svg>],
  ['열람 확인하기', '누가 언제 열었는지 한눈에', <svg viewBox="0 0 24 24" key="d" {...line}><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z" /><circle cx="12" cy="12" r="3" /></svg>],
];

/** What senders ask first, answered the way the ticket front door answers organisers. */
const LINK_WORRIES: Worry[] = [
  {
    worry: '받는 분께 앱 설치를 부탁해야 하나요?',
    answer: '아니요. 휴대폰 브라우저에서 바로 열려요. 받는 분이 따로 준비할 건 없어요.',
    chips: [['앱 설치 없음', 'ok'], ['휴대폰 브라우저', 'in']],
  },
  {
    worry: '비밀번호는 따로 알려 줘야 하죠?',
    answer: '그럴 필요 없어요. 평소 쓰는 지문·얼굴 잠금이 그대로 열쇠가 돼요.',
    chips: [['지문', 'ok'], ['얼굴', 'ok'], ['비밀번호', 'wait']],
  },
  {
    worry: '정말 열어 봤는지 알 수 있나요?',
    answer: '관리 화면에 바로 떠요. 누가 받았는지, 몇 시에 열었는지까지 남아요.',
    chips: [['수신 확정', 'in'], ['10:30 열람', 'ok']],
  },
];

/** Who opened a link, cycling through what the console shows as recipients confirm. */
const OPENED: Array<[string, string, string]> = [['열람', 'ok', '10:30 · 수신자 A'], ['수신 확정', 'in', '10:42 · 수신자 B'], ['열 수 없음', 'off', '10:51 · 전달받은 사람'], ['열람', 'ok', '11:05 · 수신자 C']];
function OpenedTile() {
  const [i, setI] = useState(0);
  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const timer = window.setInterval(() => setI(value => (value + 1) % OPENED.length), 2400);
    return () => window.clearInterval(timer);
  }, []);
  const [word, kind, who] = OPENED[i];
  return (
    <div className="front-float front-gate" aria-hidden="true">
      <small>{who}</small>
      <b className={`front-verdict ${kind}`} key={who}>{word}</b>
    </div>
  );
}

/**
 * What a recipient opens, drawn with the recipient page's own classes, so the front door shows
 * the thing it is promising. Fixed values: it is a specimen.
 */
function LinkSpecimen() {
  return (
    <div className="front-specimen" role="img" aria-label="받는 사람이 여는 보호 링크 예시: 2027 봄 컬렉션 프리뷰">
      <div className="access-card passkey-card">
        <div className="access-lock"><img src="/logo-small.svg" alt="" width="36" height="36" /></div>
        <p className="secure-label">PROTECTED LINK</p>
        <h2>2027 봄 컬렉션 프리뷰</h2>
        <p className="passkey-status">이 휴대폰에서만 열려요<span className="issued-to"> · 김*연 님에게 발급</span></p>
        <span className="front-specimen-cta">내 패스키로 링크 열기</span>
      </div>
    </div>
  );
}

/**
 * One tool's front door, for the people who came to find out about it: what it promises,
 * the way into its console, the four steps at a glance - the guide walks through them on
 * screen - and what to know. Each tool has its own, so each can later move to a domain of
 * its own.
 */
export default function ToolMain({ tool, section }: { tool: Tool; section?: string }) {
  const main = MAIN[tool];
  const walk = WALK[tool];
  // The front door wears its tool's brand, so the brand knows where the console is.
  const brand = useBrand();
  return (
    <div className={`front front-id front-${tool}`}>
      <section className="front-hero">
        <div className="front-copy">
          <h1>{main.title[0]}<br />{main.title[1]}</h1>
          <p>{main.lead}</p>
          <div className="front-actions">
            <Link className="front-start" to={brand.console}>{main.start}<Icon name="arrow-right" /></Link>
            {tool === 'ticket' && <button type="button" className="front-ghost"
              onClick={() => scrollToElement(document.getElementById('features'))}>기능 둘러보기</button>}
          </div>
        </div>
        {tool === 'ticket' ? (
          <div className="front-stage">
            <Specimen />
            <GateTile />
            <div className="front-float front-live" aria-hidden="true"><i />지금 장내 <b>131</b>명</div>
          </div>
        ) : (
          <div className="front-stage">
            <LinkSpecimen />
            <OpenedTile />
            <div className="front-float front-live" aria-hidden="true"><i />오늘 열람 <b>24</b>건</div>
          </div>
        )}
      </section>

      {tool === 'ticket' ? <TicketFront section={section} /> : (<>
      <section className="ft-section ft-flowband" aria-labelledby="flow-title">
        <Title id="flow-title" lines={['링크 하나.', '한 사람에게.']} sub="보내고, 받고, 열고, 확인하세요. 링크를 지키는 방법의 전부예요." />
        <FlowStrip nodes={LINK_FLOW} />
        <p className="ft-flow-more"><Link className="front-steps-more" to={main.guide}>화면으로 따라가 보기<Icon name="arrow-right" /></Link></p>
      </section>

      <section className="ft-section ft-worries" aria-labelledby="worries-title">
        <Title id="worries-title" lines={['설치도, 비밀번호도.', '필요 없어요.']} sub="자료를 보내는 분들께 가장 자주 듣는 세 가지 질문이에요." />
        <WorryCards items={LINK_WORRIES} />
      </section>
      </>)}
    </div>
  );
}

