const u = require('./_u');

module.exports = async (req, res) => {
  // GET /api/market — список товаров + инкремент просмотров при открытии
  if (req.method === 'GET') {
    try {
      const items = await u.sb('market_items?order=created_at.desc&limit=100&select=*');
      return res.json({ items: items || [] });
    } catch (e) {
      return res.status(500).json({ error: 'Ошибка загрузки товаров' });
    }
  }

  // POST /api/market — добавление товара (нужен логин)
  if (req.method === 'POST') {
    const me = await u.auth(req);
    if (!me) return res.status(401).json({ error: 'Войдите в кабинет, чтобы выставить товар' });
    if (me.banned) return res.status(403).json({ error: 'Ваш аккаунт заблокирован' });

    const { title, description, price, contact, tag, image_url } = req.body || {};
    const t = String(title || '').trim();
    const d = String(description || '').trim();
    const pr = String(price || '').trim();
    const c = String(contact || '').trim();
    const tg = String(tag || 'Товар').trim();
    const img = image_url ? String(image_url).trim() : null;

    if (!t || t.length < 3 || t.length > 80) return res.status(400).json({ error: 'Название: от 3 до 80 символов' });
    if (!d || d.length < 5 || d.length > 1000) return res.status(400).json({ error: 'Описание: от 5 до 1000 символов' });
    if (!pr || pr.length > 30) return res.status(400).json({ error: 'Укажите цену (до 30 символов)' });
    if (!c || c.length > 100) return res.status(400).json({ error: 'Укажите контакт для связи (Telegram, ссылка или ник)' });

    // ПРОВЕРКА НА ПЛОХИЕ ТОВАРЫ (психотропные, запрещенные и т.д.)
    const checkText = `${t} ${d} ${tg}`;
    const forbiddenWord = u.checkForbiddenText(checkText);
    if (forbiddenWord) {
      // Перманентная блокировка пользователя и бан
      await u.sb('users?id=eq.' + me.id, {
        method: 'PATCH',
        body: {
          is_banned: true,
          ban_reason: 'Попытка публикации запрещенных товаров (' + forbiddenWord + ')'
        }
      });
      // Оповещение владельца в Telegram
      if (process.env.OWNER_TG_ID) {
        await u.tg('sendMessage', {
          chat_id: process.env.OWNER_TG_ID,
          text: `🚨 <b>Внимание! Аккаунт заблокирован навсегда:</b>\nПользователь: <b>${me.nick}</b>\nПопытка выставить запрещенный товар: "${t}"\nТриггер: <code>${forbiddenWord}</code>`,
          parse_mode: 'HTML'
        });
      }
      return res.status(403).json({
        error: 'Ваш аккаунт навсегда заблокирован за попытку публикации запрещенных / психотропных веществ или противоправных товаров.'
      });
    }

    try {
      const item = (await u.sb('market_items', {
        method: 'POST',
        prefer: 'return=representation',
        body: {
          user_id: me.id,
          seller_nick: me.nick,
          title: t,
          description: d,
          price: pr,
          contact: c,
          tag: tg,
          image_url: img,
          views_count: 0,
          sales_count: 0,
          total_earned: 0
        }
      }))[0];
      return res.json({ ok: true, item });
    } catch (e) {
      return res.status(500).json({ error: 'Не удалось опубликовать товар' });
    }
  }

  // PATCH /api/market — фиксация просмотра или продажи (для статистики)
  if (req.method === 'PATCH') {
    const { id, action, amount } = req.body || {};
    if (!/^[0-9a-f-]{36}$/.test(String(id))) return res.status(400).json({ error: 'Некорректный ID' });

    const item = (await u.sb('market_items?id=eq.' + id + '&select=id,views_count,sales_count,total_earned'))[0];
    if (!item) return res.status(404).json({ error: 'Товар не найден' });

    if (action === 'view') {
      await u.sb('market_items?id=eq.' + id, {
        method: 'PATCH',
        body: { views_count: Number(item.views_count || 0) + 1 }
      });
      return res.json({ ok: true });
    }

    if (action === 'sale') {
      const me = await u.auth(req);
      if (!me) return res.status(401).json({ error: 'Войдите в кабинет' });
      const sum = Number(amount) || 0;
      await u.sb('market_items?id=eq.' + id, {
        method: 'PATCH',
        body: {
          sales_count: Number(item.sales_count || 0) + 1,
          total_earned: Number(item.total_earned || 0) + sum
        }
      });
      return res.json({ ok: true });
    }
  }

  // DELETE /api/market — удаление товара (автор или стафф)
  if (req.method === 'DELETE') {
    const me = await u.auth(req);
    if (!me) return res.status(401).json({ error: 'Не авторизован' });

    const id = (req.query || {}).id || (req.body || {}).id;
    if (!/^[0-9a-f-]{36}$/.test(String(id))) return res.status(400).json({ error: 'Некорректный ID' });

    const existing = (await u.sb('market_items?id=eq.' + id + '&select=id,user_id'))[0];
    if (!existing) return res.status(404).json({ error: 'Товар не найден' });

    if (existing.user_id !== me.id && !u.STAFF.includes(me.role)) {
      return res.status(403).json({ error: 'Нет прав на удаление' });
    }

    await u.sb('market_items?id=eq.' + id, { method: 'DELETE' });
    return res.json({ ok: true });
  }

  res.status(405).end();
};
