const u = require('./_u');

module.exports = async (req, res) => {
  if (req.method !== 'POST') return res.status(405).end();

  try {
    const { nick, password } = req.body || {};
    if (!nick || !password) {
      return res.status(400).json({ error: 'Введите логин и пароль' });
    }

    const n = String(nick).trim();
    // Разрешаем буквы (латиница и кириллица), цифры, _ и -
    if (!/^[a-zA-Z0-9_а-яА-ЯёЁ\-]{3,30}$/.test(n)) {
      return res.status(400).json({ error: 'Ник: от 3 до 30 символов (буквы, цифры, _, -)' });
    }

    const p = String(password);
    if (p.length < 4 || p.length > 64) {
      return res.status(400).json({ error: 'Пароль: от 4 до 64 символов' });
    }

    const lowerNick = n.toLowerCase();

    // 1. Проверяем, свободен ли ник
    let ex = null;
    try {
      ex = await u.sb('users?nick=ilike.' + encodeURIComponent(lowerNick) + '&select=id,nick,is_banned');
    } catch (e1) {
      try {
        ex = await u.sb('users?nick=ilike.' + encodeURIComponent(lowerNick) + '&select=id,nick');
      } catch (e2) {
        // Fallback to eq
        ex = await u.sb('users?nick=eq.' + encodeURIComponent(lowerNick) + '&select=id');
      }
    }

    if (ex && ex.length > 0) {
      const existing = ex[0];
      if (existing.is_banned) {
        return res.status(403).json({ error: 'Этот аккаунт заблокирован' });
      }
      return res.status(409).json({ error: 'Этот ник уже занят' });
    }

    // 2. Хешируем пароль и определяем роль
    const hash = u.hashPw(p);
    const role = (lowerNick === 'yariyya') ? 'owner' : 'user';

    // 3. Создаем пользователя с безопасным fallback'ом на случай, если в таблице нет новых колонок
    let created = null;
    try {
      const createdList = await u.sb('users', {
        method: 'POST',
        prefer: 'return=representation',
        body: { nick: lowerNick, pass_hash: hash, role: role, is_banned: false }
      });
      created = createdList && createdList[0];
    } catch (insertErr) {
      // Если колонки is_banned еще нет в БД, пробуем вставить без неё
      try {
        const createdList = await u.sb('users', {
          method: 'POST',
          prefer: 'return=representation',
          body: { nick: lowerNick, pass_hash: hash, role: role }
        });
        created = createdList && createdList[0];
      } catch (insertErr2) {
        console.error('Insert user error:', insertErr2);
        throw new Error('Не удалось создать пользователя: ' + (insertErr2.message || 'Ошибка базы данных'));
      }
    }

    // Если база не вернула запись в ответе, запрашиваем созданного юзера
    if (!created || !created.id) {
      const fetched = await u.sb('users?nick=eq.' + encodeURIComponent(lowerNick) + '&select=id,nick,role');
      created = fetched && fetched[0];
    }

    if (!created || !created.id) {
      return res.status(500).json({ error: 'Ошибка сохранения аккаунта в базе данных' });
    }

    // 4. Устанавливаем cookie сессии
    res.setHeader('Set-Cookie', u.makeCookie(created.id, req));
    return res.json({ ok: true, nick: created.nick, role: created.role });
  } catch (err) {
    console.error('Register unhandled error:', err);
    return res.status(500).json({ error: err.message || 'Ошибка сервера при регистрации' });
  }
};
