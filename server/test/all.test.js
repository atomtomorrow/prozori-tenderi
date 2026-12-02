import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pt-'));
process.env.DATA_DIR = tmp;
process.env.PARTNER_AUCTION_URL = 'https://partner.example/a/{code}?ref=42';

const { parseSale, parseTender, normRegion } = await import('../normalize.js');
const { openDb } = await import('../db.js');
const { ingestSale, ingestTenders, enrichTenders, cursorOf, bumpCursor } = await import('../ingest.js');
const { encrypt, decrypt, vapidHeader, vapidKeys } = await import('../push.js');
const { notifyAlerts, plural } = await import('../notifier.js');
const { createServer } = await import('../server.js');

const FIX = path.join(import.meta.dirname, 'fixtures');
const fixtures = fs.readdirSync(FIX).filter((f) => f.endsWith('.json')).map((f) => JSON.parse(fs.readFileSync(path.join(FIX, f), 'utf8')));

test('regions normalize', () => {
  assert.equal(normRegion('Київська область'), 'Київська область');
  assert.equal(normRegion('М.КИЇВ'), 'м. Київ');
  assert.equal(normRegion('ХМЕЛЬНИЦЬКА ОБЛАСТЬ/М.ХМЕЛЬНИЦЬКИЙ'), 'Хмельницька область');
  assert.equal(normRegion('м. Дніпро'), 'Дніпропетровська область');
  assert.equal(normRegion('Чернігівська область'), 'Чернігівська область');
  assert.equal(normRegion('Чернівецька область'), 'Чернівецька область');
  assert.equal(normRegion(''), null);
});

test('all real fixtures parse', () => {
  for (const raw of fixtures) {
    const it = parseSale(raw);
    assert.ok(it, raw.auctionId);
    assert.ok(it.title.length > 3);
    assert.ok(it.groups.length >= 1);
    assert.match(it.dateModified, /^\d{4}-\d\d-\d\dT/);
  }
  const arma = parseSale(fixtures.find((f) => f.auctionId === 'APE001-UA-20261016-26377'));
  assert.deepEqual(arma.groups.sort(), ['arma', 'cars'].sort());
  assert.equal(arma.region, 'Черкаська область');
  assert.ok(arma.photo.startsWith('https://procedure.prozorro.sale/api/documents/public/'));
  assert.equal(arma.price, 7922397.84);
  const lease = parseSale(fixtures.find((f) => f.sellingMethod?.startsWith('legitimatePropertyLease')));
  assert.ok(lease.groups.includes('lease'));
  const bank = parseSale(fixtures.find((f) => f.auctionId === 'BSE001-UA-20260928-49050'));
  assert.ok(bank.groups.includes('bank') && bank.groups.includes('cars'));
  const bankr = parseSale(fixtures.find((f) => f.auctionId === 'BRE001-UA-20260917-93231'));
  assert.ok(bankr.groups.includes('bankrupt'));
  const priv = parseSale(fixtures.find((f) => f.auctionId === 'SPE001-UA-20260830-79640'));
  assert.ok(priv.groups.includes('privat') && priv.groups.includes('realty'));
});

test('land & cadastral detection', () => {
  const raw = { ...fixtures[0], auctionId: 'LSE001-UA-1', status: 'active_tendering', sellingMethod: 'landSell-english',
    metaInfo: { directions: ['landSell'], categories: ['agriLandSale'] },
    description: { uk_UA: 'Земельна ділянка кадастровий номер 3222486200:03:002:5011 площею 2 га' } };
  const it = parseSale(raw);
  assert.deepEqual(it.groups, ['land']);
  assert.deepEqual(it.detail.cadastral, ['3222486200:03:002:5011']);
});

test('tender parse', () => {
  assert.equal(parseTender({ id: 'x', dateModified: '2026-11-30T10:00:00+02:00', procurementMethodType: 'reporting' }), null);
  const t = parseTender({ id: 'abc', tenderID: 'UA-2026-11-30-000001-a', dateModified: '2026-11-30T10:00:00+02:00', status: 'active.tendering',
    title: 'Ремонт даху школи', mainProcurementCategory: 'works', procurementMethodType: 'aboveThreshold',
    value: { amount: 1500000, currency: 'UAH' }, procuringEntity: { name: 'Відділ освіти', address: { region: 'Львівська область', locality: 'Львів' } },
    tenderPeriod: { endDate: '2026-12-10T00:00:00+02:00' } });
  assert.equal(t.region, 'Львівська область');
  assert.deepEqual(t.groups, ['works']);
  assert.equal(t.deadline, '2026-12-09T22:00:00.000Z');
});

test('cursor helpers', () => {
  assert.equal(cursorOf('2026-10-12T17:00:03.966000Z'), '2026-10-12T17:00:03.966000');
  assert.equal(bumpCursor('2026-10-12T17:00:03.966000'), '2026-10-12T17:00:04.000000');
});

function freshDb() { return openDb(path.join(tmp, crypto.randomUUID() + '.db')); }
const openify = (raw, i) => ({ ...raw, auctionId: raw.auctionId + '-T' + i, status: 'active_tendering',
  dateModified: new Date(Date.UTC(2026, 10, 1, 0, 0, i)).toISOString() });

test('ingestSale paginates, stores, skips new terminal lots', async () => {
  const db = freshDb();
  const all = [];
  for (let i = 0; i < 230; i++) all.push(openify(fixtures[i % fixtures.length], i));
  all.push({ ...fixtures[0], auctionId: 'DONE-1', status: 'complete', dateModified: '2026-11-01T01:00:00.000000Z' });
  const urls = [];
  const fetcher = async (url) => {
    urls.push(url);
    const c = url.split('/').pop().split('?')[0];
    return all.filter((r) => cursorOf(r.dateModified) > c).slice(0, 100);
  };
  db.setState('sale_cursor', '2026-10-31T00:00:00.000000');
  const s = await ingestSale(db, { fetcher });
  assert.equal(s.inserted, 230);
  assert.equal(s.skipped, 1);
  assert.equal(urls.length, 3);
  const s2 = await ingestSale(db, { fetcher });
  assert.equal(s2.inserted, 0);
  // оновлення статусу існуючого лоту
  all.push({ ...all[0], status: 'complete', dateModified: '2026-11-02T00:00:00.000000Z' });
  const s3 = await ingestSale(db, { fetcher });
  assert.equal(s3.updated, 1);
});

test('search filters + FTS', async () => {
  const db = freshDb();
  fixtures.forEach((r, i) => db.upsert(parseSale(openify(r, i))));
  const all = db.search({ kind: 'auction' });
  assert.equal(all.total, fixtures.length);
  assert.ok(db.search({ q: 'вагони' }).total >= 1);
  assert.ok(db.search({ q: 'ВАГОН' }).total >= 1, 'prefix + case');
  const cars = db.search({ group: 'cars' });
  assert.ok(cars.total > 5);
  assert.ok(cars.items.every((x) => x.groups.includes('cars')));
  const reg = db.search({ region: 'Черкаська область' });
  assert.ok(reg.items.every((x) => x.region === 'Черкаська область'));
  const pr = db.search({ min: 100000, max: 1000000, sort: 'price_asc' });
  assert.ok(pr.items.every((x) => x.price >= 100000 && x.price <= 1000000));
  for (let i = 1; i < pr.items.length; i++) assert.ok(pr.items[i].price >= pr.items[i - 1].price);
  assert.equal(db.search({ q: '"); DROP TABLE items; --' }).total, 0);
  assert.equal(db.search({ status: 'all', q: 'вагони' }).total >= 1, true);
  const meta = db.meta();
  assert.ok(meta.groups.cars > 0);
});

test('ingestTenders backfill then forward', async () => {
  const db = freshDb();
  const mk = (n, d) => ({ id: 'id' + n, tenderID: 'UA-' + n, dateModified: d, status: 'active.tendering', title: 'Закупівля ' + n,
    mainProcurementCategory: 'goods', procurementMethodType: 'belowThreshold', value: { amount: 1000 * n } });
  const now = Date.now();
  let call = 0;
  const fetcher = async (url) => {
    call++;
    const u = new URL(url);
    if (u.searchParams.get('descending')) {
      if (!u.searchParams.get('offset')) return { data: [mk(1, new Date(now).toISOString()), mk(2, new Date(now - 3600e3).toISOString())], next_page: { offset: 'b1' }, prev_page: { offset: 'f1' } };
      return { data: [mk(3, new Date(now - 30 * 86400e3).toISOString())], next_page: { offset: 'b2' } };
    }
    assert.equal(u.searchParams.get('offset'), 'f1');
    assert.ok(u.searchParams.get('opt_fields').includes('procuringEntity'));
    return { data: [mk(4, new Date().toISOString()), { id: 'r', dateModified: new Date().toISOString(), procurementMethodType: 'reporting' }], next_page: { offset: 'f2' } };
  };
  const b = await ingestTenders(db, { fetcher });
  assert.equal(b.inserted, 3);
  assert.equal(db.getState('tender_offset'), 'f1');
  const f = await ingestTenders(db, { fetcher });
  assert.equal(f.inserted, 1);
  assert.equal(f.skipped, 1);
  assert.equal(db.getState('tender_offset'), 'f2');
  assert.equal(db.search({ kind: 'tender' }).total, 4);
});

test('web push encryption roundtrip + VAPID JWT verifies', () => {
  const ua = crypto.createECDH('prime256v1');
  ua.generateKeys();
  const auth = crypto.randomBytes(16).toString('base64url');
  const body = encrypt('{"title":"Привіт"}', ua.getPublicKey().toString('base64url'), auth);
  assert.equal(decrypt(body, ua, auth), '{"title":"Привіт"}');

  const h = vapidHeader('https://fcm.googleapis.com/fcm/send/abc');
  const [, jwt, k] = h.match(/^vapid t=([^,]+), k=(.+)$/);
  const [hd, cl, sig] = jwt.split('.');
  assert.equal(JSON.parse(Buffer.from(cl, 'base64url')).aud, 'https://fcm.googleapis.com');
  const pub = Buffer.from(k, 'base64url');
  const key = crypto.createPublicKey({ key: { kty: 'EC', crv: 'P-256', x: pub.subarray(1, 33).toString('base64url'), y: pub.subarray(33).toString('base64url') }, format: 'jwk' });
  assert.ok(crypto.verify('sha256', Buffer.from(`${hd}.${cl}`), { key, dsaEncoding: 'ieee-p1363' }, Buffer.from(sig, 'base64url')));
  assert.equal(vapidKeys().publicKey, k);
});

test('notifier sends once for new matching lots, drops gone devices', async () => {
  process.env.PUSH_MIN_INTERVAL_MIN = '0';
  const { config } = await import('../config.js');
  config.pushMinIntervalMin = 0;
  const db = freshDb();
  db.saveDevice('device-aaaaaaaaaaaaaaaa', { endpoint: 'https://push.example/1', keys: { p256dh: 'x', auth: 'y' } });
  const id = db.addAlert('device-aaaaaaaaaaaaaaaa', 'Авто', { group: 'cars' });
  db.raw.prepare("UPDATE alerts SET last_notified='2000-01-01T00:00:00.000Z'").run();
  fixtures.forEach((r, i) => db.upsert(parseSale(openify(r, i))));
  const sent = [];
  let s = await notifyAlerts(db, { send: async (sub, data) => { sent.push(data); return { ok: true }; } });
  assert.equal(s.sent, 1);
  assert.match(sent[0].title, /нов.* лот.*: Авто/);
  assert.equal(sent[0].url, `/#/alerts/${id}`);
  s = await notifyAlerts(db, { send: async () => ({ ok: true }) });
  assert.equal(s.sent, 0, 'nothing new');
  db.raw.prepare("UPDATE alerts SET last_notified='2000-01-01T00:00:00.000Z'").run();
  s = await notifyAlerts(db, { send: async () => ({ ok: false, gone: true }) });
  assert.equal(s.gone, 1);
  assert.equal(db.device('device-aaaaaaaaaaaaaaaa').endpoint, null);
  assert.equal(plural(21, 'a', 'b', 'c'), 'a');
  assert.equal(plural(12, 'a', 'b', 'c'), 'c');
});

test('HTTP API', async () => {
  const db = freshDb();
  fixtures.forEach((r, i) => db.upsert(parseSale(openify(r, i))));
  const srv = createServer(db).listen(0);
  const base = `http://127.0.0.1:${srv.address().port}`;
  const j = async (u, o) => { const r = await fetch(base + u, o); return { status: r.status, body: await r.json() }; };
  try {
    const meta = await j('/api/meta');
    assert.ok(meta.body.vapidPublicKey.length > 80);
    assert.ok(meta.body.regions.includes('м. Київ'));
    const s = await j('/api/search?kind=auction&group=cars&limit=5');
    assert.equal(s.body.items.length, 5);
    assert.ok(s.body.items[0].links.participate.startsWith('https://partner.example/a/'));
    assert.ok(s.body.items[0].statusLabel);
    const id = s.body.items[0].id;
    const d = await j('/api/item/' + encodeURIComponent(id));
    assert.equal(d.body.id, id);
    assert.ok(Array.isArray(d.body.detail.photos));
    assert.match(d.body.links.source, /^https:\/\/prozorro\.sale\/auction\//);
    assert.equal((await j('/api/item/nope')).status, 404);

    const dev = 'dev-' + crypto.randomUUID();
    assert.equal((await j('/api/alerts?deviceId=bad')).status, 400);
    const add = await j('/api/alerts', { method: 'POST', body: JSON.stringify({ deviceId: dev, label: 'Авто Київ', filters: { group: 'cars', kind: 'auction', evil: 1 } }) });
    assert.ok(add.body.id);
    const list = await j('/api/alerts?deviceId=' + dev);
    assert.equal(list.body.alerts.length, 1);
    assert.deepEqual(Object.keys(list.body.alerts[0].filters).sort(), ['group', 'kind']);
    assert.ok(list.body.alerts[0].total > 0);
    assert.equal((await j('/api/push', { method: 'POST', body: JSON.stringify({ deviceId: dev, subscription: { endpoint: 'http://insecure', keys: {} } }) })).status, 400);
    assert.equal((await j('/api/push', { method: 'POST', body: JSON.stringify({ deviceId: dev, subscription: { endpoint: 'https://fcm.googleapis.com/x', keys: { p256dh: 'a', auth: 'b' } } }) })).status, 200);
    assert.equal((await j('/api/alerts?deviceId=' + dev)).body.push, true);
    assert.equal((await j(`/api/alerts/${add.body.id}?deviceId=${dev}`, { method: 'DELETE' })).body.deleted, 1);

    const html = await fetch(base + '/');
    assert.equal(html.status, 200);
    assert.equal((await fetch(base + '/../server/config.js')).status, 404);
    assert.deepEqual(await (await fetch(base + '/.well-known/assetlinks.json')).json(), []);
  } finally { srv.close(); }
});

test('enrichTenders fills title/value/category for open tenders', async () => {
  const db = freshDb();
  db.upsert(parseTender({ id: 'u1', tenderID: 'UA-1', dateModified: '2026-12-01T10:00:00+02:00', status: 'active.tendering', procurementMethodType: 'aboveThreshold' }));
  db.upsert(parseTender({ id: 'u2', tenderID: 'UA-2', dateModified: '2026-12-01T10:00:00+02:00', status: 'active.qualification', procurementMethodType: 'aboveThreshold' }));
  assert.equal(db.tendersToEnrich(10).length, 1);
  const s = await enrichTenders(db, { fetcher: async (url) => ({ data: { id: 'u1', tenderID: 'UA-1', dateModified: '2026-12-01T10:00:00+02:00', status: 'active.tendering',
    procurementMethodType: 'aboveThreshold', title: 'Ремонт мосту', mainProcurementCategory: 'works', value: { amount: 5e6, currency: 'UAH' },
    items: [{ description: 'Ремонт', classification: { id: '45221111-3', description: 'Мости' } }] } }) });
  assert.equal(s.enriched, 1);
  const it = db.get('t:u1');
  assert.equal(it.title, 'Ремонт мосту');
  assert.deepEqual(it.groups, ['works']);
  assert.equal(it.price, 5e6);
  assert.equal(it.detail.full, true);
  assert.equal(db.tendersToEnrich(10).length, 0);
});
