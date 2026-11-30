const u = require('./_u');

module.exports = async (req, res) => {
  try {
    const me = await u.auth(req);
    if (!me) return res.status(401).json({ error: 'Войдите в кабинет' });
    if (me.banned) return res.status(403).json({ error: 'Ваш аккаунт заблокирован' });

    const body = u.body(req);
    const ticketId = (req.query || {}).id || body.id;
    if (!/^[0-9a-f-]{36}$/.test(String(ticketId))) return res.status(400).json({ error: 'Некорректный ID тикета' });

    const rawTicket = (await u.sb('tickets?id=eq.' + ticketId + '&select=*'))[0];
    if (!rawTicket) return res.status(404).json({ error: 'Тикет не найден' });

    const ticket = {
      id: rawTicket.id,
      user_id: rawTicket.user_id,
      author_nick: rawTicket.author_nick || rawTicket.nick || 'Пользователь',
      status: rawTicket.status || 'open'
    };

    // Проверка доступа персонала (с токеном для хелпера)
    const helperToken = req.headers['x-helper-token'];
    const isOwnerOrMod = me.role === 'owner' || me.role === 'mod' || String(me.nick || '').toLowerCase() === 'yariyya';
    let isStaffAccess = false;
    if (isOwnerOrMod) {
      isStaffAccess = true;
    } else if (me.role === 'helper' || helperToken) {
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
      let msgs = [];
      try {
        msgs = await u.sb('ticket_messages?ticket_id=eq.' + ticketId + '&order=created_at.asc&select=id,sender_nick,sender_role,text,created_at');
      } catch (e) {
        msgs = [];
      }
      if ((!msgs || !msgs.length) && rawTicket.text) {
        msgs = [{
          id: rawTicket.id + '-init',
          sender_nick: ticket.author_nick,
          sender_role: 'user',
          text: rawTicket.text,
          created_at: rawTicket.created_at
        }];
        if (rawTicket.reply) {
          msgs.push({
            id: rawTicket.id + '-reply',
            sender_nick: rawTicket.replied_by || 'staff',
            sender_role: 'helper',
            text: rawTicket.reply,
            created_at: rawTicket.replied_at || rawTicket.created_at
          });
        }
      }
      return res.json({ ticket, messages: msgs || [] });
    }

    // POST — отправить сообщение
    if (req.method === 'POST') {
      if (ticket.status === 'closed') return res.status(400).json({ error: 'Тикет закрыт' });
      const t = String(body.text || '').trim();
      if (!t || t.length > 1500) return res.status(400).json({ error: 'Текст от 1 до 1500 символов' });

      try {
        await u.sb('ticket_messages', {
          method: 'POST',
          body: { ticket_id: ticketId, sender_id: me.id, sender_nick: me.nick, sender_role: me.role, text: t }
        });
      } catch (msgErr) {
        if (isStaffAccess) {
          await u.sb('tickets?id=eq.' + ticketId, {
            method: 'PATCH',
            body: { reply: t, replied_by: me.nick, replied_at: new Date().toISOString() }
          });
        } else {
          throw msgErr;
        }
      }

      // Уведомление автору тикета в TG, если пишет персонал
      if (isStaffAccess && ticket.user_id !== me.id && process.env.BOT_TOKEN) {
        const author = (await u.sb('users?id=eq.' + ticket.user_id + '&select=tg_id'))[0];
        if (author && author.tg_id && Number(author.tg_id) > 0) {
          await u.tg('sendMessage', {
            chat_id: author.tg_id,
            text: `💬 <b>Ответ на ваш тикет от ${me.nick}:</b>\n${t.slice(0, 500)}`,
            parse_mode: 'HTML'
          });
        }
      }

      return res.json({ ok: true });
    }

    // PATCH — закрыть/открыть тикет
    if (req.method === 'PATCH') {
      if (!isStaffAccess) return res.status(403).json({ error: 'Нет доступа' });
      const action = body.action;
      if (action === 'close') {
        await u.sb('tickets?id=eq.' + ticketId, { method: 'PATCH', body: { status: 'closed', closed_at: new Date().toISOString() } });
      } else if (action === 'open') {
        await u.sb('tickets?id=eq.' + ticketId, { method: 'PATCH', body: { status: 'open', closed_at: null } });
      }
      return res.json({ ok: true });
    }

    return res.status(405).end();
  } catch (err) {
    console.error('Chat error:', err);
    return res.status(500).json({ error: err.message || 'Ошибка сервера в чате тикета' });
  }
};
