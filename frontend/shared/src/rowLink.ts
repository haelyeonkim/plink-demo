import type { MouseEvent } from 'react';
import { useNavigate } from 'react-router-dom';

/**
 * A table row that goes to one place, clickable anywhere on it. The name inside stays a real
 * link, so the keyboard, a screen reader and "open in new tab" still find it; the row only
 * widens where a click lands. Clicks on the row's own controls, and drags that select text
 * to copy, are left alone; Cmd/Ctrl-click and the middle button open a new tab, as the link would.
 */
export function useRowLink() {
  const navigate = useNavigate();
  return (to: string) => {
    const go = (event: MouseEvent<HTMLElement>, newTab: boolean) => {
      if ((event.target as HTMLElement).closest('a, button, input, select, textarea, label')) return;
      if (window.getSelection()?.toString()) return;
      if (newTab) window.open(to, '_blank', 'noopener');
      else navigate(to);
    };
    return {
      onClick: (event: MouseEvent<HTMLElement>) => go(event, event.metaKey || event.ctrlKey),
      onAuxClick: (event: MouseEvent<HTMLElement>) => { if (event.button === 1) go(event, true); },
    };
  };
}
