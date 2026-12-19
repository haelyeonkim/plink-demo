import { AppLink, useBrand } from '../scope';

/**
 * An address neither app answers: usually one copied wrong. Says so, and offers the way
 * home, rather than leaving an empty page between the header and the footer.
 */
export default function NotFound() {
  const brand = useBrand();
  return (
    <section className="page-section">
      <p className="eyebrow"><span></span> NOT FOUND</p>
      <h2>페이지를 찾을 수 없어요</h2>
      <div className="tab-panel">
        <p className="section-desc">
          주소가 바뀌었거나 잘못 옮겨 적은 것 같아요. 전달받은 주소를 다시 확인해 주세요.
        </p>
        <AppLink className="btn-secondary" to={brand.home}>{brand.name} 홈으로</AppLink>
      </div>
    </section>
  );
}
