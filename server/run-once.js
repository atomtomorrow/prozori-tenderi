// Один прохід оновлення (для GitHub Actions / cron): тягне стрічки, чистить старе
import { openDb } from './db.js';
import { config } from './config.js';
import { ingestSale, ingestTenders, enrichTenders } from './ingest.js';

const db = openDb();
const started = Date.now();
let failed = 0;
for (const [name, on, fn] of [['sale', config.ingestSale, ingestSale], ['tenders', config.ingestTenders, ingestTenders]]) {
  if (!on) continue;
  try {
    // кілька проходів, поки є нові сторінки, але не довше ~12 хв на джерело
    for (let i = 0; i < 6; i++) {
      const s = await fn(db, { maxPages: name === 'sale' ? 300 : 120 });
      if (s.pages < (name === 'sale' ? 300 : 120) || Date.now() - started > 12 * 60e3) break;
    }
  } catch (e) {
    failed++;
    console.error(`[${name}] помилка:`, e.message);
  }
}
if (config.ingestTenders) {
  try { await enrichTenders(db, { limit: 15000, budgetMs: Math.max(60e3, 22 * 60e3 - (Date.now() - started)) }); } catch (e) { console.error('[enrich]', e.message); }
}
console.log('[cleanup] видалено', db.cleanup(config.retentionDays));
db.setState('last_ingest_at', new Date().toISOString());
console.log('[done]', JSON.stringify(db.meta()));
if (failed === 2) process.exit(1);
