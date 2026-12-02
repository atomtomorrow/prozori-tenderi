// Розсилка push про нові лоти за збереженими пошуками
import { config } from './config.js';
import { sendPush } from './push.js';

export async function notifyAlerts(db, { send = sendPush } = {}) {
  const stats = { checked: 0, sent: 0, gone: 0, failed: 0 };
  const minGap = config.pushMinIntervalMin * 60e3;
  const deadDevices = new Set();
  for (const a of db.allAlerts()) {
    if (deadDevices.has(a.device_id)) continue;
    stats.checked++;
    if (Date.now() - Date.parse(a.last_notified) < minGap) continue;
    const res = db.search({ ...a.filters, status: 'open', since: a.last_notified, sort: 'new', limit: 1 });
    if (!res.total) continue;
    const top = res.items[0];
    const newest = top.firstSeen;
    try {
      const r = await send(
        { endpoint: a.endpoint, p256dh: a.p256dh, auth: a.auth },
        {
          title: `${res.total} ${plural(res.total, 'новий лот', 'нові лоти', 'нових лотів')}: ${a.label}`,
          body: top.title,
          url: `/#/alerts/${a.id}`,
          tag: `alert-${a.id}`,
        },
      );
      if (r.gone) { db.clearPush(a.device_id); deadDevices.add(a.device_id); stats.gone++; continue; }
      if (!r.ok) { stats.failed++; continue; }
      db.notifiedAlert(a.id, newest);
      stats.sent++;
    } catch (e) {
      stats.failed++;
      console.error('[push]', e.message);
    }
  }
  if (stats.checked) console.log(new Date().toISOString(), '[push]', JSON.stringify(stats));
  return stats;
}

export function plural(n, one, few, many) {
  const m10 = n % 10, m100 = n % 100;
  if (m10 === 1 && m100 !== 11) return one;
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return few;
  return many;
}
