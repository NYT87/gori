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
