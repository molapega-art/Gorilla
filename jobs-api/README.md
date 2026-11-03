# Gorilla Jobs API

Принимает отклики со страницы вакансии (`/jobs`) и присылает карточку кандидата в Telegram.

Переменные на Railway:
- `TELEGRAM_BOT_TOKEN` — токен бота из @BotFather
- `JOIN_CODE` — код приглашения. Заявки получают все, кто открыл бота по ссылке `https://t.me/<бот>?start=<код>` (ссылка печатается в логах при старте). `/stop` — отписаться.
- `TELEGRAM_CHAT_ID` — необязательно: постоянные получатели через запятую (например, группа). Узнать ID: `/id` в чате.

Список подписчиков хранится в `/data/subscribers.json` (volume на Railway).
- `ALLOWED_ORIGINS` — откуда принимать заявки (по умолчанию `https://molapega-art.github.io`)

Эндпоинты: `GET /health`, `POST /apply` `{name, method: tg|wa|ph, contact, about, lang}`.
Каждая заявка также пишется в логи Railway строкой `[apply]`.
