import { within } from '@testing-library/react';
import type { UserEvent } from '@testing-library/user-event';

const MONTHS = ['January','February','March','April','May','June','July','August','September','October','November','December'];

/** Drives the app DateTimePicker through its UI: 'YYYY-MM-DD' or 'YYYY-MM-DDTHH:mm'. */
export async function pickDateTime(user: UserEvent, trigger: HTMLElement, value: string) {
  const [date, time] = value.split('T');
  const [y, m, d] = date.split('-').map(Number);
  await user.click(trigger);
  const pop = within(document.querySelector('.dtp-popover') as HTMLElement);
  const title = () => (document.querySelector('.dtp-title') as HTMLElement).textContent;
  const wanted = `${MONTHS[m - 1]} ${y}`;
  for (let i = 0; i < 48 && title() !== wanted; i++) {
    const [cy, cm] = [Number(title()!.split(' ')[1]), MONTHS.indexOf(title()!.split(' ')[0])];
    await user.click(pop.getByRole('button', { name: cy * 12 + cm < y * 12 + m - 1 ? 'Next month' : 'Previous month' }));
  }
  await user.click(pop.getByRole('button', { name: `${MONTHS[m - 1].slice(0, 3)} ${d}, ${y}` }));
  if (time) {
    const [h, min] = time.split(':');
    await user.click(within(pop.getByRole('listbox', { name: 'Hour' })).getByRole('option', { name: h }));
    await user.click(within(pop.getByRole('listbox', { name: 'Minute' })).getByRole('option', { name: min }));
    await user.click(pop.getByRole('button', { name: 'Done' }));
  }
}

