const u = require('./_u');

module.exports = async (req, res) => {
  const me = await u.auth(req);
  if (!me) return res.status(401).json({ error: 'Войдите в кабинет' });

  // GET /api/helper_token — проверка статуса хелпера (активен ли токен или снят)
  if (req.method === 'GET') {
    const isRevoked = await u.checkRevokedToken(me.nick);
    return res.json({
      role: me.role,
      revoked: isRevoked
    });
  }

  // POST /api/helper_token — валидация введенного токена
  if (req.method === 'POST') {
    const { token } = req.body || {};
    if (!token) return res.status(400).json({ error: 'Введите токен' });

    const isValid = await u.checkHelperToken(me.nick, token);
    if (!isValid) {
      // Проверяем, может токен был отозван командой /remove
      const wasRevoked = await u.checkRevokedToken(me.nick);
      if (wasRevoked) {
        return res.status(403).json({ error: 'Вы сняты с должности хелпера владельцем.' });
      }
      return res.status(401).json({ error: 'Неверный или недействительный токен хелпера' });
    }

    // Если всё верно — подтверждаем доступ
    return res.json({ ok: true, message: 'Токен хелпера успешно подтвержден' });
  }

  res.status(405).end();
};
