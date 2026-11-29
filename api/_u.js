const crypto = require('crypto');
const BASE = process.env.SUPABASE_URL + '/rest/v1/';
const KEY = process.env.SUPABASE_SERVICE_KEY;
const SEC = process.env.SESSION_SECRET || 'default-session-secret-at-least-32-chars-long';
const STAFF = ['helper', 'mod', 'owner'];

async function sb(path, o = {}) {
  const r = await fetch(BASE + path, {
    method: o.method || 'GET',
    headers: { apikey: KEY, Authorization: 'Bearer ' + KEY, 'Content-Type': 'application/json', ...(o.prefer ? { Prefer: o.prefer } : {}) },
    body: o.body ? JSON.stringify(o.body) : undefined
  });
  const t = await r.text();
  if (!r.ok) throw new Error(t);
  return t ? JSON.parse(t) : null;
}
const hashPw = (p) => { const s = crypto.randomBytes(16).toString('hex'); return s + ':' + crypto.scryptSync(p, s, 32).toString('hex'); };
const checkPw = (p, h) => {
  const [s, x] = h.split(':');
  const a = Buffer.from(crypto.scryptSync(p, s, 32).toString('hex')), b = Buffer.from(x);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
};
const mac = (p) => crypto.createHmac('sha256', SEC).update(p).digest('base64url');
const sign = (uid) => { const p = Buffer.from(JSON.stringify({ u: uid, e: Date.now() + 7 * 864e5 })).toString('base64url'); return p + '.' + mac(p); };
function verify(t) {
  if (!t) return null;
  const [p, s] = t.split('.');
  if (!p || !s) return null;
  const x = mac(p);
  if (s.length !== x.length || !crypto.timingSafeEqual(Buffer.from(s), Buffer.from(x))) return null;
  const d = JSON.parse(Buffer.from(p, 'base64url'));
  return d.e > Date.now() ? d.u : null;
}

function makeCookie(uid, req) {
  const token = sign(uid);
  const isHttps = (req && req.headers && req.headers['x-forwarded-proto'] === 'https') || process.env.NODE_ENV === 'production';
  return 'sid=' + token + '; HttpOnly; SameSite=Lax; Path=/; Max-Age=604800' + (isHttps ? '; Secure' : '');
}

function clearCookie(req) {
  const isHttps = (req && req.headers && req.headers['x-forwarded-proto'] === 'https') || process.env.NODE_ENV === 'production';
  return 'sid=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0' + (isHttps ? '; Secure' : '');
}

// Проверка токена хелпера для сессии/запроса
async function checkHelperToken(nick, token) {
  if (!token || !nick) return false;
  const t = String(token).trim();
  const n = String(nick).toLowerCase().trim();
  try {
    const rows = await sb('helper_tokens?nick=eq.' + encodeURIComponent(n) + '&token=eq.' + encodeURIComponent(t) + '&is_active=eq.true&revoked=eq.false&select=id');
    return rows && rows.length > 0;
  } catch (e) {
    return false;
  }
}

// Проверка, был ли отозван токен у пользователя
async function checkRevokedToken(nick) {
  const n = String(nick).toLowerCase().trim();
  try {
    const rows = await sb('helper_tokens?nick=eq.' + encodeURIComponent(n) + '&revoked=eq.true&order=revoked_at.desc&limit=1&select=revoked');
    return rows && rows.length > 0;
  } catch (e) {
    return false;
  }
}

async function auth(req) {
  const m = /(?:^|; )sid=([^;]+)/.exec(req.headers.cookie || '');
  const uid = verify(m && m[1]);
  if (!uid) return null;
  let user = null;
  try {
    const r = await sb('users?id=eq.' + uid + '&select=id,nick,role,tg_id,is_banned,ban_reason');
    user = r && r[0];
  } catch (e) {
    try {
      const r = await sb('users?id=eq.' + uid + '&select=id,nick,role,tg_id');
      user = r && r[0];
    } catch (e2) {
      return null;
    }
  }
  if (!user) return null;
  if (user.is_banned) return { ...user, banned: true };
  return user;
}

const tg = (method, body) => fetch('https://api.telegram.org/bot' + process.env.BOT_TOKEN + '/' + method, {
  method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
}).then((r) => r.json()).catch(() => null);

// Список запрещенных категорий/слов для фильтрации вредоносных и психотропных товаров
const FORBIDDEN_WORDS = [
  'психотроп', 'наркот', 'соли', 'меф', 'кокаин', 'героин', 'спайс', 'травка',
  'гашиш', 'weed', 'cannabis', 'cocaine', 'heroin', 'meth', 'speed', 'drugs',
  'закладк', 'клад', 'вещества', 'порно', 'оружие', 'патроны', 'взрывчатк',
  'фальшив', 'кардинг', 'дамп', 'дроп'
];

function checkForbiddenText(str) {
  if (!str) return false;
  const lower = String(str).toLowerCase();
  for (const w of FORBIDDEN_WORDS) {
    if (lower.includes(w)) return w;
  }
  return false;
}

module.exports = { sb, hashPw, checkPw, sign, auth, tg, STAFF, checkHelperToken, checkRevokedToken, checkForbiddenText, makeCookie, clearCookie };
