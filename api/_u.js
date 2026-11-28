const crypto = require('crypto');
const BASE = process.env.SUPABASE_URL + '/rest/v1/';
const KEY = process.env.SUPABASE_SERVICE_KEY;
const SEC = process.env.SESSION_SECRET;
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
async function auth(req) {
  const m = /(?:^|; )sid=([^;]+)/.exec(req.headers.cookie || '');
  const uid = verify(m && m[1]);
  if (!uid) return null;
  const r = await sb('users?id=eq.' + uid + '&select=id,nick,role,tg_id');
  return r[0] || null;
}
const tg = (method, body) => fetch('https://api.telegram.org/bot' + process.env.BOT_TOKEN + '/' + method, {
  method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
}).then((r) => r.json()).catch(() => null);

module.exports = { sb, hashPw, checkPw, sign, auth, tg, STAFF };
