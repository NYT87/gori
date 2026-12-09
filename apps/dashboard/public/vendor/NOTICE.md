# Vendored design system

These files are a pinned, built copy of the nyt87 design system, which is MIT licensed (see `LICENSE`). The icons
sprite also contains artwork under other licences: see `THIRD-PARTY-NOTICES.md`. Both files must stay with the
copy. Do not edit the vendored files: regenerate with `npm run vendor:dashboard` (maintainers; no token needed,
the packages are public on npmjs.org) after changing `apps/dashboard/vendor/versions.json`.

- `@nyt87/tokens` 0.1.5
- `@nyt87/ui` 0.3.2
- `@nyt87/icons` 1.1.0

- `tokens.css` from `@nyt87/tokens/dist/tokens.css`
- `gori.css` from `@nyt87/tokens/dist/themes/gori.css`
- `ui.css` from `@nyt87/ui/dist/styles.css`
- `menu.js` from `@nyt87/ui/dist/menu.js`
- `modal.js` from `@nyt87/ui/dist/modal.js`
- `tabs.js` from `@nyt87/ui/dist/tabs.js`
- `copy.js` from `@nyt87/ui/dist/copy.js`
- `sprite.svg` from `@nyt87/icons/dist/sprite.svg`
- `LICENSE` from `@nyt87/ui/LICENSE`
- `THIRD-PARTY-NOTICES.md` from `@nyt87/icons/THIRD-PARTY-NOTICES.md`
