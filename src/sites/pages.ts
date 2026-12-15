import type { AppState, Store } from '../state/store';
import type { Registry } from './registry';
import type { SiteProfile } from './types';
import { facets, filterSites, type SiteQuery } from './filters';
import { credit, mediaSrc, openLightbox } from './gallery';
import { el, listItem, tapTarget } from '../ui/dom';
import { icon } from '../ui/icons';
import { frame } from '../ui/aug';
import { boundsOf, parkMounds, type KnownSite } from '../data/knownSites';
import { boxSizeFor } from '../pointcloud/read';
import { moundList } from './moundList';

const ext = (href: string, text: string) => el('a', { text, attrs: { href, target: '_blank', rel: 'noopener noreferrer' } });

const VERIFY: Record<string, string> = {
  reviewed_public_source: 'Reviewed public source',
  public_reference: 'Public reference',
  inherited_milestone_not_necessarily_earliest_record: 'Inherited milestone, not necessarily the earliest record',
  preprint_not_peer_reviewed: 'Preprint, not peer reviewed',
};

/**
 * Full-screen site pages over the map: the directory (#/sites) and one profile
 * (#/sites/<slug>). The registry loads lazily the first time a page opens.
 */
export function mountSitesPages(root: HTMLElement, store: Store<AppState>, load: () => Registry | Promise<Registry>): void {
  const host = el('div');
  root.append(host);
  let lastKey = '';
  let lastKnown: AppState['knownSites'] | null = null;
  let lastAccount: AppState['account'] | undefined;
  const query: SiteQuery = {};
  // keep: a repaint because mound pins arrived or sign-in changed, which keeps the scroll and leaves focus alone.
  const paint = (reg: Registry, key: string, keep = false) => {
    const p = store.get().page;
    if (JSON.stringify(p) !== key || (p.name !== 'sites' && p.name !== 'site')) return;
    const page = p.name === 'sites' ? directory(reg, store, query) : profile(reg, store, p.slug);
    const was = host.querySelector<HTMLElement>('.page')?.scrollTop ?? 0;
    host.replaceChildren(page);
    if (keep) { page.scrollTop = was; return; }
    page.scrollTop = 0;
    page.querySelector<HTMLElement>('h1')?.focus();
  };
  const render = (s: AppState) => {
    const key = JSON.stringify(s.page);
    // Compared by identity, so the many unrelated store updates stay cheap.
    const mine = s.knownSites !== lastKnown || s.account !== lastAccount;
    lastKnown = s.knownSites;
    lastAccount = s.account;
    if (key === lastKey) {
      if (mine && s.page.name === 'site') {
        const r = load();
        if (r instanceof Promise) void r.then((reg) => paint(reg, key, true), () => {});
        else paint(r, key, true);
      }
      return;
    }
    lastKey = key;
    document.body.classList.toggle('page-open', s.page.name !== 'map');
    if (s.page.name !== 'sites' && s.page.name !== 'site') { host.replaceChildren(); return; }
    const r = load();
    if (r instanceof Promise) {
      host.replaceChildren(el('div', { className: 'page' }, el('p', { className: 'hint page-loading', text: 'Loading sites' })));
      r.then((reg) => paint(reg, key), () => host.replaceChildren(el('div', { className: 'page' }, el('p', { className: 'hint', text: 'Could not load the site profiles. Try again.' }))));
    } else paint(r, key);
  };
  store.subscribe(render);
  render(store.get());
}

function shell(title: string, back: { label: string; go: () => void }, body: HTMLElement[]): HTMLElement {
  const backBtn = tapTarget(frame(el('button', { className: 'panel btn', attrs: { 'aria-label': back.label } }, icon('chevronLeft'))));
  backBtn.addEventListener('click', back.go);
  const h1 = el('h1', { text: title, attrs: { tabindex: '-1' } });
  return el('div', { className: 'page' },
    el('header', { className: 'page-head' }, backBtn, el('span', { className: 'cap page-kicker', text: 'Earthworks reference' })),
    el('main', { className: 'page-body', attrs: { 'aria-label': title } }, h1, ...body));
}

// ---------- Directory ----------

function directory(reg: Registry, store: Store<AppState>, q: SiteQuery): HTMLElement {
  const f = facets(reg.sites);
  const search = el('input', { className: 'field', attrs: { type: 'search', placeholder: 'Search sites, towns, cultures', 'aria-label': 'Search sites' } });
  search.value = q.text ?? '';
  const select = (name: keyof SiteQuery, label: string, values: string[]) => {
    const s = el('select', { className: 'field', attrs: { name, 'aria-label': label } },
      el('option', { text: `All ${label.toLowerCase()}`, attrs: { value: '' } }),
      ...values.map((v) => el('option', { text: v, attrs: { value: v } })));
    s.value = q[name] ?? '';
    s.addEventListener('change', () => { q[name] = s.value || undefined; paint(); });
    return s;
  };
  const list = el('div', { className: 'site-grid', attrs: { role: 'list' } });
  const count = el('p', { className: 'mono hint', attrs: { 'aria-live': 'polite' } });
  const paint = () => {
    const hits = filterSites(reg.sites, q);
    count.textContent = `${hits.length} of ${reg.sites.length} sites`;
    list.replaceChildren(...(hits.length ? hits.map((s) => card(s, store)) : [el('p', { className: 'empty', text: 'No sites match. Clear a filter or try another word.' })]));
  };
  search.addEventListener('input', () => { q.text = search.value; paint(); });
  paint();
  return shell('Earthwork sites', { label: 'Back to map', go: () => store.set({ page: { name: 'map' } }) }, [
    el('p', { className: 'lede', text: 'Publicly interpreted Indigenous earthwork complexes. Locations are generalized to nearby towns.' }),
    search,
    el('div', { className: 'filters' },
      select('state', 'States', f.states), select('period', 'Cultural periods', f.periods), select('classification', 'Classifications', f.classifications)),
    count, list, library(reg),
  ]);
}

function card(s: SiteProfile, store: Store<AppState>): HTMLElement {
  const hero = s.media[0];
  const thumb = hero
    ? el('img', { attrs: { src: mediaSrc(hero), alt: '', loading: 'lazy', decoding: 'async' } })
    : el('span', { className: 'cap no-photo', text: 'No photo yet' });
  const c = frame(el('button', { className: 'panel site-card' },
    el('span', { className: 'site-thumb' }, thumb),
    el('span', { className: 'site-card-text' },
      el('span', { className: 'mono cap', text: `${s.id} · ${s.locality}, ${s.state}` }),
      el('span', { className: 'site-card-name', text: s.name }),
      el('span', { className: 'hint', text: s.classification }))));
  c.addEventListener('click', () => store.set({ page: { name: 'site', slug: s.slug } }));
  return listItem(c);
}

function library(reg: Registry): HTMLElement {
  const item = (r: { year?: number | null; title: string; summary: string; url: string }) =>
    el('li', {}, el('span', { className: 'mono yr', text: r.year ? String(r.year) : '' }), el('div', {}, ext(r.url, r.title), el('p', { className: 'hint', text: r.summary })));
  return el('section', { className: 'prof-sec', attrs: { 'data-section': 'library' } },
    el('h2', { text: 'Historical source collections' }),
    el('ul', { className: 'ref-list' }, ...reg.historical.collections.map(item)),
    el('h3', { text: 'Stewardship' }),
    el('ul', { className: 'ref-list' }, ...reg.historical.stewardship.map(item)));
}

// ---------- Profile ----------

function section(key: string, title: string, ...children: (Node | string)[]): HTMLElement {
  return el('section', { className: 'prof-sec', attrs: { 'data-section': key } }, el('h2', { text: title }), ...children);
}

const cites = (s: SiteProfile, ids: string[]) => {
  const n = ids.map((id) => s.sources.findIndex((x) => x.source_id === id) + 1).filter((k) => k > 0);
  return n.length ? el('sup', { className: 'mono cite', text: n.map((k) => `[${k}]`).join('') }) : '';
};

function profile(reg: Registry, store: Store<AppState>, slug: string): HTMLElement {
  const toDir = { label: 'Back to sites', go: () => store.set({ page: { name: 'sites' } }) };
  const s = reg.bySlug.get(slug) ?? reg.byId.get(slug.toUpperCase());
  if (!s) return shell('Site not found', toDir, [el('p', { className: 'lede', text: 'There is no site profile at this address.' })]);

  const parts: (HTMLElement | '')[] = [];
  const hero = s.media.find((m) => m.role === 'hero') ?? s.media[0];
  const heroEl = hero
    ? el('figure', { className: 'profile-hero' },
        el('img', { attrs: { src: mediaSrc(hero), alt: hero.alt, decoding: 'async', ...(hero.width ? { width: String(hero.width), height: String(hero.height) } : {}) } }),
        el('figcaption', {}, el('span', { className: 'cap', text: hero.displayKind }), el('span', { text: hero.caption }), credit(hero)))
    : el('figure', { className: 'profile-hero empty' }, el('p', { className: 'hint', text: 'No approved photograph yet.' }));

  const facts = el('dl', { className: 'facts' },
    ...([
      ['Location', `${s.locality}, ${s.state} (generalized)`],
      ['Classification', s.classification],
      ['Culture', s.culture],
      ['Occupation', s.occupationPeriod],
      ['Documented', s.documentation?.milestone ?? ''],
    ] as [string, string][]).filter(([, v]) => v).flatMap(([k, v]) => [el('dt', { className: 'cap', text: k }), el('dd', { text: v })]));

  if (s.summary) parts.push(section('overview', 'Overview', el('p', {}, s.summary, cites(s, s.overviewSourceIds))));

  if (s.timeline.length) {
    parts.push(section('chronology', 'Chronology',
      ...s.timelineGroups.map((g) => el('div', { className: 'tl-group' },
        el('h3', { text: g.label }),
        el('ol', { className: 'timeline' }, ...g.events.map((e) => el('li', {},
          el('span', { className: 'mono tl-date', text: e.date_label }),
          el('div', {}, el('p', {}, e.description, cites(s, e.source_ids)),
            e.verification && VERIFY[e.verification] && e.verification !== 'reviewed_public_source' ? el('span', { className: 'cap tl-flag', text: VERIFY[e.verification] }) : '')))))),
      s.documentation?.note ? el('p', { className: 'hint', text: s.documentation.note }) : ''));
  }
  if (s.significance) parts.push(section('significance', 'Significance', el('p', { text: s.significance })));
  if (s.culturalContext) parts.push(section('context', 'Cultural context', el('p', { text: s.culturalContext })));
  if (s.highlights.length) parts.push(section('highlights', 'Highlights', el('ul', { className: 'bullets' }, ...s.highlights.map((h) => el('li', { text: h })))));

  if (s.media.length || s.heldMedia.length) {
    const thumbs = s.media.map((m, i) => {
      const b = el('button', { className: 'thumb', attrs: { 'aria-label': `Open image: ${m.caption}` } },
        el('img', { attrs: { src: mediaSrc(m), alt: m.alt, loading: 'lazy', decoding: 'async' } }),
        el('span', { className: 'cap thumb-kind', text: m.displayKind }));
      b.addEventListener('click', () => openLightbox(s.media, i, b));
      return b;
    });
    parts.push(section('images', 'Images',
      thumbs.length ? el('div', { className: 'gallery' }, ...thumbs) : '',
      s.heldMedia.length ? el('p', { className: 'hint', text: `${s.heldMedia.length} image${s.heldMedia.length === 1 ? '' : 's'} held for review and not shown.` }) : ''));
  }

  parts.push(section('lidar', 'LiDAR research',
    s.lidar.length
      ? el('ol', { className: 'ref-list' }, ...s.lidar.map((l) => el('li', {}, el('span', { className: 'mono yr', text: String(l.year) }), el('div', {}, ext(l.url, l.title), el('p', { className: 'hint', text: l.summary })))))
      : el('p', { className: 'hint', text: s.lidarStatus || 'No LiDAR research cataloged for this site yet.' })));

  if (s.relatedResearch.length) {
    parts.push(section('research', 'Related research',
      el('p', { className: 'hint', text: 'Not LiDAR. Listed separately so other survey methods are not mistaken for it.' }),
      el('ul', { className: 'ref-list' }, ...s.relatedResearch.map((r) => el('li', {},
        el('span', { className: 'mono yr', text: r.start_year ? String(r.start_year) : '' }),
        el('div', {}, el('strong', { text: r.title }), el('p', {}, r.summary, cites(s, r.source_ids)), el('span', { className: 'cap', text: r.method })))))));
  }

  if (s.sources.length) {
    parts.push(section('sources', 'Sources', el('ol', { className: 'sources' }, ...s.sources.map((x) => el('li', {}, ext(x.url, x.title), el('span', { className: 'cap', text: x.category.replace(/_/g, ' ') }))))));
  }

  const related = s.relatedIds.map((id) => reg.byId.get(id)).filter((x): x is SiteProfile => !!x);
  if (related.length) {
    parts.push(section('related', 'Related sites',
      s.relatedNote ? el('p', { className: 'hint', text: s.relatedNote }) : '',
      el('div', { className: 'related' }, ...related.map((r) => {
        const b = tapTarget(el('button', { className: 'outline', text: r.name }));
        b.addEventListener('click', () => store.set({ page: { name: 'site', slug: r.slug } }));
        return b;
      }))));
  }

  // Mound pins are the signed-in user's own known sites that carry this park's id and a suffix. With any,
  // they stand for the park: a Mounds section leads the page and the town marker section is left out.
  const st = store.get();
  const mounds = st.account ? parkMounds(st.knownSites, s.id) : [];
  if (mounds.length) {
    const fit = tapTarget(el('button', { className: 'accent cap', text: 'Mounds on the map' }));
    fit.addEventListener('click', () => {
      window.dispatchEvent(new CustomEvent('klidar:fitbounds', { detail: { bounds: boundsOf(mounds) } }));
      store.set({ page: { name: 'map' } });
    });
    const open = (m: KnownSite) => store.set({ page: { name: 'points', lat: m.lat, lng: m.lng, label: m.name || 'Known site', sizeM: boxSizeFor(m.size_m), fromSite: s.slug } });
    parts.unshift(section('mounds', 'Mounds',
      el('p', { className: 'hint', text: `${mounds.length} mound pin${mounds.length === 1 ? '' : 's'} from your known sites.` }),
      moundList(mounds, open), fit));
  } else if (s.marker) {
    const show = tapTarget(el('button', { className: 'accent cap', text: 'Show on map' }));
    show.addEventListener('click', () => {
      window.dispatchEvent(new CustomEvent('klidar:flyto', { detail: { lng: s.marker![0], lat: s.marker![1], zoom: 11 } }));
      store.set({ page: { name: 'map' } });
    });
    parts.push(section('map', 'On the map',
      el('p', { text: `Shown at ${s.locality}, ${s.state}. ${s.precision[0].toUpperCase()}${s.precision.slice(1)}: the marker is a nearby town, not the earthworks.` }),
      show));
  }

  if (s.preservation?.status || s.preservation?.access) {
    parts.push(section('visit', 'Preservation and visiting',
      s.preservation.status ? el('p', { text: s.preservation.status }) : '',
      s.preservation.access ? el('p', { className: 'hint', text: s.preservation.access }) : '',
      el('div', { className: 'related' },
        s.preservation.official_url ? ext(s.preservation.official_url, 'Official site') : '',
        s.preservation.visitor_url ? ext(s.preservation.visitor_url, 'Visitor information') : '')));
  }

  return shell(s.name, toDir, [
    el('p', { className: 'mono cap kicker', text: `${s.id} · ${s.locality}, ${s.state}` }),
    s.subtitle ? el('p', { className: 'lede', text: s.subtitle }) : '',
    s.aliases.length ? el('p', { className: 'hint', text: `Also known as ${s.aliases.join(', ')}` }) : '',
    heroEl, facts, ...parts.filter(Boolean) as HTMLElement[],
  ].filter(Boolean) as HTMLElement[]);
}
