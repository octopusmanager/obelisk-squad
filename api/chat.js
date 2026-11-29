const u = require('./_u');

module.exports = async (req, res) => {
  const me = await u.auth(req);
  if (!me) return res.status(401).json({ error: 'Войдите в кабинет' });
  if (me.banned) return res.status(403).json({ error: 'Ваш аккаунт заблокирован' });

  const ticketId = (req.query || {}).id || (req.body || {}).id;
  if (!/^[0-9a-f-]{36}$/.test(String(ticketId))) return res.status(400).json({ error: 'Некорректный ID тикета' });

  const ticket = (await u.sb('tickets?id=eq.' + ticketId + '&select=id,user_id,author_nick,status'))[0];
  if (!ticket) return res.status(404).json({ error: 'Тикет не найден' });

  // Проверка доступа персонала (с токеном для хелпера)
  const helperToken = req.headers['x-helper-token'];
  let isStaffAccess = false;
  if (me.role === 'owner' || me.role === 'mod') {
    isStaffAccess = true;
  } else if (me.role === 'helper') {
    isStaffAccess = await u.checkHelperToken(me.nick, helperToken);
  }

  if (ticket.user_id !== me.id && !isStaffAccess) {
    const isRevoked = await u.checkRevokedToken(me.nick);
    if (isRevoked) {
      return res.status(403).json({ error: 'Вы сняты с должности хелпера.' });
    }
    return res.status(403).json({ error: 'Для доступа к чужим тикетам введите токен хелпера.' });
  }

  // GET — получить все сообщения в тикете
  if (req.method === 'GET') {
    const msgs = await u.sb('ticket_messages?ticket_id=eq.' + ticketId + '&order=created_at.asc&select=id,sender_nick,sender_role,text,created_at');
    return res.json({ ticket, messages: msgs });
  }

  // POST — отправить сообщение
  if (req.method === 'POST') {
    if (ticket.status === 'closed') return res.status(400).json({ error: 'Тикет закрыт' });
    const t = String((req.body || {}).text || '').trim();
    if (!t || t.length > 1500) return res.status(400).json({ error: 'Текст от 1 до 1500 символов' });

    await u.sb('ticket_messages', {
      method: 'POST',
      body: { ticket_id: ticketId, sender_id: me.id, sender_nick: me.nick, sender_role: me.role, text: t }
    });

    // Уведомление автору тикета в TG, если пишет персонал
    if (isStaffAccess && ticket.user_id !== me.id) {
      const author = (await u.sb('users?id=eq.' + ticket.user_id + '&select=tg_id'))[0];
      if (author && author.tg_id) {
        await u.tg('sendMessage', { chat_id: author.tg_id, text: `💬 <b>Ответ на ваш тикет от ${me.nick}:</b>\n${t.slice(0, 500)}`, parse_mode: 'HTML' });
      }
    }

    return res.json({ ok: true });
  }

  // PATCH — закрыть/открыть тикет
  if (req.method === 'PATCH') {
    if (!isStaffAccess) return res.status(403).json({ error: 'Нет доступа' });
    const action = (req.body || {}).action;
    if (action === 'close') {
      await u.sb('tickets?id=eq.' + ticketId, { method: 'PATCH', body: { status: 'closed', closed_at: new Date().toISOString() } });
    } else if (action === 'open') {
      await u.sb('tickets?id=eq.' + ticketId, { method: 'PATCH', body: { status: 'open', closed_at: null } });
    }
    return res.json({ ok: true });
  }

  res.status(405).end();
};
