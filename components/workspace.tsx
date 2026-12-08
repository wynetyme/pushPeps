'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import {
  Activity,
  Archive,
  Bell,
  Check,
  CheckCheck,
  ChevronRight,
  CircleHelp,
  ClipboardList,
  FlaskConical,
  LayoutGrid,
  LoaderCircle,
  LogOut,
  Megaphone,
  PackageCheck,
  Plus,
  RefreshCw,
  Search,
  Settings2,
  ShieldCheck,
  SlidersHorizontal,
  Smartphone,
  Users,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { configured, supabase } from '@/lib/supabase';
import { api, loadSnapshot } from '@/lib/data';
import { demoSnapshot, demoUser } from '@/lib/demo';
import { localDate, periodBounds } from '@/lib/validation';
import {
  Addition,
  Availability,
  Notice,
  Product,
  Profile,
  Snapshot,
  Task,
  statusLabels,
  taskLabels,
} from '@/lib/types';
import { AuthScreen, Brand, PinSettings, SetupScreen } from './auth';
import { ActionDialog, DialogState } from './actions';
import { InstallHelp } from './install';

type Tab = 'inventory' | 'tasks' | 'notifications' | 'admin';
const empty: Snapshot = {
  profiles: [],
  products: [],
  additions: [],
  tasks: [],
  notifications: [],
  reads: [],
  acknowledgments: [],
  events: [],
  audit: [],
  totals: [],
  unread: 0,
  noticeCount: 0,
};
export const dateTime = (v: string | null) =>
  v
    ? new Date(v).toLocaleString(undefined, {
        month: 'short',
        day: 'numeric',
        hour: 'numeric',
        minute: '2-digit',
      })
    : 'Not set';
export function Status({ value }: { value: Availability }) {
  return (
    <span className={`status ${value}`}>
      <span />
      {statusLabels[value]}
    </span>
  );
}
function initials(name: string) {
  return name
    .split(' ')
    .map((s) => s[0])
    .slice(0, 2)
    .join('')
    .toUpperCase();
}
export function Workspace() {
  const [ready, setReady] = useState(false);
  const [demo, setDemo] = useState(false);
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [setup, setSetup] = useState(false);
  const [tab, setTab] = useState<Tab>('inventory');
  const [data, setData] = useState<Snapshot>(empty);
  const [online, setOnline] = useState(true);
  const [connection, setConnection] = useState('Connecting');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [toast, setToast] = useState('');
  const [synced, setSynced] = useState('');
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState('all');
  const [taskFilter, setTaskFilter] = useState('active');
  const [start, setStart] = useState(localDate());
  const [end, setEnd] = useState(localDate());
  const [noticeLimit, setNoticeLimit] = useState(50);
  const [dialog, setDialog] = useState<DialogState | null>(null);
  const [install, setInstall] = useState(false);
  const [pinSettings, setPinSettings] = useState(false);
  const [history, setHistory] = useState(false);
  const refreshVersion = useRef(0);
  const actionBusy = useRef(false);
  const [pendingAction, setPendingAction] = useState('');
  const isAdmin = profile?.role === 'admin';
  const person = (id: string | null) =>
    data.profiles.find((p) => p.id === id)?.name || 'Team member';
  const product = (id: string) => data.products.find((p) => p.id === id);
  const activeProducts = data.products.filter((p) => !p.archived);
  const activeTasks = data.tasks.filter((t) => t.status === 'open' || t.status === 'in_progress');
  const selectedProducts = activeProducts.filter(
    (p) =>
      (filter === 'all' || p.availability === filter) &&
      `${p.name} ${p.variant} ${p.sku}`.toLowerCase().includes(search.toLowerCase()),
  );
  const total = data.totals.reduce((sum, t) => sum + Number(t.bottles), 0);
  const entries = data.totals.reduce((sum, t) => sum + Number(t.entries), 0);
  const refresh = useCallback(async () => {
    if (demo) {
      setData(demoSnapshot());
      return;
    }
    if (!session) return;
    const version = ++refreshVersion.current;
    setLoading(true);
    try {
      const bounds = periodBounds(start, end);
      const result = await loadSnapshot(session.user.id, bounds.start, bounds.end, noticeLimit);
      if (version !== refreshVersion.current) return;
      setProfile(result.profile);
      setData(result.snapshot);
      setError('');
      setSynced(new Date().toISOString());
    } catch (e) {
      if (version !== refreshVersion.current) return;
      const message =
        e instanceof Error
          ? e.message
          : (e as { message?: string })?.message || 'Could not refresh shared data.';
      setError(message);
      if (message.includes('not active')) {
        setProfile(null);
        setData(empty);
      }
    } finally {
      if (version === refreshVersion.current) setLoading(false);
    }
  }, [demo, session, start, end, noticeLimit]);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const preview = params.get('demo') === '1';
    setDemo(preview);
    setSetup(params.get('setup') === '1');
    if (params.get('tab') === 'notifications') setTab('notifications');
    setOnline(navigator.onLine);
    if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
    if (preview) {
      setProfile(demoUser);
      setData(demoSnapshot());
      setConnection('Preview');
      setReady(true);
      return;
    }
    if (!supabase) {
      setReady(true);
      return;
    }
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, next) => {
      setSession(next);
      setReady(true);
      if (event === 'PASSWORD_RECOVERY') setSetup(true);
      if (!next) {
        refreshVersion.current++;
        setProfile(null);
        setData(empty);
      }
    });
    supabase.auth.getSession().then(({ data: { session } }) => {
      setSession(session);
      setReady(true);
    });
    return () => subscription.unsubscribe();
  }, []);
  useEffect(() => {
    void refresh();
  }, [refresh]);
  useEffect(() => {
    if (demo || !session || !supabase) return;
    let timer: ReturnType<typeof setTimeout>;
    const sync = () => {
      clearTimeout(timer);
      timer = setTimeout(() => void refresh(), 180);
    };
    let channel = supabase.channel(`team-${session.user.id}`);
    for (const table of [
      'products',
      'additions',
      'corrections',
      'profiles',
      'tasks',
      'task_events',
      'task_acknowledgments',
      'notifications',
      'notification_reads',
    ]) {
      channel = channel.on(
        'postgres_changes',
        { event: '*', schema: 'public', table },
        (payload) => {
          if (table === 'notifications' && payload.eventType === 'INSERT')
            setToast((payload.new as Notice).title);
          sync();
        },
      );
    }
    channel.subscribe((state) => {
      setConnection(
        state === 'SUBSCRIBED'
          ? 'Live'
          : state === 'CHANNEL_ERROR' || state === 'TIMED_OUT'
            ? 'Reconnecting'
            : 'Connecting',
      );
      if (state === 'SUBSCRIBED') void refresh();
    });
    const onOnline = () => {
      setOnline(true);
      void refresh();
    };
    const onOffline = () => {
      setOnline(false);
      setConnection('Offline');
    };
    const visible = () => {
      if (document.visibilityState === 'visible') void refresh();
    };
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    window.addEventListener('focus', visible);
    document.addEventListener('visibilitychange', visible);
    // Periodic reconciliation also handles missed events and access revocation.
    const poll = setInterval(() => {
      if (navigator.onLine && document.visibilityState === 'visible') void refresh();
    }, 60000);
    return () => {
      clearTimeout(timer);
      clearInterval(poll);
      void supabase!.removeChannel(channel);
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('focus', visible);
      document.removeEventListener('visibilitychange', visible);
    };
  }, [demo, session, refresh]);
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(''), 6000);
    return () => clearTimeout(timer);
  }, [toast]);
  useEffect(() => {
    if (!isAdmin && tab === 'admin') setTab('inventory');
  }, [isAdmin, tab]);

  async function mutate(command: string, payload: Record<string, unknown>, requestId: string) {
    if (demo) throw new Error('This is a read-only preview. Connect Supabase to save team data.');
    if (!navigator.onLine)
      throw Object.assign(
        new Error('You’re offline. Your form is kept here; reconnect and retry.'),
        { definitive: true },
      );
    const { data: result, error } = await supabase!.rpc('mutate', {
      p_command: command,
      p_payload: payload,
      p_request_id: requestId,
    });
    if (error)
      throw Object.assign(new Error(error.message), {
        definitive: !!error.code && !error.code.startsWith('PGRST'),
      });
    setToast(
      command === 'record_addition'
        ? 'Saved · bottles recorded as labeling output'
        : 'Saved · your team is up to date',
    );
    await refresh();
    return result;
  }
  async function quick(command: string, payload: Record<string, unknown>, key: string) {
    if (actionBusy.current) return;
    actionBusy.current = true;
    setPendingAction(key);
    try {
      await mutate(command, payload, crypto.randomUUID());
    } catch (e) {
      setToast(e instanceof Error ? e.message : 'Unable to save.');
    } finally {
      actionBusy.current = false;
      setPendingAction('');
    }
  }
  async function signOut() {
    try {
      if ('serviceWorker' in navigator) {
        const reg = await navigator.serviceWorker.getRegistration();
        const sub = await reg?.pushManager.getSubscription();
        if (sub) {
          await api('/api/push/unsubscribe', { endpoint: sub.endpoint });
          await sub.unsubscribe();
        }
      }
      await supabase?.auth.signOut();
    } catch {
      setToast('Could not sign out safely. Reconnect and try again.');
    }
  }
  const open = (kind: DialogState['kind'], item?: Product | Task | Addition | Profile) =>
    setDialog({ kind, item });
  const navigate = (target: Tab) => {
    setTab(target);
    setHistory(false);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };
  const navItems = [
    { id: 'inventory' as Tab, label: 'Inventory', Icon: LayoutGrid, count: 0 },
    { id: 'tasks' as Tab, label: 'Labeling Tasks', Icon: ClipboardList, count: activeTasks.length },
    { id: 'notifications' as Tab, label: 'Notifications', Icon: Bell, count: data.unread },
    ...(isAdmin ? [{ id: 'admin' as Tab, label: 'Admin', Icon: Settings2, count: 0 }] : []),
  ];

  if (!ready)
    return (
      <main className="center-state">
        <LoaderCircle className="spin" />
        <p>Opening your workspace…</p>
      </main>
    );
  if (!configured && !demo) return <SetupScreen />;
  if (!demo && (!session || setup))
    return <AuthScreen setup={setup && !!session} onDone={() => setSetup(false)} />;
  if (!profile)
    return (
      <main className="center-state">
        <Brand />
        {loading ? (
          <LoaderCircle className="spin" />
        ) : (
          <>
            <h1>Access needs attention.</h1>
            <p>{error || 'Checking your employee account…'}</p>
            <button className="button primary" onClick={() => void refresh()}>
              Check again
            </button>
            <button className="text-button" onClick={() => void supabase?.auth.signOut()}>
              Sign out
            </button>
          </>
        )}
      </main>
    );
  return (
    <div className="app-shell">
      <aside className="sidebar">
        <Brand />
        <div className="workspace-label">WORKSPACE</div>
        <nav>
          {navItems.map(({ id, label, Icon, count }) => (
            <button
              key={id}
              onClick={() => navigate(id)}
              className={`nav-item ${tab === id ? 'active' : ''}`}
            >
              <Icon size={20} />
              <span>{label}</span>
              {count > 0 && <span className="nav-count">{count}</span>}
            </button>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <div className="phone-card">
            <Smartphone size={22} />
            <h3>Keep your team close.</h3>
            <p>Install PepUp for quicker access on the floor.</p>
            <button className="text-button" onClick={() => setInstall(true)}>
              Get the app <ChevronRight size={16} />
            </button>
          </div>
          <button className="profile-button" onClick={() => setPinSettings(true)}>
            <span className="avatar">{initials(profile.name)}</span>
            <span>
              <strong>{profile.name}</strong>
              <small>{isAdmin ? 'Administrator' : 'Labeler'}</small>
            </span>
            <Settings2 size={18} />
          </button>
        </div>
      </aside>
      <div className="main-shell">
        <header className="topbar">
          <div className="mobile-brand">
            <Brand />
          </div>
          <div className="breadcrumb">
            Workspace <span>/</span> {navItems.find((n) => n.id === tab)?.label}
          </div>
          <div className="topbar-right">
            <button
              className={`connection ${online && connection === 'Live' ? 'live' : ''}`}
              onClick={() => void refresh()}
              title={synced ? `Last refreshed ${dateTime(synced)}` : 'Refresh shared data'}
            >
              {loading ? (
                <RefreshCw size={14} className="spin" />
              ) : online ? (
                <Wifi size={14} />
              ) : (
                <WifiOff size={14} />
              )}
              <span>{demo ? 'Preview' : !online ? 'Offline' : connection}</span>
            </button>
            <button
              className="icon-button help-button"
              aria-label="Installation and notifications"
              onClick={() => setInstall(true)}
            >
              <CircleHelp size={20} />
            </button>
            <button
              className="icon-button"
              aria-label="Open notifications"
              onClick={() => navigate('notifications')}
            >
              <Bell size={20} />
              {data.unread > 0 && <span className="notification-dot" />}
            </button>
          </div>
        </header>
        <main className="main-content">
          {demo && (
            <div className="preview-banner">
              <FlaskConical size={17} />
              <span>Interface preview · sample data only. Saving is disabled.</span>
              <a href="/">Exit preview</a>
            </div>
          )}
          {error && (
            <div className="notice warning" role="alert">
              {error}{' '}
              <button className="text-button" onClick={() => void refresh()}>
                Retry refresh
              </button>
            </div>
          )}
          {!online && (
            <div className="notice warning">
              You’re offline. Displayed data may be outdated. Reconnect to submit changes.
            </div>
          )}
          <div className="page-heading">
            <div>
              <span className="eyebrow">
                {tab === 'inventory'
                  ? 'THE DAILY OVERVIEW'
                  : tab === 'tasks'
                    ? 'KEEP WORK MOVING'
                    : tab === 'notifications'
                      ? 'STAY IN THE LOOP'
                      : 'WORKSPACE SETTINGS'}
              </span>
              <h1>
                {tab === 'inventory'
                  ? 'Inventory'
                  : tab === 'tasks'
                    ? 'Labeling tasks'
                    : tab === 'notifications'
                      ? 'Your inbox'
                      : 'Team & workspace'}
              </h1>
              <p>
                {tab === 'inventory'
                  ? 'Availability at a glance. Every labeling run accounted for.'
                  : tab === 'tasks'
                    ? 'A clear handoff, from the first bottle to the last.'
                    : tab === 'notifications'
                      ? 'Team announcements, requests, and availability updates.'
                      : 'Manage the products and people that keep things moving.'}
              </p>
            </div>
            {tab === 'inventory' ? (
              <button
                className="button primary"
                onClick={() => open('add')}
                disabled={!activeProducts.length}
              >
                <Plus size={19} /> Add bottles
              </button>
            ) : tab === 'tasks' && isAdmin ? (
              <button
                className="button primary"
                onClick={() => open('newtask')}
                disabled={!activeProducts.length}
              >
                <Plus size={19} /> New request
              </button>
            ) : tab === 'notifications' && isAdmin ? (
              <button className="button primary" onClick={() => open('announcement')}>
                <Megaphone size={18} /> Announcement
              </button>
            ) : tab === 'admin' ? (
              <button className="button primary" onClick={() => open('invite')}>
                <Plus size={18} /> Invite employee
              </button>
            ) : null}
          </div>
          {tab === 'inventory' && (
            <>
              <div className="stats-grid">
                <article className="stat-card">
                  <span className="stat-icon">
                    <PackageCheck size={21} />
                  </span>
                  <span className="stat-label">Active products</span>
                  <strong>
                    {activeProducts.length}
                    <small>variants in your catalog</small>
                  </strong>
                </article>
                <article className="stat-card">
                  <span className="stat-icon mint">
                    <FlaskConical size={21} />
                  </span>
                  <span className="stat-label">Bottles labeled</span>
                  <strong>
                    {total.toLocaleString()}
                    <small>in the selected period</small>
                  </strong>
                </article>
                <article className="stat-card">
                  <span className="stat-icon amber">
                    <ClipboardList size={21} />
                  </span>
                  <span className="stat-label">Open labeling tasks</span>
                  <strong>
                    {activeTasks.length}
                    <small>
                      {activeTasks.filter((t) => t.priority === 'urgent').length} marked urgent
                    </small>
                  </strong>
                </article>
              </div>
              {data.notifications.find((n) => n.kind === 'announcement') && (
                <div className="announcement-strip">
                  <span className="announcement-icon">
                    <Megaphone size={20} />
                  </span>
                  <div>
                    <strong>
                      {data.notifications.find((n) => n.kind === 'announcement')!.title}
                    </strong>
                    <p>{data.notifications.find((n) => n.kind === 'announcement')!.body}</p>
                  </div>
                  <button
                    className="icon-button"
                    aria-label="Read announcements"
                    onClick={() => navigate('notifications')}
                  >
                    <ChevronRight size={21} />
                  </button>
                </div>
              )}
              <section className="catalog">
                <div className="section-heading">
                  <div>
                    <h2>
                      Product availability{' '}
                      <span className="count-label">{activeProducts.length}</span>
                    </h2>
                    <p>Set by your admin. Separate from bottles labeled.</p>
                  </div>
                  {isAdmin && (
                    <button className="button secondary compact" onClick={() => open('product')}>
                      <Plus size={16} /> New product
                    </button>
                  )}
                </div>
                <div className="catalog-toolbar">
                  <div className="search-field">
                    <Search size={19} />
                    <input
                      aria-label="Search products"
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                      placeholder="Search product, variant, or SKU…"
                    />
                    {search && (
                      <button onClick={() => setSearch('')} aria-label="Clear search">
                        ×
                      </button>
                    )}
                  </div>
                  <div className="filter-control">
                    <SlidersHorizontal size={17} />
                    <select
                      value={filter}
                      onChange={(e) => setFilter(e.target.value)}
                      aria-label="Filter availability"
                    >
                      <option value="all">All statuses</option>
                      {Object.entries(statusLabels).map(([k, v]) => (
                        <option key={k} value={k}>
                          {v}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
                <div className="status-tabs">
                  <button
                    className={filter === 'all' ? 'selected' : ''}
                    onClick={() => setFilter('all')}
                  >
                    All products
                  </button>
                  {Object.entries(statusLabels).map(([k, v]) => (
                    <button
                      key={k}
                      className={filter === k ? 'selected' : ''}
                      onClick={() => setFilter(k)}
                    >
                      {v}
                      <span>{activeProducts.filter((p) => p.availability === k).length}</span>
                    </button>
                  ))}
                </div>
                <div className="product-grid">
                  {selectedProducts.map((p) => (
                    <article className="product-card" key={p.id}>
                      <div className="product-card-top">
                        <span className={`product-glyph ${p.availability} ${p.image_url ? 'with-image' : ''}`}>
                          {p.image_url ? <img src={p.image_url} alt={`${p.name} ${p.variant}`} loading="lazy" /> : <FlaskConical size={24} strokeWidth={1.5} />}
                        </span>
                        <Status value={p.availability} />
                      </div>
                      <h3>
                        {p.name} <span>{p.variant}</span>
                      </h3>
                      <p className="sku">{p.sku}</p>
                      {p.notes && <p className="product-note">{p.notes}</p>}
                      <div className="product-output">
                        <span>Labeled in period</span>
                        <strong>
                          {Number(
                            data.totals.find((t) => t.product_id === p.id)?.bottles || 0,
                          ).toLocaleString()}{' '}
                          <small>bottles</small>
                        </strong>
                      </div>
                      <div className="product-meta">
                        {p.availability_changed_at ? (
                          <>
                            Updated by {person(p.availability_changed_by)}
                            <span>{dateTime(p.availability_changed_at)}</span>
                          </>
                        ) : (
                          <>
                            Availability awaiting admin review<span>Not yet updated</span>
                          </>
                        )}
                      </div>
                      <div className="product-actions">
                        <button className="button secondary" onClick={() => open('add', p)}>
                          <Plus size={16} /> Add bottles
                        </button>
                        {isAdmin && (
                          <button
                            className="icon-button outlined"
                            aria-label={`Update availability for ${p.name} ${p.variant}`}
                            onClick={() => open('stock', p)}
                          >
                            <SlidersHorizontal size={17} />
                          </button>
                        )}
                      </div>
                    </article>
                  ))}
                </div>
                {!selectedProducts.length && (
                  <Empty
                    title={
                      activeProducts.length
                        ? 'No matching products'
                        : 'A fresh start for your catalog'
                    }
                    body={
                      activeProducts.length
                        ? 'Try another name, SKU, or status.'
                        : isAdmin
                          ? 'Add your first product to start recording labeling runs.'
                          : 'Your admin will add products here.'
                    }
                  />
                )}
              </section>
              <section className="activity-section">
                <div className="section-heading">
                  <div>
                    <h2>Recent additions</h2>
                    <p>
                      Bottles finished labeling. These totals do not represent current inventory.
                    </p>
                  </div>
                  <div className="date-range">
                    <label>
                      From
                      <input
                        aria-label="Period start"
                        type="date"
                        value={start}
                        max={end}
                        onChange={(e) => setStart(e.target.value)}
                      />
                    </label>
                    <label>
                      To
                      <input
                        aria-label="Period end"
                        type="date"
                        min={start}
                        value={end}
                        onChange={(e) => setEnd(e.target.value)}
                      />
                    </label>
                  </div>
                </div>
                <div className="activity-list">
                  {data.additions.map((a) => (
                    <div className="activity-row" key={a.id}>
                      <span className="activity-icon">
                        <Plus size={18} />
                      </span>
                      <div className="activity-main">
                        <strong>
                          {product(a.product_id)?.name}{' '}
                          <span>{product(a.product_id)?.variant}</span>
                        </strong>
                        <p>
                          {person(a.actor_id)} · {dateTime(a.created_at)}
                          {a.lot ? ` · ${a.lot}` : ''}
                        </p>
                        {a.note && <p>{a.note}</p>}
                        {a.version > 1 && (
                          <small>
                            Corrected from original {a.quantity} bottles · audit retained
                          </small>
                        )}
                      </div>
                      <strong className="quantity">
                        +{a.effective_quantity}
                        <small>bottles labeled</small>
                      </strong>
                      {isAdmin && (
                        <button className="text-button" onClick={() => open('correct', a)}>
                          Correct
                        </button>
                      )}
                    </div>
                  ))}
                  {!data.additions.length && (
                    <Empty
                      title="No labeling runs in this period"
                      body="Completed some bottles? Record them with Add bottles."
                    />
                  )}
                </div>
                <div className="section-foot">
                  <span>
                    {Math.min(data.additions.length, 100)} recent entries shown · {entries} entries
                    in period
                  </span>
                  <strong>{total.toLocaleString()} bottles labeled</strong>
                </div>
              </section>
            </>
          )}
          {tab === 'tasks' && (
            <>
              <div className="notice neutral">
                <ClipboardList size={20} />
                <span>
                  Task progress is for coordination. Record finished bottles separately with{' '}
                  <strong>Add bottles</strong>.
                </span>
              </div>
              <div className="status-tabs task-tabs">
                {[
                  ['active', 'Active'],
                  ['all', 'All requests'],
                  ['completed', 'Completed'],
                  ['cancelled', 'Cancelled'],
                ].map(([key, label]) => (
                  <button
                    key={key}
                    onClick={() => setTaskFilter(key)}
                    className={taskFilter === key ? 'selected' : ''}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <div className="task-grid">
                {data.tasks
                  .filter(
                    (t) =>
                      taskFilter === 'all' ||
                      (taskFilter === 'active'
                        ? ['open', 'in_progress'].includes(t.status)
                        : t.status === taskFilter),
                  )
                  .map((t) => {
                    const p = product(t.product_id);
                    const acknowledged = data.acknowledgments.some(
                      (a) => a.task_id === t.id && a.user_id === profile.id,
                    );
                    return (
                      <article className="task-card" key={t.id}>
                        <div className="task-card-top">
                          <span className={`task-status ${t.status}`}>{taskLabels[t.status]}</span>
                          {t.priority === 'urgent' && <span className="urgent">Urgent</span>}
                        </div>
                        <h2>
                          {p?.name} <span>{p?.variant}</span>
                        </h2>
                        <p className="sku">{p?.sku}</p>
                        <p className="task-instructions">
                          {t.instructions || 'No additional instructions.'}
                        </p>
                        <div className="task-progress-label">
                          <strong>
                            {t.progress} <span>/ {t.quantity ?? '—'} bottles</span>
                          </strong>
                          <span>{t.quantity ? 'requested' : 'quantity not specified'}</span>
                        </div>
                        <progress
                          value={t.progress}
                          max={Math.max(t.quantity || t.progress || 1, t.progress)}
                        />
                        <div className="task-attribution">
                          {person(t.updated_by)} · {dateTime(t.updated_at)}
                        </div>
                        <div className="task-actions">
                          <button
                            className="button secondary"
                            disabled={acknowledged || !!pendingAction || demo}
                            onClick={() => void quick('ack_task', { id: t.id }, t.id)}
                          >
                            {acknowledged ? <CheckCheck size={16} /> : <Check size={16} />}{' '}
                            {acknowledged ? 'Acknowledged' : 'Acknowledge'}
                          </button>
                          <button className="button primary" onClick={() => open('task', t)}>
                            View & update
                          </button>
                        </div>
                      </article>
                    );
                  })}
              </div>
              {!data.tasks.filter(
                (t) =>
                  taskFilter === 'all' ||
                  (taskFilter === 'active'
                    ? ['open', 'in_progress'].includes(t.status)
                    : t.status === taskFilter),
              ).length && (
                <Empty
                  title="You’re all caught up"
                  body="Labeling requests will appear here when an admin creates one."
                />
              )}
              <p className="muted small-text">
                Showing the latest 500 requests. Updates show who acted and when.
              </p>
            </>
          )}
          {tab === 'notifications' && (
            <>
              <div className="notification-settings">
                <span className="stat-icon">
                  <Bell size={22} />
                </span>
                <div>
                  <h3>Take updates with you.</h3>
                  <p>Your inbox is always here. Enable push for updates when the app is closed.</p>
                </div>
                <button className="button secondary" onClick={() => setInstall(true)}>
                  Notification settings
                </button>
              </div>
              <div className="section-heading">
                <h2>
                  Team updates <span className="count-label">{data.unread} unread</span>
                </h2>
              </div>
              <div className="inbox-list">
                {data.notifications.map((n) => {
                  const read = data.reads.some((r) => r.notification_id === n.id);
                  return (
                    <article key={n.id} className={`inbox-item ${read ? 'read' : 'unread'}`}>
                      <span className={`inbox-icon ${n.kind}`}>
                        {n.kind === 'announcement' ? (
                          <Megaphone size={20} />
                        ) : n.kind === 'request' || n.kind === 'progress' ? (
                          <ClipboardList size={20} />
                        ) : (
                          <Bell size={20} />
                        )}
                      </span>
                      <div>
                        <span className="inbox-category">
                          {n.kind === 'review' ? 'Admin review' : n.kind} · {dateTime(n.created_at)}
                        </span>
                        <h3>{n.title}</h3>
                        <p>{n.body}</p>
                        <span className="muted small-text">{person(n.actor_id)}</span>
                        <div className="inbox-actions">
                          {n.task_id && (
                            <button
                              className="text-button"
                              onClick={() => {
                                const t = data.tasks.find((t) => t.id === n.task_id);
                                if (t) open('task', t);
                                else navigate('tasks');
                              }}
                            >
                              View request
                            </button>
                          )}
                          {n.product_id && isAdmin && (
                            <button
                              className="text-button"
                              onClick={() => {
                                const p = product(n.product_id!);
                                if (p) open('stock', p);
                              }}
                            >
                              Review availability
                            </button>
                          )}
                          {!read && (
                            <button
                              className="text-button"
                              disabled={!!pendingAction || demo}
                              onClick={() => void quick('read_notification', { id: n.id }, n.id)}
                            >
                              <Check size={15} /> Mark read
                            </button>
                          )}
                        </div>
                      </div>
                      {!read && <span className="unread-dot" />}
                    </article>
                  );
                })}
              </div>
              {!data.notifications.length && (
                <Empty
                  title="A quiet inbox"
                  body="Requests, availability changes, and team announcements will appear here."
                />
              )}
              {data.noticeCount > data.notifications.length && (
                <button
                  className="button secondary load-more"
                  onClick={() => setNoticeLimit((v) => v + 50)}
                >
                  Load earlier updates
                </button>
              )}
            </>
          )}
          {tab === 'admin' && isAdmin && (
            <>
              <div className="admin-tabs">
                <button className={!history ? 'selected' : ''} onClick={() => setHistory(false)}>
                  <Users size={18} /> People & products
                </button>
                <button className={history ? 'selected' : ''} onClick={() => setHistory(true)}>
                  <Activity size={18} /> Activity history
                </button>
              </div>
              {history ? (
                <section className="panel">
                  <h2>Audit history</h2>
                  <p className="muted">
                    Latest 100 actions. Original entries and every correction are retained in the
                    database.
                  </p>
                  {data.audit.map((a) => (
                    <details className="audit-item" key={a.id}>
                      <summary>
                        <strong>{a.action.replaceAll('_', ' ')}</strong>
                        <span>
                          {person(a.actor_id)} · {dateTime(a.created_at)}
                        </span>
                      </summary>
                      <pre>{JSON.stringify(a.detail, null, 2)}</pre>
                    </details>
                  ))}
                  {!data.audit.length && (
                    <Empty
                      title="No activity yet"
                      body="Team changes will be recorded here automatically."
                    />
                  )}
                </section>
              ) : (
                <>
                  <section className="panel">
                    <div className="section-heading">
                      <div>
                        <h2>Team access</h2>
                        <p>Individual accounts. Admin-controlled access.</p>
                      </div>
                      <ShieldCheck size={22} />
                    </div>
                    {data.profiles.map((p) => (
                      <div className="team-row" key={p.id}>
                        <span className="avatar">{initials(p.name)}</span>
                        <div>
                          <strong>
                            {p.name}
                            {p.id === profile.id ? ' (you)' : ''}
                          </strong>
                          <p>
                            {p.role === 'admin' ? 'Administrator' : 'Labeler'} ·{' '}
                            {p.active ? 'Active' : 'Access disabled'}
                          </p>
                        </div>
                        {p.id !== profile.id && (
                          <button
                            className="button secondary compact"
                            onClick={() => open('employee', p)}
                          >
                            Manage
                          </button>
                        )}
                      </div>
                    ))}
                  </section>
                  <section className="panel">
                    <div className="section-heading">
                      <div>
                        <h2>Product catalog</h2>
                        <p>Archive unused variants while keeping their history.</p>
                      </div>
                      <button className="button secondary compact" onClick={() => open('product')}>
                        <Plus size={16} /> New product
                      </button>
                    </div>
                    {data.products.map((p) => (
                      <div className="catalog-admin-row" key={p.id}>
                        <span className="product-glyph">
                          <FlaskConical size={21} />
                        </span>
                        <div>
                          <strong>
                            {p.name} · {p.variant}
                          </strong>
                          <p>
                            {p.sku}
                            {p.archived ? ' · Archived' : ''}
                          </p>
                        </div>
                        <button className="text-button" onClick={() => open('product', p)}>
                          Edit
                        </button>
                        <button
                          className="icon-button"
                          title={p.archived ? 'Restore product' : 'Archive product'}
                          aria-label={`${p.archived ? 'Restore' : 'Archive'} ${p.name} ${p.variant}`}
                          disabled={!!pendingAction || demo}
                          onClick={() =>
                            void quick(
                              'archive_product',
                              { id: p.id, version: p.version, archived: !p.archived },
                              p.id,
                            )
                          }
                        >
                          <Archive size={18} />
                        </button>
                      </div>
                    ))}
                  </section>
                </>
              )}
              <button
                className="button secondary signout"
                onClick={() => void signOut()}
                disabled={demo}
              >
                <LogOut size={18} /> Sign out
              </button>
            </>
          )}
          <footer className="workspace-footer">
            <span>
              PepUp <span>·</span> A little more in sync.
            </span>
            <button className="text-button" onClick={() => setInstall(true)}>
              Help & installation
            </button>
            {!isAdmin && (
              <button className="text-button" disabled={demo} onClick={() => void signOut()}>
                Sign out
              </button>
            )}
          </footer>
        </main>
      </div>
      <nav className="bottom-nav">
        {navItems.map(({ id, label, Icon, count }) => (
          <button key={id} className={tab === id ? 'active' : ''} onClick={() => navigate(id)}>
            <span>
              <Icon size={21} />
              {count > 0 && <b>{count > 99 ? '99+' : count}</b>}
            </span>
            {label}
          </button>
        ))}
      </nav>
      {toast && (
        <div className="toast" role="status">
          <CheckCheck size={19} />
          <span>{toast}</span>
          <button aria-label="Dismiss notification" onClick={() => setToast('')}>
            ×
          </button>
        </div>
      )}
      {dialog && (
        <ActionDialog
          state={dialog}
          data={data}
          profile={profile}
          demo={demo}
          online={online}
          onClose={() => setDialog(null)}
          mutate={mutate}
          onSaved={() => void refresh()}
        />
      )}
      {install && <InstallHelp demo={demo} onClose={() => setInstall(false)} />}
      {pinSettings && !demo && (
        <PinSettings
          onClose={() => setPinSettings(false)}
          onSaved={() => {
            setToast('PIN sign-in saved.');
            void refresh();
          }}
        />
      )}
    </div>
  );
}
function Empty({ title, body }: { title: string; body: string }) {
  return (
    <div className="empty-state">
      <PackageCheck size={29} />
      <h3>{title}</h3>
      <p>{body}</p>
    </div>
  );
}
