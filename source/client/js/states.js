import { h, clear } from './dom.js';

// The four list states: loading, empty, error (with retry) and normal
export function showLoading(container, rows = 3) {
  clear(container).append(...Array.from({ length: rows }, () => h('div', { class: 'skeleton', 'aria-hidden': 'true' })));
  container.setAttribute('aria-busy', 'true');
}

export function showEmpty(container, message, action) {
  container.removeAttribute('aria-busy');
  clear(container).append(h('div', { class: 'state-message' }, h('p', {}, message), action));
}

export function showError(container, err, retry) {
  container.removeAttribute('aria-busy');
  clear(container).append(h('div', { class: 'state-message state-error', role: 'alert' },
    h('p', {}, err.message || 'Could not load this'),
    retry && h('button', { class: 'button', type: 'button', onclick: retry }, 'Retry')));
}

export function showContent(container, ...nodes) {
  container.removeAttribute('aria-busy');
  clear(container).append(...nodes);
}
