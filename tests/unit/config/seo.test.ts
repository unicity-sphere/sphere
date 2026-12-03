/**
 * Route metadata (src/config/seo.ts) and the static SEO files that must agree with it.
 *
 * The parity checks are the point: a route added to App.tsx without metadata, a
 * sitemap that lists a noindex page, or index.html drifting from the defaults would
 * each ship silently, because nothing in the app breaks when SEO is wrong.
 */
import { describe, it, expect, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  ROUTES,
  NOT_FOUND,
  SITE_ORIGIN,
  DEFAULT_TITLE,
  DEFAULT_DESCRIPTION,
  TITLE_MAX,
  DESCRIPTION_MAX,
  metaForLocation,
  projectMeta,
  sitemapPaths,
  truncateAtWord,
} from '../../../src/config/seo';
import { applyPageMeta } from '../../../src/hooks/usePageMeta';

const root = resolve(__dirname, '../../..');
const read = (p: string) => readFileSync(resolve(root, p), 'utf8');

/** [width, height] from a baseline or progressive JPEG's SOF segment. */
function jpegSize(buf: Buffer): [number, number] {
  let i = 2; // past SOI
  while (i < buf.length) {
    const marker = buf.readUInt16BE(i);
    const length = buf.readUInt16BE(i + 2);
    if (marker >= 0xffc0 && marker <= 0xffc2) return [buf.readUInt16BE(i + 7), buf.readUInt16BE(i + 5)];
    i += 2 + length;
  }
  throw new Error('no SOF segment');
}

// Unicity voice rules apply to every string a visitor or a search result shows.
const BANNED = /\b(unlock|revolutionize|transform|supercharge|disrupt|empower|seamless|robust|cutting-edge|best-in-class|world-class|next-generation)\b/i;

describe('route table', () => {
  it('covers every path= in App.tsx, in order', () => {
    const appPaths = [...read('src/App.tsx').matchAll(/<Route path="([^"]+)"/g)]
      .map((m) => m[1])
      .filter((p) => p !== '*');
    expect(ROUTES.map((r) => r.pattern)).toEqual(appPaths);
  });

  it('keeps every title and description within what search results show', () => {
    for (const entry of [...ROUTES, NOT_FOUND]) {
      expect(entry.title.length, entry.title).toBeLessThanOrEqual(TITLE_MAX);
      expect(entry.description.length, entry.description).toBeLessThanOrEqual(DESCRIPTION_MAX);
      expect(entry.description.length, entry.description).toBeGreaterThanOrEqual(70);
    }
  });

  it('follows the voice rules: no em-dashes, no banned words', () => {
    for (const entry of [...ROUTES, NOT_FOUND]) {
      for (const text of [entry.title, entry.description]) {
        expect(text).not.toContain('—');
        expect(text).not.toMatch(BANNED);
      }
    }
  });

  it('gives every route its own title', () => {
    const titles = ROUTES.map((r) => r.title);
    expect(new Set(titles).size).toBe(titles.length);
  });
});

describe('metaForLocation', () => {
  it('indexes the public pages with a production canonical', () => {
    expect(metaForLocation('/explore', '', false)).toEqual(expect.objectContaining({
      index: true,
      canonical: `${SITE_ORIGIN}/explore`,
    }));
    expect(metaForLocation('/', '', false).title).toBe(DEFAULT_TITLE);
  });

  it('indexes the network status page, and folds its block and commitment links into one canonical URL', () => {
    for (const search of ['', '?network=testnet2&shard=011&block=9073358', '?network=testnet2&commitment=730ff9c816674315474cb75631a1883c7ee4f789c963cbb37493d54fca776e06']) {
      expect(metaForLocation('/network', search, false), search).toEqual(expect.objectContaining({
        title: 'Network status | Unicity AgentSphere',
        index: true,
        canonical: `${SITE_ORIGIN}/network`,
      }));
    }
  });

  it('keeps wallet internals, the Connect popup and the desktop out of search', () => {
    for (const path of ['/connect', '/home', '/agents/dm', '/agents/custom']) {
      const meta = metaForLocation(path, '', false);
      expect(meta.index, path).toBe(false);
      expect(meta.canonical, path).toBeNull();
    }
  });

  it('folds case and a trailing slash into one canonical URL, as the router does', () => {
    expect(metaForLocation('/Explore/', '', false).canonical).toBe(`${SITE_ORIGIN}/explore`);
  });

  it('marks unknown paths noindex', () => {
    const meta = metaForLocation('/no/such/page', '', false);
    expect(meta).toEqual({ ...NOT_FOUND, canonical: null });
    expect(meta.index).toBe(false);
  });

  it('never indexes a project preview, and points it at the published page', () => {
    const meta = metaForLocation('/apps/sphere-quests', '?preview=true', false);
    expect(meta.index).toBe(false);
    expect(meta.canonical).toBe(`${SITE_ORIGIN}/apps/sphere-quests`);
    expect(metaForLocation('/apps/sphere-quests', '', false).index).toBe(true);
  });

  it('turns every route noindex on a deployment that sets SEO_NOINDEX', () => {
    for (const route of ROUTES) {
      const path = route.pattern.replace(/:\w+/g, 'x');
      expect(metaForLocation(path, '', true).index, path).toBe(false);
    }
  });
});

describe('projectMeta', () => {
  it('uses name and tagline when they fit', () => {
    const meta = projectMeta({ name: 'Sphere Quests', tagline: 'Quests on Unicity', description: 'Complete quests.' });
    expect(meta.title).toBe('Sphere Quests: Quests on Unicity | Unicity AgentSphere');
    expect(meta.description).toBe('Quests on Unicity. Complete quests.');
  });

  it('drops the tagline from the title, and cuts the description at a word, when they are long', () => {
    const meta = projectMeta({
      name: 'Sphere Quests',
      tagline: 'Autonomous machine-speed, trustless coordination at planetary scale',
      description: 'word '.repeat(80),
    });
    expect(meta.title).toBe('Sphere Quests | Unicity AgentSphere');
    expect(meta.description.length).toBeLessThanOrEqual(DESCRIPTION_MAX);
    expect(meta.description.endsWith('…')).toBe(true);
  });

  it('still says something without a tagline or description', () => {
    expect(projectMeta({ name: 'X' }).description).toBe('X in the AgentSphere catalog on the Unicity network.');
  });

  it('truncateAtWord never exceeds the limit', () => {
    expect(truncateAtWord('a'.repeat(200), 50).length).toBeLessThanOrEqual(50);
    expect(truncateAtWord('short', 50)).toBe('short');
  });
});

describe('applyPageMeta', () => {
  afterEach(() => {
    document.head.innerHTML = '';
  });

  it('updates the static tags in place and never duplicates them', () => {
    document.head.innerHTML = '<title>old</title><meta name="description" content="old">';
    const meta = metaForLocation('/about', '', false);
    applyPageMeta(meta);
    applyPageMeta(meta);
    expect(document.title).toBe(meta.title);
    expect(document.head.querySelectorAll('meta[name="description"]')).toHaveLength(1);
    expect(document.head.querySelector('meta[name="description"]')?.getAttribute('content')).toBe(meta.description);
    expect(document.head.querySelectorAll('link[rel="canonical"]')).toHaveLength(1);
    expect(document.head.querySelector('link[rel="canonical"]')?.getAttribute('href')).toBe(`${SITE_ORIGIN}/about`);
    expect(document.head.querySelector('meta[name="robots"]')?.getAttribute('content')).toBe('index, follow');
  });

  it('removes the canonical and says noindex on a page that has none', () => {
    applyPageMeta(metaForLocation('/about', '', false));
    applyPageMeta(metaForLocation('/home', '', false));
    expect(document.head.querySelector('link[rel="canonical"]')).toBeNull();
    expect(document.head.querySelector('meta[property="og:url"]')).toBeNull();
    expect(document.head.querySelector('meta[name="robots"]')?.getAttribute('content')).toBe('noindex, follow');
  });
});

describe('static files agree with the route table', () => {
  const indexHtml = read('src/index.html');
  const attr = (selector: RegExp) => indexHtml.match(selector)?.[1];

  it('index.html carries the default title and description', () => {
    expect(attr(/<title>([^<]+)<\/title>/)).toBe(DEFAULT_TITLE);
    expect(attr(/<meta name="description" content="([^"]+)"/)).toBe(DEFAULT_DESCRIPTION);
    expect(attr(/<meta property="og:description" content="([^"]+)"/)).toBe(DEFAULT_DESCRIPTION);
  });

  it('index.html points og:image at an absolute production URL that exists in public/', () => {
    const image = attr(/<meta property="og:image" content="([^"]+)"/);
    expect(image).toBe(`${SITE_ORIGIN}/og-image.jpg`);
    expect(jpegSize(readFileSync(resolve(root, 'public/og-image.jpg')))).toEqual([1200, 630]);
  });

  it('index.html carries no robots meta: indexing is decided per route and per deployment', () => {
    expect(indexHtml).not.toMatch(/<meta name="robots"/);
  });

  it('sitemap.xml lists exactly the indexable routes, on production', () => {
    const locs = [...read('public/sitemap.xml').matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
    expect(locs).toEqual(sitemapPaths().map((p) => SITE_ORIGIN + p));
  });

  it('robots.txt allows crawling, keeps the popup and the agent frames out, and names the sitemap', () => {
    const robots = read('public/robots.txt');
    expect(robots).toMatch(/^User-agent: \*$/m);
    expect(robots).toMatch(/^Disallow: \/connect$/m);
    expect(robots).toMatch(/^Disallow: \/agents\/$/m);
    expect(robots).not.toMatch(/^Disallow: \/$/m);
    expect(robots).toMatch(new RegExp(`^Sitemap: ${SITE_ORIGIN}/sitemap.xml$`, 'm'));
  });
});
