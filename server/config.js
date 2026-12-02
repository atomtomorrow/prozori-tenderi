// Налаштування через змінні середовища (див. .env.example)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// Простий парсер .env без залежностей
const envFile = path.join(ROOT, '.env');
if (fs.existsSync(envFile)) {
  for (const line of fs.readFileSync(envFile, 'utf8').split('\n')) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
}

const env = (k, d) => (process.env[k] !== undefined && process.env[k] !== '' ? process.env[k] : d);
const num = (k, d) => Number(env(k, d));

export const config = {
  root: ROOT,
  port: num('PORT', 8080),
  dataDir: path.resolve(ROOT, env('DATA_DIR', 'data')),
  publicUrl: env('PUBLIC_URL', 'http://localhost:8080'),

  // Джерела даних
  saleFeedUrl: env('SALE_FEED_URL', 'https://procedure.prozorro.sale/api/search/byDateModified'),
  tenderFeedUrl: env('TENDER_FEED_URL', 'https://public-api.prozorro.gov.ua/api/2.5/tenders'),
  ingestSale: env('INGEST_SALE', '1') === '1',
  ingestTenders: env('INGEST_TENDERS', '1') === '1',
  saleBackfillDays: num('SALE_BACKFILL_DAYS', 45),
  tenderBackfillDays: num('TENDER_BACKFILL_DAYS', 7),
  saleIntervalMin: num('SALE_INTERVAL_MIN', 10),
  tenderIntervalMin: num('TENDER_INTERVAL_MIN', 15),
  retentionDays: num('RETENTION_DAYS', 30),
  userAgent: env('USER_AGENT', 'ProzoriTenderiBot/1.0 (+https://prozori-tenderi.app)'),

  // Партнерські посилання. {code} = auctionId / tenderID, {id} = внутрішній id
  partnerAuctionUrl: env('PARTNER_AUCTION_URL', ''),
  partnerTenderUrl: env('PARTNER_TENDER_URL', ''),
  kadastrUrl: env('KADASTR_URL', 'https://kadastr.com.ua/?cadnum={cad}'),

  // Web Push
  vapidSubject: env('VAPID_SUBJECT', 'mailto:admin@example.com'),
  pushMinIntervalMin: num('PUSH_MIN_INTERVAL_MIN', 60),

  // TWA (Digital Asset Links)
  androidPackage: env('ANDROID_PACKAGE', 'ua.prozori.tenderi'),
  androidSha256: env('ANDROID_SHA256', ''), // через кому, якщо кілька
};

fs.mkdirSync(config.dataDir, { recursive: true });
