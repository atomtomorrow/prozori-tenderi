// Завантаження стрічок змін: Prozorro.Sale (аукціони) та Prozorro (держзакупівлі)
import { config } from './config.js';
import { parseSale, parseTender, TERMINAL_STATUSES } from './normalize.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (...a) => console.log(new Date().toISOString(), '[ingest]', ...a);

export async function fetchJson(url, { tries = 5, timeoutMs = 30000 } = {}) {
  let lastErr;
  for (let i = 0; i < tries; i++) {
    try {
      const res = await fetch(url, {
        headers: { 'User-Agent': config.userAgent, Accept: 'application/json' },
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (res.ok) return await res.json();
      lastErr = new Error(`HTTP ${res.status} ${url}`);
      if (res.status !== 429 && res.status < 500) throw lastErr;
      const ra = Number(res.headers.get('retry-after'));
      await sleep(ra > 0 ? ra * 1000 : 1000 * 2 ** i);
    } catch (e) {
      lastErr = e;
      if (/HTTP 4\d\d/.test(e.message) && !/HTTP 429/.test(e.message)) throw e;
      await sleep(1000 * 2 ** i);
    }
  }
  throw lastErr;
}

/** Зберігає запис; нові вже завершені лоти пропускаємо, щоб база не роздувалась */
function store(db, item, stats) {
  if (!item) { stats.skipped++; return; }
  if (TERMINAL_STATUSES.includes(item.status) && !db.get(item.id)) { stats.skipped++; return; }
  const r = db.upsert(item);
  stats[r]++;
}

// ---------------- Prozorro.Sale ----------------

/** `2026-10-12T17:00:03.966000Z` → `2026-10-12T17:00:03.966000` (стрічка хоче 26 символів без Z) */
export const cursorOf = (d) => String(d).replace(/Z$/, '').replace(/\+00:00$/, '').slice(0, 26);
export function bumpCursor(c) {
  const t = Date.parse(c.slice(0, 19) + 'Z') + 1000;
  return new Date(t).toISOString().slice(0, 19) + '.000000';
}

export async function ingestSale(db, { fetcher = fetchJson, maxPages = 400 } = {}) {
  const stats = { pages: 0, inserted: 0, updated: 0, unchanged: 0, skipped: 0 };
  let cursor = db.getState('sale_cursor') || cursorOf(new Date(Date.now() - config.saleBackfillDays * 86400e3).toISOString());
  for (let p = 0; p < maxPages; p++) {
    const page = await fetcher(`${config.saleFeedUrl}/${cursor}?limit=100`);
    const list = Array.isArray(page) ? page : page?.data || page?.items || [];
    stats.pages++;
    if (!list.length) break;
    db.tx(() => { for (const raw of list) store(db, parseSale(raw), stats); });
    const last = list[list.length - 1];
    let next = last?.dateModified ? cursorOf(last.dateModified) : cursor;
    if (next <= cursor) next = bumpCursor(cursor);
    cursor = next;
    db.setState('sale_cursor', cursor);
    if (list.length < 100) break;
  }
  log('sale', JSON.stringify(stats), 'cursor', cursor);
  return stats;
}

// ---------------- Держзакупівлі ----------------

const TENDER_FIELDS = [
  'tenderID', 'title', 'description', 'status', 'value', 'procuringEntity', 'tenderPeriod', 'enquiryPeriod',
  'auctionPeriod', 'mainProcurementCategory', 'procurementMethodType',
].join(',');

let keysLogged = false;
function logKeys(list) {
  if (keysLogged || !list.length) return;
  keysLogged = true;
  const counts = {};
  for (const r of list) for (const k of Object.keys(r)) counts[k] = (counts[k] || 0) + 1;
  const cats = {};
  for (const r of list) cats[r.mainProcurementCategory ?? '∅'] = (cats[r.mainProcurementCategory ?? '∅'] || 0) + 1;
  log('tender keys', JSON.stringify(counts), 'categories', JSON.stringify(cats));
}

function tenderUrl(params) {
  const u = new URL(config.tenderFeedUrl);
  u.searchParams.set('limit', '1000');
  u.searchParams.set('opt_fields', TENDER_FIELDS);
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null) u.searchParams.set(k, String(v));
  return u.toString();
}

/** Догружає повні картки відкритих тендерів (паралельно, з обмеженням часу) */
export async function enrichTenders(db, { fetcher = fetchJson, limit = 3000, concurrency = 8, budgetMs = 10 * 60e3 } = {}) {
  const todo = db.tendersToEnrich(limit);
  const started = Date.now();
  const stats = { todo: todo.length, enriched: 0, closed: 0, failed: 0 };
  let i = 0;
  const worker = async () => {
    while (i < todo.length && Date.now() - started < budgetMs) {
      const t = todo[i++];
      try {
        const raw = (await fetcher(`${config.tenderFeedUrl}/${t.uuid}`, { tries: 3, timeoutMs: 20000 }))?.data;
        const it = parseTender(raw);
        if (!it) { stats.closed++; continue; }
        it.detail.full = true;
        db.upsert(it, { force: true });
        stats.enriched++;
      } catch (e) {
        stats.failed++;
      }
    }
  };
  await Promise.all(Array.from({ length: concurrency }, worker));
  log('tenders enrich', JSON.stringify(stats));
  return stats;
}

export async function ingestTenders(db, { fetcher = fetchJson, maxPages = 300 } = {}) {
  const stats = { pages: 0, inserted: 0, updated: 0, unchanged: 0, skipped: 0 };
  let offset = db.getState('tender_offset');

  if (!offset) {
    // Перший запуск: йдемо від сьогодні назад до межі backfill, а курсор «вперед» беремо з prev_page
    const cutoff = new Date(Date.now() - config.tenderBackfillDays * 86400e3).toISOString();
    let back = null;
    for (let p = 0; p < maxPages; p++) {
      const page = await fetcher(tenderUrl({ descending: 1, offset: back }));
      stats.pages++;
      if (p === 0) {
        const fwd = page?.prev_page?.offset;
        if (fwd) db.setState('tender_offset', fwd);
      }
      const list = page?.data || [];
      if (!list.length) break;
      logKeys(list);
      db.tx(() => { for (const raw of list) store(db, parseTender(raw), stats); });
      const oldest = list[list.length - 1]?.dateModified;
      back = page?.next_page?.offset;
      if (!back || (oldest && new Date(oldest).toISOString() < cutoff)) break;
    }
    log('tenders backfill', JSON.stringify(stats));
    return stats;
  }

  for (let p = 0; p < maxPages; p++) {
    const page = await fetcher(tenderUrl({ offset }));
    stats.pages++;
    const list = page?.data || [];
    logKeys(list);
    if (list.length) db.tx(() => { for (const raw of list) store(db, parseTender(raw), stats); });
    const next = page?.next_page?.offset;
    if (next && next !== offset) { offset = next; db.setState('tender_offset', offset); }
    if (list.length < 1000) break;
  }
  log('tenders', JSON.stringify(stats));
  return stats;
}
