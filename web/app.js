// Прозорі тендери — клієнт (PWA без збірки)
const $ = (s, el = document) => el.querySelector(s);
const app = $('#app');
const LS = {
  get(k, d) { try { const v = localStorage.getItem('pt.' + k); return v === null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem('pt.' + k, JSON.stringify(v)); } catch { /* приватний режим */ } },
};
const deviceId = LS.get('device') || (() => { const id = 'd-' + (crypto.randomUUID?.() || Date.now() + '-' + Math.random().toString(16).slice(2)); LS.set('device', id); return id; })();
let meta = null;

// ---------------- Іконки ----------------
const P = {
  land: '<path d="M3 20h18M5 20l3-9h8l3 9"/><path d="M12 11v9M8.5 15h7"/><path d="M12 7c0-2 1.5-3.5 3.5-3.5C15.5 5.5 14 7 12 7Zm0 0C12 5 10.5 3.5 8.5 3.5 8.5 5.5 10 7 12 7Z"/>',
  realty: '<path d="M4 21V8l8-5 8 5v13"/><path d="M9 21v-6h6v6M8 10h2M14 10h2"/>',
  lease: '<circle cx="8" cy="15" r="4"/><path d="m11 12 8-8M16 7l2 2M14 9l2 2"/>',
  cars: '<path d="M5 17h14M3 13l2-6h14l2 6v4H3z"/><circle cx="7" cy="17" r="2"/><circle cx="17" cy="17" r="2"/>',
  privat: '<path d="M5 21V4M5 4h11l-2 4 2 4H5"/>',
  bankrupt: '<path d="m14 4 6 6M11 7l6 6M12.5 5.5l-6 6 3 3 6-6M4 20h8M8 13l-5 5"/>',
  arma: '<path d="M12 3 4 6v6c0 5 3.5 8 8 9 4.5-1 8-4 8-9V6z"/><path d="m9 12 2 2 4-4"/>',
  bank: '<path d="M3 9 12 4l9 5M5 10v8M9.5 10v8M14.5 10v8M19 10v8M3 20h18"/>',
  resources: '<path d="M12 3 6 11h3l-4 6h14l-4-6h3z"/><path d="M12 17v4"/>',
  other: '<rect x="4" y="7" width="16" height="13" rx="2"/><path d="M9 7V5a3 3 0 0 1 6 0v2"/>',
  goods: '<path d="M21 8 12 3 3 8v8l9 5 9-5z"/><path d="m3 8 9 5 9-5M12 13v8"/>',
  services: '<path d="M14.7 6.3a4 4 0 0 0-5.4 5.4L3 18l3 3 6.3-6.3a4 4 0 0 0 5.4-5.4l-2.5 2.5-2.5-.5-.5-2.5z"/>',
  works: '<path d="M2 20h20M4 20V10l6-3v13M10 9l10-3v14M14 12h2M14 16h2"/>',
  tender: '<path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"/><path d="M14 3v6h6M8 13h8M8 17h5"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/>',
  filter: '<path d="M4 6h16M7 12h10M10 18h4"/>',
  star: '<path d="m12 3 2.8 5.7 6.2.9-4.5 4.4 1 6.2L12 17.3 6.5 20.2l1-6.2L3 9.6l6.2-.9z"/>',
  back: '<path d="M15 18 9 12l6-6"/>',
  share: '<circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="m8.6 13.5 6.8 4M15.4 6.5l-6.8 4"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  file: '<path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"/><path d="M14 3v6h6"/>',
  bell: '<path d="M6 16V11a6 6 0 1 1 12 0v5l2 2H4z"/><path d="M10 21h4"/>',
  ext: '<path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/>',
  map: '<path d="M9 4 3 6v14l6-2 6 2 6-2V4l-6 2z"/><path d="M9 4v14M15 6v14"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5v.5"/>',
  trash: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>',
  zap: '<path d="M13 2 4 14h7l-1 8 9-12h-7z"/>',
};
const icon = (n, cls = '') => `<svg class="${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${P[n] || P.other}</svg>`;

// ---------------- Утиліти ----------------
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const money = (v, cur = 'UAH') => {
  if (v == null) return 'Ціну не вказано';
  try { return new Intl.NumberFormat('uk-UA', { style: 'currency', currency: cur || 'UAH', maximumFractionDigits: v < 100 ? 2 : 0 }).format(v); }
  catch { return Math.round(v).toLocaleString('uk-UA') + ' ₴'; }
};
const fmtDate = (d, time = true) => d ? new Intl.DateTimeFormat('uk-UA', { day: 'numeric', month: 'short', ...(time ? { hour: '2-digit', minute: '2-digit' } : {}) }).format(new Date(d)) : '—';
function left(d) {
  if (!d) return null;
  const ms = new Date(d) - Date.now();
  if (ms <= 0) return { text: 'прийом завершено', soon: false, over: true };
  const h = Math.floor(ms / 3600e3);
  if (h < 24) return { text: h < 1 ? 'менше години' : `${h} год`, soon: true };
  const days = Math.floor(h / 24);
  return { text: `${days} ${plural(days, 'день', 'дні', 'днів')}`, soon: days <= 2 };
}
const plural = (n, a, b, c) => { const m10 = n % 10, m100 = n % 100; return m10 === 1 && m100 !== 11 ? a : m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14) ? b : c; };
const OPEN = ['active_rectification', 'active_tendering', 'active.enquiries', 'active.tendering'];
const DONE = ['complete', 'unsuccessful', 'cancelled'];
const pillCls = (s) => OPEN.includes(s) ? 'open' : DONE.includes(s) ? 'done' : '';
function toast(msg) {
  const t = document.createElement('div');
  t.className = 'toast';
  t.textContent = msg;
  document.body.append(t);
  setTimeout(() => t.remove(), 2600);
}
const CFG = window.PT_CONFIG || { mode: 'server' };
const STATIC = CFG.mode === 'static';
async function api(path, opts) {
  if (STATIC) return staticApi(path, opts);
  const r = await fetch(path.replace(/^\//, ''), { headers: { 'Content-Type': 'application/json' }, ...opts });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || 'Помилка мережі');
  return j;
}

// ---------------- Статичний режим (GitHub Pages): пошук на пристрої ----------------
const kindCache = {};
function loadKind(kind) {
  if (!kindCache[kind]) {
    kindCache[kind] = fetch(`data/${kind}.json`, { cache: 'no-cache' })
      .then((r) => { if (!r.ok) throw new Error('Дані ще оновлюються, спробуйте за хвилину'); return r.json(); })
      .then(({ cols, rows }) => rows.map((row) => {
        const o = { kind }; cols.forEach((c, i) => { o[c] = row[i]; });
        o.currency = o.currency || 'UAH';
        for (const k of ['deadline', 'auctionStart', 'firstSeen']) if (o[k] && o[k].length === 16) o[k] += ':00.000Z';
        if (o.photo && o.photo[0] === '~') o.photo = 'https://procedure.prozorro.sale/api/documents/public/' + o.photo.slice(1);
        o.text = ' ' + [o.title, o.code, o.x].filter(Boolean).join(' ').toLowerCase().replace(/[^\p{L}\p{N}:]+/gu, ' ');
        return o;
      }))
      .catch((e) => { delete kindCache[kind]; throw e; });
  }
  return kindCache[kind];
}
function bucketOf(id) {
  let h = 0x811c9dc5;
  for (let i = 0; i < id.length; i++) { h ^= id.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return (h % 256).toString(16).padStart(2, '0');
}
function staticDecorate(it) {
  const sl = meta?.statusLabels || {}; const gl = meta?.groupLabels || {};
  const fillT = (t) => t.replace(/\{(\w+)\}/g, (_, k) => encodeURIComponent(k === 'code' ? it.code : k === 'id' ? it.id : ''));
  const source = it.kind === 'auction' ? `https://prozorro.sale/auction/${encodeURIComponent(it.code)}/` : `https://prozorro.gov.ua/tender/${encodeURIComponent(it.code)}`;
  const partner = meta?.partner?.[it.kind];
  return { ...it, statusLabel: sl[it.status] || it.status, groupLabels: (it.groups || []).map((g) => gl[g] || g),
    links: { source, sourceName: it.kind === 'auction' ? 'Prozorro.Sale' : 'Prozorro', participate: partner ? fillT(partner) : source, ...(it.links?.kadastr ? { kadastr: it.links.kadastr } : {}) } };
}
function matchF(it, f) {
  const st = f.status || 'open';
  if (st === 'open' && !OPEN.includes(it.status)) return false;
  if (st !== 'open' && st !== 'active' && st !== 'all' && it.status !== st) return false;
  if (f.group) { const gs = String(f.group).split(','); if (!gs.some((g) => it.groups.includes(g))) return false; }
  if (f.region && it.region !== f.region) return false;
  if (f.min !== undefined && f.min !== '' && !(it.price >= Number(f.min))) return false;
  if (f.max !== undefined && f.max !== '' && !(it.price <= Number(f.max))) return false;
  if (f.since && !(it.firstSeen > f.since)) return false;
  if (f.q) {
    const toks = String(f.q).toLowerCase().match(/[\p{L}\p{N}:]+/gu) || [];
    for (const t of toks) if (!it.text.includes(' ' + t)) return false;
  }
  return true;
}
async function staticFiltered(f) {
  const kinds = f.kind === 'auction' || f.kind === 'tender' ? [f.kind] : ['auction', 'tender'];
  const lists = await Promise.all(kinds.map(loadKind));
  return lists.flat().filter((it) => matchF(it, f));
}
const SORTERS = {
  new: (a, b) => (b.firstSeen || '').localeCompare(a.firstSeen || ''),
  ending: (a, b) => { const now = new Date().toISOString(); const av = !a.deadline || a.deadline < now, bv = !b.deadline || b.deadline < now; return av - bv || (a.deadline || '').localeCompare(b.deadline || ''); },
  price_asc: (a, b) => (a.price == null) - (b.price == null) || a.price - b.price,
  price_desc: (a, b) => (a.price == null) - (b.price == null) || b.price - a.price,
};
const localAlerts = () => LS.get('alerts', []);
async function staticApi(path, opts = {}) {
  const [p, q = ''] = path.split('?');
  const params = Object.fromEntries(new URLSearchParams(q));
  const method = (opts.method || 'GET').toUpperCase();
  if (p === '/api/meta') {
    const r = await fetch('data/meta.json', { cache: 'no-cache' });
    if (!r.ok) throw new Error('Дані ще не опубліковано');
    return r.json();
  }
  if (p === '/api/search') {
    const list = (await staticFiltered(params)).sort(SORTERS[params.sort] || SORTERS.new);
    const limit = Math.min(Number(params.limit) || 20, 50); const page = Math.max(Number(params.page) || 1, 1);
    return { total: list.length, page, limit, items: list.slice((page - 1) * limit, page * limit).map(staticDecorate) };
  }
  if (p.startsWith('/api/item/')) {
    const id = decodeURIComponent(p.slice(10));
    const kind = id.startsWith('t:') ? 'tender' : 'auction';
    const [list, bucket] = await Promise.all([loadKind(kind), fetch(`data/d/${bucketOf(id)}.json`).then((r) => r.json())]);
    const card = list.find((x) => x.id === id); const extra = bucket[id];
    if (!card || !extra) throw new Error('Лот не знайдено або вже завершено');
    return staticDecorate({ ...card, ...extra });
  }
  if (p === '/api/alerts' && method === 'GET') {
    const alerts = await Promise.all(localAlerts().map(async (a) => ({ ...a,
      newCount: (await staticFiltered({ ...a.filters, status: 'open', since: a.lastSeen })).length,
      total: (await staticFiltered({ ...a.filters, status: 'open' })).length })));
    return { push: false, alerts };
  }
  if (p === '/api/alerts' && method === 'POST') {
    const b = JSON.parse(opts.body || '{}'); const list = localAlerts();
    if (list.length >= 20) throw new Error('Досягнуто ліміту: 20 збережених пошуків');
    const f = { ...b.filters }; delete f.status; delete f.sort; Object.keys(f).forEach((k) => { if (f[k] === '' || f[k] == null) delete f[k]; });
    const now = new Date().toISOString(); const id = Date.now();
    list.unshift({ id, label: String(b.label || '').trim().slice(0, 80) || 'Мій пошук', filters: f, created: now, lastSeen: now });
    LS.set('alerts', list); return { id };
  }
  const m = p.match(/^\/api\/alerts\/(\d+)(\/seen)?$/);
  if (m) {
    const list = localAlerts(); const id = Number(m[1]);
    if (method === 'DELETE') { LS.set('alerts', list.filter((a) => a.id !== id)); return { deleted: 1 }; }
    if (m[2]) { const a = list.find((x) => x.id === id); if (a) a.lastSeen = new Date().toISOString(); LS.set('alerts', list); return { ok: !!a }; }
  }
  throw new Error('Недоступно в цій версії');
}
const qs = (o) => new URLSearchParams(Object.entries(o).filter(([, v]) => v !== undefined && v !== null && v !== '')).toString();
const parseHash = () => {
  const h = location.hash.slice(1) || '/';
  const [p, q = ''] = h.split('?');
  return { path: p, params: Object.fromEntries(new URLSearchParams(q)) };
};
const go = (path, params) => { location.hash = path + (params && qs(params) ? '?' + qs(params) : ''); };

// ---------------- Обране ----------------
const favs = () => LS.get('fav', {});
const isFav = (id) => !!favs()[id];
function toggleFav(it) {
  const f = favs();
  if (f[it.id]) delete f[it.id]; else f[it.id] = { ...it, savedAt: Date.now() };
  LS.set('fav', f);
  return !!f[it.id];
}

// ---------------- Компоненти ----------------
function groupName(g) {
  const all = [...(meta?.saleGroups || []), ...(meta?.tenderGroups || [])];
  return all.find((x) => x.key === g)?.label || g;
}
function card(it) {
  const l = it.status && OPEN.includes(it.status) ? left(it.deadline) : null;
  const fb = icon(it.groups?.[0] || (it.kind === 'tender' ? 'tender' : 'other'));
  const img = fb + (it.photo ? `<img src="${esc(it.photo)}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.remove()">` : '');
  return `<a class="card" href="#/item/${encodeURIComponent(it.id)}">
    <div class="thumb">${img}</div>
    <div class="body">
      <div class="title">${esc(it.title)}</div>
      <div class="price">${money(it.price, it.currency)}${it.valuePeriod === 'month' ? '<span class="muted small"> / міс</span>' : ''}</div>
      <div class="meta"><span class="pill ${pillCls(it.status)}">${esc(it.statusLabel || it.status)}</span>${it.region ? `<span>${esc(it.region)}</span>` : ''}</div>
      ${l ? `<div class="meta"><span class="${l.soon ? 'soon' : ''}">⏱ ${esc(l.text)}</span><span>до ${fmtDate(it.deadline)}</span></div>` : ''}
    </div>
    <button class="star ${isFav(it.id) ? 'on' : ''}" data-fav="${esc(it.id)}" aria-label="В обране">${icon('star')}</button>
  </a>`;
}
function bindStars(root, items) {
  root.querySelectorAll('[data-fav]').forEach((b) => b.addEventListener('click', (e) => {
    e.preventDefault(); e.stopPropagation();
    const it = items.find((x) => x.id === b.dataset.fav);
    if (!it) return;
    const on = toggleFav(it);
    b.classList.toggle('on', on);
    toast(on ? 'Додано в обране' : 'Видалено з обраного');
  }));
}
const skeletons = (n = 4) => `<div class="list">${'<div class="skeleton"></div>'.repeat(n)}</div>`;
const emptyBox = (text, ic = 'search') => `<div class="empty">${icon(ic)}${text}</div>`;

function setNav(tab) {
  document.body.classList.toggle('no-nav', !tab);
  $('#nav').classList.toggle('hidden', !tab);
  document.querySelectorAll('.nav a').forEach((a) => a.classList.toggle('on', a.dataset.tab === tab));
}

// ---------------- Екрани ----------------
function viewWelcome() {
  setNav(null);
  app.innerHTML = `<div class="welcome">
    <img src="icons/icon-192.png" alt="">
    <h1>Прозорі тендери</h1>
    <p>Аукціони Prozorro.Sale і тендери Prozorro в одному застосунку.</p>
    <ul>
      <li><span class="ic">${icon('land')}</span><span><b>Земля, нерухомість, авто, конфіскат</b><span class="muted">Усі державні та комунальні аукціони</span></span></li>
      <li><span class="ic">${icon('tender')}</span><span><b>Держзакупівлі</b><span class="muted">Відкриті тендери на товари, послуги та роботи</span></span></li>
      <li><span class="ic">${icon('bell')}</span><span><b>Сповіщення про нові лоти</b><span class="muted">Збережіть пошук — ми повідомимо, коли з’явиться новий</span></span></li>
    </ul>
    <button class="btn block" id="start">Почати</button>
    <div class="disc">Неофіційний застосунок. Дані з відкритих API Prozorro та Prozorro.Sale.</div>
  </div>`;
  $('#start').onclick = () => { LS.set('onboarded', true); go('/'); };
}

async function viewHome() {
  setNav('home');
  const m = meta;
  const tiles = (m?.saleGroups || []).map((g) => `<a class="tile" href="#/search?kind=auction&group=${g.key}">
    <div class="ic">${icon(g.key)}</div><div class="t">${esc(g.label)}</div><div class="n">${(m.groups[g.key] || 0).toLocaleString('uk-UA')}</div></a>`).join('');
  const ttiles = (m?.tenderGroups || []).map((g) => `<a class="tile" href="#/search?kind=tender&group=${g.key}">
    <div class="ic">${icon(g.key)}</div><div class="t">${esc(g.label)}</div><div class="n">${(m.groups[g.key] || 0).toLocaleString('uk-UA')}</div></a>`).join('');
  app.innerHTML = `<header class="top"><div class="wrap">
      <div class="row"><div class="brand"><img src="icons/icon-192.png" alt="">Прозорі тендери</div><div class="spacer"></div>
      <a class="icon-btn" href="#/about" aria-label="Про застосунок">${icon('info')}</a></div>
      <form class="searchbox" id="hs" style="margin-top:10px">${icon('search')}<input name="q" placeholder="Земля, авто, ремонт доріг, кадастровий №…" enterkeyhint="search" autocomplete="off"></form>
    </div></header>
    <div class="wrap">
      <div class="hero"><div style="flex:1"><b>${((m?.kinds?.auction || 0) + (m?.kinds?.tender || 0)).toLocaleString('uk-UA')}</b>
        <span class="muted">відкритих лотів зараз · ${(m?.newToday || 0).toLocaleString('uk-UA')} нових за добу</span></div>
        <a class="btn accent" href="#/search?sort=new">${icon('zap')}Нові</a></div>
      <div class="section-title"><h2>Аукціони</h2><a href="#/search?kind=auction">Усі ${(m?.kinds?.auction || 0).toLocaleString('uk-UA')}</a></div>
      <div class="grid">${tiles}</div>
      <div class="section-title"><h2>Тендери</h2><a href="#/search?kind=tender">Усі ${(m?.kinds?.tender || 0).toLocaleString('uk-UA')}</a></div>
      <div class="grid">${ttiles}</div>
      <div class="section-title"><h2>Прийом заяв закінчується</h2><a href="#/search?sort=ending">Усі</a></div>
      <div id="ending">${skeletons(3)}</div>
    </div>`;
  $('#hs').onsubmit = (e) => { e.preventDefault(); go('/search', { q: e.target.q.value.trim() }); };
  try {
    const r = await api('/api/search?' + qs({ sort: 'ending', limit: 5 }));
    const el = $('#ending');
    if (!el) return;
    el.innerHTML = r.items.length ? `<div class="list">${r.items.map(card).join('')}</div>` : emptyBox('Поки що немає лотів');
    bindStars(el, r.items);
  } catch { const el = $('#ending'); if (el) el.innerHTML = emptyBox('Немає з’єднання з сервером', 'info'); }
}

const SORTS = { new: 'Спочатку нові', ending: 'Закінчуються скоро', price_asc: 'Дешевші', price_desc: 'Дорожчі' };
const STATUSES = { open: 'Відкриті для участі', active: 'Усі активні', all: 'Усі, включно із завершеними' };

async function viewSearch(params, alertId) {
  setNav(alertId ? 'alerts' : 'search');
  const f = { kind: params.kind || '', q: params.q || '', group: params.group || '', region: params.region || '', min: params.min || '', max: params.max || '', status: params.status || 'open', sort: params.sort || 'new' };
  const groups = f.kind === 'tender' ? meta?.tenderGroups : f.kind === 'auction' ? meta?.saleGroups : [...(meta?.saleGroups || []), ...(meta?.tenderGroups || [])];
  const nFilters = ['region', 'min', 'max'].filter((k) => f[k]).length + (f.status !== 'open' ? 1 : 0);
  app.innerHTML = `<header class="top"><div class="wrap">
      <div class="row">${alertId ? `<a class="icon-btn" href="#/alerts">${icon('back')}</a>` : ''}
      <form class="searchbox" id="sf" style="flex:1">${icon('search')}<input name="q" value="${esc(f.q)}" placeholder="Пошук лотів" enterkeyhint="search" autocomplete="off"></form></div>
      <div class="tabs">${[['', 'Усі'], ['auction', 'Аукціони'], ['tender', 'Тендери']].map(([k, l]) => `<button data-kind="${k}" class="${f.kind === k ? 'on' : ''}">${l}</button>`).join('')}</div>
      <div class="chips">
        <button class="chip filter ${nFilters ? 'on' : ''}" id="openF">${icon('filter')}Фільтри${nFilters ? ` <span class="badge">${nFilters}</span>` : ''}</button>
        <button class="chip ${!f.group ? 'on' : ''}" data-group="">Усі категорії</button>
        ${(groups || []).map((g) => `<button class="chip ${f.group === g.key ? 'on' : ''}" data-group="${g.key}">${esc(g.label)}</button>`).join('')}
      </div>
    </div></header>
    <div class="wrap">
      <div class="result-bar"><span id="total" class="muted">Пошук…</span><button class="link-btn" id="watch">${alertId ? '' : '🔔 Стежити'}</button></div>
      <div id="res">${skeletons()}</div>
      <button class="more hidden" id="more">Показати ще</button>
    </div>`;

  const update = (patch) => go(alertId ? `/alerts/${alertId}` : '/search', { ...f, ...patch, status: (patch.status ?? f.status) === 'open' ? '' : (patch.status ?? f.status), sort: (patch.sort ?? f.sort) === 'new' ? '' : (patch.sort ?? f.sort) });
  $('#sf').onsubmit = (e) => { e.preventDefault(); e.target.q.blur(); update({ q: e.target.q.value.trim() }); };
  app.querySelectorAll('[data-kind]').forEach((b) => b.onclick = () => update({ kind: b.dataset.kind, group: '' }));
  app.querySelectorAll('[data-group]').forEach((b) => b.onclick = () => update({ group: b.dataset.group }));
  $('#openF').onclick = () => openFilters(f, update);
  if (!alertId) $('#watch').onclick = () => createAlert(f);
  const on = app.querySelector('.chip.on[data-group]');
  if (on && on.dataset.group) on.scrollIntoView({ inline: 'center', block: 'nearest' });

  let page = 1;
  const items = [];
  const load = async () => {
    try {
      const r = await api('/api/search?' + qs({ ...f, page, limit: 20 }));
      if (!$('#res')) return;
      items.push(...r.items);
      $('#total').textContent = `Знайдено ${r.total.toLocaleString('uk-UA')} ${plural(r.total, 'лот', 'лоти', 'лотів')}`;
      if (page === 1) $('#res').innerHTML = r.items.length ? '<div class="list"></div>' : emptyBox('Нічого не знайдено.<br>Спробуйте змінити фільтри.');
      const list = $('#res .list');
      if (list) { list.insertAdjacentHTML('beforeend', r.items.map(card).join('')); bindStars(list, items); }
      $('#more').classList.toggle('hidden', page * r.limit >= r.total);
    } catch (e) {
      if ($('#res') && page === 1) $('#res').innerHTML = emptyBox('Немає з’єднання. Перевірте інтернет.', 'info');
    }
  };
  $('#more').onclick = () => { page++; load(); };
  if ('IntersectionObserver' in window) {
    const io = new IntersectionObserver((es) => { if (es[0].isIntersecting && !$('#more').classList.contains('hidden')) { page++; load(); } }, { rootMargin: '400px' });
    io.observe($('#more'));
  }
  await load();
}

function openFilters(f, update) {
  const d = $('#filters');
  d.innerHTML = `<form class="in" method="dialog">
    <h3>Фільтри</h3>
    <div class="field"><label>Область</label><select name="region"><option value="">Уся Україна</option>${(meta?.regions || []).map((r) => `<option ${r === f.region ? 'selected' : ''}>${esc(r)}</option>`).join('')}</select></div>
    <div class="field"><label>Стартова ціна, ₴</label><div class="two"><input name="min" inputmode="numeric" placeholder="від" value="${esc(f.min)}"><input name="max" inputmode="numeric" placeholder="до" value="${esc(f.max)}"></div></div>
    <div class="field"><label>Статус</label><select name="status">${Object.entries(STATUSES).map(([k, v]) => `<option value="${k}" ${k === f.status ? 'selected' : ''}>${v}</option>`).join('')}</select></div>
    <div class="field"><label>Сортування</label><select name="sort">${Object.entries(SORTS).map(([k, v]) => `<option value="${k}" ${k === f.sort ? 'selected' : ''}>${v}</option>`).join('')}</select></div>
    <div class="acts"><button class="btn ghost" value="reset">Скинути</button><button class="btn" value="ok">Показати</button></div>
  </form>`;
  d.onclose = () => {
    const fd = new FormData(d.querySelector('form'));
    const num = (v) => String(v || '').replace(/[^\d.]/g, '');
    if (d.returnValue === 'reset') update({ region: '', min: '', max: '', status: 'open', sort: 'new' });
    else if (d.returnValue === 'ok') update({ region: fd.get('region'), min: num(fd.get('min')), max: num(fd.get('max')), status: fd.get('status'), sort: fd.get('sort') });
  };
  d.addEventListener('click', (e) => { if (e.target === d) d.close(); }, { once: true });
  d.returnValue = '';
  d.showModal();
}

function alertLabel(f) {
  const parts = [];
  if (f.group) parts.push(groupName(f.group));
  else if (f.kind) parts.push(f.kind === 'tender' ? 'Тендери' : 'Аукціони');
  if (f.q) parts.push(`«${f.q}»`);
  if (f.region) parts.push(f.region.replace(' область', ' обл.'));
  if (f.max) parts.push(`до ${Number(f.max).toLocaleString('uk-UA')} ₴`);
  return parts.join(', ') || 'Усі нові лоти';
}

async function createAlert(f) {
  const label = prompt('Назва для збереженого пошуку', alertLabel(f));
  if (label === null) return;
  try {
    await api('/api/alerts', { method: 'POST', body: JSON.stringify({ deviceId, label, filters: f }) });
    toast('Пошук збережено');
    if (!STATIC) await enablePush(true);
    refreshDot();
  } catch (e) { toast(e.message); }
}

// ---------------- Push ----------------
const pushSupported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
function b64ToU8(s) { const p = '='.repeat((4 - (s.length % 4)) % 4); const r = atob((s + p).replace(/-/g, '+').replace(/_/g, '/')); return Uint8Array.from(r, (c) => c.charCodeAt(0)); }
async function enablePush(silentFail) {
  if (!pushSupported()) { if (!silentFail) toast('Сповіщення не підтримуються на цьому пристрої'); return false; }
  try {
    const perm = await Notification.requestPermission();
    if (perm !== 'granted') { if (!silentFail) toast('Дозвіл на сповіщення не надано'); return false; }
    const reg = await navigator.serviceWorker.ready;
    let sub = await reg.pushManager.getSubscription();
    if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToU8(meta.vapidPublicKey) });
    await api('/api/push', { method: 'POST', body: JSON.stringify({ deviceId, subscription: sub.toJSON() }) });
    return true;
  } catch (e) { if (!silentFail) toast('Не вдалося увімкнути сповіщення'); return false; }
}
async function disablePush() {
  try {
    const reg = await navigator.serviceWorker.ready;
    const sub = await reg.pushManager.getSubscription();
    if (sub) await sub.unsubscribe();
  } catch { /* ignore */ }
  await api('/api/push', { method: 'POST', body: JSON.stringify({ deviceId, subscription: null }) });
}

// ---------------- Деталі ----------------
async function viewItem(id) {
  setNav('search');
  app.innerHTML = `<header class="top"><div class="wrap"><div class="row"><button class="icon-btn" id="back">${icon('back')}</button><div class="spacer"></div></div></div></header><div class="wrap">${skeletons(2)}</div>`;
  $('#back').onclick = () => (history.length > 1 ? history.back() : go('/'));
  let it;
  try { it = await api('/api/item/' + encodeURIComponent(id)); } catch (e) {
    const saved = favs()[id];
    if (!saved) { app.querySelector('.wrap:last-child').innerHTML = emptyBox(esc(e.message), 'info'); return; }
    it = { ...saved, detail: {}, links: saved.links || {} };
  }
  const d = it.detail || {};
  const photos = d.photos?.length ? d.photos : it.photo ? [it.photo] : [];
  const open = OPEN.includes(it.status);
  const l = open ? left(it.deadline) : null;
  const fact = (k, v) => (v === null || v === undefined || v === '' ? '' : `<div><span>${k}</span><b>${v}</b></div>`);
  const isAuction = it.kind === 'auction';
  const desc = d.description || '';

  app.innerHTML = `<header class="top"><div class="wrap"><div class="row">
      <button class="icon-btn" id="back">${icon('back')}</button><div class="spacer"></div>
      <button class="icon-btn" id="share" aria-label="Поділитися">${icon('share')}</button>
      <button class="icon-btn star ${isFav(it.id) ? 'on' : ''}" style="position:static" id="fav" aria-label="В обране">${icon('star')}</button>
    </div></div></header>
    <div class="wrap detail">
      ${photos.length ? `<div class="gallery ${photos.length === 1 ? 'single' : ''}">${photos.map((p) => `<img src="${esc(p)}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.remove()">`).join('')}</div>` : ''}
      <div class="meta" style="margin-top:12px"><span class="pill ${pillCls(it.status)}">${esc(it.statusLabel)}</span>${(it.groupLabels || []).map((g) => `<span class="pill">${esc(g)}</span>`).join('')}</div>
      <h1>${esc(it.title)}</h1>
      <div class="big-price">${money(it.price, it.currency)}${it.valuePeriod === 'month' ? '<span class="muted" style="font-size:16px"> / міс</span>' : ''}</div>
      <div class="muted small">${isAuction ? 'Стартова ціна' : 'Очікувана вартість'}${d.vat === true ? ' з ПДВ' : d.vat === false ? ' без ПДВ' : ''}</div>
      ${l ? `<div class="countdown">${icon('clock')}<span>${l.over ? 'Прийом заяв завершено' : `До кінця прийому ${isAuction ? 'заяв' : 'пропозицій'}: ${esc(l.text)}`}<br><span class="small muted">${fmtDate(it.deadline)}</span></span></div>` : ''}
      <div class="box"><div class="facts">
        ${fact('Номер', esc(it.code))}
        ${fact('Регіон', esc([it.region, it.locality].filter(Boolean).join(', ')))}
        ${fact(isAuction ? 'Аукціон' : 'Аукціон / розкриття', it.auctionStart ? fmtDate(it.auctionStart) : '')}
        ${fact('Прийом до', it.deadline ? fmtDate(it.deadline) : '')}
        ${fact('Гарантійний внесок', d.guarantee != null ? money(d.guarantee, it.currency) : '')}
        ${fact('Крок аукціону', d.minimalStep != null ? money(d.minimalStep, it.currency) : '')}
        ${fact('Реєстраційний внесок', d.registrationFee != null ? money(d.registrationFee, it.currency) : '')}
        ${fact('Строк оренди', d.leaseDuration ? esc(fmtDuration(d.leaseDuration)) : '')}
        ${fact(isAuction ? 'Організатор' : 'Замовник', esc(it.seller))}
        ${fact('Майданчик', esc(it.platform))}
        ${fact('Справа про банкрутство', esc(d.bankruptcyCase))}
        ${fact('Підсумкова ціна', d.finalPrice != null ? money(d.finalPrice, it.currency) : '')}
      </div></div>
      ${it.links?.kadastr?.length ? `<div class="box"><h3>Земельні ділянки</h3>${it.links.kadastr.map((k) => `<a class="btn ghost block" style="margin-top:6px" href="${esc(k.url)}" target="_blank" rel="noopener">${icon('map')}${esc(k.cad)} на кадастровій карті</a>`).join('')}</div>` : ''}
      ${desc ? `<div class="box"><h3>Опис</h3><div class="desc ${desc.length > 400 ? 'clamp' : ''}" id="desc">${esc(desc)}</div>${desc.length > 400 ? '<button class="link-btn" id="moreDesc">Читати повністю</button>' : ''}</div>` : ''}
      ${d.items?.length ? `<div class="box"><h3>${isAuction ? 'Склад лоту' : 'Предмет закупівлі'}</h3>${d.items.map((x) => `<div style="padding:8px 0;border-top:1px solid var(--line)"><div>${esc(x.description)}</div><div class="small muted">${[x.quantity != null ? `${x.quantity} ${x.unit || ''}`.trim() : '', x.classification, x.address].filter(Boolean).map(esc).join(' · ')}</div></div>`).join('')}</div>` : ''}
      ${d.files?.length ? `<div class="box files"><h3>Документи</h3>${d.files.map((x) => `<a href="${esc(x.url)}" target="_blank" rel="noopener">${icon('file')}<span>${esc(x.title)}</span><small>${esc((x.format || '').split('/').pop().slice(0, 5))}</small></a>`).join('')}</div>` : ''}
      ${d.contact ? `<div class="box"><h3>Контакти</h3><div>${esc(d.contact.name || '')}</div>${d.contact.phone ? `<a href="tel:${esc(d.contact.phone)}">${esc(d.contact.phone)}</a><br>` : ''}${d.contact.email ? `<a href="mailto:${esc(d.contact.email)}">${esc(d.contact.email)}</a>` : ''}</div>` : ''}
      <div class="source">Джерело: <a href="${esc(it.links?.source)}" target="_blank" rel="noopener">${esc(it.links?.sourceName || 'Prozorro')} · ${esc(it.code)}</a>. Дані надано відкритим API; застосунок не є офіційним ресурсом Prozorro.</div>
      <div class="detail-pad"></div>
    </div>
    <div class="actionbar"><div class="wrap">
      <a class="btn main ${open ? '' : 'ghost'}" href="${esc(it.links?.participate || it.links?.source)}" target="_blank" rel="noopener" id="go">${open ? 'Взяти участь' : 'Переглянути на майданчику'}</a>
      <a class="btn ghost" href="${esc(it.links?.source)}" target="_blank" rel="noopener" aria-label="Відкрити джерело">${icon('ext')}</a>
    </div></div>`;
  $('#back').onclick = () => (history.length > 1 ? history.back() : go('/'));
  $('#fav').onclick = (e) => { const on = toggleFav({ ...it, detail: undefined }); e.currentTarget.classList.toggle('on', on); toast(on ? 'Додано в обране' : 'Видалено з обраного'); };
  $('#share').onclick = async () => {
    const url = `${location.origin}${location.pathname}#/item/${encodeURIComponent(it.id)}`;
    const text = `${it.title} — ${money(it.price, it.currency)}`;
    if (window.AndroidApp?.share) { window.AndroidApp.share(`${text}\n${url}`); }
    else if (navigator.share) { try { await navigator.share({ title: 'Прозорі тендери', text, url }); } catch { /* скасовано */ } }
    else { await navigator.clipboard?.writeText(`${text}\n${url}`); toast('Посилання скопійовано'); }
  };
  const md = $('#moreDesc');
  if (md) md.onclick = () => { $('#desc').classList.remove('clamp'); md.remove(); };
}
function fmtDuration(s) {
  const m = String(s).match(/P(?:(\d+)Y)?(?:(\d+)M)?(?:(\d+)D)?/);
  if (!m) return s;
  const [, y, mo, d] = m.map((x) => (x ? Number(x) : 0));
  return [y && `${y} ${plural(y, 'рік', 'роки', 'років')}`, mo && `${mo} міс`, d && `${d} дн`].filter(Boolean).join(' ') || s;
}

// ---------------- Обране ----------------
function viewFav() {
  setNav('fav');
  const list = Object.values(favs()).sort((a, b) => b.savedAt - a.savedAt);
  app.innerHTML = `<header class="top"><div class="wrap"><div class="row"><div class="brand">Обране</div></div></div></header>
    <div class="wrap">${list.length ? `<div class="list">${list.map(card).join('')}</div>` : emptyBox('Тут з’являться лоти, які ви позначите зірочкою', 'star')}</div>`;
  bindStars(app, list);
  app.querySelectorAll('[data-fav]').forEach((b) => b.addEventListener('click', () => setTimeout(viewFav, 300)));
}

// ---------------- Сповіщення ----------------
async function viewAlerts() {
  setNav('alerts');
  app.innerHTML = `<header class="top"><div class="wrap"><div class="row"><div class="brand">Сповіщення</div></div></div></header><div class="wrap" id="al">${skeletons(2)}</div>`;
  let r;
  try { r = await api('/api/alerts?' + qs({ deviceId })); } catch { $('#al').innerHTML = emptyBox('Немає з’єднання', 'info'); return; }
  const permGranted = pushSupported() && Notification.permission === 'granted';
  const pushOn = r.push && permGranted;
  $('#al').innerHTML = (STATIC ? `<div class="box"><b>Нові лоти за вашими пошуками</b><div class="small muted">Кількість нових лотів з’являється тут щоразу, коли ви відкриваєте застосунок. Дані оновлюються кожні 30 хвилин.</div></div>` : '') + `
    <div class="box toggle-row ${STATIC ? 'hidden' : ''}"><div class="body"><b>Push-сповіщення</b><div class="small muted">${pushOn ? 'Увімкнено: повідомимо про нові лоти (не частіше разу на годину)' : 'Отримуйте повідомлення про нові лоти за збереженими пошуками'}</div></div>
      <button class="btn ${pushOn ? 'ghost' : ''}" id="pt">${pushOn ? 'Вимкнути' : 'Увімкнути'}</button></div>
    <div class="section-title"><h2>Збережені пошуки</h2></div>
    ${r.alerts.length ? `<div class="list">${r.alerts.map((a) => `<a class="alert-row" href="#/alerts/${a.id}">
        <div class="body"><b>${esc(a.label)}</b><span class="small muted">${a.total.toLocaleString('uk-UA')} відкритих лотів</span></div>
        ${a.newCount ? `<span class="newc">+${a.newCount}</span>` : ''}
        <button class="icon-btn" data-del="${a.id}" aria-label="Видалити">${icon('trash')}</button></a>`).join('')}</div>`
      : emptyBox('Відкрийте пошук, налаштуйте фільтри і натисніть «🔔 Стежити»', 'bell')}
    <a class="btn ghost block" style="margin-top:16px" href="#/search">${icon('search')}Новий пошук</a>`;
  if (!STATIC) $('#pt').onclick = async () => {
    if (pushOn) { await disablePush(); toast('Сповіщення вимкнено'); } else if (await enablePush(false)) toast('Сповіщення увімкнено');
    viewAlerts();
  };
  app.querySelectorAll('[data-del]').forEach((b) => b.onclick = async (e) => {
    e.preventDefault(); e.stopPropagation();
    if (!confirm('Видалити збережений пошук?')) return;
    await api(`/api/alerts/${b.dataset.del}?` + qs({ deviceId }), { method: 'DELETE' });
    viewAlerts(); refreshDot();
  });
}
async function viewAlert(id, params) {
  let r;
  try { r = await api('/api/alerts?' + qs({ deviceId })); } catch { return viewAlerts(); }
  const a = r.alerts.find((x) => String(x.id) === String(id));
  if (!a) return viewAlerts();
  api(`/api/alerts/${id}/seen?` + qs({ deviceId }), { method: 'POST' }).then(refreshDot).catch(() => {});
  const merged = Object.keys(params).length ? params : { ...a.filters };
  await viewSearch(merged, id);
  const t = $('#total');
  if (t) t.insertAdjacentHTML('beforebegin', `<b style="margin-right:8px">${esc(a.label)}</b>`);
}
async function refreshDot() {
  try {
    const r = await api('/api/alerts?' + qs({ deviceId }));
    const n = r.alerts.reduce((s, a) => s + a.newCount, 0);
    const dot = $('#alertDot');
    dot.textContent = n > 99 ? '99+' : n;
    dot.classList.toggle('hidden', !n);
  } catch { /* offline */ }
}

// ---------------- Про застосунок ----------------
function viewAbout() {
  setNav('home');
  app.innerHTML = `<header class="top"><div class="wrap"><div class="row"><a class="icon-btn" href="#/">${icon('back')}</a><div class="brand">Про застосунок</div></div></div></header>
  <div class="wrap prose">
    <div class="box" style="display:flex;gap:14px;align-items:center"><img src="icons/icon-192.png" style="width:56px;height:56px;border-radius:14px" alt=""><div><b>Прозорі тендери</b><div class="small muted">Аукціони та тендери України</div></div></div>
    <h2>Що це</h2><p>Зручний пошук державних і комунальних аукціонів (земля, нерухомість, оренда, авто, приватизація, банкрутство, арештоване майно) та відкритих тендерів держзакупівель.</p>
    <h2>Джерела даних</h2><p>Відкриті дані <a href="https://prozorro.sale" target="_blank" rel="noopener">Prozorro.Sale</a> та <a href="https://prozorro.gov.ua" target="_blank" rel="noopener">Prozorro</a>. Дані оновлюються кожні 10–30 хвилин. Остання синхронізація: ${meta?.updatedAt ? fmtDate(meta.updatedAt) : '—'}.</p>
    <h2>Важливо</h2><p>Застосунок не є офіційним ресурсом Prozorro чи державних органів. Участь в аукціонах і тендерах відбувається на акредитованих електронних майданчиках. Перевіряйте умови в оголошенні на сайті джерела.</p>
    <p><a href="privacy.html">Політика конфіденційності</a></p>
  </div>`;
}

// ---------------- Маршрутизатор ----------------
async function route() {
  window.scrollTo(0, 0);
  const { path, params } = parseHash();
  if (!LS.get('onboarded') && !path.startsWith('/item/')) return viewWelcome();
  if (path === '/' || path === '') return viewHome();
  if (path === '/search') return viewSearch(params);
  if (path.startsWith('/item/')) return viewItem(decodeURIComponent(path.slice(6)));
  if (path === '/fav') return viewFav();
  if (path === '/alerts') return viewAlerts();
  if (path.startsWith('/alerts/')) return viewAlert(path.slice(8), params);
  if (path === '/about') return viewAbout();
  return viewHome();
}

async function boot() {
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
  try { meta = await api('/api/meta'); LS.set('meta', meta); } catch { meta = LS.get('meta', { groups: {}, kinds: {}, saleGroups: [], tenderGroups: [], regions: [] }); }
  window.addEventListener('hashchange', route);
  route();
  refreshDot();
  document.addEventListener('visibilitychange', () => { if (!document.hidden) refreshDot(); });
}
boot();
