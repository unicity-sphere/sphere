import { useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import type { PageMeta } from '../config/seo';

/**
 * Writes page metadata into the tags src/index.html already has, creating any that
 * are missing, so there is only ever one of each.
 *
 * Why not React 19's own <title>/<meta> hoisting: React appends hoisted <meta> and
 * <link> next to the static ones in index.html instead of replacing them, which
 * leaves two descriptions in the document. Link-preview bots need the static ones,
 * so they stay and are updated in place.
 */
export function applyPageMeta(meta: PageMeta, doc: Document = document): void {
  doc.title = meta.title;
  setMeta(doc, 'name', 'description', meta.description);
  setMeta(doc, 'name', 'robots', meta.index ? 'index, follow' : 'noindex, follow');
  setMeta(doc, 'property', 'og:title', meta.title);
  setMeta(doc, 'property', 'og:description', meta.description);
  setMeta(doc, 'name', 'twitter:title', meta.title);
  setMeta(doc, 'name', 'twitter:description', meta.description);

  let canonical = doc.head.querySelector<HTMLLinkElement>('link[rel="canonical"]');
  if (meta.canonical) {
    if (!canonical) {
      canonical = doc.createElement('link');
      canonical.rel = 'canonical';
      doc.head.appendChild(canonical);
    }
    canonical.href = meta.canonical;
    setMeta(doc, 'property', 'og:url', meta.canonical);
  } else {
    canonical?.remove();
    doc.head.querySelector('meta[property="og:url"]')?.remove();
  }
}

function setMeta(doc: Document, attr: 'name' | 'property', key: string, content: string): void {
  let el = doc.head.querySelector<HTMLMetaElement>(`meta[${attr}="${key}"]`);
  if (!el) {
    el = doc.createElement('meta');
    el.setAttribute(attr, key);
    doc.head.appendChild(el);
  }
  el.setAttribute('content', content);
}

/**
 * Applies `meta` whenever it changes and on every navigation. Re-running on the
 * location too matters for pages that override the route default (ProjectPage):
 * RouteMeta re-applies the default on each navigation, and a page's own call must
 * then win again. RouteMeta renders before the routes, so its effect runs first.
 */
export function usePageMeta(meta: PageMeta | null): void {
  const { pathname, search } = useLocation();
  const title = meta?.title;
  const description = meta?.description;
  const index = meta?.index;
  const canonical = meta?.canonical;
  useEffect(() => {
    if (title === undefined || description === undefined || index === undefined || canonical === undefined) return;
    applyPageMeta({ title, description, index, canonical });
  }, [title, description, index, canonical, pathname, search]);
}
