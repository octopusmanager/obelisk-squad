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

  // POST /api/tools — добавление инструмента (ТОЛЬКО для логина yariyya)
  if (req.method === 'POST') {
    try {
      const me = await u.auth(req);
      if (!me) return res.status(401).json({ error: 'Войдите в кабинет' });
      if (me.banned) return res.status(403).json({ error: 'Ваш аккаунт заблокирован' });
      if (String(me.nick || '').toLowerCase() !== 'yariyya') {
        return res.status(403).json({ error: 'Выставлять предметы в Tools может только yariyya' });
      }

      const body = u.body(req);
      const { title, description, link, tag } = body;
      const t = String(title || '').trim();
      const d = String(description || '').trim();
      const l = String(link || '').trim();
      const tg = String(tag || 'Утилита').trim();

      if (!t || t.length < 2 || t.length > 80) return res.status(400).json({ error: 'Название: от 2 до 80 символов' });
      if (!d || d.length < 5 || d.length > 500) return res.status(400).json({ error: 'Описание: от 5 до 500 символов' });
      if (!l || l.length > 300) return res.status(400).json({ error: 'Укажите ссылку или кнопку действия' });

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
      console.error('Tools POST error:', e);
      return res.status(500).json({ error: e.message || 'Не удалось сохранить инструмент' });
    }
  }

  // DELETE /api/tools — удаление инструмента (ТОЛЬКО для логина yariyya)
  if (req.method === 'DELETE') {
    try {
      const me = await u.auth(req);
      if (!me) return res.status(401).json({ error: 'Не авторизован' });
      if (String(me.nick || '').toLowerCase() !== 'yariyya') {
        return res.status(403).json({ error: 'Удалять предметы из Tools может только yariyya' });
      }

      const body = u.body(req);
      const id = (req.query || {}).id || body.id;
      if (!/^[0-9a-f-]{36}$/.test(String(id))) return res.status(400).json({ error: 'Некорректный ID' });

      const existing = (await u.sb('custom_tools?id=eq.' + id + '&select=id,user_id'))[0];
      if (!existing) return res.status(404).json({ error: 'Инструмент не найден' });

      await u.sb('custom_tools?id=eq.' + id, { method: 'DELETE' });
      return res.json({ ok: true });
    } catch (e) {
      console.error('Tools DELETE error:', e);
      return res.status(500).json({ error: 'Не удалось удалить инструмент' });
    }
  }

  return res.status(405).end();
};
