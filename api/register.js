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

    // 3. Создаем пользователя.
    // Если в БД на колонке tg_id стоит NOT NULL, генерируем временный уникальный отрицательный ID
    const dummyTgId = -Math.floor(Date.now() + Math.random() * 1000000);

    const payloads = [
      // Вариант 1: обычный (null в tg_id)
      { nick: lowerNick, pass_hash: hash, role: role, is_banned: false },
      // Вариант 2: без is_banned
      { nick: lowerNick, pass_hash: hash, role: role },
      // Вариант 3: с фиктивным tg_id, если в таблице NOT NULL на tg_id
      { nick: lowerNick, pass_hash: hash, role: role, tg_id: dummyTgId, is_banned: false },
      // Вариант 4: с фиктивным tg_id без is_banned
      { nick: lowerNick, pass_hash: hash, role: role, tg_id: dummyTgId }
    ];

    let created = null;
    let lastError = null;

    for (const body of payloads) {
      try {
        const resList = await u.sb('users', {
          method: 'POST',
          prefer: 'return=representation',
          body: body
        });
        if (resList && resList[0] && resList[0].id) {
          created = resList[0];
          break;
        }
      } catch (err) {
        lastError = err;
      }
    }

    // Если запись не вернулась сразу, пробуем найти по нику
    if (!created || !created.id) {
      try {
        const fetched = await u.sb('users?nick=eq.' + encodeURIComponent(lowerNick) + '&select=id,nick,role');
        created = fetched && fetched[0];
      } catch (e) {}
    }

    if (!created || !created.id) {
      throw new Error(lastError ? (lastError.message || 'Ошибка базы данных') : 'Не удалось сохранить пользователя');
    }

    // 4. Устанавливаем cookie сессии
    res.setHeader('Set-Cookie', u.makeCookie(created.id, req));
    return res.json({ ok: true, nick: created.nick, role: created.role });
  } catch (err) {
    console.error('Register unhandled error:', err);
    return res.status(500).json({ error: err.message || 'Ошибка сервера при регистрации' });
  }
};
