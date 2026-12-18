import { api } from '../api.js';
import { h } from '../dom.js';
import { state } from '../state.js';
import { formError, onSubmit } from '../forms.js';
import { showLoading, showError, showContent } from '../states.js';
import { confirmDialog } from '../components/modal.js';
import { toast, toastError } from '../components/toast.js';
import { mapFields, readMapForm } from './mapForm.js';

const ROLES = [['editor', 'Editor'], ['viewer', 'Viewer']];

const roleSelect = (id, value, label) => h('select', { id, 'aria-label': label },
  ROLES.map(([v, text]) => h('option', { value: v, selected: v === value }, text)));

export async function render(app, { mapId }) {
  const root = h('div', { class: 'page' });
  app.append(root);

  const load = async () => {
    showLoading(root);
    try {
      const [{ data: { map } }, { data: { members } }] = await Promise.all([
        api(`/maps/${mapId}`), api(`/maps/${mapId}/members`),
      ]);
      const friends = map.myRole === 'owner' ? (await api('/friends')).data.friends : [];
      draw(map, members, friends);
    } catch (err) {
      showError(root, err, load);
    }
  };

  function draw(map, members, friends) {
    const isOwner = map.myRole === 'owner';
    const header = h('div', { class: 'page-header' },
      h('h1', {}, isOwner ? 'Map settings' : 'Map members'),
      h('a', { class: 'button', href: `#/maps/${map.id}` }, 'Back to map'));

    const sections = [header];

    if (isOwner) {
      const form = h('form', { class: 'form' },
        mapFields('settings', map),
        formError(),
        h('div', { class: 'form-actions' }, h('button', { class: 'button button-primary', type: 'submit' }, 'Save changes')));
      onSubmit(form, async (data) => {
        const { data: res } = await api(`/maps/${map.id}`, { method: 'PATCH', body: readMapForm(data) });
        toast('Map saved');
        draw(res.map, members, friends);
      });
      sections.push(h('section', { class: 'card' }, h('h2', {}, 'Details'), form));
    } else {
      sections.push(h('p', {}, h('strong', {}, map.title), ` — owned by ${map.owner.displayName}. You are a ${map.myRole}.`));
    }

    // Members
    const memberItems = members.map((m) => {
      const actions = [];
      if (isOwner && m.role !== 'owner') {
        const select = roleSelect(`role-${m.id}`, m.role, `Role for ${m.displayName}`);
        select.addEventListener('change', async () => {
          try {
            await api(`/maps/${map.id}/members/${m.id}`, { method: 'PATCH', body: { role: select.value } });
            toast(`${m.displayName} is now a ${select.value}`);
          } catch (err) {
            toastError(err);
            select.value = m.role;
          }
        });
        const remove = h('button', { class: 'button button-small button-danger', type: 'button' }, 'Remove');
        remove.addEventListener('click', async () => {
          const ok = await confirmDialog({ title: `Remove ${m.displayName}?`, message: 'They will lose access to this map.', confirmLabel: 'Remove', danger: true });
          if (!ok) return;
          try {
            await api(`/maps/${map.id}/members/${m.id}`, { method: 'DELETE' });
            toast(`${m.displayName} removed`);
            load();
          } catch (err) { toastError(err); }
        });
        actions.push(select, remove);
      } else {
        actions.push(h('span', { class: 'badge' }, m.role));
      }
      return h('li', { class: 'list-item' },
        h('div', { class: 'list-item-main' }, h('strong', {}, m.displayName), ' ', h('span', { class: 'muted' }, `@${m.username}`)),
        h('div', { class: 'row' }, actions));
    });

    const memberSection = h('section', { class: 'card' }, h('h2', {}, 'Members'), h('ul', { class: 'list' }, memberItems));

    if (isOwner) {
      const memberIds = new Set(members.map((m) => m.id));
      const candidates = friends.filter((f) => !memberIds.has(f.id));
      if (map.visibility !== 'shared') {
        memberSection.append(h('p', { class: 'muted' }, 'This map is private, so members cannot see it. Make it shared to invite friends.'));
      } else if (!candidates.length) {
        memberSection.append(h('p', { class: 'muted' }, 'All your friends are already members. Only friends can be invited.'));
      } else {
        const who = h('select', { id: 'invite-user', name: 'userId', required: true },
          candidates.map((f) => h('option', { value: f.id }, `${f.displayName} (@${f.username})`)));
        const role = roleSelect('invite-role', 'viewer', 'Role');
        role.name = 'role';
        const inviteForm = h('form', { class: 'form spaced' },
          h('div', { class: 'row' },
            h('div', { class: 'field' }, h('label', { for: 'invite-user' }, 'Invite a friend'), who),
            h('div', { class: 'field' }, h('label', { for: 'invite-role' }, 'Role'), role)),
          formError(),
          h('div', { class: 'form-actions' }, h('button', { class: 'button button-primary', type: 'submit' }, 'Invite')));
        onSubmit(inviteForm, async (data) => {
          await api(`/maps/${map.id}/members`, { method: 'POST', body: { userId: Number(data.get('userId')), role: data.get('role') } });
          toast('Member added');
          load();
        });
        memberSection.append(inviteForm);
      }
    }
    sections.push(memberSection);

    // Danger zone
    const dangerButton = h('button', { class: 'button button-danger', type: 'button' }, isOwner ? 'Delete this map' : 'Leave this map');
    dangerButton.addEventListener('click', async () => {
      const ok = await confirmDialog({
        title: isOwner ? 'Delete map?' : 'Leave map?',
        message: isOwner ? 'All places and entries on this map will be deleted for everyone. This cannot be undone.' : 'You will lose access until the owner invites you again.',
        confirmLabel: isOwner ? 'Delete map' : 'Leave map',
        danger: true,
      });
      if (!ok) return;
      try {
        if (isOwner) await api(`/maps/${map.id}`, { method: 'DELETE' });
        else await api(`/maps/${map.id}/members/${state.user.id}`, { method: 'DELETE' });
        toast(isOwner ? 'Map deleted' : 'You left the map');
        location.hash = '#/my-maps';
      } catch (err) { toastError(err); }
    });
    sections.push(h('section', { class: 'card' }, h('h2', {}, isOwner ? 'Delete map' : 'Leave map'), dangerButton));

    showContent(root, h('div', { class: 'stack' }, sections));
  }

  await load();
}

export function destroy() {}
