const crypto = require('crypto');
const u = require('./_u');

module.exports = async (req, res) => {
  const me = await u.auth(req);
  if (!me) return res.status(401).json({ error: 'Не авторизован' });

  // Доступ строго только для пользователя с логином yariyya (или role: owner)
  if (me.nick.toLowerCase() !== 'yariyya' && me.role !== 'owner') {
    return res.status(403).json({ error: 'Доступ закрыт' });
  }

  // GET /api/secret — список всех токенов и хелперов
  if (req.method === 'GET') {
    try {
      let tokens = [];
      try {
        tokens = await u.sb('helper_tokens?order=created_at.desc&limit=200&select=*');
      } catch (et) {}

      let users = [];
      try {
        users = await u.sb('users?order=created_at.desc&limit=100&select=id,nick,role,is_banned,created_at');
      } catch (e1) {
        try {
          users = await u.sb('users?order=created_at.desc&limit=100&select=id,nick,role,created_at');
        } catch (e2) {}
      }
      return res.json({ tokens: tokens || [], users: users || [] });
    } catch (e) {
      return res.status(500).json({ error: 'Ошибка загрузки данных' });
    }
  }

  // POST /api/secret — выдать новый токен для логина
  if (req.method === 'POST') {
    const { nick } = req.body || {};
    const n = String(nick || '').toLowerCase().trim();
    if (!n) return res.status(400).json({ error: 'Укажите логин пользователя' });

    const user = (await u.sb('users?nick=eq.' + encodeURIComponent(n) + '&select=id,nick,role'))[0];
    if (!user) return res.status(404).json({ error: 'Пользователь с таким логином не найден' });

    // Генерируем токен в стиле obelisktoken-...
    const token = 'obelisktoken-' + crypto.randomBytes(6).toString('hex');

    // Деактивируем предыдущие токены
    await u.sb('helper_tokens?nick=eq.' + encodeURIComponent(n), {
      method: 'PATCH',
      body: { is_active: false }
    });

    // Создаем новый активный токен
    const created = (await u.sb('helper_tokens', {
      method: 'POST',
      prefer: 'return=representation',
      body: {
        nick: n,
        token: token,
        is_active: true,
        revoked: false
      }
    }))[0];

    // Назначаем роль helper, если был обычным пользователем
    if (user.role === 'user') {
      await u.sb('users?id=eq.' + user.id, {
        method: 'PATCH',
        body: { role: 'helper' }
      });
    }

    return res.json({ ok: true, token: created });
  }

  // DELETE /api/secret — отозвать токен (Rm token / снять с должности)
  if (req.method === 'DELETE') {
    const { id, nick } = req.body || {};

    if (id) {
      // Отзываем конкретный токен по ID
      const row = (await u.sb('helper_tokens?id=eq.' + id + '&select=id,nick'))[0];
      if (row) {
        await u.sb('helper_tokens?id=eq.' + id, {
          method: 'PATCH',
          body: { is_active: false, revoked: true, revoked_at: new Date().toISOString() }
        });
        // Проверяем, есть ли другие активные токены, если нет — возвращаем роль user
        const other = await u.sb('helper_tokens?nick=eq.' + encodeURIComponent(row.nick) + '&is_active=eq.true&select=id');
        if (!other || other.length === 0) {
          await u.sb('users?nick=eq.' + encodeURIComponent(row.nick), {
            method: 'PATCH',
            body: { role: 'user' }
          });
        }
      }
      return res.json({ ok: true });
    }

    if (nick) {
      const n = String(nick).toLowerCase().trim();
      await u.sb('helper_tokens?nick=eq.' + encodeURIComponent(n), {
        method: 'PATCH',
        body: { is_active: false, revoked: true, revoked_at: new Date().toISOString() }
      });
      await u.sb('users?nick=eq.' + encodeURIComponent(n), {
        method: 'PATCH',
        body: { role: 'user' }
      });
      return res.json({ ok: true });
    }

    return res.status(400).json({ error: 'Не указан ID или логин' });
  }

  res.status(405).end();
};
