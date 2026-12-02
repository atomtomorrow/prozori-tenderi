# Прозорі тендери

Аукціони Prozorro.Sale і тендери Prozorro в одному застосунку: пошук, фільтри, обране, push-сповіщення про нові лоти. Складається з двох частин: сервер на Node.js і PWA, яке PWABuilder упаковує в Android-застосунок (TWA) для Google Play.

```
server/   Node 24, без npm-залежностей: стрічки Prozorro → SQLite (FTS5) → REST API + Web Push
web/      PWA без збірки: index.html, app.js, styles.css, sw.js, manifest, іконки, privacy.html
store/    тексти й графіка для Google Play
```

## Як працює зараз (безкоштовно, без сервера)
- **Дані та сайт:** workflow `data.yml` кожні 30 хв забирає зміни з Prozorro.Sale і Prozorro, догружає повні картки відкритих тендерів і публікує сайт з даними на GitHub Pages: https://atomtomorrow.github.io/prozori-tenderi/. Пошук і фільтри працюють прямо на телефоні.
- **APK:** workflow `android.yml` збирає Android-оболонку (`android/`) при кожній зміні в цій папці і публікує APK та AAB у [Releases](https://github.com/atomtomorrow/prozori-tenderi/releases). Оновлювати APK заради нових даних не потрібно: він завжди відкриває актуальний сайт.
- **Партнерське посилання:** Settings → Secrets and variables → Actions → **Variables** → `PARTNER_AUCTION_URL` (наприклад `https://partner.ua/auction/{code}?ref=ID`). Набуде чинності з наступним оновленням даних.
- **Ключ для Google Play:** зараз APK підписаний постійним debug-ключем із репозиторію, тому оновлення ставляться поверх попередньої версії. Для Play додайте секрети `KEYSTORE_B64`, `KEYSTORE_PASSWORD`, `KEY_ALIAS`, `KEY_PASSWORD`.
- Push-сповіщення в цьому режимі вимкнені: нові лоти за збереженими пошуками видно при відкритті застосунку. Щоб увімкнути push, запустіть серверний режим (нижче).

## Серверний режим: навіщо він потрібен
У стрічці Prozorro.Sale (`procedure.prozorro.sale/api/search/byDateModified`) немає фільтрів на стороні сервера, а за день змінюється 400–1400 аукціонів. Тому сервер кожні 10 хв забирає зміни у свою базу і відповідає застосунку миттєво. Тендери він бере з `public-api.prozorro.gov.ua/api/2.5/tenders` кожні 15 хв. Процедури без відкритої участі (reporting, negotiation) не зберігає. Завершені лоти видаляє через 30 днів.

Ліцензія Prozorro.Sale дозволяє повторне використання даних, зокрема комерційне, за умови посилання на джерело. Посилання є в кожній картці лоту.

## Локальний запуск
```bash
node -v                # потрібен Node 24+
npm test               # 11 тестів на реальних записах Prozorro.Sale
npm run seed           # демо-база data/dev.db (без інтернету)
DB_FILE=dev npm run dev   # http://localhost:8080 — без завантаження стрічок
npm start              # бойовий режим: качає стрічки, шле push
```
Під час першого `npm start` подивіться в лог рядки `[ingest] sale {...}` і `[ingest] tenders backfill {...}`. Якщо `inserted` > 0, стрічки працюють. Початкове наповнення займає кілька хвилин.

## Розгортання (VPS за ~5 $/міс)
1. Ubuntu + Node 24 (`curl -fsSL https://deb.nodesource.com/setup_24.x | sudo bash - && sudo apt i nodejs`).
2. Скопіюйте папку, наприклад у `/opt/prozori-tenderi`, створіть `.env` з `.env.example`.
3. systemd-сервіс `/etc/systemd/system/tenderi.service`:
   ```ini
   [Unit]
   Description=Prozori Tenderi
   After=network.target
   [Service]
   WorkingDirectory=/opt/prozori-tenderi
   ExecStart=/usr/bin/node server/server.js
   Restart=always
   User=www-data
   [Install]
   WantedBy=multi-user.target
   ```
   `sudo chown -R www-data /opt/prozori-tenderi && sudo systemctl enable --now tenderi`
4. HTTPS через Caddy (`/etc/caddy/Caddyfile`): `tenderi.example.com { reverse_proxy localhost:8080 }`. HTTPS обов’язковий для PWA, push і TWA.
5. Резервна копія: досить файлів `data/vapid.json` (ключі push: якщо їх втратити, підписки перестануть працювати) і `data/app.db`.

## Android-застосунок (TWA)
1. Відкрийте https://www.pwabuilder.com → введіть ваш домен → **Package for stores → Android**.
2. Package ID: `ua.prozori.tenderi` (або свій, тоді змініть `ANDROID_PACKAGE`). Name: «Прозорі тендери». Увімкніть **Notification delegation**, щоб push приходили як нативні сповіщення.
3. Завантажте AAB у Play Console. Візьміть SHA-256 відбиток з **Test and release → App integrity → App signing key** і вставте в `ANDROID_SHA256`, потім перезапустіть сервер. Перевірка: `https://ваш-домен/.well-known/assetlinks.json`. Без цього кроку застосунок показуватиме рядок браузера зверху.
4. Особистий акаунт розробника: закрите тестування з 12+ тестувальниками протягом 14 днів, як і з кадастровою картою.

## Партнерка
Задайте `PARTNER_AUCTION_URL` (наприклад `https://partner.ua/auction/{code}?ref=ВАШ_ID`). Кнопка «Взяти участь» вестиме туди, а посилання на джерело Prozorro.Sale лишиться поруч. Для тендерів так само `PARTNER_TENDER_URL`, коли з’явиться партнер-майданчик держзакупівель.

## API (його можна використати й на kadastr.com.ua)
- `GET /api/meta` — категорії, лічильники, області
- `GET /api/search?kind=auction|tender&group=land&region=Київська область&q=&min=&max=&status=open|active|all&sort=new|ending|price_asc|price_desc&page=1`
- `GET /api/item/:id` — повна картка (`a:LSE001-UA-...` або `t:<uuid>`)
- `POST /api/alerts`, `GET /api/alerts?deviceId=`, `DELETE /api/alerts/:id?deviceId=`, `POST /api/push`

CORS відкритий, тож на карті kadastr.com.ua можна показати шар «Аукціони землі» з `group=land`, а в картках є координати `lat/lon`.

## Що перевірити на живих даних
Тут API Prozorro були недоступні з пісочниці, тому парсер аукціонів перевірено на 15 справжніх записах, а стрічку тендерів — на синтетичних даних за документацією. Після першого запуску переконайтеся, що:
- `[ingest] tenders backfill` має `inserted` > 0. Якщо API відповість помилкою на параметр `opt_fields`, приберіть зайве поле зі списку `TENDER_FIELDS` в `server/ingest.js`;
- фото лотів відкриваються на телефоні: вони підвантажуються напряму з procedure.prozorro.sale.
