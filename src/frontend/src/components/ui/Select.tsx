import { useState } from 'react';
import * as SelectPrimitive from '@radix-ui/react-select';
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

/** Clay-themed accessible select dropdown with optional bottom action (e.g. "+ New purpose"). */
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

  return (
    <SelectPrimitive.Root
      open={open}
      onOpenChange={setOpen}
      value={value}
      onValueChange={onValueChange}
      disabled={disabled}
      required={required}
    >
      <SelectPrimitive.Trigger
        id={id}
        aria-label={ariaLabel}
        aria-labelledby={ariaLabelledBy}
        aria-describedby={ariaDescribedBy}
        className={cn('ui-select-trigger', size === 'sm' && 'ui-select-trigger-sm', className)}
      >
        <span className="ui-select-value">
          <SelectPrimitive.Value placeholder={placeholder} />
        </span>
        <SelectPrimitive.Icon className="ui-select-chevron" aria-hidden="true">
          <ChevronDown size={15} />
        </SelectPrimitive.Icon>
      </SelectPrimitive.Trigger>

      <SelectPrimitive.Portal>
        <SelectPrimitive.Content
          className={cn('ui-select-content', contentClassName)}
          position="popper"
          sideOffset={6}
          align="start"
        >
          <SelectPrimitive.Viewport className="ui-select-viewport">
            {options.map((option) => (
              <SelectPrimitive.Item
                key={option.value}
                value={option.value}
                disabled={option.disabled}
                className="ui-select-item"
              >
                <SelectPrimitive.ItemText>{option.label}</SelectPrimitive.ItemText>
                <SelectPrimitive.ItemIndicator className="ui-select-indicator">
                  <Check size={14} />
                </SelectPrimitive.ItemIndicator>
              </SelectPrimitive.Item>
            ))}
          </SelectPrimitive.Viewport>

          {footerAction && (
            <div className="ui-select-footer">
              <button
                type="button"
                className="ui-select-footer-btn"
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
        </SelectPrimitive.Content>
      </SelectPrimitive.Portal>
    </SelectPrimitive.Root>
  );
}
