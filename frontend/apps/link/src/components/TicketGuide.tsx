import Walkthrough from './Walkthrough';
import { FaqList, RoleSteps } from './TicketFront';

/**
 * The ticket tool's guide (/ticketguide), in the same frame as the link tool's (Guide): the four steps
 * on screen first, then what the organiser does and what to tell visitors, then the questions
 * organisers ask. The front door (/ticketmain) introduces; this page shows how.
 */
export default function TicketGuide() {
  return (
    <section className="page-section guide-page ticket-guide">
      <div className="section-header">
        <p className="eyebrow"><span></span> GUIDE</p>
        <h2>입장권 가이드</h2>
        <p className="section-desc">명단을 올리면 한 사람에 하나씩 입장권이 나가고, 처음 등록한 휴대폰에서만 열려요.</p>
      </div>

      <Walkthrough tool="ticket" />

      <h3 className="guide-section-title">시작 순서</h3>
      <p className="guide-section-desc">운영하는 분이 할 일과, 관람객에게 알려 줄 내용을 나눠 적었어요.</p>
      <RoleSteps />

      <div className="ft-faq ticket-guide-faq">
        <h3 className="guide-section-title">자주 묻는 질문</h3>
        <FaqList />
      </div>
    </section>
  );
}
