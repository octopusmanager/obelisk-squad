const u = require('./_u');
module.exports = async (req, res) => {
  if (req.method !== 'POST') return res.status(405).end();
  const { nick, password } = req.body || {};
  if (!nick || !password) return res.status(400).json({ error: 'Введите ник и пароль' });
  const bad = () => res.status(401).json({ error: 'Неверный ник или пароль' });
  const r = await u.sb('users?nick=eq.' + encodeURIComponent(String(nick).toLowerCase()) + '&select=*');
  const x = r[0];
  if (!x) return bad();
  if (x.locked_until && new Date(x.locked_until) > new Date()) return res.status(429).json({ error: 'Слишком много попыток. Подождите 15 минут.' });
  if (!u.checkPw(String(password), x.pass_hash)) {
    const n = x.fail_count + 1;
    await u.sb('users?id=eq.' + x.id, { method: 'PATCH', body: n >= 5 ? { fail_count: 0, locked_until: new Date(Date.now() + 15 * 60000).toISOString() } : { fail_count: n } });
    return bad();
  }
  await u.sb('users?id=eq.' + x.id, { method: 'PATCH', body: { fail_count: 0, locked_until: null } });
  res.setHeader('Set-Cookie', 'sid=' + u.sign(x.id) + '; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=604800');
  res.json({ nick: x.nick, role: x.role });
};
