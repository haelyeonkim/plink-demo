import { Fragment, type ReactNode } from 'react';
import { Link } from 'react-router-dom';

/**
 * The head of a page that makes or changes one thing (링크 추가, 이벤트 추가, …): where it
 * sits as a small trail, then the task as the page's title, in the size the event console
 * uses, and one line on what happens next. Every 추가 page in both apps opens this way.
 */
export default function FormHead({ trail, title, actions, children }: {
  trail: Array<[label: string, to: string]>;
  title: ReactNode;
  actions?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <div className="form-head">
      <div className="form-head-text">
        <nav className="form-trail" aria-label="위치">
          {trail.map(([label, to]) => (
            <Fragment key={to}>
              <Link to={to}>{label}</Link>
              <span className="form-trail-sep" aria-hidden="true">›</span>
            </Fragment>
          ))}
        </nav>
        <h2>{title}</h2>
        {children && <p className="form-desc">{children}</p>}
      </div>
      {actions && <div className="page-actions">{actions}</div>}
    </div>
  );
}
