import { api } from '../api.js';
import { h } from '../dom.js';
import { setUser } from '../state.js';
import { field, formError, onSubmit } from '../forms.js';

const GOOGLE_ERRORS = {
  google_failed: 'Google sign-in did not complete. Please try again.',
  google_cancelled: 'Google sign-in was cancelled.',
  google_email_taken: 'A Pinty account already uses this Google email. Log in with your username and password instead.',
};

const GOOGLE_LOGO = 'data:image/svg+xml,' + encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48">'
  + '<path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/>'
  + '<path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"/>'
  + '<path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"/>'
  + '<path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/>'
  + '</svg>');

// "Continue with Google" plus an "or" divider, shown only when the server has it configured
function googleSection() {
  const slot = h('div', { class: 'oauth', hidden: true });
  api('/auth/providers', { redirectOn401: false }).then(({ data }) => {
    if (!data.google) return;
    slot.append(
      h('a', { class: 'button button-google', href: '/api/auth/google' },
        h('img', { src: GOOGLE_LOGO, alt: '', width: 18, height: 18 }), 'Continue with Google'),
      h('p', { class: 'oauth-divider' }, h('span', {}, 'or')));
    slot.hidden = false;
  }).catch(() => {});
  return slot;
}

function afterLogin(user, query) {
  setUser(user);
  const next = query.get('next');
  // Only follow in-app hash routes
  location.hash = next && next.startsWith('#/') && !next.startsWith('#/login') ? next : '#/';
}

export const login = {
  render(app, { query }) {
    const form = h('form', { class: 'form', novalidate: false },
      field({ form: 'login', name: 'username', label: 'Username', attrs: { required: true, autocomplete: 'username', maxlength: 20 } }),
      field({ form: 'login', name: 'password', label: 'Password', type: 'password', attrs: { required: true, autocomplete: 'current-password' } }),
      formError(),
      h('div', { class: 'form-actions' }, h('button', { class: 'button button-primary', type: 'submit' }, 'Log in')));

    onSubmit(form, async (data) => {
      const { data: res } = await api('/auth/login', {
        method: 'POST',
        body: { username: data.get('username').trim(), password: data.get('password') },
        redirectOn401: false,
      });
      afterLogin(res.user, query);
    });

    const registerLink = h('a', { href: `#/register${query.get('next') ? `?next=${encodeURIComponent(query.get('next'))}` : ''}` }, 'Create an account');
    app.append(h('div', { class: 'page page-narrow' },
      h('h1', {}, 'Log in to Pinty'),
      h('p', { class: 'muted' }, 'Maps you share with friends, with ratings only your friends can see.'),
      GOOGLE_ERRORS[query.get('error')] && h('p', { class: 'notice notice-error', role: 'alert' }, GOOGLE_ERRORS[query.get('error')]),
      h('div', { class: 'card' }, googleSection(), form),
      h('p', { class: 'spaced' }, 'New here? ', registerLink)));
    form.elements.username.focus();
  },
  destroy() {},
};

export const register = {
  render(app, { query }) {
    const form = h('form', { class: 'form' },
      field({
        form: 'register', name: 'username', label: 'Username', hint: '3-20 letters, digits or underscores',
        attrs: { required: true, autocomplete: 'username', minlength: 3, maxlength: 20, pattern: '[A-Za-z0-9_]{3,20}' },
      }),
      field({ form: 'register', name: 'displayName', label: 'Display name', attrs: { required: true, maxlength: 40, autocomplete: 'nickname' } }),
      field({ form: 'register', name: 'email', label: 'Email', type: 'email', attrs: { required: true, autocomplete: 'email', maxlength: 254 } }),
      field({
        form: 'register', name: 'password', label: 'Password', type: 'password', hint: 'At least 8 characters, with letters and digits',
        attrs: { required: true, minlength: 8, maxlength: 72, autocomplete: 'new-password', pattern: '(?=.*[A-Za-z])(?=.*\\d).{8,72}' },
      }),
      formError(),
      h('div', { class: 'form-actions' }, h('button', { class: 'button button-primary', type: 'submit' }, 'Create account')));

    onSubmit(form, async (data) => {
      const { data: res } = await api('/auth/register', {
        method: 'POST',
        body: {
          username: data.get('username').trim(),
          displayName: data.get('displayName').trim(),
          email: data.get('email').trim(),
          password: data.get('password'),
        },
      });
      afterLogin(res.user, query);
    });

    app.append(h('div', { class: 'page page-narrow' },
      h('h1', {}, 'Create your account'),
      h('div', { class: 'card' }, googleSection(), form),
      h('p', { class: 'spaced' }, 'Already have an account? ', h('a', { href: '#/login' }, 'Log in'))));
    form.elements.username.focus();
  },
  destroy() {},
};

// After Google sign-in: a new user picks the username friends will find them by
export const googleRegister = {
  async render(app, { query }) {
    const { data: { pending } } = await api('/auth/google/pending', { redirectOn401: false });
    if (!pending) {
      app.append(h('div', { class: 'page page-narrow' },
        h('h1', {}, 'Finish signing up'),
        h('p', {}, 'This Google sign-in has expired. ', h('a', { href: '#/login' }, 'Start again'), '.')));
      return;
    }

    const form = h('form', { class: 'form' },
      field({
        form: 'google', name: 'username', label: 'Username', value: pending.suggestedUsername,
        hint: 'Friends add you by this name. 3-20 letters, digits or underscores',
        attrs: { required: true, autocomplete: 'username', minlength: 3, maxlength: 20, pattern: '[A-Za-z0-9_]{3,20}' },
      }),
      field({ form: 'google', name: 'displayName', label: 'Display name', value: pending.displayName, attrs: { required: true, maxlength: 40, autocomplete: 'nickname' } }),
      formError(),
      h('div', { class: 'form-actions' }, h('button', { class: 'button button-primary', type: 'submit' }, 'Create account')));

    onSubmit(form, async (data) => {
      const { data: res } = await api('/auth/google/complete', {
        method: 'POST',
        body: { username: data.get('username').trim(), displayName: data.get('displayName').trim() },
      });
      afterLogin(res.user, query);
    });

    app.append(h('div', { class: 'page page-narrow' },
      h('h1', {}, 'Finish signing up'),
      h('p', { class: 'muted' }, 'Signed in with Google as ', h('strong', {}, pending.email), '.'),
      h('div', { class: 'card' }, form)));
    form.elements.username.focus();
  },
  destroy() {},
};
