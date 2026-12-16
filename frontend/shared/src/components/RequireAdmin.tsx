import { useEffect, type ReactNode } from 'react';
import { useLocation } from 'react-router-dom';
import { useAuth } from '../auth';
import { useBrand, useGo } from '../scope';

/** The scope a screen needs, as the session reports it. */
type Scope = 'canLinks' | 'canTickets' | 'canAccounts' | 'canDevelop';

export default function RequireAdmin({ children, scope }: { children: ReactNode; scope?: Scope }) {
  const { session, loading, error, refresh } = useAuth();
  const { pathname, search } = useLocation();
  const go = useGo();
  const brand = useBrand();
  const signedOut = !loading && !error && !session?.user;
  // Each app has its own sign-in page; it brings the operator back here afterwards.
  useEffect(() => {
    if (signedOut) go(`${brand.login}?next=${encodeURIComponent(pathname + search)}`, { replace: true });
  }, [signedOut]);
  if (loading) return <p className="loading">로그인 상태를 확인하고 있어요.</p>;
  if (error) return <section className="page-section"><p role="alert">{error}</p><button className="btn-primary" onClick={refresh}>다시 시도</button></section>;
  if (!session?.user) return null;
  // Every menu entry stays visible; the screen behind it is what says no. The API
  // refuses the same request anyway - this turns a wall of 403s into one sentence.
  if (scope && !session.user[scope]) {
    return (
      <section className="page-section">
        <p className="eyebrow"><span></span> NO ACCESS</p>
        <h2>권한이 없어요</h2>
        <div className="tab-panel">
          <p className="section-desc">
            {scope === 'canDevelop'
              ? '로그 원본은 개발자 권한이 있는 계정만 볼 수 있어요. 개발자 권한은 서버 설정에서 정합니다.'
              : '이 화면을 열 권한이 계정에 없습니다. 계정 관리 권한이 있는 관리자에게 요청해 주세요.'}
          </p>
          <p className="hint-text">로그인 계정: {session.user.email}</p>
        </div>
      </section>
    );
  }
  return <>{children}</>;
}
