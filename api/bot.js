const crypto = require('crypto');
const u = require('./_u');
const OWNER = Number(process.env.OWNER_TG_ID);
const NICK = /^[a-z0-9_]{3,20}$/;
const ROLES = { helper: 'Хелпер', mod: 'Модератор', user: 'Человек', owner: 'Владелец' };
const say = (id, text, x) => u.tg('sendMessage', { chat_id: id, text, parse_mode: 'HTML', ...x });
const setState = (id, step, nick) => u.sb('bot_state?on_conflict=tg_id', { method: 'POST', prefer: 'resolution=merge-duplicates', body: { tg_id: id, step, nick } });

async function approve(r, role) {
  await u.sb('users?on_conflict=tg_id', { method: 'POST', prefer: 'resolution=merge-duplicates', body: { tg_id: r.tg_id, tg_username: r.tg_username, nick: r.nick, pass_hash: r.pass_hash, role, fail_count: 0, locked_until: null } });
  await u.sb('requests?id=eq.' + r.id, { method: 'PATCH', body: { status: 'approved' } });
}

// Генерация короткого защищенного токена хелпера
function genToken() {
  return 'hlp_' + crypto.randomBytes(8).toString('hex');
}

async function onMessage(m) {
  if (m.chat.type !== 'private') return;
  const id = m.from.id;
  const t = (m.text || '').trim();

  // /start
  if (t === '/start') {
    let msg = '👋 <b>Привет! Это бот Obelisk Squad.</b>\n\n' +
      '📊 <b>Команды:</b>\n' +
      '/stats — статистика по вашим товарам на Маркете и заработок\n' +
      '/link <i>ваш_логин</i> — привязать Telegram к вашему аккаунту на сайте\n' +
      '/register — подать заявку на аккаунт через бота\n' +
      '/cancel — отмена действия';

    if (id === OWNER) {
      msg += '\n\n👑 <b>Команды владельца:</b>\n' +
        '/token <i>логин</i> — выдать токен хелпера для тикетов\n' +
        '/list — список всех хелперов и их токенов\n' +
        '/remove <i>логин</i> — снять с должности хелпера и отозвать токен';
    }
    return say(id, msg);
  }

  if (t === '/cancel') {
    await u.sb('bot_state?tg_id=eq.' + id, { method: 'DELETE' });
    return say(id, 'Отменено.');
  }

  // /link <login> — привязка Telegram к нику на сайте
  if (t.startsWith('/link')) {
    const parts = t.split(/\s+/);
    if (parts.length < 2) return say(id, 'Использование: <code>/link ваш_логин</code>');
    const nick = parts[1].toLowerCase().trim();
    const user = (await u.sb('users?nick=eq.' + encodeURIComponent(nick) + '&select=id,nick,tg_id'))[0];
    if (!user) return say(id, 'Пользователь с таким логином не найден на сайте.');
    await u.sb('users?id=eq.' + user.id, { method: 'PATCH', body: { tg_id: id, tg_username: m.from.username || null } });
    return say(id, `✅ Telegram успешно привязан к аккаунту <b>${user.nick}</b>! Теперь вы можете смотреть /stats.`);
  }

  // /stats — статистика товаров и заработка на маркете
  if (t === '/stats') {
    // Находим пользователя по tg_id
    const user = (await u.sb('users?tg_id=eq.' + id + '&select=id,nick'))[0];
    if (!user) {
      return say(id, '⚠️ Ваш Telegram еще не привязан к аккаунту сайта.\nНапишите: <code>/link ваш_логин</code>, чтобы бот мог загрузить вашу статистику.');
    }
    const items = await u.sb('market_items?user_id=eq.' + user.id + '&select=*');
    if (!items || !items.length) {
      return say(id, `📊 <b>Статистика продавца ${user.nick}:</b>\nУ вас пока нет активных товаров на Маркете.`);
    }

    let totalViews = 0;
    let totalSales = 0;
    let totalEarned = 0;
    let itemsText = '';

    items.forEach((it, idx) => {
      const views = Number(it.views_count || 0);
      const sales = Number(it.sales_count || 0);
      const earned = Number(it.total_earned || 0);
      totalViews += views;
      totalSales += sales;
      totalEarned += earned;
      itemsText += `\n${idx + 1}. <b>${it.title}</b>\n   💰 Цена: ${it.price}\n   👁 Просмотры: ${views} | 📦 Продажи: ${sales} | 💵 Заработано: ${earned} ₽\n`;
    });

    const report = `📈 <b>Статистика Маркета (${user.nick}):</b>\n` +
      `━━━━━━━━━━━━━━━━━━━\n` +
      `📦 Всего товаров: <b>${items.length}</b>\n` +
      `👁 Общих просмотров: <b>${totalViews}</b>\n` +
      `🤝 Продаж: <b>${totalSales}</b>\n` +
      `💰 Всего заработано: <b>${totalEarned} ₽</b>\n` +
      `━━━━━━━━━━━━━━━━━━━\n` +
      `<b>Товары:</b>${itemsText}\n` +
      `<i>(Внимание: переписка с покупателями ведется на сайте или по указанным вами контактам)</i>`;

    return say(id, report);
  }

  // --- КОМАНДЫ ТОЛЬКО ДЛЯ OWNER ---
  if (t.startsWith('/token')) {
    if (id !== OWNER) return say(id, '⛔ У вас нет доступа к этой команде.');
    const parts = t.split(/\s+/);
    if (parts.length < 2) return say(id, 'Использование: <code>/token логин</code>');
    const nick = parts[1].toLowerCase().trim();

    const user = (await u.sb('users?nick=eq.' + encodeURIComponent(nick) + '&select=id,nick,role'))[0];
    if (!user) return say(id, `❌ Пользователь <b>${nick}</b> не найден на сайте.`);

    const token = genToken();
    // Деактивируем старые токены этого хелпера
    await u.sb('helper_tokens?nick=eq.' + encodeURIComponent(nick), { method: 'PATCH', body: { is_active: false } });
    // Создаем новый токен
    await u.sb('helper_tokens', {
      method: 'POST',
      body: { nick, token, is_active: true, revoked: false }
    });
    // Выдаем или подтверждаем роль helper
    if (user.role === 'user') {
      await u.sb('users?id=eq.' + user.id, { method: 'PATCH', body: { role: 'helper' } });
    }

    return say(id, `🔑 <b>Токен хелпера для ${nick}:</b>\n<code>${token}</code>\n\nПередайте этот токен пользователю. При входе во вкладку «Тикеты» ему потребуется ввести этот токен, чтобы просматривать тикеты и отвечать на них.`);
  }

  if (t === '/list') {
    if (id !== OWNER) return say(id, '⛔ У вас нет доступа к этой команде.');
    const tokens = await u.sb('helper_tokens?order=created_at.desc&limit=50&select=*');
    if (!tokens || !tokens.length) return say(id, 'Список токенов хелперов пуст.');

    let text = '📋 <b>Список хелперов и токенов:</b>\n\n';
    tokens.forEach((tk) => {
      const status = tk.revoked ? '❌ Отозван (Снят)' : (tk.is_active ? '✅ Активен' : '⚠️ Устарел');
      text += `👤 <b>${tk.nick}</b>: <code>${tk.token}</code> [${status}]\n`;
    });
    return say(id, text);
  }

  if (t.startsWith('/remove')) {
    if (id !== OWNER) return say(id, '⛔ У вас нет доступа к этой команде.');
    const parts = t.split(/\s+/);
    if (parts.length < 2) return say(id, 'Использование: <code>/remove логин</code>');
    const nick = parts[1].toLowerCase().trim();

    // Отзываем все токены
    await u.sb('helper_tokens?nick=eq.' + encodeURIComponent(nick), {
      method: 'PATCH',
      body: { is_active: false, revoked: true, revoked_at: new Date().toISOString() }
    });
    // Снимаем роль на 'user'
    await u.sb('users?nick=eq.' + encodeURIComponent(nick), {
      method: 'PATCH',
      body: { role: 'user' }
    });

    return say(id, `🚫 Токен пользователя <b>${nick}</b> аннулирован. Пользователь снят с должности хелпера. При попытке зайти на сайте будет показано уведомление.`);
  }

  // --- Регистрация через бота ---
  if (t === '/register') {
    await setState(id, 'nick', null);
    return say(id, 'Придумай ник: 3–20 символов, латиница, цифры и _.');
  }

  const s = (await u.sb('bot_state?tg_id=eq.' + id + '&select=*'))[0];
  if (!s) return;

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
    if (id === OWNER) {
      await approve(r, 'owner');
      return say(id, 'Готово, ты владелец. Входи на сайте с ником ' + s.nick + '.');
    }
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
