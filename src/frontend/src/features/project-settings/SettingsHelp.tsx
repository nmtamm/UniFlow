import { useState } from 'react';
import * as Tooltip from '@radix-ui/react-tooltip';

export function SettingsHelp({ title, items }: { title: string; items: readonly string[] }) {
  const [open, setOpen] = useState(false);

  return (
    <Tooltip.Root open={open} onOpenChange={setOpen}>
      <Tooltip.Trigger
        type="button"
        className="settings-help-trigger"
        aria-label={`Help for ${title}`}
        onClick={(event) => {
          // Radix opens on hover and keyboard focus. A tap also opens the help.
          event.preventDefault();
          setOpen(true);
        }}
      >
        ?
      </Tooltip.Trigger>
      <Tooltip.Portal>
        <Tooltip.Content
          className="settings-help-content"
          side="bottom"
          align="start"
          sideOffset={5}
          collisionPadding={12}
        >
          <ul>
            {items.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </Tooltip.Content>
      </Tooltip.Portal>
    </Tooltip.Root>
  );
}
