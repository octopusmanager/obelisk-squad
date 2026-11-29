const u = require('./_u');

module.exports = async (req, res) => {
  if (req.method === 'DELETE') {
    res.setHeader('Set-Cookie', u.clearCookie(req));
    return res.json({ ok: true });
  }

  try {
    const me = await u.auth(req);
    if (!me) return res.status(401).json({ error: 'Не авторизован' });
    return res.json({ nick: me.nick, role: me.role, is_banned: me.is_banned, ban_reason: me.ban_reason });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'Ошибка проверки авторизации' });
  }
};
