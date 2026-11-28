const u = require('./_u');
module.exports = async (req, res) => {
  if (req.method !== 'POST') return res.status(405).end();
  const me = await u.auth(req);
  if (!me || !u.STAFF.includes(me.role)) return res.status(403).json({ error: 'Нет доступа' });
  const { id, reply } = req.body || {};
  const t = String(reply || '').trim();
  if (!/^[0-9a-f-]{36}$/.test(String(id)) || !t || t.length > 1500) return res.status(400).json({ error: 'Некорректные данные' });
  const row = (await u.sb('tickets?id=eq.' + id, { method: 'PATCH', prefer: 'return=representation', body: { reply: t, replied_by: me.nick, replied_at: new Date().toISOString() } }))[0];
  if (row) {
    const a = (await u.sb('users?id=eq.' + row.user_id + '&select=tg_id'))[0];
    if (a) await u.tg('sendMessage', { chat_id: a.tg_id, text: 'Ответ на ваш тикет:\n' + t });
  }
  res.json({ ok: true });
};
