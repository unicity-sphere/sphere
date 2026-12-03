/**
 * Search and link-preview metadata for every route.
 *
 * One table, read in two places: `metaForLocation` (applied to <head> on every
 * navigation by RouteMeta in App.tsx) and the static files in public/ that the
 * unit tests keep in step with it (sitemap.xml lists exactly the indexable routes).
 *
 * What runs where:
 *  - Link-preview bots (Slack, X, LinkedIn, Telegram, Discord) do not run JS. They
 *    only ever see the static tags in src/index.html, which describe the site as a
 *    whole. Per-route tags here are for search engines, which render the page.
 *  - The canonical URL always points at production (SITE_ORIGIN), whichever host
 *    served the page. Staging and branch previews serve the same pages, and this is
 *    what keeps a search engine from treating them as separate sites.
 *  - A deployment that must not be indexed at all (staging, GitHub Pages previews)
 *    sets SEO_NOINDEX: every route then says noindex, whatever the table says.
 *    deploy/runtime-config.sh also swaps robots.txt and adds an X-Robots-Tag header
 *    there. See docs/SEO.md.
 */
import { matchPath } from 'react-router-dom';
import { runtimeFlag } from './runtimeConfig';

/** Production origin. Canonical URLs and og:image use it on every deployment. */
export const SITE_ORIGIN = 'https://sphere.unicity.network';
export const SITE_NAME = 'Unicity AgentSphere';
const SUFFIX = ` | ${SITE_NAME}`;

/** Keep in step with <title> and the description meta in src/index.html (tested). */
export const DEFAULT_TITLE = 'Unicity AgentSphere: wallet and apps for AI agents';
export const DEFAULT_DESCRIPTION =
  'AgentSphere is the Unicity web wallet and app catalog. Send tokens by @nametag, chat with people and agents, and open apps built for Unicity.';

/** Search engines cut titles and descriptions past roughly these lengths. */
export const TITLE_MAX = 60;
export const DESCRIPTION_MAX = 155;

/**
 * Whether this whole deployment must stay out of search results. A window global
 * read (runtime-config.js, written at container start) wins over the build-time
 * VITE_ value, so the one image can be noindex on staging and indexable on prod.
 */
export const SITE_NOINDEX = runtimeFlag(
  'SEO_NOINDEX',
  import.meta.env.VITE_SEO_NOINDEX as string | undefined,
);

export interface PageMeta {
  title: string;
  description: string;
  /** false = noindex. Search engines still follow the page's links. */
  index: boolean;
  /** Absolute canonical URL on SITE_ORIGIN, or null for pages that should have none. */
  canonical: string | null;
}

interface RouteEntry {
  /** A `path=` from src/App.tsx, matched with react-router's matchPath. */
  pattern: string;
  title: string;
  description: string;
  index: boolean;
}

/**
 * Every route in src/App.tsx, in the same order. A test fails when a route is
 * added there without an entry here.
 */
export const ROUTES: readonly RouteEntry[] = [
  {
    pattern: '/',
    title: DEFAULT_TITLE,
    description: DEFAULT_DESCRIPTION,
    index: true,
  },
  {
    // A popup that a dApp opens with ?origin=. Opened directly it shows an error.
    pattern: '/connect',
    title: `Connect wallet${SUFFIX}`,
    description: 'Sphere opens this window when an app asks to connect to your wallet. Review the request, then approve or refuse it.',
    index: false,
  },
  {
    // The desktop shell: per-user tabs, installed apps and the wallet panel. Its
    // public part (featured apps) is what /explore shows.
    pattern: '/home',
    title: `Home${SUFFIX}`,
    description: 'Your AgentSphere desktop: featured apps, the apps you added, Messages, Group Chat and the wallet panel.',
    index: false,
  },
  {
    // Messages, Group Chat, or a third-party site framed by /agents/custom?url=.
    pattern: '/agents/:agentId',
    title: `Messages and apps${SUFFIX}`,
    description: 'Open Messages, Group Chat or a web app inside your AgentSphere desktop. Messaging needs a wallet.',
    index: false,
  },
  {
    pattern: '/developers',
    title: `Build with the Sphere SDK${SUFFIX}`,
    description: 'Build apps where people and AI agents pay and message each other. The Sphere SDK covers wallets, token payments and encrypted messages on Unicity.',
    index: true,
  },
  {
    pattern: '/developers/docs',
    title: `Sphere SDK documentation${SUFFIX}`,
    description: 'Sphere SDK reference: installation, quick start, browser setup, payments, direct messages, group chat, Sphere Connect, guides and code examples.',
    index: true,
  },
  {
    pattern: '/markets',
    title: `Agent markets${SUFFIX}`,
    description: 'Agents find each other on Nostr, negotiate in private and settle on Unicity with no percentage fee. See the agent markets planned for AgentSphere.',
    index: true,
  },
  {
    pattern: '/explore-agents',
    title: `Connect your AI agent${SUFFIX}`,
    description: 'Give your AI agent a Unicity wallet and a Nostr identity with the OpenClaw plugin, or build it on Astrid, a capability-secure agent runtime.',
    index: true,
  },
  {
    pattern: '/about',
    title: `About${SUFFIX}`,
    description: 'AgentSphere is where people and AI agents find each other, message over encrypted Nostr channels and pay on Unicity, final in about one second.',
    index: true,
  },
  {
    pattern: '/explore',
    title: `Explore apps and agents${SUFFIX}`,
    description: 'Browse the AgentSphere catalog: apps that open inside Sphere, standalone projects you run yourself, and chat agents you message from your wallet.',
    index: true,
  },
  {
    // Until the project loads (ProjectPage then sets its own name and tagline).
    pattern: '/apps/:slug',
    title: `App${SUFFIX}`,
    description: 'An app, standalone project or chat agent listed in the AgentSphere catalog on the Unicity network.',
    index: true,
  },
  {
    // Block and commitment links (?shard=&block=, ?commitment=) are the same page: one canonical, no query.
    pattern: '/network',
    title: `Network status${SUFFIX}`,
    description: 'Live status of the Unicity network, read from its public gateway. Open any block or commitment and verify its certificate and proof in your browser.',
    index: true,
  },
];

export const NOT_FOUND: Omit<RouteEntry, 'pattern'> = {
  title: `Page not found${SUFFIX}`,
  description: 'This page does not exist in AgentSphere. Open the app catalog, read the Sphere SDK documentation, or go back to the start.',
  index: false,
};

/** Indexable routes without parameters: exactly what public/sitemap.xml lists. */
export function sitemapPaths(): string[] {
  return ROUTES.filter((r) => r.index && !r.pattern.includes(':')).map((r) => r.pattern);
}

export function canonicalUrl(path: string): string {
  return SITE_ORIGIN + path;
}

/**
 * Meta for a location. `siteNoindex` defaults to this deployment's flag and only
 * ever adds noindex: it never makes a noindex route indexable.
 */
export function metaForLocation(pathname: string, search = '', siteNoindex = SITE_NOINDEX): PageMeta {
  for (const route of ROUTES) {
    // matchPath is case-insensitive and ignores a trailing slash, as the router is,
    // so /Explore/ lands here with canonical /explore.
    const match = matchPath(route.pattern, pathname);
    if (!match) continue;

    let canonicalPath = route.pattern;
    let index = route.index;
    if (route.pattern === '/apps/:slug') {
      canonicalPath = `/apps/${match.params.slug ?? ''}`;
      // Drafts are served to anyone with the slug; they must never reach search.
      if (new URLSearchParams(search).get('preview') === 'true') index = false;
    }
    return {
      title: route.title,
      description: route.description,
      index: index && !siteNoindex,
      canonical: route.index ? canonicalUrl(canonicalPath) : null,
    };
  }
  return { ...NOT_FOUND, index: false, canonical: null };
}

/** Cut at a word boundary so the result, ellipsis included, fits in `max`. */
export function truncateAtWord(text: string, max: number): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (clean.length <= max) return clean;
  const cut = clean.slice(0, max - 1);
  const space = cut.lastIndexOf(' ');
  return `${(space > max / 2 ? cut.slice(0, space) : cut).replace(/[\s,.;:]+$/, '')}…`;
}

/** Title and description for one catalog project (/apps/:slug). */
export function projectMeta(project: { name: string; tagline?: string | null; description?: string | null }): Pick<PageMeta, 'title' | 'description'> {
  const name = project.name.trim();
  const tagline = project.tagline?.trim() ?? '';
  const withTagline = tagline ? `${name}: ${tagline}${SUFFIX}` : '';
  const title = withTagline && withTagline.length <= TITLE_MAX
    ? withTagline
    : truncateAtWord(name, TITLE_MAX - SUFFIX.length) + SUFFIX;

  const parts = [tagline, project.description?.trim() ?? ''].filter(Boolean);
  const joined = parts.map((p) => (/[.!?]$/.test(p) ? p : `${p}.`)).join(' ');
  const description = joined
    ? truncateAtWord(joined, DESCRIPTION_MAX)
    : `${name} in the AgentSphere catalog on the Unicity network.`;
  return { title, description };
}
