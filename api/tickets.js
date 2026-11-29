const u = require('./_u');

module.exports = async (req, res) => {
  const me = await u.auth(req);
  if (!me) return res.status(401).json({ error: 'Войдите в кабинет' });
  if (me.banned) return res.status(403).json({ error: 'Ваш аккаунт заблокирован' });

  // GET — список тикетов
  if (req.method === 'GET') {
    const helperToken = req.headers['x-helper-token'];
    let canViewAll = false;

    if (me.role === 'owner' || me.role === 'mod') {
      canViewAll = true;
    } else if (me.role === 'helper') {
      // Для хелпера обязателен действующий токен
      const valid = await u.checkHelperToken(me.nick, helperToken);
      if (valid) canViewAll = true;
    }

    const mine = await u.sb('tickets?user_id=eq.' + me.id + '&order=created_at.desc&limit=100&select=id,author_nick,status,created_at');
    const all = canViewAll
      ? await u.sb('tickets?order=created_at.desc&limit=200&select=id,author_nick,status,created_at')
      : null;

    // Проверяем, не снят ли он с должности хелпера
    const isRevoked = await u.checkRevokedToken(me.nick);

    return res.json({ mine, all, canViewStaff: canViewAll, revoked: isRevoked });
  }

  // POST — создать тикет (первое сообщение)
  if (req.method === 'POST') {
    const t = String((req.body || {}).text || '').trim();
    if (!t || t.length > 1500) return res.status(400).json({ error: 'Текст от 1 до 1500 символов' });

    const ticket = (await u.sb('tickets', {
      method: 'POST', prefer: 'return=representation',
      body: { user_id: me.id, author_nick: me.nick }
    }))[0];

    await u.sb('ticket_messages', {
      method: 'POST',
      body: { ticket_id: ticket.id, sender_id: me.id, sender_nick: me.nick, sender_role: me.role, text: t }
    });

    // Уведомление владельцу в TG
    if (process.env.OWNER_TG_ID) {
      await u.tg('sendMessage', { chat_id: process.env.OWNER_TG_ID, text: '📩 <b>Новый тикет</b> от <b>' + me.nick + '</b>:\n' + t.slice(0, 500), parse_mode: 'HTML' });
    }
    return res.json({ ok: true, id: ticket.id });
  }

  res.status(405).end();
};
