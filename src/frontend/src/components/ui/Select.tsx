import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown, Plus } from 'lucide-react';
import { cn } from '@/utils/cn';

export interface SelectOption {
  value: string;
  label: string;
  disabled?: boolean;
}

export interface SelectFooterAction {
  label: string;
  onSelect: () => void;
}

export interface SelectProps {
  id?: string;
  value: string;
  onValueChange: (value: string) => void;
  options: SelectOption[];
  placeholder?: string;
  disabled?: boolean;
  required?: boolean;
  size?: 'sm' | 'md';
  ariaLabel?: string;
  ariaLabelledBy?: string;
  /** Id of a hint element describing the field, e.g. why it is locked. */
  ariaDescribedBy?: string;
  className?: string;
  contentClassName?: string;
  footerAction?: SelectFooterAction;
}

interface MenuPosition {
  top: number;
  left: number;
  minWidth: number;
  maxHeight: number;
  placement: 'bottom' | 'top';
}

const MENU_OFFSET = 6;
const MAX_LIST_HEIGHT = 220;

/**
 * Non-modal accessible clay select dropdown.
 * Uses a portal anchored to the trigger without locking page scroll.
 */
export function Select({
  id,
  value,
  onValueChange,
  options,
  placeholder = 'Select an option',
  disabled = false,
  required,
  size = 'md',
  ariaLabel,
  contentClassName,
  ariaLabelledBy,
  ariaDescribedBy,
  className,
  footerAction,
}: SelectProps) {
  const [open, setOpen] = useState(false);
  const [highlightedIndex, setHighlightedIndex] = useState(-1);
  const [menuPos, setMenuPos] = useState<MenuPosition | null>(null);

  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const contentRef = useRef<HTMLDivElement | null>(null);
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const listboxId = useId();

  const selectedOption = options.find((opt) => opt.value === value);

  const findNextEnabledIndex = useCallback(
    (startIndex: number, step: 1 | -1) => {
      if (options.length === 0) return -1;
      for (let i = 0; i < options.length; i += 1) {
        const idx = (startIndex + step * (i + 1) + options.length) % options.length;
        if (!options[idx]?.disabled) return idx;
      }
      return -1;
    },
    [options],
  );

  const updatePosition = useCallback(() => {
    const trigger = triggerRef.current;
    if (!trigger) return;
    const rect = trigger.getBoundingClientRect();

    // Close automatically if the trigger scrolls completely out of the viewport.
    if (rect.bottom < 0 || rect.top > window.innerHeight) {
      setOpen(false);
      return;
    }

    // Use the full list height even if the previous position constrained the menu.
    const viewport = viewportRef.current;
    const chromeHeight = (contentRef.current?.offsetHeight ?? 0) - (viewport?.offsetHeight ?? 0);
    const menuHeight = chromeHeight + Math.min(viewport?.scrollHeight ?? MAX_LIST_HEIGHT, MAX_LIST_HEIGHT);
    const spaceBelow = window.innerHeight - rect.bottom - MENU_OFFSET - 8;
    const spaceAbove = rect.top - MENU_OFFSET - 8;
    const placement: 'bottom' | 'top' =
      spaceBelow < menuHeight && spaceAbove > spaceBelow ? 'top' : 'bottom';

    const top =
      placement === 'top'
        ? Math.max(8, rect.top - menuHeight - MENU_OFFSET)
        : rect.bottom + MENU_OFFSET;

    const maxMenuWidth = Math.min(360, window.innerWidth - 24);
    const minWidth = Math.min(rect.width, maxMenuWidth);
    const left = Math.max(12, Math.min(rect.left, window.innerWidth - minWidth - 12));

    const maxHeight = Math.max(0, placement === 'top' ? spaceAbove : spaceBelow);
    setMenuPos({ top, left, minWidth, maxHeight, placement });
  }, []);

  useLayoutEffect(() => {
    if (!open) return;
    updatePosition();
  }, [open, updatePosition]);

  useEffect(() => {
    if (!open) return;

    const handlePointerDown = (event: MouseEvent) => {
      const target = event.target as Node | null;
      if (!target) return;
      if (triggerRef.current?.contains(target) || contentRef.current?.contains(target)) {
        return;
      }
      setOpen(false);
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        setOpen(false);
        triggerRef.current?.focus();
      }
    };

    const handleScrollOrResize = (event: Event) => {
      if (event.type === 'scroll' && contentRef.current?.contains(event.target as Node)) {
        return;
      }
      updatePosition();
    };

    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    window.addEventListener('scroll', handleScrollOrResize, true);
    window.addEventListener('resize', handleScrollOrResize);

    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('scroll', handleScrollOrResize, true);
      window.removeEventListener('resize', handleScrollOrResize);
    };
  }, [open, updatePosition]);

  const openMenu = () => {
    if (disabled) return;
    const currentIdx = options.findIndex((opt) => opt.value === value && !opt.disabled);
    const initialIdx = currentIdx >= 0 ? currentIdx : findNextEnabledIndex(-1, 1);
    setHighlightedIndex(initialIdx);
    setOpen(true);
  };

  const selectOption = (option: SelectOption) => {
    if (option.disabled) return;
    onValueChange(option.value);
    setOpen(false);
    triggerRef.current?.focus();
  };

  const handleTriggerKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>) => {
    if (disabled) return;
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      if (!open) {
        openMenu();
      } else {
        setHighlightedIndex((prev) => findNextEnabledIndex(prev, 1));
      }
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      if (!open) {
        openMenu();
      } else {
        setHighlightedIndex((prev) => findNextEnabledIndex(prev < 0 ? 0 : prev, -1));
      }
    } else if (event.key === 'Home' && open) {
      event.preventDefault();
      setHighlightedIndex(findNextEnabledIndex(-1, 1));
    } else if (event.key === 'End' && open) {
      event.preventDefault();
      setHighlightedIndex(findNextEnabledIndex(0, -1));
    } else if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      if (!open) {
        openMenu();
      } else if (highlightedIndex >= 0 && options[highlightedIndex]) {
        selectOption(options[highlightedIndex]);
      }
    } else if (event.key === 'Tab' && open) {
      setOpen(false);
    }
  };

  return (
    <>
      <button
        ref={triggerRef}
        id={id}
        type="button"
        role="combobox"
        aria-expanded={open}
        aria-haspopup="listbox"
        aria-controls={open ? listboxId : undefined}
        aria-label={ariaLabel}
        aria-labelledby={ariaLabelledBy}
        aria-describedby={ariaDescribedBy}
        aria-required={required}
        disabled={disabled}
        data-state={open ? 'open' : 'closed'}
        data-placeholder={selectedOption ? undefined : ''}
        className={cn('ui-select-trigger', size === 'sm' && 'ui-select-trigger-sm', className)}
        onClick={() => (open ? setOpen(false) : openMenu())}
        onKeyDown={handleTriggerKeyDown}
      >
        <span className="ui-select-value">{selectedOption ? selectedOption.label : placeholder}</span>
        <span className="ui-select-chevron" aria-hidden="true">
          <ChevronDown size={15} />
        </span>
      </button>

      {open &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={contentRef}
            id={listboxId}
            role="listbox"
            aria-label={ariaLabel}
            data-state="open"
            data-side={menuPos?.placement ?? 'bottom'}
            className={cn('ui-select-content', contentClassName)}
            style={
              menuPos
                ? {
                    position: 'fixed',
                    top: menuPos.top,
                    left: menuPos.left,
                    minWidth: menuPos.minWidth,
                    maxHeight: menuPos.maxHeight,
                  }
                : { position: 'fixed', visibility: 'hidden' }
            }
          >
            <div ref={viewportRef} className="ui-select-viewport" style={{ maxHeight: MAX_LIST_HEIGHT }}>
              {options.map((option, index) => {
                const isSelected = option.value === value;
                const isHighlighted = index === highlightedIndex;
                return (
                  <div
                    key={option.value}
                    role="option"
                    aria-selected={isSelected}
                    aria-disabled={option.disabled || undefined}
                    data-state={isSelected ? 'checked' : 'unchecked'}
                    data-highlighted={isHighlighted ? '' : undefined}
                    data-disabled={option.disabled ? '' : undefined}
                    className="ui-select-item"
                    onMouseEnter={() => {
                      if (!option.disabled) setHighlightedIndex(index);
                    }}
                    onMouseDown={(event) => {
                      // Prevent trigger blur before selection completes.
                      event.preventDefault();
                    }}
                    onClick={() => selectOption(option)}
                  >
                    <span>{option.label}</span>
                    {isSelected && (
                      <span className="ui-select-indicator" aria-hidden="true">
                        <Check size={14} />
                      </span>
                    )}
                  </div>
                );
              })}
            </div>

            {footerAction && (
              <div className="ui-select-footer">
                <button
                  type="button"
                  className="ui-select-footer-btn"
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => {
                    setOpen(false);
                    footerAction.onSelect();
                  }}
                >
                  <Plus size={14} aria-hidden="true" />
                  <span>{footerAction.label}</span>
                </button>
              </div>
            )}
          </div>,
          document.body,
        )}
    </>
  );
}
