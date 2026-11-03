// Gorilla Jobs API: принимает отклики со страницы вакансии и пересылает в Telegram.
// ENV: TELEGRAM_BOT_TOKEN (обязательно), TELEGRAM_CHAT_ID (один или несколько через запятую),
//      ALLOWED_ORIGINS (через запятую, по умолчанию GitHub Pages), PORT (Railway задаёт сам)
const http = require('http');

const TOKEN = process.env.TELEGRAM_BOT_TOKEN || '';
const CHAT_IDS = (process.env.TELEGRAM_CHAT_ID || '').split(',').map(s => s.trim()).filter(Boolean);
const ORIGINS = (process.env.ALLOWED_ORIGINS || 'https://molapega-art.github.io').split(',').map(s => s.trim()).filter(Boolean);
const PORT = process.env.PORT || 3000;
const JOIN_CODE = (process.env.JOIN_CODE || '').trim(); // если задан, подписаться можно только по ссылке t.me/<bot>?start=<код>
const fs = require('fs'), path = require('path');
const DATA_DIR = process.env.DATA_DIR || (fs.existsSync('/data') ? '/data' : path.join(__dirname, 'data'));
const SUBS_FILE = path.join(DATA_DIR, 'subscribers.json');
let subs = {};
try { fs.mkdirSync(DATA_DIR, { recursive: true }); subs = JSON.parse(fs.readFileSync(SUBS_FILE, 'utf8')); } catch { subs = {}; }
function saveSubs() { try { fs.writeFileSync(SUBS_FILE, JSON.stringify(subs, null, 2)); } catch (e) { console.error('[subs]', e.message); } }
function recipients() { return [...new Set([...CHAT_IDS, ...Object.keys(subs)])]; }
let BOT_USERNAME = '';
const TG = `https://api.telegram.org/bot${TOKEN}`;

if (!TOKEN) console.warn('[warn] TELEGRAM_BOT_TOKEN не задан — заявки не будут отправляться');
console.log(`[subs] подписчиков: ${Object.keys(subs).length}, файл: ${SUBS_FILE}`);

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
  if (req.method === 'GET' && (req.url === '/' || req.url === '/health')) return send(res, 200, { ok: true, service: 'gorilla-jobs-api', ready: !!(TOKEN && recipients().length), recipients: recipients().length });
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
    const to = recipients();
    if (!TOKEN || !to.length) return send(res, 503, { ok: false, error: 'not_configured' }, origin);
    const msg = card(a);
    const results = await Promise.allSettled(to.map(id => tg('sendMessage', { chat_id: id, parse_mode: 'HTML', disable_web_page_preview: true, ...msg })));
    let delivered = 0;
    results.forEach((r, i) => {
      if (r.status === 'fulfilled') return delivered++;
      console.error('[telegram]', to[i], r.reason.message);
      // пользователь заблокировал бота или чат удалён — убираем из подписчиков
      if (subs[to[i]] && /blocked|deactivated|chat not found|kicked/i.test(r.reason.message)) { delete subs[to[i]]; saveSubs(); }
    });
    if (delivered) send(res, 200, { ok: true }, origin); else send(res, 502, { ok: false, error: 'telegram' }, origin);
  });
});
server.listen(PORT, () => console.log(`gorilla-jobs-api on :${PORT}, origins: ${ORIGINS.join(', ')}`));

// Команды бота:
//   /start [код] — подписаться на отклики (если задан JOIN_CODE, нужен код из ссылки-приглашения)
//   /stop — отписаться, /id — показать ID чата
const who = c => c.title || [c.first_name, c.last_name].filter(Boolean).join(' ') || c.username || String(c.id);
async function reply(chat, text) { return tg('sendMessage', { chat_id: chat.id, parse_mode: 'HTML', text }).catch(e => console.error('[reply]', e.message)); }
async function handle(chat, text) {
  const m = text.match(/^\/(start|stop|id)(?:@\w+)?(?:\s+(\S+))?/);
  if (!m) return;
  const [, cmd, arg] = m, id = String(chat.id);
  if (cmd === 'id') return reply(chat, `ID этого чата: <code>${id}</code>`);
  if (cmd === 'stop') {
    if (subs[id]) { delete subs[id]; saveSubs(); console.log('[unsub]', id, who(chat)); }
    return reply(chat, 'Ты отписан от откликов. Чтобы вернуться, снова открой ссылку-приглашение.');
  }
  if (subs[id] || CHAT_IDS.includes(id)) return reply(chat, '🦍 Ты уже подписан. Сюда приходят отклики на вакансию продавца GORILLA.\n/stop — отписаться');
  if (JOIN_CODE && arg !== JOIN_CODE) return reply(chat, '🦍 Это служебный бот HR-команды GORILLA. Подписаться на отклики можно только по ссылке-приглашению.');
  subs[id] = { name: who(chat), type: chat.type, at: new Date().toISOString() }; saveSubs();
  console.log('[sub]', id, who(chat));
  return reply(chat, '🦍 Готово! Теперь сюда будут приходить отклики на вакансию продавца GORILLA.\n/stop — отписаться');
}
async function poll() {
  if (!TOKEN) return;
  try { const me = await tg('getMe', {}); BOT_USERNAME = me.username; console.log(`[bot] @${me.username}` + (JOIN_CODE ? ` · приглашение: https://t.me/${me.username}?start=${JOIN_CODE}` : ' · подписка открыта для всех')); await tg('deleteWebhook', {}); }
  catch (e) { console.error('[poll]', e.message); }
  let offset = 0;
  for (;;) {
    try {
      const ups = await tg('getUpdates', { offset, timeout: 50, allowed_updates: ['message'] });
      for (const u of ups) { offset = u.update_id + 1; if (u.message?.chat && u.message.text) await handle(u.message.chat, u.message.text); }
    } catch (e) { console.error('[poll]', e.message); await new Promise(r => setTimeout(r, 5000)); }
  }
}
poll();
