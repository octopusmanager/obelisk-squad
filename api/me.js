const u = require('./_u');
module.exports = async (req, res) => {
  if (req.method === 'DELETE') {
    res.setHeader('Set-Cookie', 'sid=; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=0');
    return res.json({ ok: true });
  }
  const me = await u.auth(req);
  if (!me) return res.status(401).json({ error: 'Не авторизован' });
  res.json({ nick: me.nick, role: me.role });
};
