// Shared client state: who is logged in and which map is open
export const state = {
  user: null,
  currentMap: null,
};

export function setUser(user) {
  state.user = user;
  document.dispatchEvent(new CustomEvent('pinty:user', { detail: user }));
}

// Eat (ratings, dining sessions) or Play (diaries, drawing). Remembered on this
// device; a storage failure just means starting in Eat mode next time.
const MODE_KEY = 'pinty:mode';
export function getMode() {
  try { return localStorage.getItem(MODE_KEY) === 'play' ? 'play' : 'eat'; } catch { return 'eat'; }
}
export function setMode(mode) {
  try { localStorage.setItem(MODE_KEY, mode); } catch { /* ignore */ }
}
