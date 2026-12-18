import { api } from '../api.js';
import { h } from '../dom.js';
import { state, setUser } from '../state.js';
import { toast, toastError } from '../components/toast.js';

async function logOut() {
  try {
    await api('/auth/logout', { method: 'POST' });
  } catch (err) {
    toastError(err);
  }
  setUser(null);
  location.hash = '#/login';
}

// The signed-in user's own settings: public ratings and the default rating view
export function render(app) {
  const user = state.user;

  async function save(changes, message) {
    try {
      const { data } = await api('/me/preferences', { method: 'PATCH', body: changes });
      setUser(data.user);
      toast(message);
    } catch (err) {
      toastError(err);
      draw();   // put the controls back to the saved values
    }
  }

  const sharing = h('section', { class: 'card' });
  const view = h('section', { class: 'card' });

  function draw() {
    const share = h('input', { type: 'checkbox', role: 'switch', id: 'share-ratings', class: 'switch', checked: state.user.shareRatings });
    share.addEventListener('change', () => save({ shareRatings: share.checked },
      share.checked ? 'Your ratings now count in public averages' : 'Your ratings are no longer in public averages'));
    sharing.replaceChildren(
      h('h2', {}, 'Public ratings'),
      h('div', { class: 'setting-row' },
        h('label', { for: 'share-ratings' }, 'Include my ratings in public averages'),
        share),
      h('p', { class: 'muted' },
        'Public averages combine everyone who rated the same place on any map. They are anonymous: nobody can see which score is yours, '
        + 'and a place shows a public average only once at least 3 people have rated it. Your friends always see your ratings, whatever you choose here.'));

    const option = (value, label, hint) => h('label', { class: 'choice' },
      h('input', { type: 'radio', name: 'rating-scope', value, checked: state.user.ratingScope === value,
        onchange: () => save({ ratingScope: value }, `Maps now show ${label.toLowerCase()} ratings`) }),
      h('span', {}, h('strong', {}, label), h('span', { class: 'muted' }, hint)));
    view.replaceChildren(
      h('h2', {}, 'Ratings shown on maps'),
      h('fieldset', { class: 'choices' },
        h('legend', { class: 'visually-hidden' }, 'Ratings shown on maps'),
        option('friends', 'Friends only', 'Only you and your friends'),
        option('everyone', 'Everyone', 'The anonymous public average')),
      h('p', { class: 'muted' }, 'You can also switch on any map. Pinty remembers your last choice on every device.'));
  }

  draw();
  app.append(h('div', { class: 'page page-narrow stack' },
    h('div', { class: 'page-header' }, h('h1', {}, 'Profile')),
    h('section', { class: 'card profile-card' },
      h('span', { class: 'avatar avatar-large', 'aria-hidden': 'true' }, [...user.displayName.trim()][0]?.toUpperCase() ?? ''),
      h('div', {}, h('h2', {}, user.displayName), h('p', { class: 'muted' }, `@${user.username}`)),
      h('button', { class: 'button button-danger', type: 'button', onclick: logOut }, 'Log out')),
    sharing, view));
}

export function destroy() {}
