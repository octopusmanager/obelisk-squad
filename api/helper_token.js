const u = require('./_u');

module.exports = async (req, res) => {
  try {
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
      const body = u.body(req);
      const token = body.token;
      if (!token) return res.status(400).json({ error: 'Введите токен' });

      const isValid = await u.checkHelperToken(me.nick, token);
      if (!isValid) {
        const wasRevoked = await u.checkRevokedToken(me.nick);
        if (wasRevoked) {
          return res.status(403).json({ error: 'Вы сняты с должности хелпера владельцем.' });
        }
        return res.status(401).json({ error: 'Неверный или недействительный токен хелпера' });
      }

      return res.json({ ok: true, message: 'Токен хелпера успешно подтвержден' });
    }

    return res.status(405).end();
  } catch (err) {
    console.error('Helper token error:', err);
    return res.status(500).json({ error: err.message || 'Ошибка проверки токена' });
  }
};
