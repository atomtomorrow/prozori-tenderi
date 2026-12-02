// Перетворення сирих записів Prozorro.Sale та Prozorro (держзакупівлі) у єдину картку лоту
import { config } from './config.js';

// ---------- Словники ----------

export const GROUPS = {
  land: 'Земля',
  realty: 'Нерухомість',
  lease: 'Оренда',
  cars: 'Авто і техніка',
  privat: 'Приватизація',
  bankrupt: 'Банкрутство',
  arma: 'Арештоване майно',
  bank: 'Банківські активи',
  resources: 'Ліс і ресурси',
  other: 'Інше майно',
  goods: 'Товари',
  services: 'Послуги',
  works: 'Роботи',
};
export const SALE_GROUPS = ['land', 'realty', 'lease', 'cars', 'privat', 'bankrupt', 'arma', 'bank', 'resources', 'other'];
export const TENDER_GROUPS = ['goods', 'services', 'works'];

export const STATUS = {
  // Prozorro.Sale
  active_rectification: 'Оголошено',
  active_tendering: 'Прийом заяв',
  active_auction: 'Йде аукціон',
  active_qualification: 'Кваліфікація',
  active_awarded: 'Визначено переможця',
  pending_admission: 'Очікує допуску',
  pending_activation: 'Очікує активації',
  pending_payment: 'Очікує оплату',
  complete: 'Завершено',
  unsuccessful: 'Не відбувся',
  cancelled: 'Скасовано',
  // Держзакупівлі
  'active.enquiries': 'Період уточнень',
  'active.tendering': 'Прийом пропозицій',
  'active.pre-qualification': 'Прекваліфікація',
  'active.pre-qualification.stand-still': 'Прекваліфікація',
  'active.auction': 'Йде аукціон',
  'active.qualification': 'Кваліфікація',
  'active.awarded': 'Визначено переможця',
  'active.stage2.pending': 'Другий етап',
  draft: 'Чернетка',
};
export const OPEN_STATUSES = ['active_rectification', 'active_tendering', 'active.enquiries', 'active.tendering'];
export const TERMINAL_STATUSES = ['complete', 'unsuccessful', 'cancelled'];

// Процедури без відкритої участі не зберігаємо
const CLOSED_TENDER_METHODS = new Set(['reporting', 'negotiation', 'negotiation.quick']);

const REGION_STEMS = [
  ['вінниц', 'Вінницька область'], ['волин', 'Волинська область'], ['дніпр', 'Дніпропетровська область'],
  ['донец', 'Донецька область'], ['житом', 'Житомирська область'], ['закарпат', 'Закарпатська область'],
  ['запор', 'Запорізька область'], ['івано', 'Івано-Франківська область'], ['франків', 'Івано-Франківська область'],
  ['кіровоград', 'Кіровоградська область'], ['кропивн', 'Кіровоградська область'], ['луган', 'Луганська область'],
  ['львів', 'Львівська область'], ['микола', 'Миколаївська область'], ['одес', 'Одеська область'],
  ['полтав', 'Полтавська область'], ['рівн', 'Рівненська область'], ['сумськ', 'Сумська область'], ['суми', 'Сумська область'],
  ['терноп', 'Тернопільська область'], ['харків', 'Харківська область'], ['херсон', 'Херсонська область'],
  ['хмельн', 'Хмельницька область'], ['черкас', 'Черкаська область'], ['чернівец', 'Чернівецька область'],
  ['чернівц', 'Чернівецька область'], ['черніг', 'Чернігівська область'], ['крим', 'Автономна Республіка Крим'],
];
export const REGIONS = [
  'м. Київ', ...[...new Set(REGION_STEMS.map((r) => r[1]))].sort((a, b) => a.localeCompare(b, 'uk')),
  'м. Севастополь',
];

export function normRegion(s) {
  if (!s) return null;
  const t = String(s).toLowerCase().replace(/\s+/g, ' ').trim();
  if (!t) return null;
  if (t.includes('київськ')) return 'Київська область';
  if (t.includes('київ') || t.includes('киев')) return 'м. Київ';
  if (t.includes('севастоп')) return 'м. Севастополь';
  for (const [stem, name] of REGION_STEMS) if (t.includes(stem)) return name;
  return null;
}

// ---------- Утиліти ----------

const uk = (v) => {
  if (v == null) return '';
  if (typeof v === 'string') return v;
  return v.uk_UA || v.uk || v.en_US || '';
};
const clean = (s) => String(s || '').replace(/\s+/g, ' ').trim();
const toNum = (v) => {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};
export const iso = (v) => {
  if (!v) return null;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
};
const short = (s, n = 400) => (s.length > n ? s.slice(0, n - 1) + '…' : s);
const CAD_RE = /\b\d{10}:\d{2}:\d{3}:\d{4}\b/g;

export function fill(tpl, vars) {
  return tpl.replace(/\{(\w+)\}/g, (_, k) => encodeURIComponent(vars[k] ?? ''));
}

// ---------- Prozorro.Sale ----------

export function saleGroups(raw) {
  const dirs = raw.metaInfo?.directions || [];
  const cats = raw.metaInfo?.categories || [];
  const method = raw.sellingMethod || '';
  const all = [...dirs, ...cats, method].join(' ');
  const g = new Set();
  if (/land/i.test(all)) g.add('land');
  if (/lease/i.test(dirs.join(' ') + ' ' + method) && !g.has('land')) g.add('lease');
  if (cats.some((c) => /^(cars|transport)/i.test(c))) g.add('cars');
  if (cats.some((c) => /realEstate|commercialSale|building|nonResidential|residential|premises/i.test(c))) g.add('realty');
  if (dirs.some((d) => /sellOut|largePrivatization|smallPrivatization/i.test(d)) || /Privatization/i.test(method)) g.add('privat');
  if (dirs.includes('bankRuptcy') || /^bankRuptcy/i.test(method)) g.add('bankrupt');
  if (dirs.includes('arma') || /^arma/i.test(method) || dirs.includes('landArrested')) g.add('arma');
  if (cats.some((c) => /npl|financialAssets|bank/i.test(c))) g.add('bank');
  if (dirs.some((d) => /timber|subsoil|railwayCargo/i.test(d)) || /^(timber|subsoil|railwayCargo)/i.test(method)) g.add('resources');
  if (g.size === 0) g.add('other');
  return [...g];
}

export function parseSale(raw) {
  if (!raw || !raw.auctionId || !raw.status || !raw.dateModified) return null;
  const items = Array.isArray(raw.items) ? raw.items : [];
  const first = items[0] || {};
  const title = clean(uk(raw.title)) || clean(uk(first.description)) || raw.auctionId;
  const description = clean(uk(raw.description));
  const docs = Array.isArray(raw.documents) ? raw.documents : [];
  const photos = docs
    .filter((d) => d.documentType === 'illustration' && /^image\//.test(d.format || 'image/'))
    .map((d) => d.url)
    .filter(Boolean);
  const files = docs
    .filter((d) => d.documentType !== 'illustration' && d.url)
    .map((d) => ({ title: clean(uk(d.title)) || docLabel(d.documentType), type: d.documentType || '', format: d.format || '', url: d.url }));
  const region = normRegion(uk(first.address?.region)) || normRegion(uk(first.address?.locality));
  const locality = clean(uk(first.address?.locality)) || null;
  const lat = toNum(first.location?.latitude);
  const lon = toNum(first.location?.longitude);
  const seller = raw.sellingEntity || raw.organizationEntity || raw.relatedOrganizations?.sellingEntity || {};
  const text = [title, description, ...items.map((i) => uk(i.description))].join(' ');
  const cadastral = [...new Set(text.match(CAD_RE) || [])];
  const groups = saleGroups(raw);
  const leasePeriod = raw.valuePeriod || (groups.includes('lease') ? 'month' : null);

  return {
    id: 'a:' + raw.auctionId,
    kind: 'auction',
    code: raw.auctionId,
    title: short(title, 300),
    body: short([description, ...items.map((i) => clean(uk(i.description)))].join(' '), 4000),
    status: raw.status,
    groups,
    region,
    locality,
    price: toNum(raw.value?.amount),
    currency: raw.value?.currency || 'UAH',
    valuePeriod: leasePeriod,
    deadline: iso(raw.tenderPeriod?.endDate),
    auctionStart: iso(raw.auctionPeriod?.startDate),
    dateModified: iso(raw.dateModified) || raw.dateModified,
    seller: clean(uk(seller.name)) || null,
    platform: raw.owner || null,
    photo: photos[0] || null,
    lat: lat && lon ? lat : null,
    lon: lat && lon ? lon : null,
    detail: {
      description: short(description, 8000),
      photos: photos.slice(0, 30),
      files: files.slice(0, 30),
      method: raw.sellingMethod || null,
      directions: raw.metaInfo?.directions || [],
      categories: raw.metaInfo?.categories || [],
      auctionType: raw.metaInfo?.auctionTypes?.[0] || null,
      guarantee: toNum(raw.guarantee?.amount),
      minimalStep: toNum(raw.minimalStep?.amount),
      registrationFee: toNum(raw.registrationFee?.amount),
      vat: raw.valueAddedTaxCharged ?? null,
      leaseDuration: raw.leaseDuration || null,
      tenderStart: raw.tenderPeriod?.startDate || null,
      datePublished: raw.datePublished || null,
      attempts: raw.tenderAttempts ?? null,
      sellerCode: seller.identifier?.id || null,
      contact: raw.contactPoint
        ? { name: clean(uk(raw.contactPoint.name)), phone: raw.contactPoint.telephone || null, email: raw.contactPoint.email || null }
        : null,
      bankruptcyCase: raw.bankruptcyCaseNumber || null,
      court: clean(uk(raw.economicCourtName)) || null,
      cadastral,
      items: items.slice(0, 20).map((i) => ({
        description: short(clean(uk(i.description)), 1000),
        classification: i.classification?.id ? `${i.classification.id} ${clean(uk(i.classification.description))}`.trim() : null,
        quantity: toNum(i.quantity),
        unit: clean(uk(i.unit?.name)) || null,
        address: [clean(uk(i.address?.region)), clean(uk(i.address?.locality)), clean(uk(i.address?.streetAddress))].filter(Boolean).join(', ') || null,
      })),
      bids: Array.isArray(raw.bids) ? raw.bids.length : null,
      finalPrice: toNum((raw.awards || []).find((a) => a.status === 'active' || a.status === 'pending_payment')?.value?.amount),
    },
  };
}

function docLabel(t) {
  return ({
    technicalSpecifications: 'Технічні характеристики',
    notice: 'Оголошення',
    contractProforma: 'Проєкт договору',
    evaluationCriteria: 'Критерії оцінки',
    clarifications: 'Роз’яснення',
    x_presentation: 'Презентація',
    x_nda: 'Договір конфіденційності',
    cancellationDetails: 'Підстави скасування',
  })[t] || 'Документ';
}

// ---------- Держзакупівлі (Prozorro) ----------

export function parseTender(raw) {
  if (!raw || !raw.id || !raw.dateModified) return null;
  if (CLOSED_TENDER_METHODS.has(raw.procurementMethodType)) return null;
  const pe = raw.procuringEntity || {};
  const cat = raw.mainProcurementCategory;
  const title = clean(raw.title) || raw.tenderID || raw.id;
  const regionRaw = pe.address?.region || pe.address?.locality;
  return {
    id: 't:' + raw.id,
    kind: 'tender',
    code: raw.tenderID || raw.id,
    title: short(title, 300),
    body: short([clean(raw.description), clean(pe.name)].join(' '), 2000),
    status: raw.status || 'active.tendering',
    groups: TENDER_GROUPS.includes(cat) ? [cat] : ['goods'],
    region: normRegion(regionRaw),
    locality: clean(pe.address?.locality) || null,
    price: toNum(raw.value?.amount),
    currency: raw.value?.currency || 'UAH',
    valuePeriod: null,
    deadline: iso(raw.tenderPeriod?.endDate),
    auctionStart: iso(raw.auctionPeriod?.startDate),
    dateModified: iso(raw.dateModified) || raw.dateModified,
    seller: clean(pe.name) || null,
    platform: null,
    photo: null,
    lat: null,
    lon: null,
    detail: {
      full: Array.isArray(raw.items) || typeof raw.title === 'string',
      description: short(clean(raw.description), 3000),
      items: (raw.items || []).slice(0, 10).map((i) => ({
        description: short(clean(i.description), 300),
        classification: i.classification?.id ? `${i.classification.id} ${clean(i.classification.description)}`.trim() : null,
        quantity: toNum(i.quantity),
        unit: clean(i.unit?.name) || null,
        address: [clean(i.deliveryAddress?.region), clean(i.deliveryAddress?.locality), clean(i.deliveryAddress?.streetAddress)].filter(Boolean).join(', ') || null,
      })),
      files: (raw.documents || []).filter((d) => d.url).slice(-15).map((d) => ({ title: clean(d.title) || 'Документ', format: d.format || '', url: d.url })),
      minimalStep: toNum(raw.minimalStep?.amount),
      guarantee: toNum(raw.guarantee?.amount),
      contact: pe.contactPoint ? { name: clean(pe.contactPoint.name), phone: pe.contactPoint.telephone || null, email: pe.contactPoint.email || null } : null,
      tenderUuid: raw.id,
      method: raw.procurementMethodType || null,
      enquiryEnd: raw.enquiryPeriod?.endDate || null,
      tenderStart: raw.tenderPeriod?.startDate || null,
      sellerCode: pe.identifier?.id || null,
      vat: raw.value?.valueAddedTaxIncluded ?? null,
    },
  };
}

// ---------- Посилання ----------

export function linksFor(item) {
  const vars = { code: item.code, id: item.id };
  if (item.kind === 'auction') {
    const source = `https://prozorro.sale/auction/${encodeURIComponent(item.code)}/`;
    return { source, sourceName: 'Prozorro.Sale', participate: config.partnerAuctionUrl ? fill(config.partnerAuctionUrl, vars) : source };
  }
  const source = `https://prozorro.gov.ua/tender/${encodeURIComponent(item.code)}`;
  return { source, sourceName: 'Prozorro', participate: config.partnerTenderUrl ? fill(config.partnerTenderUrl, vars) : source };
}
