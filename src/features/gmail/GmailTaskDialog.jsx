import { useRef, useState } from 'react';
import { createTask, createTaskId } from '../../services/taskService.js';
import { Button } from '../../components/ui/Button.jsx';
import { Dialog } from '../../components/ui/Dialog.jsx';
import { FormField } from '../../components/ui/FormField.jsx';
import { createGmailTaskPayload } from './gmailTaskDraft.js';

export function GmailTaskDialog({ message, onClose, onSaved }) {
  const [title, setTitle] = useState(() => (message.subject || '').slice(0, 120));
  const [description, setDescription] = useState(() => ('From: ' + (message.sender || 'Gmail') + '\nOriginal Gmail message: ' + (message.gmailUrl || '')).slice(0, 2000));
  const [priority, setPriority] = useState('normal'), [date, setDate] = useState(''), [time, setTime] = useState('');
  const [saving, setSaving] = useState(false), [error, setError] = useState(''), [attempt, setAttempt] = useState(null);
  const busy = useRef(false);

  async function save(payload) {
    if (busy.current) return;
    busy.current = true; setSaving(true); setError('');
    try {
      await createTask(payload);
      onSaved?.();
      onClose();
    } catch (problem) {
      setError(problem?.message || 'Task save could not be confirmed. Retry with the same details.');
    } finally { busy.current = false; setSaving(false); }
  }

  async function submit(event) {
    event.preventDefault();
    if (attempt) return;
    try {
      const payload = createGmailTaskPayload({ id: createTaskId(), title, description, priority, date, time });
      setAttempt(payload);
      await save(payload);
    } catch (problem) { setError(problem?.message || 'Check the task details and try again.'); }
  }

  return <Dialog open={Boolean(message)} onClose={saving ? undefined : onClose} labelledBy="gmail-task-heading" className="quick-capture-dialog gmail-task-dialog">
    <form onSubmit={submit} noValidate>
      <p className="today-card-eyebrow">From Gmail</p><h2 id="gmail-task-heading">Create task</h2>
      {attempt ? <fieldset disabled><FormField label="Task title" htmlFor="gmail-task-title"><input id="gmail-task-title" className="ui-control" value={attempt.title} readOnly/></FormField><FormField label="Description" htmlFor="gmail-task-description"><textarea id="gmail-task-description" className="ui-control" value={attempt.description} readOnly/></FormField><p className="gmail-task-source">Retry uses the original submission and task ID to avoid duplicates.</p></fieldset> : <>
        <FormField label="Task title" htmlFor="gmail-task-title"><input id="gmail-task-title" className="ui-control" autoFocus maxLength={120} value={title} onChange={event => setTitle(event.target.value)}/></FormField>
        <FormField label="Description" htmlFor="gmail-task-description" help="The original Gmail link is included so you can reopen the message."><textarea id="gmail-task-description" className="ui-control" maxLength={2000} value={description} onChange={event => setDescription(event.target.value)}/></FormField>
        <FormField label="Priority" htmlFor="gmail-task-priority"><select id="gmail-task-priority" className="ui-control" value={priority} onChange={event => setPriority(event.target.value)}><option value="low">Low</option><option value="normal">Normal</option><option value="high">High</option></select></FormField>
        <div className="gmail-task-datetime"><FormField label="Date (optional)" htmlFor="gmail-task-date"><input id="gmail-task-date" className="ui-control" type="date" value={date} onChange={event => setDate(event.target.value)}/></FormField><FormField label="Time (optional)" htmlFor="gmail-task-time"><input id="gmail-task-time" className="ui-control" type="time" value={time} onChange={event => setTime(event.target.value)}/></FormField></div>
        <p className="gmail-task-source">Due time uses your device's local timezone. CBoard will not change the Gmail message.</p>
      </>}
      {error && <p role="alert" className="gmail-error">{error}</p>}
      <div className="gmail-actions">{attempt && <Button type="button" disabled={saving} onClick={() => save(attempt)}>{saving ? 'Saving…' : 'Retry save'}</Button>}<Button variant="primary" type={attempt ? 'button' : 'submit'} disabled={saving}>{saving ? 'Saving…' : attempt ? 'Save task' : 'Create task'}</Button><Button type="button" disabled={saving} onClick={onClose}>Cancel</Button></div>
    </form>
  </Dialog>;
}
