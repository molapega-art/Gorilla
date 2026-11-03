# Gorilla Jobs API

Принимает отклики со страницы вакансии (`/jobs`) и присылает карточку кандидата в Telegram.

Переменные на Railway:
- `TELEGRAM_BOT_TOKEN` — токен бота из @BotFather
- `TELEGRAM_CHAT_ID` — куда слать заявки (можно несколько через запятую). Узнать ID: напиши боту `/id` в нужном чате.
- `ALLOWED_ORIGINS` — откуда принимать заявки (по умолчанию `https://molapega-art.github.io`)

Эндпоинты: `GET /health`, `POST /apply` `{name, method: tg|wa|ph, contact, about, lang}`.
Каждая заявка также пишется в логи Railway строкой `[apply]`.
