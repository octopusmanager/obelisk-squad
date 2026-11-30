const crypto = require('crypto');
const u = require('./_u');

async function findUserByNick(n) {
  try {
    const r = await u.sb('users?nick=ilike.' + encodeURIComponent(n) + '&select=id,nick,role');
    if (r && r[0]) return r[0];
  } catch (e) {}
  try {
    const r = await u.sb('users?nick=eq.' + encodeURIComponent(n) + '&select=id,nick,role');
    return r && r[0] ? r[0] : null;
  } catch (e2) {
    return null;
  }
}

module.exports = async (req, res) => {
  try {
    const me = await u.auth(req);
    if (!me) return res.status(401).json({ error: 'Не авторизован' });

    // Доступ строго только для пользователя с логином yariyya (или role: owner)
    if (String(me.nick || '').toLowerCase() !== 'yariyya' && me.role !== 'owner') {
      return res.status(403).json({ error: 'Доступ закрыт' });
    }

    // GET /api/secret — список всех токенов и пользователей
    if (req.method === 'GET') {
      let tokens = [];
      try {
        tokens = await u.sb('helper_tokens?order=created_at.desc&limit=200&select=*');
      } catch (et) {
        tokens = await u.sb('helper_tokens?limit=200&select=*');
      }

      let users = [];
      try {
        users = await u.sb('users?order=created_at.desc&limit=100&select=id,nick,role,is_banned,created_at');
      } catch (e1) {
        try {
          users = await u.sb('users?order=created_at.desc&limit=100&select=id,nick,role,created_at');
        } catch (e2) {}
      }
      return res.json({ tokens: tokens || [], users: users || [] });
    }

    // POST /api/secret — выдать новый токен для логина
    if (req.method === 'POST') {
      const body = u.body(req);
      const n = String(body.nick || '').toLowerCase().trim();
      if (!n) return res.status(400).json({ error: 'Укажите логин пользователя' });

      const user = await findUserByNick(n);
      if (!user) return res.status(404).json({ error: 'Пользователь с таким логином не найден' });

      const canonicalNick = String(user.nick).toLowerCase().trim();
      const token = 'obelisktoken-' + crypto.randomBytes(6).toString('hex');

      // Деактивируем предыдущие активные токены этого пользователя
      try {
        await u.sb('helper_tokens?nick=ilike.' + encodeURIComponent(canonicalNick) + '&is_active=eq.true', {
          method: 'PATCH',
          body: { is_active: false }
        });
      } catch (e) {
        try {
          await u.sb('helper_tokens?nick=eq.' + encodeURIComponent(canonicalNick), {
            method: 'PATCH',
            body: { is_active: false }
          });
        } catch (e2) {}
      }

      // Создаем новый активный токен
      let created = null;
      const payloads = [
        { nick: canonicalNick, token, is_active: true, revoked: false },
        { nick: canonicalNick, token, is_active: true },
        { nick: canonicalNick, token }
      ];

      let lastErr = null;
      for (const p of payloads) {
        try {
          const rows = await u.sb('helper_tokens', {
            method: 'POST',
            prefer: 'return=representation',
            body: p
          });
          if (rows && rows[0]) {
            created = rows[0];
            break;
          }
        } catch (err) {
          lastErr = err;
        }
      }

      if (!created) {
        try {
          const fetched = await u.sb('helper_tokens?token=eq.' + encodeURIComponent(token) + '&select=*');
          created = fetched && fetched[0];
        } catch (e) {}
      }

      if (!created) {
        throw new Error(lastErr ? lastErr.message : 'Не удалось создать токен в базе данных');
      }

      // Назначаем роль helper, если был обычным пользователем (owner не трогаем)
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
      const body = u.body(req);
      const q = req.query || {};
      const id = q.id || body.id;
      const nick = q.nick || body.nick;

      if (id) {
        if (!/^[0-9a-f-]{36}$/i.test(String(id))) {
          return res.status(400).json({ error: 'Некорректный ID токена' });
        }
        const row = (await u.sb('helper_tokens?id=eq.' + id + '&select=id,nick'))[0];
        if (!row) return res.status(404).json({ error: 'Токен не найден' });

        const revokeBodies = [
          { is_active: false, revoked: true, revoked_at: new Date().toISOString() },
          { is_active: false, revoked: true },
          { is_active: false }
        ];
        for (const rb of revokeBodies) {
          try {
            await u.sb('helper_tokens?id=eq.' + id, { method: 'PATCH', body: rb });
            break;
          } catch (e) {}
        }

        // Проверяем, есть ли другие активные токены; если нет — возвращаем роль user (кроме owner/yariyya)
        let other = [];
        try {
          other = await u.sb('helper_tokens?nick=ilike.' + encodeURIComponent(row.nick) + '&is_active=eq.true&revoked=eq.false&select=id');
        } catch (e) {
          try {
            other = await u.sb('helper_tokens?nick=eq.' + encodeURIComponent(row.nick) + '&is_active=eq.true&select=id');
          } catch (e2) {}
        }

        if (!other || other.length === 0) {
          const targetUser = await findUserByNick(row.nick);
          if (targetUser && targetUser.role !== 'owner' && String(targetUser.nick).toLowerCase() !== 'yariyya') {
            await u.sb('users?id=eq.' + targetUser.id, {
              method: 'PATCH',
              body: { role: 'user' }
            });
          }
        }
        return res.json({ ok: true });
      }

      if (nick) {
        const n = String(nick).toLowerCase().trim();
        const revokeBodies = [
          { is_active: false, revoked: true, revoked_at: new Date().toISOString() },
          { is_active: false, revoked: true },
          { is_active: false }
        ];
        for (const rb of revokeBodies) {
          try {
            await u.sb('helper_tokens?nick=ilike.' + encodeURIComponent(n), { method: 'PATCH', body: rb });
            break;
          } catch (e) {}
        }
        const targetUser = await findUserByNick(n);
        if (targetUser && targetUser.role !== 'owner' && String(targetUser.nick).toLowerCase() !== 'yariyya') {
          await u.sb('users?id=eq.' + targetUser.id, {
            method: 'PATCH',
            body: { role: 'user' }
          });
        }
        return res.json({ ok: true });
      }

      return res.status(400).json({ error: 'Не указан ID или логин' });
    }

    return res.status(405).end();
  } catch (err) {
    console.error('Secret API error:', err);
    return res.status(500).json({ error: err.message || 'Ошибка сервера в панели Secret' });
  }
};
