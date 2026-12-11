// Theme toggle: an explicit choice persists in localStorage; otherwise the page follows the OS.
const root = document.documentElement;
const button = document.getElementById('theme-toggle');
const mq = matchMedia('(prefers-color-scheme: light)');
const effective = () => root.dataset.theme || (mq.matches ? 'light' : 'dark');

function syncIcon() {
  const dark = effective() === 'dark';
  // Dark theme shows the sun (switch to light); light theme shows the moon.
  button
    .querySelectorAll('svg')
    .forEach((svg) =>
      svg.toggleAttribute(
        'hidden',
        svg.dataset.themeIcon !== (dark ? 'dark' : 'light'),
      ),
    );
  button.setAttribute(
    'aria-label',
    dark ? 'Switch to light theme' : 'Switch to dark theme',
  );
}

button.addEventListener('click', () => {
  root.dataset.theme = effective() === 'dark' ? 'light' : 'dark';
  try {
    localStorage.setItem('gori-theme', root.dataset.theme);
  } catch {
    // Storage may be blocked; the choice then lasts for this page only.
  }
  syncIcon();
});
mq.addEventListener('change', syncIcon);
syncIcon();

// Integrations filters: only on the integrations page; without JavaScript every card stays visible.
const filters = document.getElementById('integration-filters');
if (filters) {
  const q = document.getElementById('filter-q');
  const kind = document.getElementById('filter-kind');
  const access = document.getElementById('filter-access');
  const count = document.getElementById('filter-count');
  const cards = [...document.querySelectorAll('article.integration')];
  const apply = () => {
    const words = q.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
    let shown = 0;
    for (const card of cards) {
      const ok =
        words.every((w) => card.dataset.search.includes(w)) &&
        (kind.value === 'all' || card.dataset.kind === kind.value) &&
        (access.value === 'all' ||
          card.dataset.access.split(' ').includes(access.value));
      card.hidden = !ok;
      if (ok) shown++;
    }
    // The count is the live region: it stays rendered, so screen readers hear each change.
    count.textContent = shown
      ? `${shown} of ${cards.length} integrations`
      : 'No integrations match these filters.';
  };
  filters.addEventListener('input', apply);
  filters.addEventListener('change', apply);
  filters.hidden = false;
  apply();
}
