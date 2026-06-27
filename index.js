// ============================================================
// DAVOMAT TIZIMI — TELEGRAM BOT
// Railway.app da ishlaydi
// ============================================================
require('dotenv').config();

const { Telegraf, Markup } = require('telegraf');
const express = require('express');
const cron = require('node-cron');
const fb = require('./firebase');

const BOT_TOKEN = process.env.BOT_TOKEN;
const MINI_APP_URL = process.env.MINI_APP_URL || 'https://example.github.io/davomat';
const ADMIN_TG_ID = process.env.ADMIN_TELEGRAM_ID;
const PORT = process.env.PORT || 3000;
const WEBHOOK_URL = process.env.WEBHOOK_URL;

if (!BOT_TOKEN) {
  console.error('❌ BOT_TOKEN topilmadi! .env faylini tekshiring.');
  process.exit(1);
}

const bot = new Telegraf(BOT_TOKEN);
fb.initFirebase();

// ============================================================
// YORDAMCHI FUNKSIYALAR
// ============================================================

function escMd(text) {
  return String(text || '').replace(/[_*[\]()~`>#+\-=|{}.!]/g, '\\$&');
}

function fmtNum(n) {
  return String(n || 0);
}

// Asosiy menyu tugmalari
function mainMenu(user) {
  const isAdmin = ['admin', 'admin2', 'supervisor'].includes(user?.role);
  const isMasUl = user?.role === 'mas_ul';

  const buttons = [];

  if (isAdmin || isMasUl) {
    buttons.push([
      Markup.button.webApp('📝 Davomat kiritish', MINI_APP_URL),
    ]);
  }

  if (isAdmin) {
    buttons.push([
      Markup.button.callback('📊 Bugungi jamlanma', 'jamlanma'),
      Markup.button.callback('🕗 08:36 Xisoboti', 'xisobot_0836'),
    ]);
    buttons.push([
      Markup.button.webApp('📈 Hisobotlar', MINI_APP_URL + '#hisobot'),
      Markup.button.webApp('🏆 Reyting', MINI_APP_URL + '#reyting'),
    ]);
  }

  if (isMasUl) {
    buttons.push([
      Markup.button.callback('📊 Bugungi holat', 'masul_holat'),
    ]);
  }

  buttons.push([
    Markup.button.webApp('🖥 To\'liq ilova', MINI_APP_URL),
  ]);

  return Markup.inlineKeyboard(buttons);
}

// ============================================================
// /START KOMANDASI
// ============================================================
bot.command('start', async (ctx) => {
  const telegramId = ctx.from.id;
  const username = ctx.from.username || ctx.from.first_name;

  try {
    const user = await fb.findUserByTelegramId(telegramId);

    if (user) {
      const roleMap = {
        admin: "To'liq Admin 🔐",
        admin2: 'Hisobot Admin 📊',
        supervisor: 'Nazoratchi 👁',
        mas_ul: "Mas'ul xodim 📝"
      };
      await ctx.reply(
        `✅ *Xush kelibsiz, ${escMd(user.name)}\\!*\n\n` +
        `Rol: ${escMd(roleMap[user.role] || user.role)}\n` +
        `Tizimga muvaffaqiyatli kirdingiz\\.`,
        {
          parse_mode: 'MarkdownV2',
          ...mainMenu(user)
        }
      );
    } else {
      // Yangi foydalanuvchi — login so'raladi
      await ctx.reply(
        `👋 *Davomat Tizimiga xush kelibsiz\\!*\n\n` +
        `Telegram akkauntingiz tizimda topilmadi\\.\n\n` +
        `Tizimga kirish uchun login va parolingizni yuboring:\n` +
        `\`login parol\`\n\n` +
        `_Masalan: \`ua\\_a 1234\`_`,
        { parse_mode: 'MarkdownV2' }
      );

      // Foydalanuvchini kutish holatiga qo'yamiz
      ctx.session = ctx.session || {};
      pendingLogin.set(telegramId, true);
    }
  } catch (e) {
    console.error('/start error:', e);
    await ctx.reply('❌ Xatolik yuz berdi. Iltimos qaytadan urinib ko\'ring.');
  }
});

// ============================================================
// LOGIN JARAYONI (matn orqali)
// ============================================================
const pendingLogin = new Map(); // telegramId -> true

bot.on('text', async (ctx) => {
  const telegramId = ctx.from.id;
  const text = ctx.message.text.trim();

  // Komanda bo'lsa o'tkazib yuborish
  if (text.startsWith('/')) return;

  // Login kutilmoqdami?
  if (pendingLogin.get(telegramId)) {
    const parts = text.split(/\s+/);
    if (parts.length < 2) {
      return ctx.reply('❌ Format: `login parol` (bo\'sh joy bilan)\n\nMasalan: `ua_a 1234`', { parse_mode: 'Markdown' });
    }

    const [login, password] = parts;

    try {
      const users = await fb.getUsers();
      const user = users.find(u => u.login === login && u.password === password);

      if (!user) {
        return ctx.reply('❌ Login yoki parol xato\\! Qaytadan urinib ko\'ring:', { parse_mode: 'MarkdownV2' });
      }

      // Telegram ID ni bog'lash
      const ok = await fb.linkTelegramId(user.id, telegramId, ctx.from.username);
      pendingLogin.delete(telegramId);

      if (ok) {
        const roleMap = {
          admin: "To'liq Admin 🔐",
          admin2: 'Hisobot Admin 📊',
          supervisor: 'Nazoratchi 👁',
          mas_ul: "Mas'ul xodim 📝"
        };
        await ctx.reply(
          `✅ *Muvaffaqiyatli ulandi\\!*\n\n` +
          `👤 ${escMd(user.name)}\n` +
          `🎭 ${escMd(roleMap[user.role] || user.role)}\n\n` +
          `Endi Telegram akkauntingiz tizim bilan bog'landi\\.\n` +
          `Keyingi safar /start bosganingizda avtomatik kirasiz\\.`,
          { parse_mode: 'MarkdownV2', ...mainMenu(user) }
        );
      } else {
        await ctx.reply('❌ Ma\'lumot bazasiga yozishda xato. Admin bilan bog\'laning.');
      }
    } catch (e) {
      console.error('Login error:', e);
      await ctx.reply('❌ Server xatosi. Keyinroq urinib ko\'ring.');
    }
    return;
  }
});

// ============================================================
// /MENU — asosiy menyu
// ============================================================
bot.command('menu', async (ctx) => {
  const user = await fb.findUserByTelegramId(ctx.from.id);
  if (!user) return ctx.reply('❌ Avval /start bilan kiring');

  await ctx.reply('📋 Asosiy menyu:', mainMenu(user));
});

// ============================================================
// JAMLANMA CALLBACK
// ============================================================
bot.action('jamlanma', async (ctx) => {
  await ctx.answerCbQuery('📊 Yuklanmoqda...');
  const user = await fb.findUserByTelegramId(ctx.from.id);
  if (!user) return ctx.reply('❌ Avval /start bilan kiring');

  try {
    // View scope bo'yicha filter
    const bolimFilter = ['admin', 'admin2'].includes(user.role) ? null : user.bolim;
    const smenaFilter = user.role === 'mas_ul' ? user.smena : null;

    const stats = await fb.calcBugunJamlanma(bolimFilter, smenaFilter);
    const today = fb.todayStr();
    const d = new Date(today + 'T12:00:00');
    const kunlar = ['Yakshanba','Dushanba','Seshanba','Chorshanba','Payshanba','Juma','Shanba'];
    const oylar = ['Yanvar','Fevral','Mart','Aprel','May','Iyun','Iyul','Avgust','Sentabr','Oktabr','Noyabr','Dekabr'];
    const dateStr = `${kunlar[d.getDay()]}, ${d.getDate()} ${oylar[d.getMonth()]} ${d.getFullYear()}`;

    const pct = stats.jami ? Math.round(stats.keldi / stats.jami * 100) : 0;
    const bar = '█'.repeat(Math.floor(pct / 10)) + '░'.repeat(10 - Math.floor(pct / 10));

    let msg = `📊 *BUGUNGI JAMLANMA*\n`;
    msg += `📅 ${escMd(dateStr)}\n\n`;
    msg += `${escMd(bar)} ${pct}%\n\n`;
    msg += `👥 Jami ro'yhatda: *${stats.jami}*\n`;
    msg += `✅ Keldi: *${stats.keldi}*\n`;
    msg += `⏰ Kechikdi: *${stats.kech}*\n`;
    msg += `❌ Kelmadi: *${stats.yoq}*\n`;
    msg += `🚶 Erta ketdi: *${stats.erta}*\n`;
    msg += `📦 Bo'sh o'rin: *${stats.bosh}*\n`;
    msg += `🔄 Yordamchi: *${stats.yordam}*\n`;

    // Bo'limlar bo'yicha
    if (Object.keys(stats.bolimStats).length > 0) {
      msg += `\n*BO'LIMLAR:*\n`;
      for (const [id, s] of Object.entries(stats.bolimStats)) {
        const bPct = s.jami ? Math.round(s.keldi / s.jami * 100) : 0;
        msg += `  ${escMd(id)}: ✅${s.keldi} ⏰${s.kech} ❌${s.yoq} \\(${bPct}%\\)\n`;
      }
    }

    // Kelmaganlar (max 10)
    if (stats.kelmaganlar.length > 0) {
      msg += `\n*❌ KELMAGANLAR \\(${stats.kelmaganlar.length}\\):*\n`;
      stats.kelmaganlar.slice(0, 10).forEach(e => {
        msg += `  • ${escMd(e.ism)} \\[${escMd(e.sabab)}\\]\n`;
      });
      if (stats.kelmaganlar.length > 10) {
        msg += `  _\\.\\.\\. va yana ${stats.kelmaganlar.length - 10} nafar_\n`;
      }
    }

    await ctx.editMessageText(msg, {
      parse_mode: 'MarkdownV2',
      reply_markup: Markup.inlineKeyboard([
        [Markup.button.callback('🔄 Yangilash', 'jamlanma')],
        [Markup.button.webApp('📊 Batafsil', MINI_APP_URL)]
      ]).reply_markup
    });
  } catch (e) {
    console.error('jamlanma error:', e);
    await ctx.reply('❌ Ma\'lumot yuklanmadi.');
  }
});

// ============================================================
// 08:36 XISOBOTI CALLBACK
// ============================================================
bot.action('xisobot_0836', async (ctx) => {
  await ctx.answerCbQuery('🕗 Yuklanmoqda...');

  try {
    const rep = await fb.calc0836Data();
    let msg = `🕗 *08:36 SMENA XISOBOTI*\n\n`;

    // Kunduzgi
    msg += `☀️ *KUNDUZGI SMENA \\(bugun\\):*\n`;
    if (rep.kunduzi.length === 0) {
      msg += `  _Kiritilmagan_\n`;
    } else {
      for (const item of rep.kunduzi) {
        const pct = item.jami ? Math.round(item.keldi / item.jami * 100) : 0;
        msg += `\n*${escMd(item.bolimNom)} / ${escMd(item.smena)} smena*\n`;
        msg += `  ✅ Keldi: ${item.keldi}  ⏰ Kech: ${item.kech}  ❌ Yoq: ${item.yoq}  🚶 Erta: ${item.erta}\n`;
        msg += `  📊 Davomat: ${pct}%\n`;
        if (item.kelmaganlar.length > 0) {
          msg += `  ❌ ${escMd(item.kelmaganlar.slice(0,5).join(', '))}`;
          if (item.kelmaganlar.length > 5) msg += ` _va yana ${item.kelmaganlar.length-5}_`;
          msg += `\n`;
        }
      }
    }

    // Tungi
    msg += `\n🌙 *TUNGI SMENA \\(kecha\\):*\n`;
    if (rep.tungi.length === 0) {
      msg += `  _Kiritilmagan_\n`;
    } else {
      for (const item of rep.tungi) {
        const pct = item.jami ? Math.round(item.keldi / item.jami * 100) : 0;
        msg += `\n*${escMd(item.bolimNom)} / ${escMd(item.smena)} smena*\n`;
        msg += `  ✅ Keldi: ${item.keldi}  ⏰ Kech: ${item.kech}  ❌ Yoq: ${item.yoq}\n`;
        msg += `  📊 Davomat: ${pct}%\n`;
        if (item.kelmaganlar.length > 0) {
          msg += `  ❌ ${escMd(item.kelmaganlar.slice(0,5).join(', '))}`;
          if (item.kelmaganlar.length > 5) msg += ` _va yana ${item.kelmaganlar.length-5}_`;
          msg += `\n`;
        }
      }
    }

    await ctx.editMessageText(msg, {
      parse_mode: 'MarkdownV2',
      reply_markup: Markup.inlineKeyboard([
        [Markup.button.callback('🔄 Yangilash', 'xisobot_0836')],
        [Markup.button.webApp('📊 To\'liq ko\'rish', MINI_APP_URL)]
      ]).reply_markup
    });
  } catch (e) {
    console.error('0836 error:', e);
    await ctx.reply('❌ Yuklanmadi.');
  }
});

// ============================================================
// MAS'UL HOLAT (o'z bo'limi)
// ============================================================
bot.action('masul_holat', async (ctx) => {
  await ctx.answerCbQuery('📊 Yuklanmoqda...');
  const user = await fb.findUserByTelegramId(ctx.from.id);
  if (!user || user.role !== 'mas_ul') return ctx.reply('❌ Ruxsat yo\'q');

  try {
    const stats = await fb.calcBugunJamlanma(user.bolim, user.smena);
    const pct = stats.jami ? Math.round(stats.keldi / stats.jami * 100) : 0;

    let msg = `📊 *${escMd(user.bolim)} — ${escMd(user.smena)} SMENA*\n\n`;
    msg += `👥 Jami: *${stats.jami}*\n`;
    msg += `✅ Keldi: *${stats.keldi}*\n`;
    msg += `⏰ Kechikdi: *${stats.kech}*\n`;
    msg += `❌ Kelmadi: *${stats.yoq}*\n`;
    msg += `📊 Davomat: *${pct}%*\n`;

    await ctx.editMessageText(msg, {
      parse_mode: 'MarkdownV2',
      reply_markup: Markup.inlineKeyboard([
        [Markup.button.webApp('📝 Davomat kiritish', MINI_APP_URL)],
        [Markup.button.callback('🔄 Yangilash', 'masul_holat')],
      ]).reply_markup
    });
  } catch (e) {
    await ctx.reply('❌ Xato yuz berdi.');
  }
});

// ============================================================
// /HISOBOT KOMANDASI
// ============================================================
bot.command('hisobot', async (ctx) => {
  const user = await fb.findUserByTelegramId(ctx.from.id);
  if (!user) return ctx.reply('❌ Avval /start bilan kiring');
  if (!['admin','admin2','supervisor'].includes(user.role)) {
    return ctx.reply('❌ Hisobot ko\'rishga ruxsatingiz yo\'q');
  }

  await ctx.reply('📈 *Hisobot turi:*', {
    parse_mode: 'MarkdownV2',
    ...Markup.inlineKeyboard([
      [Markup.button.callback('📊 Jamlanma (bugun)', 'jamlanma')],
      [Markup.button.callback('🕗 08:36 Xisoboti', 'xisobot_0836')],
      [Markup.button.webApp('📈 To\'liq hisobot', MINI_APP_URL + '#hisobot')],
    ])
  });
});

// ============================================================
// /YORDAM KOMANDASI
// ============================================================
bot.command('yordam', async (ctx) => {
  await ctx.reply(
    `📋 *DAVOMAT TIZIMI — YORDAM*\n\n` +
    `*Komandalar:*\n` +
    `/start — Tizimga kirish\n` +
    `/menu — Asosiy menyu\n` +
    `/hisobot — Hisobotlar\n` +
    `/0836 — 08:36 xisoboti\n` +
    `/jamlanma — Bugungi jamlanma\n` +
    `/yordam — Ushbu yordam\n\n` +
    `*Muammo bo'lsa:* Admin bilan bog'laning`,
    { parse_mode: 'Markdown' }
  );
});

bot.command('0836', async (ctx) => {
  const user = await fb.findUserByTelegramId(ctx.from.id);
  if (!user) return ctx.reply('❌ Avval /start bilan kiring');
  await ctx.reply('🕗 Yuklanmoqda...', Markup.inlineKeyboard([[Markup.button.callback('🕗 08:36 Xisoboti', 'xisobot_0836')]]));
  // Trigger the action
  ctx.callbackQuery = { data: 'xisobot_0836', message: ctx.message };
});

bot.command('jamlanma', async (ctx) => {
  const user = await fb.findUserByTelegramId(ctx.from.id);
  if (!user) return ctx.reply('❌ Avval /start bilan kiring');
  const msg = await ctx.reply('📊 Yuklanmoqda...');
  // Inline action ni ishga tushirish
  const stats = await fb.calcBugunJamlanma(
    ['admin','admin2'].includes(user.role) ? null : user.bolim,
    user.role === 'mas_ul' ? user.smena : null
  );
  const pct = stats.jami ? Math.round(stats.keldi / stats.jami * 100) : 0;
  const bar = '█'.repeat(Math.floor(pct / 10)) + '░'.repeat(10 - Math.floor(pct / 10));
  await ctx.telegram.editMessageText(
    msg.chat.id, msg.message_id, undefined,
    `📊 *BUGUNGI JAMLANMA*\n\n${escMd(bar)} ${pct}%\n\n✅ Keldi: *${stats.keldi}*  ❌ Kelmadi: *${stats.yoq}*  ⏰ Kech: *${stats.kech}*\n👥 Jami: *${stats.jami}*`,
    {
      parse_mode: 'MarkdownV2',
      reply_markup: Markup.inlineKeyboard([
        [Markup.button.callback('🔄 Yangilash', 'jamlanma')],
        [Markup.button.webApp('📊 Batafsil', MINI_APP_URL)]
      ]).reply_markup
    }
  );
});

// ============================================================
// NOTIFY ENDPOINT (Mini App dan davomat saqlanganda)
// ============================================================
const app = express();
app.use(express.json());

app.post('/notify', async (req, res) => {
  try {
    const { type, data } = req.body;

    if (type === 'davomat_saved') {
      // Supervisorga xabar yuborish
      const users = await fb.getUsers();
      const supervisors = users.filter(u =>
        ['admin', 'supervisor'].includes(u.role) && u.telegram_id
      );

      const msg =
        `📝 *Davomat kiritildi\\!*\n\n` +
        `🏭 Bo'lim: *${escMd(data.bolim)}* \\/ *${escMd(data.smena)}* smena\n` +
        `📅 Sana: ${escMd(data.date)}\n` +
        `👤 Kiritdi: ${escMd(data.kiritgan)}`;

      for (const sup of supervisors) {
        try {
          await bot.telegram.sendMessage(sup.telegram_id, msg, { parse_mode: 'MarkdownV2' });
        } catch(e) { /* ignore individual send errors */ }
      }
    }

    res.json({ ok: true });
  } catch (e) {
    console.error('notify error:', e);
    res.status(500).json({ ok: false });
  }
});

// Health check
app.get('/health', (req, res) => res.json({ ok: true, time: new Date().toISOString() }));

// ============================================================
// AVTOMATIK HISOBOT — har kuni soat 08:36
// ============================================================
cron.schedule('36 8 * * *', async () => {
  console.log('[CRON] 08:36 avtomatik hisobot yuborilmoqda...');
  try {
    const rep = await fb.calc0836Data();
    const users = await fb.getUsers();
    const admins = users.filter(u => ['admin', 'admin2', 'supervisor'].includes(u.role) && u.telegram_id);

    let msg = `🕗 *08:36 AVTOMATIK XISOBOT*\n📅 ${escMd(fb.todayStr())}\n\n`;

    let totalKeldi = 0, totalYoq = 0, totalJami = 0;
    const allItems = [...rep.kunduzi, ...rep.tungi];
    allItems.forEach(i => { totalKeldi += i.keldi; totalYoq += i.yoq; totalJami += i.jami; });

    const totalPct = totalJami ? Math.round(totalKeldi / totalJami * 100) : 0;
    msg += `📊 Umumiy davomat: *${totalPct}%*\n`;
    msg += `✅ Keldi: *${totalKeldi}*  ❌ Kelmadi: *${totalYoq}*  👥 Jami: *${totalJami}*\n\n`;

    if (rep.kunduzi.length > 0) {
      msg += `☀️ *Kunduzgi smenalar:*\n`;
      rep.kunduzi.forEach(i => {
        const p = i.jami ? Math.round(i.keldi/i.jami*100) : 0;
        msg += `  ${escMd(i.bolim)}/${escMd(i.smena)}: ✅${i.keldi} ❌${i.yoq} \\(${p}%\\)\n`;
      });
    }

    for (const admin of admins) {
      try {
        await bot.telegram.sendMessage(admin.telegram_id, msg, {
          parse_mode: 'MarkdownV2',
          reply_markup: Markup.inlineKeyboard([
            [Markup.button.callback('📊 Batafsil', 'xisobot_0836')],
            [Markup.button.webApp('🖥 Ilovani ochish', MINI_APP_URL)]
          ]).reply_markup
        });
      } catch(e) { console.error('cron send error:', e.message); }
    }
  } catch (e) {
    console.error('[CRON] 08:36 error:', e);
  }
}, { timezone: 'Asia/Tashkent' });

// Kechki (tungi smena) — soat 20:40
cron.schedule('40 20 * * *', async () => {
  console.log('[CRON] 20:40 tungi smena tekshiruvi...');
  try {
    const stats = await fb.calcBugunJamlanma();
    const users = await fb.getUsers();
    const admins = users.filter(u => ['admin', 'supervisor'].includes(u.role) && u.telegram_id);

    const pct = stats.jami ? Math.round(stats.keldi / stats.jami * 100) : 0;
    const msg =
      `🌙 *Tungi smena davomati*\n\n` +
      `📊 Davomat: *${pct}%*\n` +
      `✅ Keldi: *${stats.keldi}*  ❌ Kelmadi: *${stats.yoq}*\n` +
      `👥 Jami: *${stats.jami}*`;

    for (const admin of admins) {
      try {
        await bot.telegram.sendMessage(admin.telegram_id, msg, { parse_mode: 'MarkdownV2' });
      } catch(e) {}
    }
  } catch (e) {
    console.error('[CRON] 20:40 error:', e);
  }
}, { timezone: 'Asia/Tashkent' });

// ============================================================
// BOT ISHGA TUSHIRISH
// ============================================================
async function startBot() {
  try {
    const botInfo = await bot.telegram.getMe();
    console.log(`✅ Bot ishga tushdi: @${botInfo.username}`);

    if (WEBHOOK_URL) {
      // Production: webhook
      const webhookPath = `/webhook/${BOT_TOKEN}`;
      await bot.telegram.setWebhook(`${WEBHOOK_URL}${webhookPath}`);
      app.use(webhookPath, bot.webhookCallback(webhookPath));
      console.log(`[Webhook] ${WEBHOOK_URL}${webhookPath}`);
    } else {
      // Local: polling
      bot.launch();
      console.log('[Polling] Ishga tushdi...');
    }

    // Express server
    app.listen(PORT, () => {
      console.log(`[Server] Port ${PORT} da ishlayapti`);
    });

  } catch (e) {
    console.error('Bot ishga tushmadi:', e);
    process.exit(1);
  }
}

// Graceful stop
process.once('SIGINT',  () => bot.stop('SIGINT'));
process.once('SIGTERM', () => bot.stop('SIGTERM'));

startBot();
