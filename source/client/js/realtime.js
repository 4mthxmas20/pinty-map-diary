import { api } from './api.js';

// Ably's Server-Sent Events endpoint (receive) and REST API (publish): no client library needed
const SSE_URL = 'https://realtime.ably.io/event-stream';
const REST_URL = 'https://rest.ably.io';
const RETRY_MS = 30_000;

// Calls onChange whenever something on the server may have changed. Uses Ably
// when the server has it configured (instant, with a slow safety poll) and
// falls back to polling otherwise or whenever the live connection drops.
// Overlapping refreshes are merged, and hidden tabs do not poll.
// onMessage(name, data, clientId) sees each live message first; returning true
// means it was handled and no refresh is needed (e.g. live pen strokes).
// Returns a function that stops watching; its .publish(name, data) sends a
// message on the session's or board's channel when the token allows it.
export function watch({ sessionId = null, boardId = null, onChange, onMessage, pollMs = 3000, livePollMs = 20_000, onMode }) {
  let stopped = false;
  let source = null;
  let timer = null;
  let retry = null;
  let running = false;
  let again = false;
  let token = null;
  let channels = [];

  async function refresh() {
    if (stopped) return;
    if (running) { again = true; return; }
    running = true;
    try { await onChange(); } catch { /* the view shows its own errors */ }
    running = false;
    if (again) { again = false; refresh(); }
  }

  function poll(ms) {
    clearInterval(timer);
    timer = setInterval(() => { if (!document.hidden) refresh(); }, ms);
  }

  function fallBack() {
    source?.close();
    source = null;
    poll(pollMs);
    onMode?.('polling');
    clearTimeout(retry);
    retry = setTimeout(connect, RETRY_MS);
  }

  async function connect() {
    if (stopped) return;
    try {
      const query = sessionId ? `?sessionId=${sessionId}` : boardId ? `?boardId=${boardId}` : '';
      const { data } = await api(`/me/realtime${query}`, { redirectOn401: false });
      if (stopped) return;
      if (!data.enabled) {
        poll(pollMs);
        onMode?.('polling');
        return;
      }
      token = data.token;
      channels = data.channels;
      const params = new URLSearchParams({ v: '1.2', channels: data.channels.join(','), accessToken: data.token });
      source = new EventSource(`${SSE_URL}?${params}`);
      source.onopen = () => { poll(livePollMs); onMode?.('live'); };
      source.onmessage = (event) => {
        let handled = false;
        try {
          const msg = JSON.parse(event.data);
          handled = Boolean(onMessage?.(msg.name, msg.data ? JSON.parse(msg.data) : {}, msg.clientId));
        } catch { /* not ours to parse; just refresh */ }
        if (!handled) refresh();
      };
      source.onerror = () => { if (!stopped) { fallBack(); refresh(); } };
    } catch {
      fallBack();
    }
  }

  const onVisible = () => { if (!document.hidden) refresh(); };
  document.addEventListener('visibilitychange', onVisible);
  poll(pollMs);
  connect();

  const stop = () => {
    stopped = true;
    source?.close();
    clearInterval(timer);
    clearTimeout(retry);
    document.removeEventListener('visibilitychange', onVisible);
  };
  // Fire and forget: live messages are a nicety, the saved data is the truth
  stop.publish = (name, data) => {
    const channel = channels[channels.length - 1];
    if (!token || !source || !channel || channel.includes(':user:')) return;
    fetch(`${REST_URL}/channels/${encodeURIComponent(channel)}/messages`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${btoa(token)}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, data: JSON.stringify(data) }),
    }).catch(() => {});
  };
  return stop;
}
