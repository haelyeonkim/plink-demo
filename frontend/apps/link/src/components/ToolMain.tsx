import { useEffect, useState } from 'react';
import { AppLink as Link, useBrand } from '@shared/scope';
import Icon from '@shared/components/Icon';
import { scrollToElement } from '@shared/scrollTo';
import Guilloche, { Serial, editionStyle } from '@shared/components/Guilloche';
import { WALK, type Tool } from './Walkthrough';
import TicketFront from './TicketFront';

/** Each tool's front door: what it promises, the way in, and what to know. */
const MAIN: Record<Tool, {
  title: [string, string];
  lead: string;
  start: string;
  guide: string;
  facts: Array<[string, string]>;
}> = {
  link: {
    title: ['보낸 링크는', '받은 사람만 열 수 있어요.'],
    lead: '받는 사람마다 링크를 하나씩 보내요. 주소를 넘겨받은 사람은 열 수 없고, 누가 언제 열었는지 바로 보여요.',
    start: '링크 관리 시작하기',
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
      <section className="front-steps" aria-labelledby="steps-title">
        <div className="front-steps-head">
          <h2 id="steps-title">어떻게 지켜지는지</h2>
          <Link className="front-steps-more" to={main.guide}>화면으로 따라가 보기<Icon name="arrow-right" /></Link>
        </div>
        <ol>
          {walk.steps.map((label, i) => (
            <li key={label}>
              <span className="front-step-icon"><Icon name={walk.icons[i]} /></span>
              <b><span className="front-step-num">{i + 1}</span>{label}</b>
              <p>{walk.captions[i][1]}</p>
            </li>
          ))}
        </ol>
      </section>

      <section className="front-facts" aria-label="알아 둘 것">
        {main.facts.map(([title, text]) => <div key={title}><b>{title}</b><span>{text}</span></div>)}
      </section>
      </>)}
    </div>
  );
}

