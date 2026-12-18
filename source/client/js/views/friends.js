import { api } from '../api.js';
import { h } from '../dom.js';
import { field, formError, onSubmit } from '../forms.js';
import { showLoading, showError, showContent } from '../states.js';
import { confirmDialog } from '../components/modal.js';
import { toast, toastError } from '../components/toast.js';

export async function render(app) {
  const content = h('div', {});
  const form = h('form', { class: 'form' },
    field({
      form: 'add-friend', name: 'username', label: 'Add a friend by username',
      attrs: { required: true, maxlength: 20, autocomplete: 'off', spellcheck: 'false' },
    }),
    formError(),
    h('div', { class: 'form-actions' }, h('button', { class: 'button button-primary', type: 'submit' }, 'Send request')));

  onSubmit(form, async (data) => {
    const { data: res } = await api('/friends/requests', { method: 'POST', body: { username: data.get('username').trim() } });
    form.reset();
    toast(`Friend request sent to ${res.user.displayName}`);
    await load();
  });

  app.append(h('div', { class: 'page' },
    h('h1', {}, 'Friends'),
    h('div', { class: 'card' }, form),
    h('div', { class: 'spaced' }, content)));

  const action = (label, handler, cls = '') => {
    const button = h('button', { class: `button button-small ${cls}`, type: 'button' }, label);
    button.addEventListener('click', async () => {
      button.disabled = true;
      try {
        await handler();
        await load();
      } catch (err) {
        toastError(err);
        button.disabled = false;
      }
    });
    return button;
  };

  const person = (user, ...actions) => h('li', { class: 'list-item' },
    h('div', { class: 'list-item-main' }, h('strong', {}, user.displayName), ' ', h('span', { class: 'muted' }, `@${user.username}`)),
    h('div', { class: 'row' }, actions));

  const section = (title, items, empty) => h('section', { class: 'card' },
    h('h2', {}, `${title} (${items.length})`),
    items.length ? h('ul', { class: 'list' }, items) : h('p', { class: 'muted' }, empty));

  async function load() {
    try {
      const { data } = await api('/friends');
      showContent(content, h('div', { class: 'stack' },
        section('Requests for you', data.incoming.map((u) => person(u,
          action('Accept', () => api(`/friends/requests/${u.id}/accept`, { method: 'POST' }).then(() => toast(`You and ${u.displayName} are now friends`)), 'button-primary'),
          action('Decline', () => api(`/friends/requests/${u.id}`, { method: 'DELETE' })))),
        'No pending requests.'),
        section('Your friends', data.friends.map((u) => person(u,
          action('Unfriend', async () => {
            const ok = await confirmDialog({
              title: `Unfriend ${u.displayName}?`,
              message: 'They stay on any shared maps and co-written entries until you remove them there. Their ratings will no longer count in your averages.',
              confirmLabel: 'Unfriend',
              danger: true,
            });
            if (ok) await api(`/friends/${u.id}`, { method: 'DELETE' });
          }, 'button-danger'))),
        'No friends yet — add someone by their username above.'),
        section('Requests you sent', data.outgoing.map((u) => person(u,
          action('Cancel', () => api(`/friends/requests/${u.id}`, { method: 'DELETE' })))),
        'No outgoing requests.')));
    } catch (err) {
      showError(content, err, load);
    }
  }

  showLoading(content);
  await load();
}

export function destroy() {}
