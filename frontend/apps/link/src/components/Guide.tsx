import { AppLink as Link } from '@shared/scope';
import Walkthrough from './Walkthrough';

/**
 * The link tool's guide: the four steps on screen first, then each step in words, in the order
 * somebody meets it (/linkguide). The ticket tool's guide is a section of its front page
 * (/ticketmain#guide). Written against how Passlink works now: a link holds a document and issues
 * one address per person, an event holds tickets, and a passkey belongs to the person.
 */
export default function Guide() {
  return (
    <section className="page-section guide-page">
      <div className="section-header">
        <p className="eyebrow"><span></span> GUIDE</p>
        <h2>보호 링크 가이드</h2>
        <p className="section-desc">받는 사람마다 주소를 하나씩 발급하고, 그 사람의 패스키에만 열립니다.</p>
      </div>

      <Walkthrough tool="link" />

      <LinkGuide />
    </section>
  );
}

function LinkGuide() {
  return (
    <>
      <h3 className="guide-role-title">관리자</h3>
      <div className="guide-grid">
        <article className="guide-card">
          <b>01 · 링크 만들기</b>
          <h3>문서 하나를 등록합니다</h3>
          <p>
            원본 주소와 제목, 필요하면 비밀번호·만료 일시·최대 열람 수를 정합니다. 이 단계에서는
            아직 아무에게도 열리지 않습니다.
          </p>
          <Link to="/links/new">링크 추가</Link>
        </article>
        <article className="guide-card">
          <b>02 · 수신자마다 발급</b>
          <h3>한 사람에 주소 하나</h3>
          <p>
            받는 사람의 이메일로 개인 주소를 발급합니다. 메일로 바로 보내거나 주소만 복사해 직접
            전달할 수 있고, 명단이 있으면 CSV로 한 번에 올릴 수 있어요.
          </p>
          <Link to="/links">링크 관리로 이동</Link>
        </article>
        <article className="guide-card">
          <b>03 · 확인하고 끊기</b>
          <h3>누가 열었는지, 누구를 막을지</h3>
          <p>
            열람 기록은 <b>링크를 열어본 시점</b>과 <b>패스키로 본인 확인을 마친 시점</b>을 나눠
            보여줍니다. 특정 수신자만 비활성화하면 나머지는 그대로 열립니다.
          </p>
        </article>
      </div>

      <h3 className="guide-role-title">받는 사람</h3>
      <div className="guide-grid">
        <article className="guide-card">
          <b>01 · 본인 확인</b>
          <h3>받은 주소를 입력하고 패스키 등록</h3>
          <p>
            처음 열 때 링크를 받은 이메일을 입력한 뒤 지문·얼굴 인식으로 패스키를 등록합니다.
            이미 패스링크 패스키가 있다면 새로 만들지 않고 그대로 씁니다.
          </p>
        </article>
        <article className="guide-card">
          <b>02 · 다시 열기</b>
          <h3>내 패스키로만 열립니다</h3>
          <p>
            확정된 뒤에는 등록한 패스키로만 열립니다. 주소를 다른 사람에게 전달해도 그 사람은
            열 수 없어요.
          </p>
        </article>
      </div>

      <div className="guide-note">
        <strong>보안 안내</strong>
        <p>
          패스키의 개인키와 생체정보는 기기를 떠나지 않습니다. 서버가 보관하는 것은 공개키뿐입니다.
        </p>
      </div>
    </>
  );
}
