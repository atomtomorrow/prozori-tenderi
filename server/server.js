// HTTP-сервер: API + статичний PWA + планувальник оновлень
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { config } from './config.js';
import { openDb } from './db.js';
import { ingestSale, ingestTenders, enrichTenders, fetchJson } from './ingest.js';
import { notifyAlerts } from './notifier.js';
import { vapidKeys } from './push.js';
import { GROUPS, SALE_GROUPS, TENDER_GROUPS, STATUS, REGIONS, linksFor, fill, iso } from './normalize.js';

const WEB = path.join(config.root, 'web');
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.ico': 'image/x-icon', '.txt': 'text/plain; charset=utf-8',
};

export function createServer(db) {
  return http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://x');
      if (url.pathname.startsWith('/api/')) return await api(db, req, res, url);
      if (url.pathname === '/.well-known/assetlinks.json') return send(res, 200, assetLinks());
      return serveStatic(req, res, url.pathname);
    } catch (e) {
      if (!e.status) console.error(e);
      send(res, e.status || 500, { error: e.status ? e.message : 'Помилка сервера' });
    }
  });
}

function send(res, status, data, headers = {}) {
  const body = Buffer.from(JSON.stringify(data));
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Allow-Methods': 'GET,POST,DELETE,OPTIONS',
    'Cache-Control': 'no-store',
    ...headers,
  });
  res.end(body);
}

async function readBody(req) {
  let size = 0;
  const chunks = [];
  for await (const c of req) {
    size += c.length;
    if (size > 64 * 1024) throw Object.assign(new Error('Завеликий запит'), { status: 413 });
    chunks.push(c);
  }
  try { return JSON.parse(Buffer.concat(chunks).toString() || '{}'); } catch { throw Object.assign(new Error('Некоректний JSON'), { status: 400 }); }
}

const DEVICE_RE = /^[a-zA-Z0-9-]{16,64}$/;
function deviceOf(v) {
  if (!DEVICE_RE.test(String(v || ''))) throw Object.assign(new Error('Некоректний deviceId'), { status: 400 });
  return String(v);
}
const ALLOWED_FILTERS = ['kind', 'q', 'group', 'region', 'min', 'max', 'status', 'sort'];
function pickFilters(src) {
  const f = {};
  for (const k of ALLOWED_FILTERS) {
    const v = typeof src.get === 'function' ? src.get(k) : src[k];
    if (v !== null && v !== undefined && v !== '') f[k] = String(v).slice(0, 200);
  }
  return f;
}

function decorate(it) {
  return { ...it, statusLabel: STATUS[it.status] || it.status, groupLabels: it.groups.map((g) => GROUPS[g] || g), links: linksFor(it) };
}

const tenderCache = new Map();
async function enrichTender(it) {
  const uuid = it.detail?.tenderUuid;
  if (!uuid) return it;
  const hit = tenderCache.get(uuid);
  let raw = hit && Date.now() - hit.t < 10 * 60e3 ? hit.raw : null;
  if (!raw) {
    try {
      raw = (await fetchJson(`${config.tenderFeedUrl}/${uuid}`, { tries: 2, timeoutMs: 8000 }))?.data;
      if (raw) { tenderCache.set(uuid, { t: Date.now(), raw }); if (tenderCache.size > 500) tenderCache.delete(tenderCache.keys().next().value); }
    } catch { /* немає мережі — віддаємо те, що є */ }
  }
  if (!raw) return it;
  const d = it.detail;
  d.description = raw.description || '';
  d.items = (raw.items || []).slice(0, 30).map((i) => ({
    description: i.description || '',
    classification: i.classification ? `${i.classification.id} ${i.classification.description || ''}`.trim() : null,
    quantity: i.quantity ?? null,
    unit: i.unit?.name || null,
    address: [i.deliveryAddress?.region, i.deliveryAddress?.locality, i.deliveryAddress?.streetAddress].filter(Boolean).join(', ') || null,
  }));
  d.files = (raw.documents || []).filter((x) => x.url).slice(-30).map((x) => ({ title: x.title || 'Документ', format: x.format || '', url: x.url }));
  d.minimalStep = raw.minimalStep?.amount ?? null;
  d.guarantee = raw.guarantee?.amount ?? null;
  d.contact = raw.procuringEntity?.contactPoint
    ? { name: raw.procuringEntity.contactPoint.name, phone: raw.procuringEntity.contactPoint.telephone || null, email: raw.procuringEntity.contactPoint.email || null }
    : null;
  d.bids = Array.isArray(raw.bids) ? raw.bids.length : d.bids ?? null;
  d.enquiryEnd = iso(raw.enquiryPeriod?.endDate) || d.enquiryEnd;
  return it;
}

async function api(db, req, res, url) {
  if (req.method === 'OPTIONS') return send(res, 204, {});
  const p = url.pathname;
  const q = url.searchParams;

  if (p === '/api/health') return send(res, 200, { ok: true, meta: db.meta() });

  if (p === '/api/meta' && req.method === 'GET') {
    return send(res, 200, {
      ...db.meta(),
      groups: Object.fromEntries(Object.entries(db.meta().groups)),
      saleGroups: SALE_GROUPS.map((k) => ({ key: k, label: GROUPS[k] })),
      tenderGroups: TENDER_GROUPS.map((k) => ({ key: k, label: GROUPS[k] })),
      regions: REGIONS,
      vapidPublicKey: vapidKeys().publicKey,
    }, { 'Cache-Control': 'public, max-age=120' });
  }

  if (p === '/api/search' && req.method === 'GET') {
    const r = db.search({ ...pickFilters(q), page: q.get('page'), limit: q.get('limit') });
    return send(res, 200, { ...r, items: r.items.map(decorate) }, { 'Cache-Control': 'public, max-age=60' });
  }

  if (p.startsWith('/api/item/') && req.method === 'GET') {
    let it = db.get(decodeURIComponent(p.slice('/api/item/'.length)));
    if (!it) return send(res, 404, { error: 'Лот не знайдено' });
    if (it.kind === 'tender') it = await enrichTender(it);
    const d = decorate(it);
    if (it.detail?.cadastral?.length) d.links.kadastr = it.detail.cadastral.map((cad) => ({ cad, url: fill(config.kadastrUrl, { cad }) }));
    return send(res, 200, d, { 'Cache-Control': 'public, max-age=60' });
  }

  // --- Push-підписка пристрою ---
  if (p === '/api/push' && req.method === 'POST') {
    const b = await readBody(req);
    const deviceId = deviceOf(b.deviceId);
    const s = b.subscription;
    if (s && !(typeof s.endpoint === 'string' && /^https:\/\//.test(s.endpoint) && s.keys?.p256dh && s.keys?.auth)) {
      return send(res, 400, { error: 'Некоректна підписка' });
    }
    if (s) db.saveDevice(deviceId, s); else db.clearPush(deviceId);
    return send(res, 200, { ok: true });
  }

  // --- Збережені пошуки ---
  if (p === '/api/alerts' && req.method === 'GET') {
    const deviceId = deviceOf(q.get('deviceId'));
    db.touchDevice(deviceId);
    const list = db.alerts(deviceId).map((a) => ({
      id: a.id, label: a.label, filters: a.filters, created: a.created,
      newCount: db.count({ ...a.filters, status: 'open', since: a.last_seen }),
      total: db.count({ ...a.filters, status: 'open' }),
    }));
    return send(res, 200, { push: !!db.device(deviceId)?.endpoint, alerts: list });
  }
  if (p === '/api/alerts' && req.method === 'POST') {
    const b = await readBody(req);
    const deviceId = deviceOf(b.deviceId);
    if (!db.device(deviceId)) db.saveDevice(deviceId, null);
    const filters = pickFilters(b.filters || {});
    delete filters.status; delete filters.sort;
    const label = String(b.label || '').trim().slice(0, 80) || 'Мій пошук';
    const id = db.addAlert(deviceId, label, filters);
    return send(res, 200, { id });
  }
  const m = p.match(/^\/api\/alerts\/(\d+)(\/seen)?$/);
  if (m) {
    const deviceId = deviceOf(q.get('deviceId'));
    if (req.method === 'DELETE') return send(res, 200, { deleted: db.deleteAlert(deviceId, Number(m[1])) });
    if (req.method === 'POST' && m[2]) return send(res, 200, { ok: db.seenAlert(deviceId, Number(m[1])) > 0 });
  }

  return send(res, 404, { error: 'Не знайдено' });
}

function assetLinks() {
  const fps = config.androidSha256.split(',').map((s) => s.trim()).filter(Boolean);
  if (!fps.length) return [];
  return [{
    relation: ['delegate_permission/common.handle_all_urls'],
    target: { namespace: 'android_app', package_name: config.androidPackage, sha256_cert_fingerprints: fps },
  }];
}

function serveStatic(req, res, pathname) {
  let rel = decodeURIComponent(pathname);
  if (rel === '/' || !path.extname(rel)) rel = '/index.html';
  const file = path.join(WEB, path.normalize(rel).replace(/^(\.\.[/\\])+/, ''));
  if (!file.startsWith(WEB) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    return res.end('Не знайдено');
  }
  const ext = path.extname(file);
  const noCache = ['.html', '.webmanifest'].includes(ext) || rel === '/sw.js';
  const headers = {
    'Content-Type': MIME[ext] || 'application/octet-stream',
    'Cache-Control': noCache ? 'no-cache' : 'public, max-age=86400',
    'X-Content-Type-Options': 'nosniff',
  };
  let data = fs.readFileSync(file);
  if (/gzip/.test(req.headers['accept-encoding'] || '') && /\.(html|js|css|json|webmanifest|svg)$/.test(ext)) {
    data = zlib.gzipSync(data);
    headers['Content-Encoding'] = 'gzip';
  }
  res.writeHead(200, headers);
  res.end(data);
}

// ---------------- Планувальник ----------------

function schedule(name, minutes, fn) {
  let running = false;
  const run = async () => {
    if (running) return;
    running = true;
    try { await fn(); } catch (e) { console.error(new Date().toISOString(), `[${name}]`, e.message); } finally { running = false; }
  };
  setTimeout(run, 2000);
  setInterval(run, minutes * 60e3);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const db = openDb();
  vapidKeys();
  createServer(db).listen(config.port, () => console.log(`Прозорі тендери: http://localhost:${config.port}`));
  if (process.env.NO_INGEST !== '1') {
    if (config.ingestSale) schedule('sale', config.saleIntervalMin, async () => {
      await ingestSale(db); db.setState('last_ingest_at', new Date().toISOString()); await notifyAlerts(db);
    });
    if (config.ingestTenders) schedule('tenders', config.tenderIntervalMin, async () => {
      await ingestTenders(db); await enrichTenders(db); db.setState('last_ingest_at', new Date().toISOString()); await notifyAlerts(db);
    });
    schedule('cleanup', 6 * 60, async () => console.log('[cleanup] видалено', db.cleanup(config.retentionDays)));
  }
}
