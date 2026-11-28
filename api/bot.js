const u = require('./_u');
const OWNER = Number(process.env.OWNER_TG_ID);
const NICK = /^[a-z0-9_]{3,20}$/;
const ROLES = { helper: 'Хелпер', mod: 'Модератор', user: 'Человек', owner: 'Владелец' };
const say = (id, text, x) => u.tg('sendMessage', { chat_id: id, text, ...x });
const setState = (id, step, nick) => u.sb('bot_state?on_conflict=tg_id', { method: 'POST', prefer: 'resolution=merge-duplicates', body: { tg_id: id, step, nick } });

async function approve(r, role) {
  await u.sb('users?on_conflict=tg_id', { method: 'POST', prefer: 'resolution=merge-duplicates', body: { tg_id: r.tg_id, tg_username: r.tg_username, nick: r.nick, pass_hash: r.pass_hash, role, fail_count: 0, locked_until: null } });
  await u.sb('requests?id=eq.' + r.id, { method: 'PATCH', body: { status: 'approved' } });
}

async function onMessage(m) {
  if (m.chat.type !== 'private') return;
  const id = m.from.id, t = (m.text || '').trim();
  if (t === '/start') return say(id, 'Привет! Это бот Obelisk Squad.\n/register — подать заявку на аккаунт сайта\n/cancel — отмена');
  if (t === '/cancel') { await u.sb('bot_state?tg_id=eq.' + id, { method: 'DELETE' }); return say(id, 'Отменено.'); }
  if (t === '/register') { await setState(id, 'nick', null); return say(id, 'Придумай ник: 3–20 символов, латиница, цифры и _.'); }
  const s = (await u.sb('bot_state?tg_id=eq.' + id + '&select=*'))[0];
  if (!s) return say(id, 'Напиши /register, чтобы подать заявку.');
  if (s.step === 'nick') {
    const nick = t.toLowerCase();
    if (!NICK.test(nick)) return say(id, 'Ник: 3–20 символов, a-z, 0-9, _. Попробуй ещё раз.');
    const ex = (await u.sb('users?nick=eq.' + nick + '&select=tg_id'))[0];
    if (ex && Number(ex.tg_id) !== id) return say(id, 'Этот ник занят. Придумай другой.');
    await setState(id, 'pass', nick);
    return say(id, 'Теперь придумай пароль для сайта (8–64 символа). Я удалю твоё сообщение с паролем.');
  }
  if (s.step === 'pass') {
    if (t.length < 8 || t.length > 64 || t.startsWith('/')) return say(id, 'Пароль: от 8 до 64 символов. Попробуй ещё раз.');
    await u.tg('deleteMessage', { chat_id: id, message_id: m.message_id });
    await u.sb('bot_state?tg_id=eq.' + id, { method: 'DELETE' });
    await u.sb('requests?tg_id=eq.' + id + '&status=eq.pending', { method: 'PATCH', body: { status: 'replaced' } });
    const r = (await u.sb('requests', { method: 'POST', prefer: 'return=representation', body: { tg_id: id, tg_username: m.from.username || null, nick: s.nick, pass_hash: u.hashPw(t) } }))[0];
    if (id === OWNER) { await approve(r, 'owner'); return say(id, 'Готово, ты владелец. Входи на сайте с ником ' + s.nick + '.'); }
    const k = (role) => ({ text: ROLES[role], callback_data: 'ap:' + r.id + ':' + role });
    await say(OWNER, 'Новая заявка\nНик: ' + s.nick + '\nTelegram: ' + (m.from.username ? '@' + m.from.username : 'без username') + ' (id ' + id + ')\nВыбери роль:', { reply_markup: { inline_keyboard: [[k('helper'), k('mod'), k('user')], [{ text: 'Отклонить', callback_data: 'rj:' + r.id }]] } });
    return say(id, 'Заявка отправлена владельцу. Я напишу, когда её рассмотрят.');
  }
}

async function onCb(q) {
  await u.tg('answerCallbackQuery', { callback_query_id: q.id });
  if (q.from.id !== OWNER) return;
  const [a, rid, role] = (q.data || '').split(':');
  if (!/^[0-9a-f-]{36}$/.test(rid || '')) return;
  const ch = q.message.chat.id, mid = q.message.message_id;
  const edit = (text) => u.tg('editMessageText', { chat_id: ch, message_id: mid, text });
  const r = (await u.sb('requests?id=eq.' + rid + '&status=eq.pending&select=*'))[0];
  if (!r) return edit('Заявка уже обработана.');
  if (a === 'rj') {
    await u.sb('requests?id=eq.' + rid, { method: 'PATCH', body: { status: 'rejected' } });
    await edit('Заявка ' + r.nick + ': отклонена.');
    return say(r.tg_id, 'Запрос отклонён.');
  }
  if (a === 'ap' && ['helper', 'mod', 'user'].includes(role)) {
    try { await approve(r, role); } catch (e) { return edit('Не удалось принять: ник ' + r.nick + ' уже занят.'); }
    await edit('Заявка ' + r.nick + ': принята, роль — ' + ROLES[role] + '.');
    return say(r.tg_id, 'Запрос одобрен. Твоя роль: ' + ROLES[role] + '. Входи на сайте с ником ' + r.nick + ' и паролем, который ты задал.');
  }
}

module.exports = async (req, res) => {
  if (req.headers['x-telegram-bot-api-secret-token'] !== process.env.WEBHOOK_SECRET) return res.status(401).end();
  try {
    const b = req.body || {};
    if (b.message) await onMessage(b.message);
    else if (b.callback_query) await onCb(b.callback_query);
  } catch (e) { console.error(e); }
  res.status(200).end();
};
