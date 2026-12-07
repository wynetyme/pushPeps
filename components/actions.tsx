'use client';
import { useEffect, useRef, useState } from 'react';
import { AlertCircle, Check, ClipboardList, LoaderCircle, X } from 'lucide-react';
import {
  Addition,
  Availability,
  Product,
  Profile,
  Snapshot,
  Task,
  statusLabels,
  taskLabels,
} from '@/lib/types';
import { wholeNumber } from '@/lib/validation';
import { api } from '@/lib/data';
import { dateTime, Status } from './workspace';
export type DialogState = {
  kind:
    | 'add'
    | 'product'
    | 'stock'
    | 'correct'
    | 'newtask'
    | 'task'
    | 'announcement'
    | 'invite'
    | 'employee';
  item?: Product | Addition | Task | Profile;
};
export function Modal({
  title,
  subtitle,
  children,
  onClose,
  locked = false,
}: {
  title: string;
  subtitle?: string;
  children: React.ReactNode;
  onClose: () => void;
  locked?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    ref.current?.showModal();
    const dialog = ref.current;
    return () => dialog?.close();
  }, []);
  return (
    <dialog
      ref={ref}
      className="modal"
      onCancel={(e) => {
        e.preventDefault();
        if (!locked) onClose();
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget && !locked) onClose();
      }}
    >
      <div className="modal-inner">
        <header className="modal-header">
          <div>
            <h2>{title}</h2>
            {subtitle && <p>{subtitle}</p>}
          </div>
          <button
            className="icon-button"
            type="button"
            aria-label="Close dialog"
            onClick={onClose}
            disabled={locked}
          >
            <X size={22} />
          </button>
        </header>
        {children}
      </div>
    </dialog>
  );
}
type SavedDraft = { fields: Record<string, string>; requestId: string; attempted: boolean };
export function ActionDialog({
  state,
  data,
  profile,
  demo,
  online,
  onClose,
  mutate,
  onSaved,
}: {
  state: DialogState;
  data: Snapshot;
  profile: Profile;
  demo: boolean;
  online: boolean;
  onClose: () => void;
  mutate: (c: string, p: Record<string, unknown>, id: string) => Promise<unknown>;
  onSaved: () => void;
}) {
  const { kind, item } = state;
  const product = item as Product | undefined;
  const task = item as Task | undefined;
  const addition = item as Addition | undefined;
  const employee = item as Profile | undefined;
  const storageKey = `pepup-draft:${profile.id}:addition`;
  const [draft] = useState<SavedDraft | null>(() => {
    if (kind !== 'add' || demo) return null;
    try {
      const raw = localStorage.getItem(storageKey);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  });
  const requestId = useRef(draft?.requestId || crypto.randomUUID());
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const [error, setError] = useState('');
  const [attempted, setAttempted] = useState(draft?.attempted || false);
  const [selected, setSelected] = useState(
    draft?.fields.product_id || (kind === 'add' ? product?.id : task?.product_id) || '',
  );
  const formRef = useRef<HTMLFormElement>(null);
  const productOptions = data.products.filter((p) => !p.archived || p.id === selected);
  const titles = {
    add: 'Record finished bottles',
    product: product ? 'Edit product' : 'Add a product',
    stock: 'Update availability',
    correct: 'Correct an addition',
    newtask: 'Create a labeling request',
    task: 'Request details',
    announcement: 'Send an announcement',
    invite: 'Invite an employee',
    employee: 'Manage employee access',
  };
  const subtitles = {
    add: 'An addition means bottles finished labeling.',
    product: 'Give every variant a clear, unique identity.',
    stock: 'This status is set by an admin, independently of labeling totals.',
    correct: 'The original entry stays in the audit history.',
    newtask: 'Give the team a clear next step.',
    task: 'Progress updates do not add bottles to labeling totals.',
    announcement: 'Share an update with everyone on your team.',
    invite: 'An invitation will be sent to their work email.',
    employee: 'Changes take effect for database access immediately.',
  };
  const activeProduct = data.products.find((p) => p.id === selected);
  function persist(attempt = false) {
    if (kind !== 'add' || demo || !formRef.current) return;
    const fields = Object.fromEntries(new FormData(formRef.current).entries()) as Record<
      string,
      string
    >;
    try {
      localStorage.setItem(
        storageKey,
        JSON.stringify({ fields, requestId: requestId.current, attempted: attempt }),
      );
    } catch {
      /* The mounted form still preserves unsent input. */
    }
  }
  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busyRef.current) return;
    if (demo) {
      setError('Preview only. Connect Supabase to save changes.');
      return;
    }
    if (!online || !navigator.onLine) {
      setError('Reconnect to save. Your form is preserved.');
      return;
    }
    const f = Object.fromEntries(new FormData(event.currentTarget).entries()) as Record<
      string,
      string
    >;
    let command = '';
    let payload: Record<string, unknown> = {};
    try {
      if (kind === 'add') {
        command = 'record_addition';
        payload = {
          product_id: f.product_id,
          quantity: wholeNumber(f.quantity),
          lot: f.lot,
          note: f.note,
        };
      }
      if (kind === 'product') {
        command = 'save_product';
        payload = {
          ...(product ? { id: product.id, version: product.version } : {}),
          name: f.name,
          variant: f.variant,
          sku: f.sku,
          unit: f.unit,
          notes: f.notes,
        };
      }
      if (kind === 'stock') {
        command = 'set_availability';
        payload = { id: product!.id, version: product!.version, availability: f.availability };
      }
      if (kind === 'correct') {
        command = 'correct_addition';
        payload = {
          id: addition!.id,
          version: addition!.version,
          quantity: wholeNumber(f.quantity, true),
          reason: f.reason,
        };
      }
      if (kind === 'newtask') {
        command = 'create_task';
        payload = {
          product_id: f.product_id,
          quantity: f.quantity ? wholeNumber(f.quantity) : null,
          priority: f.priority,
          instructions: f.instructions,
        };
      }
      if (kind === 'task') {
        command = 'update_task';
        payload = {
          id: task!.id,
          version: task!.version,
          status: f.status,
          progress: wholeNumber(f.progress, true),
          note: f.note,
        };
      }
      if (kind === 'announcement') {
        command = 'announce';
        payload = { title: f.title, body: f.body };
      }
      if (kind === 'employee') {
        command = 'manage_employee';
        payload = { id: employee!.id, role: f.role, active: f.active === 'true' };
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Check your input.');
      return;
    }
    busyRef.current = true;
    setBusy(true);
    setError('');
    persist(true);
    setAttempted(true);
    try {
      if (kind === 'invite') {
        await api('/api/invite', {
          email: f.email,
          name: f.name,
          role: f.role,
          requestId: requestId.current,
        });
        onSaved();
      } else await mutate(command, payload, requestId.current);
      if (kind === 'add') {
        try {
          localStorage.removeItem(storageKey);
        } catch {
          /* Save succeeded even if storage is unavailable. */
        }
      }
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to save. Retry the same request.');
      if ((e as { definitive?: boolean }).definitive) {
        setAttempted(false);
        requestId.current = crypto.randomUUID();
        persist(false);
      }
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }
  const field = (name: string, fallback = '') => draft?.fields[name] ?? fallback;
  const productSelect = (
    <label>
      Product & variant
      <select
        name="product_id"
        required
        value={selected}
        onChange={(e) => setSelected(e.target.value)}
      >
        <option value="" disabled>
          Choose a product
        </option>
        {productOptions.map((p) => (
          <option key={p.id} value={p.id}>
            {p.name} · {p.variant} ({p.sku})
          </option>
        ))}
      </select>
    </label>
  );
  return (
    <Modal title={titles[kind]} subtitle={subtitles[kind]} onClose={onClose} locked={busy}>
      <form
        ref={formRef}
        onSubmit={submit}
        onChange={() => {
          if (!attempted) persist(false);
        }}
        className="stack"
      >
        {demo && <div className="notice neutral">Sample data preview. Saves are disabled.</div>}
        {draft && <div className="notice neutral">Your unsent addition has been restored.</div>}
        {/* Read-only controls remain included in FormData on retry. The inert wrapper
        prevents edits after a response is lost, preserving the idempotency payload. */}
        <div
          className={`stack ${attempted ? 'frozen-fields' : ''}`}
          inert={attempted || busy ? true : undefined}
        >
          {kind === 'add' && (
            <>
              {productSelect}
              {activeProduct?.availability === 'out_of_stock' && (
                <div className="notice warning">
                  <AlertCircle size={20} />
                  <span>
                    This product remains <strong>Out of Stock</strong>. An admin will receive a
                    review alert after you save.
                  </span>
                </div>
              )}
              <label>
                Bottles finished labeling
                <input
                  className="quantity-input"
                  name="quantity"
                  type="text"
                  inputMode="numeric"
                  pattern="[0-9]+"
                  required
                  defaultValue={field('quantity')}
                  placeholder="0"
                  autoComplete="off"
                  autoFocus
                />
              </label>
              <div className="form-columns">
                <label>
                  Batch / lot <span>optional</span>
                  <input
                    name="lot"
                    maxLength={150}
                    defaultValue={field('lot')}
                    placeholder="e.g. LOT-1207-A"
                  />
                </label>
                <label>
                  Recorded by
                  <input value={profile.name} readOnly />
                </label>
              </div>
              <label>
                Note <span>optional</span>
                <textarea
                  name="note"
                  rows={2}
                  maxLength={2000}
                  defaultValue={field('note')}
                  placeholder="Anything the team should know?"
                />
              </label>
              <div className="notice neutral">
                <Check size={18} />
                <span>
                  This records labeling output only. It does not change availability or complete a
                  task.
                </span>
              </div>
            </>
          )}
          {kind === 'product' && (
            <>
              <label>
                Product name
                <input
                  name="name"
                  maxLength={100}
                  required
                  defaultValue={product?.name}
                  placeholder="e.g. BPC-157"
                  autoFocus
                />
              </label>
              <div className="form-columns">
                <label>
                  Strength / variant
                  <input
                    name="variant"
                    maxLength={100}
                    required
                    defaultValue={product?.variant}
                    placeholder="e.g. 5 mg"
                  />
                </label>
                <label>
                  SKU
                  <input
                    name="sku"
                    maxLength={80}
                    required
                    defaultValue={product?.sku}
                    placeholder="PEP-BPC-005"
                  />
                </label>
              </div>
              <label>
                Unit
                <input
                  name="unit"
                  required
                  maxLength={30}
                  defaultValue={product?.unit || 'bottles'}
                />
              </label>
              <label>
                Product notes
                <textarea name="notes" rows={3} maxLength={2000} defaultValue={product?.notes} />
              </label>
            </>
          )}
          {kind === 'stock' && (
            <>
              <div className="selected-product">
                <strong>
                  {product!.name} · {product!.variant}
                </strong>
                <Status value={product!.availability} />
              </div>
              <label>
                Availability
                <select name="availability" defaultValue={product!.availability}>
                  {Object.entries(statusLabels).map(([k, v]) => (
                    <option value={k} key={k}>
                      {v}
                    </option>
                  ))}
                </select>
              </label>
              <p className="muted">
                Last changed {dateTime(product!.availability_changed_at)}. A status change is shared
                with the team and recorded in the audit history.
              </p>
            </>
          )}
          {kind === 'correct' && (
            <>
              <div className="notice neutral">
                Originally {addition!.quantity} bottles · Currently counted as{' '}
                {addition!.effective_quantity}. Recorded {dateTime(addition!.created_at)}.
              </div>
              <label>
                Correct total for this entry
                <input
                  name="quantity"
                  inputMode="numeric"
                  pattern="[0-9]+"
                  defaultValue={addition!.effective_quantity}
                  required
                />
                <span>Use 0 to void an accidental entry. This replaces its counted quantity.</span>
              </label>
              <label>
                Reason for correction
                <textarea
                  name="reason"
                  required
                  maxLength={2000}
                  rows={3}
                  placeholder="Explain what happened so the team can follow the change."
                />
              </label>
            </>
          )}
          {kind === 'newtask' && (
            <>
              {productSelect}
              <div className="form-columns">
                <label>
                  Requested bottles <span>optional</span>
                  <input
                    name="quantity"
                    inputMode="numeric"
                    pattern="[0-9]+"
                    placeholder="e.g. 50"
                  />
                </label>
                <label>
                  Priority
                  <select name="priority">
                    <option value="normal">Normal</option>
                    <option value="urgent">Urgent</option>
                  </select>
                </label>
              </div>
              <label>
                Instructions
                <textarea
                  name="instructions"
                  maxLength={2000}
                  rows={3}
                  placeholder="Details for the labeling team…"
                />
              </label>
            </>
          )}
          {kind === 'task' && (
            <>
              <div className="selected-product">
                <strong>
                  {data.products.find((p) => p.id === task!.product_id)?.name} ·{' '}
                  {data.products.find((p) => p.id === task!.product_id)?.variant}
                </strong>
                <span>{task!.quantity ?? 'Unspecified'} bottles requested</span>
              </div>
              <p>{task!.instructions || 'No additional instructions.'}</p>
              <div className="form-columns">
                <label>
                  Status
                  <select name="status" defaultValue={task!.status}>
                    {Object.entries(taskLabels)
                      .filter(([k]) => profile.role === 'admin' || k !== 'cancelled')
                      .map(([k, v]) => (
                        <option value={k} key={k}>
                          {v}
                        </option>
                      ))}
                  </select>
                </label>
                <label>
                  Progress (bottles)
                  <input
                    name="progress"
                    inputMode="numeric"
                    pattern="[0-9]+"
                    required
                    defaultValue={task!.progress}
                  />
                </label>
              </div>
              <label>
                Progress note <span>optional</span>
                <textarea name="note" rows={2} maxLength={2000} />
              </label>
              <div className="notice neutral">
                <ClipboardList size={20} />
                <span>
                  Finishing this task does not record bottles. Use Add bottles separately after
                  labeling.
                </span>
              </div>
              <div className="task-timeline">
                <h3>Request history</h3>
                {data.events
                  .filter((e) => e.task_id === task!.id)
                  .map((e) => (
                    <div key={e.id}>
                      <strong>{e.action.replaceAll('_', ' ')}</strong>
                      <p>
                        {data.profiles.find((p) => p.id === e.actor_id)?.name} ·{' '}
                        {dateTime(e.created_at)}
                      </p>
                      {e.note && <p>{e.note}</p>}
                    </div>
                  ))}
                {!data.events.some((e) => e.task_id === task!.id) && (
                  <p className="muted">No updates yet.</p>
                )}
              </div>
            </>
          )}
          {kind === 'announcement' && (
            <>
              <label>
                Title
                <input
                  name="title"
                  maxLength={250}
                  required
                  placeholder="A quick note for the team"
                />
              </label>
              <label>
                Message
                <textarea
                  name="body"
                  maxLength={2000}
                  required
                  rows={5}
                  placeholder="What should everyone know?"
                />
              </label>
            </>
          )}
          {kind === 'invite' && (
            <>
              <label>
                Employee name
                <input name="name" required maxLength={100} autoComplete="name" />
              </label>
              <label>
                Work email
                <input name="email" type="email" required autoComplete="email" />
              </label>
              <label>
                Role
                <select name="role">
                  <option value="labeler">Labeler</option>
                  <option value="admin">Admin</option>
                </select>
              </label>
              <p className="muted">
                Labelers can record bottles and update tasks. Admins can also manage availability,
                products, and employee access.
              </p>
            </>
          )}
          {kind === 'employee' && (
            <>
              <h3>{employee!.name}</h3>
              <label>
                Role
                <select name="role" defaultValue={employee!.role}>
                  <option value="labeler">Labeler</option>
                  <option value="admin">Admin</option>
                </select>
              </label>
              <label>
                Account access
                <select name="active" defaultValue={String(employee!.active)}>
                  <option value="true">Active</option>
                  <option value="false">Disabled</option>
                </select>
              </label>
              <p className="muted">
                Disabling access blocks database reads and writes and removes the employee’s push
                subscriptions.
              </p>
            </>
          )}
        </div>
        {attempted && !busy && (
          <p className="muted">
            Retrying uses the same save ID to prevent a duplicate. If the earlier save succeeded, it
            will return that result.
          </p>
        )}
        {error && (
          <div className="form-error" role="alert">
            {error}
          </div>
        )}
        <div className="modal-actions">
          <button className="button secondary" type="button" disabled={busy} onClick={onClose}>
            {kind === 'add' ? 'Keep draft & close' : 'Close'}
          </button>
          <button
            className="button primary"
            disabled={
              busy ||
              demo ||
              !online ||
              (kind === 'task' &&
                profile.role !== 'admin' &&
                ['completed', 'cancelled'].includes(task!.status))
            }
          >
            {busy ? <LoaderCircle className="spin" size={18} /> : null}
            {busy
              ? 'Saving…'
              : !online
                ? 'Offline'
                : attempted
                  ? 'Retry same save'
                  : kind === 'add'
                    ? 'Save bottles'
                    : kind === 'invite'
                      ? 'Send invitation'
                      : kind === 'announcement'
                        ? 'Send announcement'
                        : 'Save changes'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
