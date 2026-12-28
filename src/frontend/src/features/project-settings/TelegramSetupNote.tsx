import { useId } from 'react';
import { Icon } from '@/components/ui';

/** What a manager has to switch on inside Telegram before the automations can use topics. */
export function TelegramSetupNote() {
  const titleId = useId();

  return (
    <div className="telegram-setup" role="note" aria-labelledby={titleId}>
      <div className="telegram-setup-head">
        <Icon name="send" size={16} />
        <h3 id={titleId}>Telegram Setup</h3>
        <p>Topic permissions required</p>
      </div>
      <ol className="telegram-setup-steps">
        <li>
          <p>
            Promote the bot to <strong>Admin</strong> with <strong>Manage topics</strong> enabled.
          </p>
          <MenuPath stops={['Group Settings', 'Administrators', 'Add Admin']} />
        </li>
        <li>
          <p>
            Turn on <strong>Topics</strong> for the group and save.
          </p>
          <MenuPath stops={['Group Settings', 'Edit', 'Topics']} />
        </li>
      </ol>
    </div>
  );
}

/** Menus to open in order. The last is where the change is made. */
function MenuPath({ stops }: { stops: readonly string[] }) {
  return (
    <ol className="telegram-setup-path">
      {stops.map((stop, index) => (
        <li key={stop}>
          {stop}
          {index < stops.length - 1 && <Icon name="chevronRight" size={13} />}
        </li>
      ))}
    </ol>
  );
}
