# SEO and link previews

How the wallet tells search engines and link-preview bots what each page is, and how
staging and branch previews stay out of search results.

## What runs where

| Reader | Runs JS? | What it sees |
|---|---|---|
| Google, Bing | yes | Per-route title, description, robots and canonical. `RouteMeta` in `src/App.tsx` writes them from `src/config/seo.ts` on every navigation. `ProjectPage` then sets the app's own name and tagline. |
| Slack, X, LinkedIn, Telegram, Discord previews | no | Only the static tags in `src/index.html`: one site-wide title, description and `og-image.jpg`. |
| Any crawler | n/a | `public/robots.txt`, `public/sitemap.xml`, `public/llms.txt` and the JSON-LD block in `src/index.html`. |

Rules the code follows:

- **One table.** Every route in `src/App.tsx` has an entry in `ROUTES` (`src/config/seo.ts`)
  with its title, description and whether it is indexed. A unit test fails when a route
  is added without one, and when `public/sitemap.xml` stops listing exactly the indexable
  routes. Titles stay within 60 characters and descriptions within 155, with no
  em-dashes and none of the banned brand words (also tested).
- **Indexed:** `/`, `/explore`, `/apps/:slug`, `/about`, `/developers`, `/developers/docs`,
  `/markets`, `/explore-agents`, `/network` (one canonical for all its block and commitment
  links). **Not indexed:** `/connect` (the dApp popup), `/home`
  (per-user desktop), `/agents/*` (messages and framed third-party sites),
  `/apps/:slug?preview=true` (unpublished drafts), and any unknown path.
- **Canonical URLs always point at production** (`https://sphere.unicity.network`),
  whichever host served the page. Staging and previews serve the same pages, and this is
  what keeps them from looking like separate sites.
- **Tags are updated in place.** `applyPageMeta` (`src/hooks/usePageMeta.ts`) rewrites the
  tags `index.html` already has. React 19's `<meta>` hoisting is not used, because it
  appends a second description next to the static one.
- **Unknown paths** render `NotFoundPage` with noindex. nginx still answers 200 for them
  (it serves `index.html` for every path), so the noindex is what keeps them out.
- **`/apps/:slug`** shows "Project not found" only on an API 404. While the maintenance
  check is pending, the query is disabled and the page shows a spinner. During
  maintenance it shows the maintenance screen.

## Keeping a deployment out of search: `SEO_NOINDEX`

| Deployment | How | Effect |
|---|---|---|
| Production | `SEO_NOINDEX` unset | Baked `robots.txt` (crawl allowed, sitemap), routes indexed per the table. |
| Staging (`sphere.staging.unicity.network`) | Task-definition env `SEO_NOINDEX=true` | `deploy/runtime-config.sh` writes a Disallow-all `robots.txt`, adds `X-Robots-Tag: noindex, nofollow` to every response, and writes the key to `runtime-config.js` so every route says noindex. |
| GitHub Pages previews | Build env `VITE_SEO_NOINDEX: 'true'` in `deploy-pages-branch.yml` | `vite.config.ts` puts a robots noindex meta into `index.html`, and every route says noindex. The two redirect stubs at `/sphere/` carry the meta too. Pages cannot send headers, and its `robots.txt` lives at the github.io root, outside this repo. |

The default is indexable because staging and production run the **same image**: a
noindex default would drop production out of search the first time the image shipped
before its task definition changed. Staging opts out instead.

⚠️ **Staging needs `SEO_NOINDEX=true` on its ECS task definition** (sphere-infra,
`aws/sphere-site`). Until then it stays indexable, as it was before this change. Its
canonical URLs already point at production.

Like every runtime value, a change needs a new task (a fresh container) and a CloudFront
invalidation of `/robots.txt` and `/index.html`.

## The link-preview image

`public/og-image.jpg` (1200x630, about 60 KB) has the splash screen's look: the
`bg-poster.webp` background, the Unicity wordmark, "AGENTSPHERE" in Anton and the "Where
agents trade" pill. Its source is `docs/seo/og-image.html`, which loads the fonts from
`node_modules/@unicitylabs/sphere-ui`. To re-render it after an edit (run `npm ci` first):

```powershell
& "C:\Program Files\Google\Chrome\Application\chrome.exe" --headless=new --hide-scrollbars --allow-file-access-from-files --force-device-scale-factor=1 --window-size=1200,630 --virtual-time-budget=3000 --screenshot="$PWD\public\og-image.jpg" "$PWD\docs\seo\og-image.html"
```

The same flags work with Chrome on macOS or Linux. The file extension picks JPEG.

## Not done yet

- **Catalog pages in the sitemap.** `/apps/:slug` pages come from sphere-api, so the static
  sitemap cannot list them. Crawlers reach them through the `<a href>` cards on `/explore`,
  but only the first 24 (the type tabs and "Load more" are buttons). A sitemap served by
  sphere-api, linked from `robots.txt`, would cover all of them.
- **Per-app link previews.** Preview bots never run JS, so a shared `/apps/:slug` link
  shows the site-wide card. Per-app cards need the tags in the HTML itself, at the edge
  (a CloudFront function) or by prerendering.
- **Search Console / Bing Webmaster.** Verify `sphere.unicity.network` and submit
  `https://sphere.unicity.network/sitemap.xml`. This needs DNS or account access.
