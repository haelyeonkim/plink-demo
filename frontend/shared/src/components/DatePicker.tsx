import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import '../datepicker.css';

/*
 * Date pickers drawn in the site's own look, instead of each browser's native popup.
 * Values stay in the strings the native inputs used, so callers keep their logic:
 * a day is 'YYYY-MM-DD', a moment is 'YYYY-MM-DDTHH:mm' (both read as wall-clock time).
 */

const WEEK = ['월', '화', '수', '목', '금', '토', '일'];
const WEEKDAY = ['일', '월', '화', '수', '목', '금', '토'];
const pad = (n: number) => String(n).padStart(2, '0');

/** A day as 'YYYY-MM-DD'. */
export const dayKey = (date: Date) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
/** 'YYYY-MM-DD' to a local Date at midnight. */
export const parseDay = (key: string) => { const [y, m, d] = key.split('-').map(Number); return new Date(y, m - 1, d); };
/** A day moved by some days, as 'YYYY-MM-DD'. */
export const addDays = (key: string, days: number) => { const date = parseDay(key); date.setDate(date.getDate() + days); return dayKey(date); };
/** Today in Korea, as 'YYYY-MM-DD', whatever this device's zone. */
export const seoulToday = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());

/** '2027. 3. 12 (금)' */
export function formatDay(key: string): string {
  const date = parseDay(key);
  return `${date.getFullYear()}. ${date.getMonth() + 1}. ${date.getDate()} (${WEEKDAY[date.getDay()]})`;
}
/** '19:30' → '오후 7:30' */
export function formatTime(time: string): string {
  const [h, m] = time.split(':').map(Number);
  return `${h < 12 ? '오전' : '오후'} ${h % 12 === 0 ? 12 : h % 12}:${pad(m)}`;
}
/** '2027-03-12T19:30' → '2027. 3. 12 (금) 오후 7:30' */
export const formatMoment = (value: string) => `${formatDay(value.slice(0, 10))} ${formatTime(value.slice(11, 16))}`;

/* ---------- Popover: anchored under its trigger; a bottom sheet on a phone ---------- */

function usePopover() {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (event: PointerEvent) => { if (!root.current?.contains(event.target as Node)) setOpen(false); };
    document.addEventListener('pointerdown', away);
    return () => document.removeEventListener('pointerdown', away);
  }, [open]);
  const close = (refocus = true) => { setOpen(false); if (refocus) trigger.current?.focus(); };
  const onKeyDown = (event: KeyboardEvent) => { if (event.key === 'Escape' && open) { event.stopPropagation(); close(); } };
  return { open, setOpen, close, root, trigger, onKeyDown };
}

function Popover({ label, onClose, children, wide }: { label: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  const panel = useRef<HTMLDivElement>(null);
  // Opened near the right edge, it turns to open leftward instead of running off the page.
  useLayoutEffect(() => {
    const el = panel.current;
    if (!el || getComputedStyle(el).position === 'fixed') return;
    if (el.getBoundingClientRect().right > document.documentElement.clientWidth - 8) { el.style.left = 'auto'; el.style.right = '0'; }
  }, []);
  return <>
    <div className="dp-backdrop" onClick={onClose} aria-hidden="true" />
    <div ref={panel} className={wide ? 'dp-popover dp-popover-wide' : 'dp-popover'} role="dialog" aria-label={label}>
      <div className="dp-sheet-head"><strong>{label}</strong><button type="button" className="dp-close" onClick={onClose} aria-label="닫기">✕</button></div>
      {children}
    </div>
  </>;
}

/* ---------- The month grid ---------- */

interface CalendarProps {
  /** The month shown, as any day in it. */
  month: string;
  onMonth?: (month: string) => void;
  /** Single pick: the chosen day. */
  selected?: string;
  /** Range pick: both ends, the second possibly not yet chosen. */
  range?: [string, string];
  /** While choosing a range end: the day hovered, to preview the span. */
  onHover?: (day: string | null) => void;
  min?: string;
  max?: string;
  onPick: (day: string) => void;
  /** Hide the month arrows on one side, when two grids sit together. */
  arrows?: 'both' | 'prev' | 'next';
  autoFocus?: boolean;
}

export function Calendar({ month, onMonth, selected, range, onHover, min, max, onPick, arrows = 'both', autoFocus }: CalendarProps) {
  const first = parseDay(month.slice(0, 7) + '-01');
  const today = dayKey(new Date());
  const offset = (first.getDay() + 6) % 7;
  const start = new Date(first); start.setDate(1 - offset);
  const days = Array.from({ length: 42 }, (_, i) => { const d = new Date(start); d.setDate(start.getDate() + i); return dayKey(d); });
  const inMonth = (key: string) => key.slice(0, 7) === month.slice(0, 7);
  const allowed = (key: string) => (!min || key >= min) && (!max || key <= max);
  const [focus, setFocus] = useState(() => {
    const want = selected && inMonth(selected) ? selected : range?.[0] && inMonth(range[0]) ? range[0] : inMonth(today) ? today : dayKey(first);
    return want;
  });
  const grid = useRef<HTMLDivElement>(null);
  const moved = useRef(false);
  useEffect(() => { if (!inMonth(focus)) setFocus(selected && inMonth(selected) ? selected : dayKey(first)); }, [month]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!autoFocus && !moved.current) return;
    moved.current = false;
    grid.current?.querySelector<HTMLButtonElement>(`[data-day="${focus}"]`)?.focus();
  }, [focus, autoFocus]);

  const shift = (months: number) => { const d = new Date(first); d.setMonth(d.getMonth() + months); onMonth?.(dayKey(d)); };
  function key(event: KeyboardEvent) {
    const step: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };
    let next: string | null = null;
    if (event.key in step) next = addDays(focus, step[event.key]);
    else if (event.key === 'PageUp' || event.key === 'PageDown') {
      const d = parseDay(focus); d.setMonth(d.getMonth() + (event.key === 'PageUp' ? -1 : 1)); next = dayKey(d);
    } else if (event.key === 'Home') next = addDays(focus, -((parseDay(focus).getDay() + 6) % 7));
    else if (event.key === 'End') next = addDays(focus, 6 - ((parseDay(focus).getDay() + 6) % 7));
    if (!next) return;
    event.preventDefault();
    moved.current = true;
    if (!inMonth(next)) onMonth?.(next);
    setFocus(next);
  }
  const [lo, hi] = range ? (range[1] && range[1] < range[0] ? [range[1], range[0]] : range) : ['', ''];
  return <div className="dp-calendar">
    <div className="dp-month">
      {arrows !== 'next' ? <button type="button" className="dp-nav" onClick={() => shift(-1)} aria-label="이전 달">‹</button> : <span className="dp-nav-gap" />}
      <strong aria-live="polite">{first.getFullYear()}년 {first.getMonth() + 1}월</strong>
      {/* With two months side by side the right one carries this arrow; on a phone only the left shows, so it keeps its own. */}
      <button type="button" className={arrows === 'prev' ? 'dp-nav dp-nav-narrow' : 'dp-nav'} onClick={() => shift(1)} aria-label="다음 달">›</button>
    </div>
    <div className="dp-grid" role="grid" ref={grid} onKeyDown={key} onMouseLeave={() => onHover?.(null)}>
      <div role="row" className="dp-row">{WEEK.map((name, i) => <span key={name} role="columnheader" className={i === 5 ? 'dp-head dp-sat' : i === 6 ? 'dp-head dp-sun' : 'dp-head'}>{name}</span>)}</div>
      {Array.from({ length: 6 }, (_, row) => <div role="row" className="dp-row" key={row}>
        {days.slice(row * 7, row * 7 + 7).map((day, col) => {
          const own = inMonth(day);
          if (!own) return <span key={day} role="gridcell" className="dp-cell dp-out" />;
          const isPicked = day === selected || (!!range && (day === lo || day === hi));
          const between = !!range && !!lo && !!hi && day > lo && day < hi;
          const classes = ['dp-cell', 'dp-day', col === 5 && 'dp-sat', col === 6 && 'dp-sun', day === today && 'dp-today',
            isPicked && 'dp-picked', between && 'dp-between', range && hi && lo !== hi && day === lo && 'dp-start', range && hi && lo !== hi && day === hi && 'dp-end']
            .filter(Boolean).join(' ');
          return <span key={day} role="gridcell" aria-selected={isPicked || between}>
            <button type="button" className={classes} data-day={day} tabIndex={day === focus ? 0 : -1} disabled={!allowed(day)}
              aria-label={`${formatDay(day)}${day === today ? ', 오늘' : ''}`} aria-current={day === today ? 'date' : undefined}
              onMouseEnter={() => onHover?.(day)} onFocus={() => { setFocus(day); onHover?.(day); }} onClick={() => onPick(day)}>
              {parseDay(day).getDate()}
            </button>
          </span>;
        })}
      </div>)}
    </div>
  </div>;
}

/* ---------- A moment: a day, then a time of day ---------- */

/** The times of a day every `step` minutes: '00:00', '00:30', … */
const slotsEvery = (step: number) => Array.from({ length: Math.ceil(1440 / step) },
  (_, i) => `${pad(Math.floor((i * step) / 60))}:${pad((i * step) % 60)}`);

/* ---------- Inside a form: a value, a name, a required check, a reset ---------- */

/**
 * A field may be controlled (value + onChange) or left to itself (defaultValue), like an
 * input. Left to itself it keeps its own value and returns to defaultValue when its form resets.
 */
function useFieldValue(value: string | undefined, defaultValue: string | undefined, onChange?: (value: string) => void) {
  const [own, setOwn] = useState(defaultValue ?? '');
  const controlled = value !== undefined;
  const set = (next: string) => { if (!controlled) setOwn(next); onChange?.(next); };
  return { current: controlled ? value : own, set, reset: () => { if (!controlled) setOwn(defaultValue ?? ''); } };
}

/**
 * What a native input did for its form: submits the value under `name` (also from outside
 * the form, by `form`), stops a submit while a required value is missing - the browser's
 * own message appears under the field - and hears the form being reset.
 */
function FormProxy({ name, form, required, value, message, onReset, onMissing }: {
  name?: string; form?: string; required?: boolean; value: string; message: string;
  onReset: () => void; onMissing: () => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const reset = useRef(onReset);
  reset.current = onReset;
  useEffect(() => {
    const owner = input.current?.form;
    if (!owner) return;
    const heard = () => reset.current();
    owner.addEventListener('reset', heard);
    return () => owner.removeEventListener('reset', heard);
  }, [form]);
  useEffect(() => { input.current?.setCustomValidity(required && !value ? message : ''); }, [required, value, message]);
  if (!name && !required) return null;
  return <input ref={input} className="dp-proxy" name={name} form={form} value={value} onChange={() => {}}
    tabIndex={-1} aria-hidden="true" onInvalid={onMissing} />;
}

interface FormProps {
  /** Submitted under this name, as the native input would have been. */
  name?: string;
  /** The id of the form it belongs to, when it sits outside it. */
  form?: string;
  required?: boolean;
  /** Uncontrolled: the starting value, and what a form reset returns to. */
  defaultValue?: string;
}

interface DateTimeFieldProps extends FormProps {
  id: string;
  /** 'YYYY-MM-DDTHH:mm' or ''. Leave out (with defaultValue) to let the field keep its own. */
  value?: string;
  onChange?: (value: string) => void;
  /** Minutes between the times offered; a time already set is kept even off the step. */
  step?: number;
  min?: string;
  max?: string;
  /** The time a newly picked day starts at, before one is chosen. */
  defaultTime?: string;
  placeholder?: string;
  invalid?: boolean;
  describedBy?: string;
  /** Whether it may be emptied. */
  clearable?: boolean;
  label?: string;
}

export function DateTimeField({ id, value: given, onChange, min, max, defaultTime = '10:00', placeholder = '날짜와 시간을 골라 주세요',
  invalid, describedBy, clearable = true, label = '날짜와 시간 고르기', step = 30, name, form, required, defaultValue }: DateTimeFieldProps) {
  const pop = usePopover();
  const field = useFieldValue(given, defaultValue, onChange);
  const value = field.current;
  const [missing, setMissing] = useState(false);
  useEffect(() => { if (value) setMissing(false); }, [value]);
  const offered = slotsEvery(step);
  const day = value.slice(0, 10);
  const time = value.slice(11, 16);
  const [month, setMonth] = useState(day || min?.slice(0, 10) || dayKey(new Date()));
  const times = useRef<HTMLDivElement>(null);
  // The month is set as it opens, not after: an effect would first paint the month last looked at.
  const toggle = () => { if (!pop.open) setMonth(day || min?.slice(0, 10) || dayKey(new Date())); pop.setOpen(!pop.open); };
  useLayoutEffect(() => {
    if (!pop.open) return;
    const list = times.current; const on = list?.querySelector<HTMLElement>('.dp-time.on') ?? list?.querySelector<HTMLElement>(`[data-time="${defaultTime}"]`);
    if (!list || !on) return;
    // A column on a wide screen, a row on a phone: centre the chosen time either way.
    list.scrollTop = on.offsetTop - list.clientHeight / 2 + on.clientHeight / 2;
    list.scrollLeft = on.offsetLeft - list.clientWidth / 2 + on.clientWidth / 2;
  }, [pop.open, day]); // eslint-disable-line react-hooks/exhaustive-deps

  const fits = (candidate: string) => (!min || candidate >= min) && (!max || candidate <= max);
  const slots = time && !offered.includes(time) ? [...offered, time].sort() : offered;
  function pickDay(next: string) {
    const keep = time || defaultTime;
    let chosen = `${next}T${keep}`;
    // Today with a time already gone: move to the first half hour still allowed.
    if (!fits(chosen)) chosen = slots.map(slot => `${next}T${slot}`).find(fits) ?? chosen;
    field.set(chosen);
  }
  return <div className="dp-field" ref={pop.root} onKeyDown={pop.onKeyDown}>
    <div className={`dp-trigger${invalid || missing ? ' dp-invalid' : ''}${pop.open ? ' dp-active' : ''}`}>
      <button type="button" id={id} ref={pop.trigger} className="dp-trigger-main" aria-haspopup="dialog" aria-expanded={pop.open}
        aria-invalid={invalid || missing || undefined} aria-required={required || undefined} aria-describedby={describedBy}
        onClick={toggle}>
        <span className="dp-icon" aria-hidden="true" />
        {value ? <span className="dp-value">{formatMoment(value)}</span> : <span className="dp-placeholder">{placeholder}</span>}
      </button>
      {clearable && !required && value && <button type="button" className="dp-clear" onClick={() => { field.set(''); pop.trigger.current?.focus(); }} aria-label="지우기">✕</button>}
    </div>
    <FormProxy name={name} form={form} required={required} value={value} message="날짜와 시간을 골라 주세요."
      onReset={field.reset} onMissing={() => setMissing(true)} />
    {pop.open && <Popover label={label} onClose={() => pop.close()}>
      <div className="dp-datetime">
        <Calendar month={month} onMonth={setMonth} selected={day} min={min?.slice(0, 10)} max={max?.slice(0, 10)} onPick={pickDay} autoFocus />
        <div className="dp-times-wrap">
          <span className="dp-times-label">시간</span>
          <div className="dp-times" ref={times} role="listbox" aria-label="시간">
            {slots.map(slot => {
              const candidate = `${day}T${slot}`;
              const ok = !!day && fits(candidate);
              return <button type="button" key={slot} data-time={slot} role="option" aria-selected={slot === time}
                className={slot === time ? 'dp-time on' : 'dp-time'} disabled={!ok} onClick={() => field.set(candidate)}>{formatTime(slot)}</button>;
            })}
          </div>
        </div>
      </div>
      <div className="dp-foot">
        <span className="dp-foot-value">{value ? formatMoment(value) : '날짜를 먼저 골라 주세요'}</span>
        <button type="button" className="dp-done" disabled={!value} onClick={() => pop.close()}>완료</button>
      </div>
    </Popover>}
  </div>;
}

/* ---------- One day ---------- */

interface DateFieldProps extends FormProps {
  id?: string;
  /** 'YYYY-MM-DD' or ''. Leave out (with defaultValue) to let the field keep its own. */
  value?: string;
  onChange?: (value: string) => void;
  min?: string;
  max?: string;
  placeholder?: string;
  invalid?: boolean;
  describedBy?: string;
  /** Whether it may be emptied (never while required). */
  clearable?: boolean;
  /** The calendar's title, and the field's name when no label points at it. */
  label?: string;
  /** For a field with no visible label of its own. */
  ariaLabel?: string;
}

export function DateField({ id, value: given, onChange, min, max, placeholder = '날짜를 골라 주세요', invalid, describedBy,
  clearable = true, label = '날짜 고르기', ariaLabel, name, form, required, defaultValue }: DateFieldProps) {
  const pop = usePopover();
  const fallbackId = useId();
  const field = useFieldValue(given, defaultValue, onChange);
  const value = field.current;
  const [missing, setMissing] = useState(false);
  useEffect(() => { if (value) setMissing(false); }, [value]);
  const [month, setMonth] = useState(value || min || dayKey(new Date()));
  const toggle = () => { if (!pop.open) setMonth(value || min || dayKey(new Date())); pop.setOpen(!pop.open); };
  return <div className="dp-field" ref={pop.root} onKeyDown={pop.onKeyDown}>
    <div className={`dp-trigger${invalid || missing ? ' dp-invalid' : ''}${pop.open ? ' dp-active' : ''}`}>
      <button type="button" id={id ?? fallbackId} ref={pop.trigger} className="dp-trigger-main" aria-haspopup="dialog" aria-expanded={pop.open}
        aria-label={ariaLabel ? `${ariaLabel}${value ? `: ${formatDay(value)}` : ''}` : undefined}
        aria-invalid={invalid || missing || undefined} aria-required={required || undefined} aria-describedby={describedBy}
        onClick={toggle}>
        <span className="dp-icon" aria-hidden="true" />
        {value ? <span className="dp-value">{formatDay(value)}</span> : <span className="dp-placeholder">{placeholder}</span>}
      </button>
      {clearable && !required && value && <button type="button" className="dp-clear" onClick={() => { field.set(''); pop.trigger.current?.focus(); }} aria-label="지우기">✕</button>}
    </div>
    <FormProxy name={name} form={form} required={required} value={value} message="날짜를 골라 주세요."
      onReset={field.reset} onMissing={() => setMissing(true)} />
    {pop.open && <Popover label={label} onClose={() => pop.close()}>
      <Calendar month={month} onMonth={setMonth} selected={value} min={min} max={max} onPick={day => { field.set(day); pop.close(); }} autoFocus />
    </Popover>}
  </div>;
}

/* ---------- A span of days, with quick ranges first ---------- */

export interface RangePreset { label: string; range: () => [string, string] }

/** The usual spans, counted back from today in Korea. */
export const SEOUL_PRESETS: RangePreset[] = [
  { label: '오늘', range: () => { const t = seoulToday(); return [t, t]; } },
  { label: '최근 7일', range: () => { const t = seoulToday(); return [addDays(t, -6), t]; } },
  { label: '최근 30일', range: () => { const t = seoulToday(); return [addDays(t, -29), t]; } },
  { label: '이번 달', range: () => { const t = seoulToday(); return [t.slice(0, 8) + '01', t]; } },
];

interface DateRangeFieldProps {
  id?: string;
  from: string;
  to: string;
  onChange: (from: string, to: string) => void;
  presets?: RangePreset[];
  labelledBy?: string;
  placeholder?: string;
}

export function DateRangeField({ id, from, to, onChange, presets = SEOUL_PRESETS, labelledBy, placeholder = '전체 기간' }: DateRangeFieldProps) {
  const pop = usePopover();
  const fallbackId = useId();
  const [month, setMonth] = useState(from || seoulToday());
  const [draft, setDraft] = useState<[string, string]>([from, to]);
  const [hover, setHover] = useState<string | null>(null);
  // Set as it opens, not after: an effect would first paint the months last looked at.
  const toggle = () => {
    if (!pop.open) {
      setDraft([from, to]); setHover(null);
      const base = parseDay((from || to || seoulToday()).slice(0, 7) + '-01');
      // Show the chosen start on the left; with nothing chosen, end on this month.
      if (!from) base.setMonth(base.getMonth() - 1);
      setMonth(dayKey(base));
    }
    pop.setOpen(!pop.open);
  };

  const nextMonth = (() => { const d = parseDay(month.slice(0, 7) + '-01'); d.setMonth(d.getMonth() + 1); return dayKey(d); })();
  const active = presets.find(preset => { const [a, b] = preset.range(); return a === from && b === to; });
  const summary = !from && !to ? placeholder
    : active ? `${active.label} · ${formatDay(from)} – ${formatDay(to)}`
    : from === to ? formatDay(from)
    : `${from ? formatDay(from) : '처음'} – ${to ? formatDay(to) : '지금'}`;

  function pick(day: string) {
    const [a, b] = draft;
    if (!a || b) { setDraft([day, '']); return; }
    const range: [string, string] = day < a ? [day, a] : [a, day];
    setDraft(range); onChange(...range); pop.close();
  }
  const shown: [string, string] = draft[0] && !draft[1] && hover ? [draft[0], hover] : draft;
  return <div className="dp-field dp-range" ref={pop.root} onKeyDown={pop.onKeyDown}>
    <div className={`dp-trigger${pop.open ? ' dp-active' : ''}`}>
      <button type="button" id={id ?? fallbackId} ref={pop.trigger} className="dp-trigger-main" aria-haspopup="dialog" aria-expanded={pop.open}
        aria-labelledby={labelledBy ? `${labelledBy} ${id ?? fallbackId}` : undefined} onClick={toggle}>
        <span className="dp-icon" aria-hidden="true" />
        <span className={from || to ? 'dp-value' : 'dp-placeholder'}>{summary}</span>
      </button>
      {(from || to) && <button type="button" className="dp-clear" onClick={() => { onChange('', ''); pop.trigger.current?.focus(); }} aria-label="기간 지우기">✕</button>}
    </div>
    {pop.open && <Popover label="기간 고르기" onClose={() => pop.close()} wide>
      <div className="dp-presets" role="group" aria-label="빠른 선택">
        {presets.map(preset => <button type="button" key={preset.label} className={active === preset ? 'dp-chip on' : 'dp-chip'} aria-pressed={active === preset}
          onClick={() => { onChange(...preset.range()); pop.close(); }}>{preset.label}</button>)}
        <button type="button" className={!from && !to ? 'dp-chip on' : 'dp-chip'} aria-pressed={!from && !to} onClick={() => { onChange('', ''); pop.close(); }}>전체</button>
      </div>
      <div className="dp-months">
        <Calendar key={month} month={month} onMonth={setMonth} range={shown} onHover={draft[0] && !draft[1] ? setHover : undefined} onPick={pick} arrows="prev" autoFocus />
        <Calendar key={nextMonth} month={nextMonth} onMonth={next => setMonth(dayKey(new Date(parseDay(next).setMonth(parseDay(next).getMonth() - 1))))}
          range={shown} onHover={draft[0] && !draft[1] ? setHover : undefined} onPick={pick} arrows="next" />
      </div>
      <div className="dp-foot">
        <span className="dp-foot-value">{draft[0] && !draft[1] ? `${formatDay(draft[0])} – 끝나는 날을 골라 주세요` : '시작일과 종료일을 차례로 눌러 주세요'}</span>
      </div>
    </Popover>}
  </div>;
}
