// ЛИШЕ ДЛЯ РОЗРОБКИ: наповнює окрему базу демо-даними, щоб перевірити інтерфейс без доступу до API.
// Беремо 15 справжніх записів Prozorro.Sale (test/fixtures), робимо їх «відкритими» зі зсунутими датами,
// і додаємо кілька згенерованих земельних лотів та тендерів. Не запускайте на продакшн-базі.
import fs from 'node:fs';
import path from 'node:path';
import { config } from './config.js';
import { openDb } from './db.js';
import { parseSale, parseTender } from './normalize.js';

const file = path.join(config.dataDir, 'dev.db');
fs.rmSync(file, { force: true });
const db = openDb(file);
const FIX = path.join(import.meta.dirname, 'test', 'fixtures');
const day = 86400e3;
const at = (d) => new Date(Date.now() + d * day).toISOString();
let n = 0;

for (const f of fs.readdirSync(FIX)) {
  const raw = JSON.parse(fs.readFileSync(path.join(FIX, f), 'utf8'));
  n++;
  const it = parseSale({ ...raw, status: n % 5 === 0 ? 'active_rectification' : 'active_tendering', dateModified: at(-n / 10),
    tenderPeriod: { startDate: at(-3), endDate: at((n % 9) + 0.3) }, auctionPeriod: { startDate: at((n % 9) + 1) } });
  it.firstSeen = at(-n / 20);
  db.upsert(it);
}

const regions = ['Київська область', 'Львівська область', 'Одеська область', 'Полтавська область', 'Вінницька область', 'Черкаська область'];
const lands = [
  ['Земельна ділянка с/г призначення 4,2 га, кадастровий номер 3222486200:03:002:5011', 'landSell-english', ['landSell'], ['agriLandSale'], 1250000],
  ['Право оренди земельної ділянки 12 га для ведення товарного с/г виробництва', 'landRental-english', ['landRental'], ['agriLandLease'], 86000],
  ['Земельна ділянка під будівництво житлового будинку 0,12 га, 4610136600:10:006:0042', 'landSell-english', ['landSell'], ['otherLandSale'], 540000],
  ['Право оренди земельної ділянки 25,7 га (рілля) строком на 7 років', 'landRental-english', ['landRental'], ['agriLandLease'], 214000],
];
lands.forEach(([title, method, dirs, cats, price], i) => {
  const it = parseSale({
    auctionId: `LSE001-UA-DEMO-${i}`, status: 'active_tendering', dateModified: at(-i / 5), sellingMethod: method,
    metaInfo: { directions: dirs, categories: cats, auctionTypes: ['english'] }, title: { uk_UA: title },
    description: { uk_UA: `${title}. Цільове призначення відповідає документації. Демо-лот для перевірки інтерфейсу.` },
    value: { amount: price, currency: 'UAH' }, guarantee: { amount: Math.round(price * 0.1) }, minimalStep: { amount: Math.round(price * 0.01) },
    tenderPeriod: { startDate: at(-2), endDate: at(i + 2) }, auctionPeriod: { startDate: at(i + 3) },
    items: [{ description: { uk_UA: title }, address: { region: { uk_UA: regions[i] }, locality: { uk_UA: 'с. Демонстраційне' } } }],
    sellingEntity: { name: { uk_UA: 'Сільська рада (демо)' } }, owner: 'ubiz.ua',
  });
  it.firstSeen = at(-i / 30);
  db.upsert(it);
});

const tenders = [
  ['Капітальний ремонт покрівлі ліцею №3', 'works', 3850000], ['Поточний ремонт автомобільної дороги комунальної власності', 'works', 12400000],
  ['Бензин А-95, дизельне паливо (талони)', 'goods', 920000], ['Комп’ютерна техніка для ЦНАП', 'goods', 640000],
  ['Послуги з вивезення твердих побутових відходів', 'services', 1100000], ['Продукти харчування для закладів освіти', 'goods', 2300000],
  ['Технічний нагляд за будівництвом амбулаторії', 'services', 180000], ['Будівництво зовнішніх мереж водопостачання', 'works', 7800000],
];
tenders.forEach(([title, cat, price], i) => {
  const it = parseTender({
    id: 'demo' + i, tenderID: `UA-2026-12-01-00${1000 + i}-a`, dateModified: at(-i / 7), status: i % 3 ? 'active.tendering' : 'active.enquiries',
    title, mainProcurementCategory: cat, procurementMethodType: 'aboveThreshold', value: { amount: price, currency: 'UAH', valueAddedTaxIncluded: true },
    procuringEntity: { name: ['Управління освіти', 'Міська рада', 'Департамент ЖКГ'][i % 3] + ' (демо)', address: { region: regions[i % regions.length], locality: 'м. Демо' } },
    tenderPeriod: { startDate: at(-1), endDate: at(i + 1.5) },
  });
  it.firstSeen = at(-i / 25);
  db.upsert(it);
});
db.setState('last_ingest_at', new Date().toISOString());
console.log('dev.db готова:', db.search({}).total, 'відкритих лотів. Запуск: DB_FILE=dev npm run dev');
