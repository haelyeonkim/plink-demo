import type { ReactNode } from 'react';

/**
 * The head of a page that makes or changes one thing (링크 추가, 이벤트 추가, …): the task as
 * the page's title, in the size the event console uses, and one line on what happens next.
 * The header menu already says where the page sits, so no trail repeats it.
 */
export default function FormHead({ title, actions, children }: {
  title: ReactNode;
  actions?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <div className="form-head">
      <div className="form-head-text">
        <h2>{title}</h2>
        {children && <p className="form-desc">{children}</p>}
      </div>
      {actions && <div className="page-actions">{actions}</div>}
    </div>
  );
}
