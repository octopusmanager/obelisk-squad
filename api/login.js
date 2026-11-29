const u = require('./_u');

module.exports = async (req, res) => {
  if (req.method !== 'POST') return res.status(405).end();

  try {
    const { nick, password } = req.body || {};
    if (!nick || !password) return res.status(400).json({ error: 'Введите ник и пароль' });

    const bad = () => res.status(401).json({ error: 'Неверный ник или пароль' });
    const n = String(nick).toLowerCase().trim();

    let r = null;
    try {
      r = await u.sb('users?nick=ilike.' + encodeURIComponent(n) + '&select=*');
    } catch (e) {
      r = await u.sb('users?nick=eq.' + encodeURIComponent(n) + '&select=*');
    }

    const x = r && r[0];
    if (!x) return bad();

    if (x.is_banned) {
      return res.status(403).json({ error: 'Ваш аккаунт заблокирован навсегда. Причина: ' + (x.ban_reason || 'Нарушение правил') });
    }

    if (x.locked_until && new Date(x.locked_until) > new Date()) {
      return res.status(429).json({ error: 'Слишком много попыток. Подождите 15 минут.' });
    }

    if (!u.checkPw(String(password), x.pass_hash)) {
      const failCount = (x.fail_count || 0) + 1;
      try {
        await u.sb('users?id=eq.' + x.id, {
          method: 'PATCH',
          body: failCount >= 5 ? { fail_count: 0, locked_until: new Date(Date.now() + 15 * 60000).toISOString() } : { fail_count: failCount }
        });
      } catch (patchErr) {}
      return bad();
    }

    try {
      await u.sb('users?id=eq.' + x.id, { method: 'PATCH', body: { fail_count: 0, locked_until: null } });
    } catch (patchErr) {}

    res.setHeader('Set-Cookie', u.makeCookie(x.id, req));
    return res.json({ ok: true, nick: x.nick, role: x.role });
  } catch (err) {
    console.error('Login error:', err);
    return res.status(500).json({ error: err.message || 'Ошибка входа' });
  }
};
