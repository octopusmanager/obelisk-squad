const u = require('./_u');

const ALLOWED_TAGS = ['Утилиты', 'Аккаунты', 'Программы', 'Промпты', 'Коды'];

module.exports = async (req, res) => {
  // GET /api/market — список товаров
  if (req.method === 'GET') {
    try {
      const items = await u.sb('market_items?order=created_at.desc&limit=100&select=*');
      return res.json({ items: items || [] });
    } catch (e) {
      return res.status(500).json({ error: 'Ошибка загрузки товаров' });
    }
  }

  // POST /api/market — добавление товара (нужен логин, доступно всем пользователям)
  if (req.method === 'POST') {
    try {
      const me = await u.auth(req);
      if (!me) return res.status(401).json({ error: 'Войдите в кабинет, чтобы выставить товар' });
      if (me.banned) return res.status(403).json({ error: 'Ваш аккаунт заблокирован' });

      const body = u.body(req);
      const { title, description, price, contact, tag, image_url } = body;
      const t = String(title || '').trim();
      const d = String(description || '').trim();
      const pr = String(price || '').trim();
      const c = String(contact || '').trim();
      const tg = String(tag || 'Утилиты').trim();
      const img = image_url ? String(image_url).trim() : null;

      if (!t || t.length < 2 || t.length > 80) return res.status(400).json({ error: 'Название: от 2 до 80 символов' });
      if (!d || d.length < 3 || d.length > 1000) return res.status(400).json({ error: 'Описание: от 3 до 1000 символов' });
      if (!pr || pr.length > 30) return res.status(400).json({ error: 'Укажите цену (до 30 символов)' });
      if (!c || c.length > 100) return res.status(400).json({ error: 'Укажите контакт для связи (Telegram, ссылка или ник)' });
      if (!ALLOWED_TAGS.includes(tg)) {
        return res.status(400).json({ error: 'Допустимые категории: Утилиты, Аккаунты, Программы, Промпты, Коды' });
      }

      // ПРОВЕРКА НА ЗАПРЕЩЕННЫЕ ТОВАРЫ
      const checkText = `${t} ${d} ${tg}`;
      const forbiddenWord = u.checkForbiddenText(checkText);
      if (forbiddenWord) {
        try {
          await u.sb('users?id=eq.' + me.id, {
            method: 'PATCH',
            body: {
              is_banned: true,
              ban_reason: 'Попытка публикации запрещенных товаров (' + forbiddenWord + ')'
            }
          });
        } catch (banErr) {}
        if (process.env.OWNER_TG_ID && process.env.BOT_TOKEN) {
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

      const payloads = [
        {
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
        },
        {
          user_id: me.id,
          seller_nick: me.nick,
          title: t,
          description: d,
          price: pr,
          contact: c,
          tag: tg,
          image_url: img
        },
        {
          user_id: me.id,
          seller_nick: me.nick,
          title: t,
          description: d,
          price: pr,
          contact: c,
          tag: tg
        }
      ];

      let item = null;
      let lastErr = null;
      for (const p of payloads) {
        try {
          const rows = await u.sb('market_items', {
            method: 'POST',
            prefer: 'return=representation',
            body: p
          });
          if (rows && rows[0]) {
            item = rows[0];
            break;
          }
        } catch (err) {
          lastErr = err;
        }
      }

      if (!item) {
        throw new Error(lastErr ? lastErr.message : 'Не удалось сохранить товар');
      }

      return res.json({ ok: true, item });
    } catch (e) {
      console.error('Market POST error:', e);
      return res.status(500).json({ error: e.message || 'Не удалось опубликовать товар' });
    }
  }

  // PATCH /api/market — фиксация просмотра или продажи (для статистики)
  if (req.method === 'PATCH') {
    try {
      const body = u.body(req);
      const { id, action, amount } = body;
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

      return res.status(400).json({ error: 'Неизвестное действие' });
    } catch (e) {
      console.error('Market PATCH error:', e);
      return res.status(500).json({ error: 'Ошибка обновления статистики товара' });
    }
  }

  // DELETE /api/market — удаление товара (автор или стафф)
  if (req.method === 'DELETE') {
    try {
      const me = await u.auth(req);
      if (!me) return res.status(401).json({ error: 'Не авторизован' });

      const body = u.body(req);
      const id = (req.query || {}).id || body.id;
      if (!/^[0-9a-f-]{36}$/.test(String(id))) return res.status(400).json({ error: 'Некорректный ID' });

      const existing = (await u.sb('market_items?id=eq.' + id + '&select=id,user_id'))[0];
      if (!existing) return res.status(404).json({ error: 'Товар не найден' });

      if (existing.user_id !== me.id && !u.STAFF.includes(me.role) && String(me.nick || '').toLowerCase() !== 'yariyya') {
        return res.status(403).json({ error: 'Нет прав на удаление' });
      }

      await u.sb('market_items?id=eq.' + id, { method: 'DELETE' });
      return res.json({ ok: true });
    } catch (e) {
      console.error('Market DELETE error:', e);
      return res.status(500).json({ error: 'Не удалось удалить товар' });
    }
  }

  return res.status(405).end();
};
