// SQLite (вбудований у Node 24) + повнотекстовий пошук FTS5
import { DatabaseSync } from 'node:sqlite';
import path from 'node:path';
import { config } from './config.js';
import { OPEN_STATUSES, TERMINAL_STATUSES } from './normalize.js';

export function openDb(file = path.join(config.dataDir, (process.env.DB_FILE || 'app') + '.db')) {
  const db = new DatabaseSync(file);
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA synchronous = NORMAL;
    CREATE TABLE IF NOT EXISTS items (
      rid INTEGER PRIMARY KEY AUTOINCREMENT,
      id TEXT UNIQUE NOT NULL,
      kind TEXT NOT NULL,
      code TEXT NOT NULL,
      title TEXT NOT NULL,
      status TEXT NOT NULL,
      groups TEXT NOT NULL,          -- ',land,cars,'
      region TEXT,
      locality TEXT,
      price REAL,
      currency TEXT,
      value_period TEXT,
      deadline TEXT,
      auction_start TEXT,
      date_modified TEXT NOT NULL,
      first_seen TEXT NOT NULL,
      seller TEXT,
      platform TEXT,
      photo TEXT,
      lat REAL, lon REAL,
      detail TEXT
    );
    CREATE INDEX IF NOT EXISTS ix_items_kind_status ON items(kind, status);
    CREATE INDEX IF NOT EXISTS ix_items_first_seen ON items(first_seen);
    CREATE INDEX IF NOT EXISTS ix_items_deadline ON items(deadline);
    CREATE INDEX IF NOT EXISTS ix_items_region ON items(region);
    CREATE VIRTUAL TABLE IF NOT EXISTS items_fts USING fts5(title, body, code, tokenize = 'unicode61 remove_diacritics 2');
    CREATE TABLE IF NOT EXISTS state (key TEXT PRIMARY KEY, value TEXT);
    CREATE TABLE IF NOT EXISTS devices (
      device_id TEXT PRIMARY KEY,
      endpoint TEXT, p256dh TEXT, auth TEXT,
      created TEXT NOT NULL, updated TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS alerts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      device_id TEXT NOT NULL,
      label TEXT NOT NULL,
      filters TEXT NOT NULL,
      created TEXT NOT NULL,
      last_seen TEXT NOT NULL,       -- коли користувач востаннє відкривав
      last_notified TEXT NOT NULL    -- до якого first_seen вже надіслано push
    );
    CREATE INDEX IF NOT EXISTS ix_alerts_device ON alerts(device_id);
  `);
  return wrap(db);
}

const nowIso = () => new Date().toISOString();

function wrap(db) {
  const st = {
    getRid: db.prepare('SELECT rid, date_modified FROM items WHERE id = ?'),
    insert: db.prepare(`INSERT INTO items (id, kind, code, title, status, groups, region, locality, price, currency, value_period,
      deadline, auction_start, date_modified, first_seen, seller, platform, photo, lat, lon, detail)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`),
    update: db.prepare(`UPDATE items SET kind=?, code=?, title=?, status=?, groups=?, region=?, locality=?, price=?, currency=?,
      value_period=?, deadline=?, auction_start=?, date_modified=?, seller=?, platform=?, photo=?, lat=?, lon=?, detail=? WHERE rid=?`),
    ftsDel: db.prepare('DELETE FROM items_fts WHERE rowid = ?'),
    ftsIns: db.prepare('INSERT INTO items_fts (rowid, title, body, code) VALUES (?,?,?,?)'),
    getState: db.prepare('SELECT value FROM state WHERE key = ?'),
    setState: db.prepare('INSERT INTO state (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value'),
    byId: db.prepare('SELECT * FROM items WHERE id = ?'),
  };

  const api = {
    raw: db,
    getState: (k) => st.getState.get(k)?.value ?? null,
    setState: (k, v) => st.setState.run(k, String(v)),

    /** Повертає 'inserted' | 'updated' | 'unchanged' */
    upsert(it, { force = false } = {}) {
      const ex = st.getRid.get(it.id);
      const groups = ',' + it.groups.join(',') + ',';
      const detail = JSON.stringify(it.detail || {});
      if (ex && !force && ex.date_modified >= it.dateModified) return 'unchanged';
      if (ex) {
        st.update.run(it.kind, it.code, it.title, it.status, groups, it.region, it.locality, it.price, it.currency, it.valuePeriod,
          it.deadline, it.auctionStart, it.dateModified, it.seller, it.platform, it.photo, it.lat, it.lon, detail, ex.rid);
        st.ftsDel.run(ex.rid);
        st.ftsIns.run(ex.rid, it.title, it.body || '', it.code);
        return 'updated';
      }
      const r = st.insert.run(it.id, it.kind, it.code, it.title, it.status, groups, it.region, it.locality, it.price, it.currency,
        it.valuePeriod, it.deadline, it.auctionStart, it.dateModified, it.firstSeen || nowIso(), it.seller, it.platform, it.photo,
        it.lat, it.lon, detail);
      st.ftsIns.run(Number(r.lastInsertRowid), it.title, it.body || '', it.code);
      return 'inserted';
    },

    tx(fn) {
      db.exec('BEGIN');
      try { const r = fn(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; }
    },

    /** Відкриті тендери без повної картки (стрічка не віддає назву/суму/категорію) */
    tendersToEnrich(limit) {
      const open = OPEN_STATUSES.map(() => '?').join(',');
      return db.prepare(`SELECT id, json_extract(detail, '$.tenderUuid') AS uuid FROM items
        WHERE kind='tender' AND status IN (${open}) AND coalesce(json_extract(detail, '$.full'), 0) = 0
        ORDER BY date_modified DESC LIMIT ?`).all(...OPEN_STATUSES, limit);
    },

    get(id) {
      const r = st.byId.get(id);
      return r ? rowToItem(r, true) : null;
    },

    search(f = {}) {
      const { where, params } = buildWhere(f);
      const order = {
        new: 'i.first_seen DESC, i.rid DESC',
        ending: "CASE WHEN i.deadline IS NULL OR i.deadline < strftime('%Y-%m-%dT%H:%M:%S', 'now') THEN 1 ELSE 0 END, i.deadline ASC",
        price_asc: 'i.price IS NULL, i.price ASC',
        price_desc: 'i.price IS NULL, i.price DESC',
        updated: 'i.date_modified DESC',
      }[f.sort] || 'i.first_seen DESC, i.rid DESC';
      const limit = Math.min(Math.max(Number(f.limit) || 20, 1), 50);
      const page = Math.max(Number(f.page) || 1, 1);
      const total = db.prepare(`SELECT COUNT(*) AS n FROM items i ${where}`).get(...params).n;
      const rows = db.prepare(`SELECT i.* FROM items i ${where} ORDER BY ${order} LIMIT ? OFFSET ?`).all(...params, limit, (page - 1) * limit);
      return { total, page, limit, items: rows.map((r) => rowToItem(r, false)) };
    },

    count(f) {
      const { where, params } = buildWhere(f);
      return db.prepare(`SELECT COUNT(*) AS n FROM items i ${where}`).get(...params).n;
    },

    meta() {
      const open = OPEN_STATUSES.map(() => '?').join(',');
      const groups = {};
      for (const r of db.prepare(`SELECT groups, kind FROM items WHERE status IN (${open})`).iterate(...OPEN_STATUSES)) {
        for (const g of r.groups.split(',').filter(Boolean)) groups[g] = (groups[g] || 0) + 1;
      }
      const kinds = Object.fromEntries(
        db.prepare(`SELECT kind, COUNT(*) n FROM items WHERE status IN (${open}) GROUP BY kind`).all(...OPEN_STATUSES).map((r) => [r.kind, r.n]),
      );
      const since = new Date(Date.now() - 24 * 3600e3).toISOString();
      const today = db.prepare(`SELECT COUNT(*) n FROM items WHERE first_seen >= ? AND status IN (${open})`).get(since, ...OPEN_STATUSES).n;
      return { groups, kinds, newToday: today, updatedAt: api.getState('last_ingest_at') };
    },

    cleanup(days) {
      const cutoff = new Date(Date.now() - days * 86400e3).toISOString();
      const term = TERMINAL_STATUSES.map(() => '?').join(',');
      const rids = db.prepare(`SELECT rid FROM items WHERE status IN (${term}) AND date_modified < ?`).all(...TERMINAL_STATUSES, cutoff);
      api.tx(() => {
        for (const { rid } of rids) {
          st.ftsDel.run(rid);
          db.prepare('DELETE FROM items WHERE rid = ?').run(rid);
        }
      });
      // неактивні пристрої (90 днів) разом зі збереженими пошуками
      const devCut = new Date(Date.now() - 90 * 86400e3).toISOString();
      db.prepare('DELETE FROM alerts WHERE device_id IN (SELECT device_id FROM devices WHERE updated < ?)').run(devCut);
      db.prepare('DELETE FROM devices WHERE updated < ?').run(devCut);
      return rids.length;
    },
    touchDevice: (deviceId) => db.prepare('UPDATE devices SET updated=? WHERE device_id=?').run(nowIso(), deviceId),

    // ---- пристрої та збережені пошуки ----
    saveDevice(deviceId, sub) {
      const t = nowIso();
      db.prepare(`INSERT INTO devices (device_id, endpoint, p256dh, auth, created, updated) VALUES (?,?,?,?,?,?)
        ON CONFLICT(device_id) DO UPDATE SET endpoint=excluded.endpoint, p256dh=excluded.p256dh, auth=excluded.auth, updated=excluded.updated`)
        .run(deviceId, sub?.endpoint || null, sub?.keys?.p256dh || null, sub?.keys?.auth || null, t, t);
    },
    clearPush(deviceId) {
      db.prepare('UPDATE devices SET endpoint=NULL, p256dh=NULL, auth=NULL, updated=? WHERE device_id=?').run(nowIso(), deviceId);
    },
    device: (deviceId) => db.prepare('SELECT * FROM devices WHERE device_id = ?').get(deviceId) || null,
    addAlert(deviceId, label, filters) {
      const t = nowIso();
      const n = db.prepare('SELECT COUNT(*) n FROM alerts WHERE device_id=?').get(deviceId).n;
      if (n >= 20) throw Object.assign(new Error('Досягнуто ліміту: 20 збережених пошуків'), { status: 400 });
      const r = db.prepare('INSERT INTO alerts (device_id, label, filters, created, last_seen, last_notified) VALUES (?,?,?,?,?,?)')
        .run(deviceId, label, JSON.stringify(filters), t, t, t);
      return Number(r.lastInsertRowid);
    },
    alerts: (deviceId) => db.prepare('SELECT * FROM alerts WHERE device_id=? ORDER BY id DESC').all(deviceId)
      .map((a) => ({ ...a, filters: JSON.parse(a.filters) })),
    allAlerts: () => db.prepare(`SELECT a.*, d.endpoint, d.p256dh, d.auth FROM alerts a
      JOIN devices d ON d.device_id = a.device_id WHERE d.endpoint IS NOT NULL`).all().map((a) => ({ ...a, filters: JSON.parse(a.filters) })),
    deleteAlert: (deviceId, id) => db.prepare('DELETE FROM alerts WHERE id=? AND device_id=?').run(id, deviceId).changes,
    seenAlert: (deviceId, id) => db.prepare('UPDATE alerts SET last_seen=? WHERE id=? AND device_id=?').run(nowIso(), id, deviceId).changes,
    notifiedAlert: (id, t) => db.prepare('UPDATE alerts SET last_notified=? WHERE id=?').run(t, id),
  };
  return api;
}

function ftsQuery(q) {
  const toks = String(q).toLowerCase().match(/[\p{L}\p{N}]+/gu) || [];
  return toks.slice(0, 8).map((t) => `"${t}"*`).join(' AND ');
}

export function buildWhere(f) {
  const w = [];
  const p = [];
  if (f.kind === 'auction' || f.kind === 'tender') { w.push('i.kind = ?'); p.push(f.kind); }
  const status = f.status || 'open';
  if (status === 'open') { w.push(`i.status IN (${OPEN_STATUSES.map(() => '?').join(',')})`); p.push(...OPEN_STATUSES); }
  else if (status === 'active') { w.push("i.status NOT IN ('complete','unsuccessful','cancelled')"); }
  else if (status !== 'all') { w.push('i.status = ?'); p.push(status); }
  const groups = [].concat(f.group || []).flatMap((g) => String(g).split(',')).filter((g) => /^[a-z]+$/.test(g));
  if (groups.length) { w.push('(' + groups.map(() => 'i.groups LIKE ?').join(' OR ') + ')'); p.push(...groups.map((g) => `%,${g},%`)); }
  if (f.region) { w.push('i.region = ?'); p.push(f.region); }
  if (f.min !== undefined && f.min !== '' && Number.isFinite(Number(f.min))) { w.push('i.price >= ?'); p.push(Number(f.min)); }
  if (f.max !== undefined && f.max !== '' && Number.isFinite(Number(f.max))) { w.push('i.price <= ?'); p.push(Number(f.max)); }
  if (f.since) { w.push('i.first_seen > ?'); p.push(f.since); }
  if (f.q && ftsQuery(f.q)) { w.push('i.rid IN (SELECT rowid FROM items_fts WHERE items_fts MATCH ?)'); p.push(ftsQuery(f.q)); }
  return { where: w.length ? 'WHERE ' + w.join(' AND ') : '', params: p };
}

function rowToItem(r, full) {
  const it = {
    id: r.id,
    kind: r.kind,
    code: r.code,
    title: r.title,
    status: r.status,
    groups: r.groups.split(',').filter(Boolean),
    region: r.region,
    locality: r.locality,
    price: r.price,
    currency: r.currency,
    valuePeriod: r.value_period,
    deadline: r.deadline,
    auctionStart: r.auction_start,
    dateModified: r.date_modified,
    firstSeen: r.first_seen,
    seller: r.seller,
    platform: r.platform,
    photo: r.photo,
    lat: r.lat,
    lon: r.lon,
  };
  if (full) it.detail = r.detail ? JSON.parse(r.detail) : {};
  return it;
}
