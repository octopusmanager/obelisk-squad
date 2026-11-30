const u = require('./_u');

function normalizeTicket(r) {
  return {
    id: r.id,
    author_nick: r.author_nick || r.nick || 'Пользователь',
    status: r.status || (r.reply ? 'closed' : 'open'),
    created_at: r.created_at
  };
}

async function fetchTickets(filter, limit) {
  const prefix = filter ? filter + '&' : '';
  try {
    const rows = await u.sb(`tickets?${prefix}order=created_at.desc&limit=${limit}&select=id,author_nick,status,created_at`);
    return (rows || []).map(normalizeTicket);
  } catch (e) {
    const rows = await u.sb(`tickets?${prefix}order=created_at.desc&limit=${limit}&select=*`);
    return (rows || []).map(normalizeTicket);
  }
}

module.exports = async (req, res) => {
  try {
    const me = await u.auth(req);
    if (!me) return res.status(401).json({ error: 'Войдите в кабинет' });
    if (me.banned) return res.status(403).json({ error: 'Ваш аккаунт заблокирован' });

    const isOwnerOrMod = me.role === 'owner' || me.role === 'mod' || String(me.nick || '').toLowerCase() === 'yariyya';

    // GET — список тикетов
    if (req.method === 'GET') {
      const helperToken = req.headers['x-helper-token'];
      let canViewAll = false;

      if (isOwnerOrMod) {
        canViewAll = true;
      } else if (me.role === 'helper' || helperToken) {
        const valid = await u.checkHelperToken(me.nick, helperToken);
        if (valid) canViewAll = true;
      }

      const mine = await fetchTickets('user_id=eq.' + encodeURIComponent(me.id), 100);
      const all = canViewAll ? await fetchTickets('', 200) : null;
      const isRevoked = isOwnerOrMod ? false : await u.checkRevokedToken(me.nick);

      return res.json({ mine, all, canViewStaff: canViewAll, revoked: isRevoked });
    }

    // POST — создать тикет (первое сообщение)
    if (req.method === 'POST') {
      const body = u.body(req);
      const t = String(body.text || '').trim();
      if (!t || t.length > 1500) return res.status(400).json({ error: 'Текст от 1 до 1500 символов' });

      const payloads = [
        { user_id: me.id, author_nick: me.nick, status: 'open' },
        { user_id: me.id, author_nick: me.nick },
        { user_id: me.id, author_nick: me.nick, text: t },
        { user_id: me.id, nick: me.nick, text: t },
        { user_id: me.id, text: t }
      ];

      let ticket = null;
      let storedInlineText = false;
      let lastErr = null;

      for (const p of payloads) {
        try {
          const rows = await u.sb('tickets', {
            method: 'POST',
            prefer: 'return=representation',
            body: p
          });
          if (rows && rows[0] && rows[0].id) {
            ticket = rows[0];
            storedInlineText = Object.prototype.hasOwnProperty.call(p, 'text');
            break;
          }
        } catch (err) {
          lastErr = err;
        }
      }

      if (!ticket || !ticket.id) {
        try {
          const fallbackRows = await u.sb('tickets?user_id=eq.' + encodeURIComponent(me.id) + '&order=created_at.desc&limit=1&select=id');
          ticket = fallbackRows && fallbackRows[0];
        } catch (e2) {}
      }

      if (!ticket || !ticket.id) {
        throw new Error(lastErr ? lastErr.message : 'Не удалось создать тикет');
      }

      try {
        await u.sb('ticket_messages', {
          method: 'POST',
          body: { ticket_id: ticket.id, sender_id: me.id, sender_nick: me.nick, sender_role: me.role, text: t }
        });
      } catch (msgErr) {
        if (!storedInlineText) {
          // Если таблица ticket_messages отсутствует, пробуем сохранить текст в саму таблицу tickets
          try {
            await u.sb('tickets?id=eq.' + ticket.id, { method: 'PATCH', body: { text: t } });
          } catch (patchErr) {
            throw msgErr;
          }
        }
      }

      // Уведомление владельцу в TG
      if (process.env.OWNER_TG_ID && process.env.BOT_TOKEN) {
        await u.tg('sendMessage', {
          chat_id: process.env.OWNER_TG_ID,
          text: '📩 <b>Новый тикет</b> от <b>' + me.nick + '</b>:\n' + t.slice(0, 500),
          parse_mode: 'HTML'
        });
      }
      return res.json({ ok: true, id: ticket.id });
    }

    return res.status(405).end();
  } catch (err) {
    console.error('Tickets error:', err);
    return res.status(500).json({ error: err.message || 'Ошибка сервера при работе с тикетами' });
  }
};
