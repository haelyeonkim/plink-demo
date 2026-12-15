import Walkthrough from './Walkthrough';
import { FaqList, RoleSteps, type RoleStep } from './TicketFront';

/**
 * The link tool's guide (/linkguide), in the same frame as the ticket tool's (TicketGuide): the
 * four steps on screen first, then what the sender does and what to tell recipients, then the
 * questions senders ask. Written against how Passlink works now: a link holds a document and
 * issues one address per person, and a passkey belongs to the person.
 */
const LINK_ROLE_STEPS: RoleStep[] = [
  {
    role: '보내는 분은',
    lead: '자료를 등록하고 받는 사람마다 링크를 보내면 끝이에요. 열람은 화면에서 확인하세요.',
    steps: [
      ['자료 등록하기', '원본 주소와 제목을 넣고, 필요하면 비밀번호·만료 일시·최대 열람 수를 정해요. 이때는 아직 아무에게도 열리지 않아요.'],
      ['받는 사람마다 발급하기', '받는 사람의 이메일로 한 사람에 하나씩 링크를 만들어요. 메일로 바로 보내거나 주소를 복사해 전달하고, 명단은 CSV로 한 번에 올릴 수 있어요.'],
      ['열람 확인하고 끊기', '링크를 연 시각과 패스키로 본인 확인을 마친 시각이 나뉘어 남아요. 한 사람만 막아도 나머지는 그대로 열려요.'],
    ],
  },
  {
    role: '받는 분에게는 한 줄이면 돼요',
    lead: '"받은 링크를 열고, 지문이나 얼굴로 한 번만 등록하세요."',
    steps: [
      ['본인 확인', '처음 열 때 받은 링크가 맞는지 확인하고, 지문·얼굴 잠금으로 패스키를 등록해요. 이미 패스링크 패스키가 있으면 그대로 써요.'],
      ['다시 열기', '그다음부터는 등록한 패스키로만 열려요. 주소를 다른 사람에게 넘겨도 그 사람은 열 수 없어요.'],
    ],
  },
];

/**
 * The questions the front door (/linkmain) already answers in its worry cards: app,
 * password, whether it was opened. The guide lists them; the front door's FAQ does not.
 */
const LINK_FAQ_BASICS: Array<[string, string]> = [
  ['받는 분이 앱을 깔아야 하나요?', '아니요. 휴대폰 브라우저에서 바로 열려요. 받는 분이 따로 준비할 건 없어요.'],
  ['비밀번호를 따로 알려 줘야 하나요?', '아니요. 평소 쓰는 지문·얼굴 잠금이 열쇠가 돼요. 링크에 비밀번호를 따로 걸었을 때만 함께 전달해 주세요.'],
  ['열람 기록에는 무엇이 남나요?', '받는 분마다 링크를 처음 연 시각과, 패스키로 본인 확인을 마친 시각이 나뉘어 남아요.'],
];

/** The rest of what senders ask, which the front door's FAQ shows under its worry cards. */
export const LINK_FAQ_MORE: Array<[string, string]> = [
  ['링크를 다른 사람에게 넘기면 어떻게 되나요?', '받는 분이 한 번 등록한 뒤에는 열리지 않아요. 처음 본인 확인을 마친 사람의 패스키로만 열리니, 받는 분이 직접 먼저 열도록 보내 주세요.'],
  ['한 사람만 막을 수 있나요?', '네. 그 수신자만 비활성화하면 나머지 링크는 그대로 열려요.'],
  ['지문이나 얼굴 정보가 서버에 저장되나요?', '아니요. 지문·얼굴 인증은 휴대폰 안에서만 이뤄지고, 패스키 개인키도 기기를 떠나지 않아요. 서버에는 패스키 공개키와 등록·열람 기록만 남아요.'],
];

/** Everything senders ask, as the guide (/linkguide) lists it. */
export const LINK_FAQ: Array<[string, string]> = [...LINK_FAQ_BASICS, ...LINK_FAQ_MORE];

export default function Guide() {
  return (
    <section className="page-section guide-page">
      <div className="section-header">
        <p className="eyebrow"><span></span> GUIDE</p>
        <h2>보호 링크 가이드</h2>
        <p className="section-desc">받는 사람마다 링크를 하나씩 보내고, 그 사람의 휴대폰에서만 열려요.</p>
      </div>

      <Walkthrough tool="link" />

      <h3 className="guide-section-title">시작 순서</h3>
      <p className="guide-section-desc">보내는 분이 할 일과, 받는 분에게 알려 줄 내용을 나눠 적었어요.</p>
      <RoleSteps items={LINK_ROLE_STEPS} />

      <div className="ft-faq ticket-guide-faq">
        <h3 className="guide-section-title">자주 묻는 질문</h3>
        <FaqList items={LINK_FAQ} />
      </div>
    </section>
  );
}
