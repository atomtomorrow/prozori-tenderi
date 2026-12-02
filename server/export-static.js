// Експорт статичної версії (GitHub Pages): web/ + data/*.json замість живого API.
// node server/export-static.js <outDir>
import fs from 'node:fs';
import path from 'node:path';
import { config } from './config.js';
import { openDb } from './db.js';
import { GROUPS, SALE_GROUPS, TENDER_GROUPS, STATUS, REGIONS, linksFor, fill, TERMINAL_STATUSES, OPEN_STATUSES } from './normalize.js';

export const BUCKETS = 256;
/** FNV-1a 32-bit по кодах UTF-16 — такий самий у web/app.js */
export function bucketOf(id) {
  let h = 0x811c9dc5;
  for (let i = 0; i < id.length; i++) { h ^= id.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return (h % BUCKETS).toString(16).padStart(2, '0');
}
const searchText = (...parts) => (' ' + parts.filter(Boolean).join(' ').toLowerCase().replace(/[^\p{L}\p{N}:]+/gu, ' ').replace(/\s+/g, ' ').trim());

// Колонки компактних карток
export const COLS = ['id', 'code', 'title', 'status', 'groups', 'region', 'price', 'currency', 'valuePeriod', 'deadline', 'auctionStart', 'firstSeen', 'photo', 'x'];
export const PHOTO_PREFIX = 'https://procedure.prozorro.sale/api/documents/public/';
const d16 = (v) => (v ? String(v).slice(0, 16) : null); // хвилинна точність, UTC

export function exportStatic(db, out) {
  fs.rmSync(out, { recursive: true, force: true });
  fs.cpSync(path.join(config.root, 'web'), out, { recursive: true });
  fs.writeFileSync(path.join(out, 'config.js'), `window.PT_CONFIG = ${JSON.stringify({ mode: 'static', updatedAt: db.getState('last_ingest_at') })};\n`);
  fs.mkdirSync(path.join(out, 'data', 'd'), { recursive: true });

  const term = new Set(TERMINAL_STATUSES);
  const lists = { auction: [], tender: [] };
  const buckets = new Map();
  const rows = db.raw.prepare('SELECT * FROM items ORDER BY first_seen DESC, rid DESC').iterate();
  for (const r of rows) {
    if (term.has(r.status)) continue;
    if (r.kind === 'tender' && !OPEN_STATUSES.includes(r.status)) continue; // тендери — лише відкриті
    if (r.kind === 'tender' && !r.detail?.includes('"full":true')) continue; // ще без назви та суми
    const detail = r.detail ? JSON.parse(r.detail) : {};
    const groups = r.groups.split(',').filter(Boolean);
    const card = {
      id: r.id, code: r.code, title: r.title, status: r.status, groups, region: r.region, price: r.price, currency: r.currency === 'UAH' ? null : r.currency,
      valuePeriod: r.value_period, deadline: d16(r.deadline), auctionStart: d16(r.auction_start), firstSeen: d16(r.first_seen),
      photo: r.photo && r.photo.startsWith(PHOTO_PREFIX) ? '~' + r.photo.slice(PHOTO_PREFIX.length) : r.photo,
      x: searchText(r.seller, r.locality, ...(detail.cadastral || [])) || null,
    };
    lists[r.kind]?.push(COLS.map((c) => card[c] ?? null));
    const b = bucketOf(r.id);
    if (!buckets.has(b)) buckets.set(b, {});
    if (detail.description && detail.description.length > 3000) detail.description = detail.description.slice(0, 2999) + '…';
    const item = { kind: r.kind, locality: r.locality, seller: r.seller, platform: r.platform, lat: r.lat, lon: r.lon, dateModified: r.date_modified, detail };
    const links = linksFor({ kind: r.kind, code: r.code, id: r.id });
    if (detail.cadastral?.length) links.kadastr = detail.cadastral.map((cad) => ({ cad, url: fill(config.kadastrUrl, { cad }) }));
    item.links = links;
    buckets.get(b)[r.id] = item;
  }

  for (const [k, list] of Object.entries(lists)) fs.writeFileSync(path.join(out, 'data', `${k}.json`), JSON.stringify({ cols: COLS, rows: list }));
  // сумісність: rows із колонками cols
  for (let i = 0; i < BUCKETS; i++) {
    const b = i.toString(16).padStart(2, '0');
    fs.writeFileSync(path.join(out, 'data', 'd', `${b}.json`), JSON.stringify(buckets.get(b) || {}));
  }
  // лічильники головної — за тим, що реально опубліковано (відкриті лоти)
  const m = db.meta();
  const OPEN_IDX = COLS.indexOf('status'), G_IDX = COLS.indexOf('groups'), F_IDX = COLS.indexOf('firstSeen');
  const since = new Date(Date.now() - 24 * 3600e3).toISOString().slice(0, 16);
  m.groups = {}; m.kinds = {}; m.newToday = 0;
  for (const [k, list] of Object.entries(lists)) for (const row of list) {
    if (!OPEN_STATUSES.includes(row[OPEN_IDX])) continue;
    m.kinds[k] = (m.kinds[k] || 0) + 1;
    for (const g of row[G_IDX]) m.groups[g] = (m.groups[g] || 0) + 1;
    if (row[F_IDX] > since) m.newToday++;
  }
  fs.writeFileSync(path.join(out, 'data', 'meta.json'), JSON.stringify({
    ...m,
    static: true,
    saleGroups: SALE_GROUPS.map((k) => ({ key: k, label: GROUPS[k] })),
    tenderGroups: TENDER_GROUPS.map((k) => ({ key: k, label: GROUPS[k] })),
    regions: REGIONS,
    statusLabels: STATUS,
    groupLabels: GROUPS,
    partner: { auction: config.partnerAuctionUrl || '', tender: config.partnerTenderUrl || '' },
  }));
  fs.writeFileSync(path.join(out, '.nojekyll'), '');
  return { auctions: lists.auction.length, tenders: lists.tender.length };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const out = path.resolve(process.argv[2] || 'public');
  const r = exportStatic(openDb(), out);
  const size = (f) => (fs.statSync(path.join(out, 'data', f)).size / 1e6).toFixed(1) + ' MB';
  console.log('[export]', JSON.stringify(r), 'auction.json', size('auction.json'), 'tender.json', size('tender.json'));
}
