// import { useState, type SubmitEvent } from 'react';
// import { Modal } from '@/components/modals';
// import { Button } from '@/components/ui';
// import { useProjectScope } from '@/hooks/useProjectScope';
// import { useRole } from '@/hooks/useRole';
// import { useToast } from '@/hooks/useToast';
// import {
//   cadenceLabel,
//   DEFAULT_INTERVAL_MINUTES,
//   MAX_INTERVAL_MINUTES,
//   MIN_INTERVAL_MINUTES,
//   reminderError,
// } from '@/services/api/reminders';
// import { useReminderSettings, useUpdateReminderSettings } from './useNotifications';

// /** Managers only: how often this project re-reminds whoever a task is waiting on. */
// export function ReminderSettingsButton() {
//   const { isManager, member } = useRole();
//   const { scope, isAll } = useProjectScope(member.id);
//   const [open, setOpen] = useState(false);
//   const projectId = isAll ? undefined : Number(scope);
//   // The cadence belongs to one project, so it needs one in scope rather than "All projects".
//   if (!isManager || projectId === undefined) return null;
//   return (
//     <>
//       <Button size="xs" block variant="ghost" icon="sliders" onClick={() => setOpen(true)}>
//         Reminder cadence
//       </Button>
//       {open && <ReminderSettingsModal projectId={projectId} onClose={() => setOpen(false)} />}
//     </>
//   );
// }

// function ReminderSettingsModal({ projectId, onClose }: { projectId: number; onClose: () => void }) {
//   const showToast = useToast();
//   const { data, isLoading, error: loadError } = useReminderSettings(projectId);
//   const save = useUpdateReminderSettings(projectId);
//   const [minutes, setMinutes] = useState<string | null>(null);

//   const stored = data?.intervalMinutes ?? DEFAULT_INTERVAL_MINUTES;
//   const value = minutes ?? String(stored);
//   const parsed = Number(value);
//   const invalid =
//     value === '' ||
//     !Number.isInteger(parsed) ||
//     parsed < MIN_INTERVAL_MINUTES ||
//     parsed > MAX_INTERVAL_MINUTES
//       ? `Enter a whole number of minutes between ${MIN_INTERVAL_MINUTES} and ${MAX_INTERVAL_MINUTES}.`
//       : null;

//   const submit = (event: SubmitEvent) => {
//     event.preventDefault();
//     if (invalid) return;
//     save.mutate(parsed, {
//       onSuccess: () => {
//         showToast('Reminder cadence saved.', 'success');
//         onClose();
//       },
//     });
//   };

//   return (
//     <Modal
//       open
//       onClose={onClose}
//       icon="sliders"
//       maxWidth={420}
//       title="Reminder cadence"
//       footer={
//         <>
//           <Button variant="ghost" onClick={onClose}>
//             Cancel
//           </Button>
//           <Button
//             variant="primary"
//             type="submit"
//             form="reminder-settings-form"
//             disabled={save.isPending || isLoading || Boolean(invalid)}
//           >
//             {save.isPending ? 'Saving…' : 'Save cadence'}
//           </Button>
//         </>
//       }
//     >
//       <form id="reminder-settings-form" className="settings-form" onSubmit={submit} noValidate>
//         <p className="settings-note">
//           How long this project waits before reminding again — the member while a task is still
//           theirs, and you while it waits for your review. The cadence is the same for everyone in
//           the project.
//         </p>
//         <div className="settings-field">
//           <label htmlFor="reminder-interval">Time between two reminders</label>
//           <div className="settings-input">
//             <input
//               id="reminder-interval"
//               type="number"
//               inputMode="numeric"
//               min={MIN_INTERVAL_MINUTES}
//               max={MAX_INTERVAL_MINUTES}
//               step={1}
//               value={value}
//               aria-invalid={Boolean(invalid)}
//               aria-describedby={invalid ? 'reminder-interval-error' : 'reminder-interval-hint'}
//               onChange={(e) => setMinutes(e.target.value)}
//             />
//             <span>minutes</span>
//           </div>
//           {invalid ? (
//             <p id="reminder-interval-error" className="is-error">
//               {invalid}
//             </p>
//           ) : (
//             <p id="reminder-interval-hint" className="text-muted">
//               {cadenceLabel(parsed)}
//               {parsed === DEFAULT_INTERVAL_MINUTES && ' (the default)'}
//             </p>
//           )}
//         </div>

//         {loadError && (
//           <div className="form-error">
//             {reminderError(loadError, 'Could not load the cadence.')}
//           </div>
//         )}
//         {save.error && (
//           <div className="form-error">
//             {reminderError(save.error, 'Could not save the cadence.')}
//           </div>
//         )}
//       </form>
//     </Modal>
//   );
// }
