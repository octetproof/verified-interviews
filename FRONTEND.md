# Changing the front end

Everything people see lives in two places. Neither needs Octet, a licence or Google to work on.

| What | Where | Notes |
| --- | --- | --- |
| The look (colours, type, spacing, buttons, cards) | `public/app.css` | Plain CSS. The top half is the layout; the bottom half ("Night") is the dark Octet-style theme that sets colours and fonts. |
| The landing page | `public/index.html` | Plain HTML, served at `/`. Rewrite it freely. Keep links to `/signin` for sign-up. |
| Images, video, fonts, icons | `public/` | Anything in `public/` is served at `/static/<name>`, e.g. `public/launch.mp4` → `/static/launch.mp4`. Video seeking works (Safari too). |
| Every other page (sign-in, settings, dashboard, booking, join, phone, interview page, privacy, terms) | `lib/ui/` | One function per page, returning HTML. The words, layout and classes are all here; the logic that decides what to show is passed in. |

## Work on it locally

```bash
cd verified-interviews
./local.sh dev
```

Open http://localhost:3001. This is rehearsal mode (no Octet, no Google): sign in with any name and email, book, and
join, using the link under the QR code for the phone step and the "pretend" menus to test refusals. Changes to
`public/` show on reload; changes to `lib/ui/` restart the app by themselves (reload after a second).
`./local.sh stop` stops it.

To see a page on a phone-sized screen, use your browser's device toolbar (Chrome: View > Developer > Developer
Tools, then the phone icon).

## Rules of thumb

- Keep element `id`s that scripts use (`go`, `amount`, `link`, `copy`, `grid`, `times`, `form`, `start`, `body`, `st1`
  to `st3`, `pretend-*`, `run`), and the form field `name`s: the pages' scripts and the server rely on them.
- Use `esc(value)` for HTML text and quoted attributes, `json(value)` for data in inline scripts, and `textContent` for text inserted in the browser. Only link to trusted URL schemes.
- Colours: use the CSS variables at the top of the Night section (`--bg`, `--surface`, `--ink`, `--brand`, `--ok`,
  `--bad`, ...) rather than new hex values, so the pages stay consistent.
- Fonts are open-source (IBM Plex Mono for headings, Stack Sans Text, JetBrains Mono) and served by the app from
  `public/fonts/`, declared in `public/fonts.css`. Don't link Google Fonts or any other font service: visitors' browsers
  shouldn't call third parties. Don't add Octet's licensed fonts to this repository.

## Getting changes live

Open a pull request. Once it's merged into `main`, the server picks it up within about two minutes by itself (it checks
the code compiles, restarts, and rolls back if the new version doesn't start). `sudo verified-interviews deploys` on
the server shows what it picked up.
