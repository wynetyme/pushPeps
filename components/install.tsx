'use client';
import { useEffect, useState } from 'react';
import { Bell, Download, Smartphone } from 'lucide-react';
import { Modal } from './actions';
import { api } from '@/lib/data';
function decodeKey(base64: string) {
  const raw = atob(base64.replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}
export function InstallHelp({ onClose, demo }: { onClose: () => void; demo: boolean }) {
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [enabled, setEnabled] = useState(false);
  const supported =
    typeof window !== 'undefined' &&
    'Notification' in window &&
    'PushManager' in window &&
    'serviceWorker' in navigator;
  useEffect(() => {
    if (supported)
      navigator.serviceWorker
        .getRegistration()
        .then((r) => r?.pushManager.getSubscription())
        .then((s) => setEnabled(!!s))
        .catch(() => {});
  }, [supported]);
  async function enable() {
    setBusy(true);
    setMessage('');
    try {
      if (!process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY)
        throw new Error(
          'Your admin needs to configure push notifications. The inbox is already available.',
        );
      if (!supported)
        throw new Error(
          'Push is unavailable here. On iPhone, install PepUp on your Home Screen and open it there.',
        );
      const permission = await Notification.requestPermission();
      if (permission !== 'granted')
        throw new Error(
          'Notifications are not allowed. You can change this in your browser or phone settings. Your inbox will still work.',
        );
      const registration = await navigator.serviceWorker.ready;
      const sub =
        (await registration.pushManager.getSubscription()) ||
        (await registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: decodeKey(process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY),
        }));
      await api('/api/push/subscribe', sub.toJSON());
      setEnabled(true);
      setMessage('Notifications enabled on this device.');
    } catch (e) {
      setMessage(e instanceof Error ? e.message : 'Unable to enable notifications.');
    } finally {
      setBusy(false);
    }
  }
  async function disable() {
    setBusy(true);
    try {
      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.getSubscription();
      if (sub) {
        await api('/api/push/unsubscribe', { endpoint: sub.endpoint });
        await sub.unsubscribe();
      }
      setEnabled(false);
      setMessage('Push disabled on this device. Your inbox stays available.');
    } catch (e) {
      setMessage(e instanceof Error ? e.message : 'Could not disable notifications.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal
      title="PepUp, on your phone"
      subtitle="A shared workspace that goes where the work is."
      onClose={onClose}
      locked={busy}
    >
      <div className="stack">
        <section className="install-section">
          <span className="stat-icon">
            <Download size={22} />
          </span>
          <div>
            <h3>Install on iPhone</h3>
            <p>
              Open the app’s HTTPS address in Safari. Tap Share, then{' '}
              <strong>Add to Home Screen</strong> and Add. Open PepUp from the new icon and sign in.
            </p>
            <p className="muted">
              Background push requires iOS / iPadOS 16.4 or later and the Home Screen app.
            </p>
          </div>
        </section>
        <section className="install-section">
          <span className="stat-icon">
            <Smartphone size={22} />
          </span>
          <div>
            <h3>Install on Android</h3>
            <p>
              Open the app in Chrome. Tap the three-dot menu, then <strong>Install app</strong> or{' '}
              <strong>Add to Home screen</strong>. Open PepUp and sign in.
            </p>
          </div>
        </section>
        <section className="install-section">
          <span className="stat-icon">
            <Bell size={22} />
          </span>
          <div>
            <h3>Background notifications</h3>
            <p>
              Opt in on each device. Push uses a generic message; open your private inbox to see the
              details.
            </p>
            {!supported && (
              <p className="muted">
                Push is unavailable in this browser. Your persistent inbox still works.
              </p>
            )}
            <button
              className="button primary"
              disabled={demo || busy || !supported}
              onClick={() => void (enabled ? disable() : enable())}
            >
              {busy ? 'Please wait…' : enabled ? 'Disable on this device' : 'Enable notifications'}
            </button>
          </div>
        </section>
        {message && (
          <div className="notice neutral" role="status">
            {message}
          </div>
        )}
        <div className="notice neutral">
          Keep PepUp online to submit changes. Missed updates are retrieved automatically when you
          reconnect or reopen the app.
        </div>
      </div>
    </Modal>
  );
}
