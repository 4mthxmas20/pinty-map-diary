import { h } from '../dom.js';

// Messages land in an aria-live region so screen readers announce them
export function toast(message, { type = 'info', timeout = 4000 } = {}) {
  const region = document.getElementById('toasts');
  const el = h('div', { class: `toast${type === 'error' ? ' toast-error' : ''}` }, message);
  region.append(el);
  setTimeout(() => el.remove(), timeout);
}

export const toastError = (err) => toast(err.message || 'Something went wrong', { type: 'error', timeout: 6000 });
