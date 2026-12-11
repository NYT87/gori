# Docs site: home page, docs overview and integrations list

Short design, approved 2026-12-11.

## Intent

The site at `nyt87.github.io/gori` opens on a grid of doc cards. It should open on a basic product page that says Gori is self-hosted and points anyone who wants hosting to Gori Cloud, keep the documentation one click away in its usual layout, and list the available integrations with filters.

## Goals

- **Home (`index.html`):** the README banner (`docs/assets/banners/readme-banner.png`) as the hero image, with alt text carrying its words. One paragraph: Gori is self-hosted, on your own Cloudflare account or Docker, with your own keys and data. Buttons: deploy it yourself (deployment doc), browse integrations, and a quieter link to Gori Cloud (`CLOUD_URL`) for a hosted version.
- **Docs overview (`docs.html`):** the current index content (doc cards and "New here?") in the doc page layout: left sidebar with "Overview" current, article in the middle. Every doc page's sidebar "Overview" link points to it. Doc URLs (`agents.html` and the rest) don't change.
- **Integrations (`integrations.html`):** a full-width page built at build time from `@gorihq/integrations`. One card per integration: English and Korean name, English description, sign-in type, and its tools with read or write marked. Filters in the browser: text search, sign-in type (OAuth, platform key, own key), and tool access (read, write). With JavaScript off, every integration shows.
- **Header:** Home, Documentation, Integrations, Gori Cloud, with the current section marked.

## Non-goals

- Community npm packages (issue #12) and verified marks.
- Korean versions of the pages.
- Any change to the docs' Markdown sources.

## Constraints

- The site loads nothing from other hosts, and the build makes no network calls.
- Reuse `@nyt87/ui` classes and the existing `site.css`; no new dependencies.
- Pure rendering stays in `render.js` (tested without the filesystem); `build.js` does file work.

## Approaches

1. **Extend the existing generator (chosen):** two new pages and a moved overview, rendered by `render.js`, data read from the installed `@gorihq/integrations` package. Small, fits what exists.
2. Generate an integrations Markdown doc and publish it as a doc page: no filters, and the list would live in `docs/` as a second source to keep in step.
3. A separate site or framework: far more than a basic home page needs.

## Left to the builder

- Exact copy for the home paragraph and card labels.
- Filter markup and how `client.js` applies it (attributes on each card, `hidden`).
- 404 page links to the home page as now.
