import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent, RefObject } from 'react';
import { cn } from '@/utils/cn';
import { monthGrid, monthName, toIsoDate, today } from '@/utils/date';
import { Icon } from './Icon';

export interface DateTimePickerProps {
  /** 'YYYY-MM-DD' in date mode, 'YYYY-MM-DDTHH:mm' in datetime mode ('' = empty). */
  value: string;
  onChange: (value: string) => void;
  /** 'date' selects to the day, 'datetime' selects to the hour and minute. */
  mode?: 'date' | 'datetime';
  /** Accessible name; ignored when a <label htmlFor={id}> points at the trigger. */
  label?: string;
  id?: string;
  placeholder?: string;
  disabled?: boolean;
  /** Plays an error shake + red border animation on the picker. */
  shaking?: boolean;
  className?: string;
  /** Keep the calendar and its actions inside a scrollable form. */
  boundaryRef?: RefObject<HTMLElement | null>;
}

const WEEKDAYS = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'];
const HOURS = Array.from({ length: 24 }, (_, i) => i);
const MINUTES = Array.from({ length: 60 }, (_, i) => i);
const pad = (n: number) => String(n).padStart(2, '0');

function splitValue(value: string): { date: string; hour: number; minute: number } {
  const [date = '', time = ''] = value.split('T');
  const [h, m] = time.split(':').map(Number);
  return {
    date: /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : '',
    hour: Number.isFinite(h) ? h : 23,
    minute: Number.isFinite(m) ? m : 59,
  };
}

function shiftDate(iso: string, days: number): string {
  const [y, m, d] = iso.split('-').map(Number);
  return toIsoDate(new Date(y, m - 1, d + days));
}

function displayValue(value: string, mode: 'date' | 'datetime'): string {
  const { date, hour, minute } = splitValue(value);
  if (!date) return '';
  const [y, m, d] = date.split('-').map(Number);
  const text = `${monthName(m - 1).slice(0, 3)} ${d}, ${y}`;
  return mode === 'datetime' ? `${text}, ${pad(hour)}:${pad(minute)}` : text;
}

/**
 * App-themed date / date-time picker. Replaces the native browser calendar so the pop-up matches
 * the UniFlow theme and always renders in English.
 */
export function DateTimePicker({
  value,
  onChange,
  mode = 'date',
  label,
  id,
  placeholder,
  disabled = false,
  shaking = false,
  className,
  boundaryRef,
}: DateTimePickerProps) {
  const autoId = useId();
  const triggerId = id ?? autoId;
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [openUp, setOpenUp] = useState(false);

  // Date-time mode edits a draft; it is committed (and validated by the parent) only on Done.
  const [draft, setDraft] = useState(value);
  const parsed = splitValue(mode === 'datetime' && open ? draft : value);
  const todayIso = today();
  const anchor = parsed.date || todayIso;
  const [view, setView] = useState(() => {
    const [y, m] = anchor.split('-').map(Number);
    return { year: y, month: m - 1 };
  });
  const [focusDate, setFocusDate] = useState(anchor);

  const cells = useMemo(() => monthGrid(view.year, view.month), [view]);

  const emit = (date: string, hour: number, minute: number) => {
    if (mode === 'datetime') setDraft(`${date}T${pad(hour)}:${pad(minute)}`);
    else onChange(date);
  };

  const openPopover = () => {
    if (disabled) return;
    setDraft(value);
    const [y, m] = anchor.split('-').map(Number);
    setView({ year: y, month: m - 1 });
    setFocusDate(anchor);
    const rect = triggerRef.current?.getBoundingClientRect();
    const needed = mode === 'datetime' ? 400 : 330;
    setOpenUp(Boolean(!boundaryRef && rect && window.innerHeight - rect.bottom < needed && rect.top > needed));
    setOpen(true);
  };

  const close = (returnFocus = true) => {
    setOpen(false);
    if (returnFocus) triggerRef.current?.focus();
  };

  useLayoutEffect(() => {
    const boundary = boundaryRef?.current;
    const root = rootRef.current;
    const popover = popoverRef.current;
    if (!open || !boundary || !root || !popover) return;

    const position = () => {
      const bounds = boundary.getBoundingClientRect();
      const anchor = root.getBoundingClientRect();
      const gap = 6;
      const top = Math.max(0, bounds.top) + gap;
      const bottom = Math.min(window.innerHeight, bounds.top + boundary.clientHeight) - gap;
      const left = Math.max(0, bounds.left) + gap;
      const right = Math.min(window.innerWidth, bounds.left + boundary.clientWidth) - gap;
      if (bottom <= top || right <= left) return;

      popover.style.maxHeight = `${bottom - top}px`;
      popover.style.maxWidth = `${right - left}px`;
      const height = popover.offsetHeight;
      const below = bottom - anchor.bottom - gap;
      const above = anchor.top - gap - top;
      const placeAbove = below < height && above >= height;
      const x = Math.max(left, Math.min(anchor.left, right - popover.offsetWidth));
      popover.style.top = `${placeAbove ? -height - gap : anchor.height + gap}px`;
      popover.style.left = `${x - anchor.left}px`;

      // Keep the picker attached to its field and scroll only the form.
      if (!placeAbove && below < height) {
        boundary.scrollTop += Math.ceil(height - below);
      }
    };
    position();
    const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(position) : null;
    observer?.observe(boundary);
    observer?.observe(popover);
    observer?.observe(root);
    window.addEventListener('resize', position);
    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', position);
    };
  }, [open, boundaryRef]);

  // Close on outside click.
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [open]);

  // Move focus to the active day when the popover opens or the roving focus changes.
  useEffect(() => {
    if (!open) return;
    gridRef.current?.querySelector<HTMLButtonElement>('button[tabindex="0"]')?.focus();
  }, [open, focusDate, view]);

  // Scroll the selected hour / minute into view on open.
  useEffect(() => {
    if (!open || mode !== 'datetime') return;
    rootRef.current?.querySelectorAll<HTMLElement>('.dtp-time-opt.selected').forEach((el) => {
      const col = el.parentElement;
      if (col) col.scrollTop = el.offsetTop - col.clientHeight / 2 + el.clientHeight / 2;
    });
  }, [open, mode]);

  const goMonth = (delta: number) =>
    setView((v) => {
      const d = new Date(v.year, v.month + delta, 1);
      return { year: d.getFullYear(), month: d.getMonth() };
    });

  const moveFocus = (days: number) => {
    const next = shiftDate(focusDate, days);
    const [y, m] = next.split('-').map(Number);
    setFocusDate(next);
    setView({ year: y, month: m - 1 });
  };

  const onGridKey = (e: KeyboardEvent) => {
    const steps: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };
    if (e.key in steps) {
      e.preventDefault();
      moveFocus(steps[e.key]);
    } else if (e.key === 'PageUp' || e.key === 'PageDown') {
      e.preventDefault();
      const d = new Date(
        Number(focusDate.slice(0, 4)),
        Number(focusDate.slice(5, 7)) - 1 + (e.key === 'PageUp' ? -1 : 1),
        Number(focusDate.slice(8, 10)),
      );
      const next = toIsoDate(d);
      setFocusDate(next);
      setView({ year: d.getFullYear(), month: d.getMonth() });
    }
  };

  const pickDate = (date: string) => {
    emit(date, parsed.hour, parsed.minute);
    if (mode === 'date') close();
    else setFocusDate(date);
  };

  const text = displayValue(value, mode);
  const empty = placeholder ?? (mode === 'datetime' ? 'Select date and time' : 'Select date');

  return (
    <div
      ref={rootRef}
      className={cn('dtp', shaking && 'dtp-shaking', className)}
      data-dtp-open={open ? '' : undefined}
      onKeyDown={(e) => {
        if (e.key === 'Escape' && open) {
          e.stopPropagation();
          close();
        }
      }}
    >
      <button
        ref={triggerRef}
        id={triggerId}
        type="button"
        disabled={disabled}
        className={cn('dtp-trigger', !text && 'is-empty')}
        aria-label={label}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => (open ? close(false) : openPopover())}
      >
        <Icon name="calendar" size={14} />
        <span>{text || empty}</span>
      </button>

      {open && (
        <div
          ref={popoverRef}
          className={cn('dtp-popover', openUp && 'dtp-up', boundaryRef && 'dtp-bounded')}
          role="dialog"
          aria-label={label ?? 'Choose date'}
        >
          <div className="dtp-body">
            <div className="dtp-cal">
              <div className="dtp-head">
                <button
                  type="button"
                  className="dtp-nav"
                  aria-label="Previous month"
                  onClick={() => goMonth(-1)}
                >
                  <Icon name="chevronLeft" size={16} />
                </button>
                <div className="dtp-title" aria-live="polite">
                  {monthName(view.month)} {view.year}
                </div>
                <button
                  type="button"
                  className="dtp-nav"
                  aria-label="Next month"
                  onClick={() => goMonth(1)}
                >
                  <Icon name="chevronRight" size={16} />
                </button>
              </div>
              <div className="dtp-weekdays" aria-hidden="true">
                {WEEKDAYS.map((w) => (
                  <span key={w}>{w}</span>
                ))}
              </div>
              <div className="dtp-grid" ref={gridRef} onKeyDown={onGridKey}>
                {cells.map((c) => {
                  const selected = c.date === parsed.date;
                  return (
                    <button
                      key={c.date}
                      type="button"
                      tabIndex={c.date === focusDate ? 0 : -1}
                      aria-label={displayValue(c.date, 'date')}
                      aria-pressed={selected}
                      className={cn(
                        'dtp-day',
                        !c.inMonth && 'outside',
                        c.date === todayIso && 'today',
                        selected && 'selected',
                      )}
                      onClick={() => pickDate(c.date)}
                    >
                      {c.day}
                    </button>
                  );
                })}
              </div>
            </div>

            {mode === 'datetime' && (
              <div className="dtp-time" aria-label="Time">
                <div className="dtp-time-label">
                  <Icon name="clock" size={12} /> Time
                </div>
                <div className="dtp-time-cols">
                  <div className="dtp-time-col" role="listbox" aria-label="Hour">
                    {HOURS.map((h) => (
                      <button
                        key={h}
                        type="button"
                        role="option"
                        aria-selected={h === parsed.hour}
                        className={cn('dtp-time-opt', h === parsed.hour && 'selected')}
                        onClick={() => emit(parsed.date || todayIso, h, parsed.minute)}
                      >
                        {pad(h)}
                      </button>
                    ))}
                  </div>
                  <div className="dtp-time-col" role="listbox" aria-label="Minute">
                    {MINUTES.map((m) => (
                      <button
                        key={m}
                        type="button"
                        role="option"
                        aria-selected={m === parsed.minute}
                        className={cn('dtp-time-opt', m === parsed.minute && 'selected')}
                        onClick={() => emit(parsed.date || todayIso, parsed.hour, m)}
                      >
                        {pad(m)}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </div>

          <div className="dtp-footer">
            <button
              type="button"
              className="dtp-link"
              onClick={() => {
                const now = new Date();
                emit(todayIso, now.getHours(), now.getMinutes());
                if (mode === 'date') close();
                else {
                  setFocusDate(todayIso);
                  setView({ year: now.getFullYear(), month: now.getMonth() });
                }
              }}
            >
              {mode === 'datetime' ? 'Now' : 'Today'}
            </button>
            {mode === 'datetime' && (
              <button type="button" className="dtp-done" onClick={() => {
                  if (draft) onChange(draft);
                  close();
                }}>
                Done
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
