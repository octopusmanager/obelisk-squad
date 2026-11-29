const u = require('./_u');

module.exports = async (req, res) => {
  // GET /api/tools — список инструментов
  if (req.method === 'GET') {
    try {
      const items = await u.sb('custom_tools?order=created_at.desc&limit=100&select=*');
      return res.json({ items: items || [] });
    } catch (e) {
      return res.status(500).json({ error: 'Ошибка загрузки инструментов' });
    }
  }

  // POST /api/tools — добавление инструмента (нужна авторизация)
  if (req.method === 'POST') {
    const me = await u.auth(req);
    if (!me) return res.status(401).json({ error: 'Войдите в кабинет, чтобы добавить инструмент' });

    const { title, description, link, tag } = req.body || {};
    const t = String(title || '').trim();
    const d = String(description || '').trim();
    const l = String(link || '').trim();
    const tg = String(tag || 'Утилита').trim();

    if (!t || t.length < 2 || t.length > 80) return res.status(400).json({ error: 'Название: от 2 до 80 символов' });
    if (!d || d.length < 5 || d.length > 500) return res.status(400).json({ error: 'Описание: от 5 до 500 символов' });
    if (!l || l.length > 300) return res.status(400).json({ error: 'Укажите ссылку или кнопку действия' });

    try {
      const item = (await u.sb('custom_tools', {
        method: 'POST',
        prefer: 'return=representation',
        body: {
          user_id: me.id,
          author_nick: me.nick,
          title: t,
          description: d,
          link: l,
          tag: tg
        }
      }))[0];
      return res.json({ ok: true, item });
    } catch (e) {
      return res.status(500).json({ error: 'Не удалось сохранить инструмент' });
    }
  }

  // DELETE /api/tools — удаление инструмента (автор или стафф)
  if (req.method === 'DELETE') {
    const me = await u.auth(req);
    if (!me) return res.status(401).json({ error: 'Не авторизован' });

    const id = (req.query || {}).id || (req.body || {}).id;
    if (!/^[0-9a-f-]{36}$/.test(String(id))) return res.status(400).json({ error: 'Некорректный ID' });

    const existing = (await u.sb('custom_tools?id=eq.' + id + '&select=id,user_id'))[0];
    if (!existing) return res.status(404).json({ error: 'Инструмент не найден' });

    if (existing.user_id !== me.id && !u.STAFF.includes(me.role)) {
      return res.status(403).json({ error: 'Нет прав на удаление' });
    }

    await u.sb('custom_tools?id=eq.' + id, { method: 'DELETE' });
    return res.json({ ok: true });
  }

  res.status(405).end();
};
