import { useCallback, useEffect, useRef, useState } from 'react';
import { Bell } from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import { API_BASE_URL } from '../../constants';
import { apiRequest } from '../../services/api';
import { useAuth } from '../../hooks/useAuth';

type Notice = {
  id: string;
  kind?: string;
  title: string;
  body: string;
  entity_type?: string | null;
  entity_id?: string | null;
  read_at?: string | null;
  due_at?: string | null;
  created_at?: string;
};

type Summary = { unread: number; timezone: string; reminders: Notice[] };

const PATHS: Record<string, string> = {
  task: '/dashboard/tasks/',
  enquiry: '/dashboard/enquiries/',
  opportunity: '/dashboard/opportunities/',
  quotation: '/dashboard/quotations/',
  complaint: '/dashboard/complaints/'
};

export function recordPath(type?: string | null, id?: string | null): string | null {
  if (!type || !id || !PATHS[type]) return null;
  return `${PATHS[type]}${id}`;
}

function when(value: string | null | undefined, timeZone: string): string {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short', timeZone }).format(date);
}

export function NotificationCenter() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [summary, setSummary] = useState<Summary | null>(null);
  const [items, setItems] = useState<Notice[] | null>(null);
  const [error, setError] = useState('');
  const [live, setLive] = useState(false);
  const [popupIndex, setPopupIndex] = useState(0);
  const abortRef = useRef<AbortController | null>(null);

  const load = useCallback(async () => {
    const [summaryRes, listRes] = await Promise.all([
      apiRequest('/notifications/summary'),
      apiRequest('/notifications?page=1&pageSize=8')
    ]);
    setSummary(summaryRes.data as Summary);
    setItems(((listRes.data as { items: Notice[] }).items) ?? []);
    setError('');
  }, []);

  useEffect(() => {
    let stopped = false;
    let poll: number | undefined;
    let retry: number | undefined;
    const refresh = () => {
      load().catch((err: unknown) => {
        if (!stopped) setError(err instanceof Error ? err.message : 'Notifications could not be loaded');
      });
    };
    const connect = () => {
      if (stopped || document.visibilityState === 'hidden') return;
      const token = localStorage.getItem('crm_auth_token');
      if (!token) return;
      const controller = new AbortController();
      abortRef.current = controller;
      fetch(`${API_BASE_URL}/notifications/stream`, { headers: { Authorization: `Bearer ${token}` }, signal: controller.signal })
        .then(async (response) => {
          if (!response.ok || !response.body) throw new Error('Live updates are unavailable');
          setLive(true);
          if (poll) window.clearInterval(poll);
          poll = undefined;
          refresh();
          const reader = response.body.getReader();
          const decoder = new TextDecoder();
          let buffer = '';
          while (!stopped) {
            const chunk = await reader.read();
            if (chunk.done) break;
            buffer += decoder.decode(chunk.value, { stream: true });
            if (buffer.includes('event: notification')) {
              buffer = '';
              refresh();
            }
          }
          throw new Error('Live updates disconnected');
        })
        .catch(() => {
          if (stopped || controller.signal.aborted) return;
          setLive(false);
          if (!poll) poll = window.setInterval(refresh, 25000);
          retry = window.setTimeout(connect, 3000);
        });
    };
    refresh();
    connect();
    const onHide = () => {
      if (document.visibilityState === 'visible') refresh();
    };
    document.addEventListener('visibilitychange', onHide);
    return () => {
      stopped = true;
      abortRef.current?.abort();
      if (poll) window.clearInterval(poll);
      if (retry) window.clearTimeout(retry);
      document.removeEventListener('visibilitychange', onHide);
    };
  }, [user?.id, load]);

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open]);

  const reminders = summary?.reminders ?? [];
  const current = reminders[Math.min(popupIndex, Math.max(reminders.length - 1, 0))];
  const timezone = summary?.timezone || 'UTC';

  const mark = async (id: string) => {
    await apiRequest(`/notifications/${id}/read`, { method: 'POST' });
    await load();
  };
  const markAll = async () => {
    await apiRequest('/notifications/read-all', { method: 'POST' });
    await load();
  };
  const snooze = async (id: string, until: string) => {
    await apiRequest(`/notifications/${id}/snooze`, { method: 'POST', body: JSON.stringify({ until }) });
    setPopupIndex(0);
    await load();
  };
  const openRecord = async (notice: Notice) => {
    await apiRequest(`/notifications/${notice.id}/acknowledge`, { method: 'POST' });
    const path = recordPath(notice.entity_type, notice.entity_id);
    setOpen(false);
    if (path) navigate(path);
    await load();
  };

  const unread = summary?.unread ?? 0;
  return (
    <div className="note-wrap">
      <button className="crm-icon" type="button" aria-label="Notifications" aria-expanded={open} aria-haspopup="dialog" onClick={() => setOpen((value) => !value)}>
        <Bell size={18} />
        {unread > 0 ? <span className="note-badge">{unread > 9 ? '9+' : unread}</span> : null}
      </button>
      {open ? (
        <div className="note-panel" role="dialog" aria-label="Notifications">
          <div className="note-head">
            <strong>Notifications</strong>
            <span className="note-live">{live ? 'Live' : 'Checking for updates'}</span>
            <button type="button" onClick={markAll} disabled={unread === 0}>Mark all read</button>
          </div>
          {error ? <p className="note-state" role="alert">{error}</p> : null}
          {!error && items === null ? <p className="note-state">Loading notifications</p> : null}
          {!error && items && items.length === 0 ? <p className="note-state">No notifications yet</p> : null}
          {items?.map((item) => {
            const path = recordPath(item.entity_type, item.entity_id);
            return (
              <div className={item.read_at ? 'note-item' : 'note-item unread'} key={item.id}>
                <button type="button" onClick={() => (path ? navigate(path) : undefined)}>
                  <span className="note-title">{item.title}</span>
                  <span className="note-body">{item.body}</span>
                  <span className="note-time">{when(item.created_at, timezone)}</span>
                </button>
                {item.read_at ? null : <button type="button" onClick={() => mark(item.id)}>Mark read</button>}
              </div>
            );
          })}
          <Link className="note-all" to="/dashboard/notifications" onClick={() => setOpen(false)}>View all notifications</Link>
        </div>
      ) : null}
      {current ? (
        <div className="note-pop" role="status">
          <p className="note-kicker">Reminder {reminders.length > 1 ? `${Math.min(popupIndex, reminders.length - 1) + 1} of ${reminders.length}` : ''}</p>
          <h2>{current.title}</h2>
          <p>{current.body}</p>
          {current.due_at ? <p className="note-time">Due {when(current.due_at, timezone)}</p> : null}
          <div className="note-actions">
            <button className="btn btn-primary" type="button" onClick={() => openRecord(current)}>Open record</button>
            <button className="btn btn-outline" type="button" onClick={() => snooze(current.id, '10m')}>10 minutes</button>
            <button className="btn btn-outline" type="button" onClick={() => snooze(current.id, '30m')}>30 minutes</button>
            <button className="btn btn-outline" type="button" onClick={() => snooze(current.id, '1h')}>1 hour</button>
            <button className="btn btn-outline" type="button" onClick={() => snooze(current.id, 'tomorrow')}>Tomorrow</button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
