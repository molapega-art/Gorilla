// Gorilla Jobs API: принимает отклики со страницы вакансии и пересылает в Telegram.
// ENV: TELEGRAM_BOT_TOKEN (обязательно), TELEGRAM_CHAT_ID (один или несколько через запятую),
//      ALLOWED_ORIGINS (через запятую, по умолчанию GitHub Pages), PORT (Railway задаёт сам)
const http = require('http');

const TOKEN = process.env.TELEGRAM_BOT_TOKEN || '';
const CHAT_IDS = (process.env.TELEGRAM_CHAT_ID || '').split(',').map(s => s.trim()).filter(Boolean);
const ORIGINS = (process.env.ALLOWED_ORIGINS || 'https://molapega-art.github.io').split(',').map(s => s.trim()).filter(Boolean);
const PORT = process.env.PORT || 3000;
const TG = `https://api.telegram.org/bot${TOKEN}`;

if (!TOKEN) console.warn('[warn] TELEGRAM_BOT_TOKEN не задан — заявки не будут отправляться');
if (!CHAT_IDS.length) console.warn('[warn] TELEGRAM_CHAT_ID не задан — напиши боту /id в нужном чате');

async function tg(method, body) {
  const r = await fetch(`${TG}/${method}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!j.ok) throw new Error(`${method}: ${j.description || r.status}`);
  return j.result;
}

const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const clip = (s, n) => String(s || '').trim().slice(0, n);

// простой лимит: 5 заявок с одного IP за 10 минут
const hits = new Map();
function limited(ip) {
  const now = Date.now(), win = 10 * 60 * 1000;
  const arr = (hits.get(ip) || []).filter(t => now - t < win);
  arr.push(now); hits.set(ip, arr);
  return arr.length > 5;
}
setInterval(() => { const now = Date.now(); for (const [k, v] of hits) if (!v.some(t => now - t < 600000)) hits.delete(k); }, 600000).unref();

const METHODS = { tg: 'Telegram', wa: 'WhatsApp', ph: 'Телефон' };

function card(a) {
  const when = new Date().toLocaleString('ru-RU', { timeZone: 'Asia/Tbilisi', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
  const lines = [
    '🦍 <b>Новый отклик: продавец GORILLA</b>',
    '',
    `👤 <b>${esc(a.name)}</b>`,
    `📲 ${METHODS[a.method]}: <code>${esc(a.contact)}</code>`,
  ];
  if (a.about) lines.push('', `💬 ${esc(a.about)}`);
  lines.push('', `<i>${when} · язык страницы: ${esc(a.lang.toUpperCase())}</i>`);
  const buttons = [];
  if (a.method === 'tg' && /^@?[A-Za-z0-9_]{4,32}$/.test(a.contact)) buttons.push({ text: '✍️ Написать в Telegram', url: `https://t.me/${a.contact.replace(/^@/, '')}` });
  const digits = a.contact.replace(/\D/g, '');
  if (a.method === 'wa' && digits.length >= 7) buttons.push({ text: '💬 Написать в WhatsApp', url: `https://wa.me/${digits}` });
  return { text: lines.join('\n'), reply_markup: buttons.length ? { inline_keyboard: [buttons] } : undefined };
}

function send(res, code, obj, origin) {
  const h = { 'content-type': 'application/json; charset=utf-8' };
  if (origin) { h['access-control-allow-origin'] = origin; h['vary'] = 'Origin'; }
  res.writeHead(code, h); res.end(JSON.stringify(obj));
}

const server = http.createServer((req, res) => {
  const origin = req.headers.origin && ORIGINS.includes(req.headers.origin) ? req.headers.origin : null;
  if (req.method === 'OPTIONS') {
    res.writeHead(204, { 'access-control-allow-origin': origin || ORIGINS[0], 'access-control-allow-methods': 'POST, OPTIONS', 'access-control-allow-headers': 'content-type', 'access-control-max-age': '86400', vary: 'Origin' });
    return res.end();
  }
  if (req.method === 'GET' && (req.url === '/' || req.url === '/health')) return send(res, 200, { ok: true, service: 'gorilla-jobs-api', ready: !!(TOKEN && CHAT_IDS.length) });
  if (req.method !== 'POST' || req.url !== '/apply') return send(res, 404, { ok: false, error: 'not_found' }, origin);
  if (!origin) return send(res, 403, { ok: false, error: 'origin' });

  let raw = '';
  req.on('data', c => { raw += c; if (raw.length > 10000) req.destroy(); });
  req.on('end', async () => {
    let b; try { b = JSON.parse(raw || '{}'); } catch { return send(res, 400, { ok: false, error: 'bad_json' }, origin); }
    if (b.website) return send(res, 200, { ok: true }, origin); // honeypot: бот заполнил скрытое поле
    const ip = (req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim();
    if (limited(ip)) return send(res, 429, { ok: false, error: 'rate_limited' }, origin);
    const a = { name: clip(b.name, 80), method: METHODS[b.method] ? b.method : 'tg', contact: clip(b.contact, 64), about: clip(b.about, 1000), lang: ['ru', 'en', 'ka'].includes(b.lang) ? b.lang : 'ru' };
    if (a.name.length < 2 || a.contact.length < 4) return send(res, 400, { ok: false, error: 'invalid' }, origin);
    console.log('[apply]', JSON.stringify({ ...a, at: new Date().toISOString() }));
    if (!TOKEN || !CHAT_IDS.length) return send(res, 503, { ok: false, error: 'not_configured' }, origin);
    try {
      const msg = card(a);
      await Promise.all(CHAT_IDS.map(id => tg('sendMessage', { chat_id: id, parse_mode: 'HTML', disable_web_page_preview: true, ...msg })));
      send(res, 200, { ok: true }, origin);
    } catch (e) {
      console.error('[telegram]', e.message);
      send(res, 502, { ok: false, error: 'telegram' }, origin);
    }
  });
});
server.listen(PORT, () => console.log(`gorilla-jobs-api on :${PORT}, origins: ${ORIGINS.join(', ')}`));

// Команды бота: /start и /id отвечают ID чата, чтобы его можно было вписать в TELEGRAM_CHAT_ID
async function poll() {
  if (!TOKEN) return;
  try { await tg('deleteWebhook', {}); } catch (e) { console.error('[poll]', e.message); }
  let offset = 0;
  for (;;) {
    try {
      const ups = await tg('getUpdates', { offset, timeout: 50, allowed_updates: ['message', 'my_chat_member'] });
      for (const u of ups) {
        offset = u.update_id + 1;
        const chat = u.message?.chat || u.my_chat_member?.chat;
        const text = u.message?.text || '';
        const added = u.my_chat_member && ['member', 'administrator'].includes(u.my_chat_member.new_chat_member?.status);
        if (chat && (added || /^\/(start|id)(@\w+)?$/.test(text))) {
          console.log('[chat]', chat.id, chat.type, chat.title || chat.username || '');
          const known = CHAT_IDS.includes(String(chat.id));
          await tg('sendMessage', { chat_id: chat.id, parse_mode: 'HTML', text: known
            ? '🦍 Этот чат подключён. Сюда будут приходить отклики на вакансию продавца GORILLA.'
            : `🦍 Привет! ID этого чата: <code>${chat.id}</code>\nЧтобы отклики приходили сюда, этот ID нужно вписать в переменную TELEGRAM_CHAT_ID на Railway.` }).catch(e => console.error('[reply]', e.message));
        }
      }
    } catch (e) { console.error('[poll]', e.message); await new Promise(r => setTimeout(r, 5000)); }
  }
}
poll();
