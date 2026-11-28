const u = require('./_u');
module.exports = async (req, res) => {
  const me = await u.auth(req);
  if (!me) return res.status(401).json({ error: 'Войдите в кабинет' });
  if (req.method === 'GET') {
    const mine = await u.sb('tickets?user_id=eq.' + me.id + '&order=created_at.desc&limit=100&select=id,text,reply,created_at');
    const all = u.STAFF.includes(me.role) ? await u.sb('tickets?order=created_at.desc&limit=200&select=id,author_nick,text,reply,created_at') : null;
    return res.json({ mine, all });
  }
  if (req.method === 'POST') {
    const t = String((req.body || {}).text || '').trim();
    if (!t || t.length > 1500) return res.status(400).json({ error: 'Текст от 1 до 1500 символов' });
    await u.sb('tickets', { method: 'POST', body: { user_id: me.id, author_nick: me.nick, text: t } });
    await u.tg('sendMessage', { chat_id: process.env.OWNER_TG_ID, text: 'Новый тикет от ' + me.nick + ':\n' + t.slice(0, 500) });
    return res.json({ ok: true });
  }
  res.status(405).end();
};
