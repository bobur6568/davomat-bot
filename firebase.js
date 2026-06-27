// ============================================================
// FIREBASE ADMIN — Bot uchun ma'lumotlar bazasi
// ============================================================
const admin = require('firebase-admin');

let db = null;

function initFirebase() {
  if (admin.apps.length > 0) return admin.app();

  const privateKey = process.env.FIREBASE_PRIVATE_KEY?.replace(/\\n/g, '\n');

  const app = admin.initializeApp({
    credential: admin.credential.cert({
      projectId: process.env.FIREBASE_PROJECT_ID,
      clientEmail: process.env.FIREBASE_CLIENT_EMAIL,
      privateKey: privateKey,
    }),
    databaseURL: process.env.FIREBASE_DATABASE_URL,
  });

  db = admin.database();
  console.log('[Firebase] Ulandi ✓');
  return app;
}

// ============================================================
// MA'LUMOTLARNI O'QISH
// ============================================================
async function getData() {
  try {
    const snap = await db.ref('davomat').get();
    return snap.exists() ? snap.val() : null;
  } catch (e) {
    console.error('[Firebase] getData error:', e);
    return null;
  }
}

async function getDavomatData() {
  const data = await getData();
  return data?.davomat || {};
}

async function getXodimlar() {
  const data = await getData();
  return data?.xodimlar || [];
}

async function getBolimlar() {
  const data = await getData();
  return data?.bolimlar || [];
}

async function getUsers() {
  const data = await getData();
  return data?.users || [];
}

async function getGrafik() {
  const data = await getData();
  return data?.grafik || {};
}

// ============================================================
// HISOB-KITOB FUNKSIYALARI
// ============================================================

function todayStr() {
  const d = new Date();
  return d.getFullYear() + '-' +
    String(d.getMonth() + 1).padStart(2, '0') + '-' +
    String(d.getDate()).padStart(2, '0');
}

function yesterdayStr() {
  const d = new Date();
  d.setDate(d.getDate() - 1);
  return d.getFullYear() + '-' +
    String(d.getMonth() + 1).padStart(2, '0') + '-' +
    String(d.getDate()).padStart(2, '0');
}

function getDavKey(date, bolim, smena) {
  return `${date}_${bolim}_${smena}`;
}

// Bugungi jamlanma statistikasi
async function calcBugunJamlanma(bolimFilter = null, smenaFilter = null) {
  const [davomatDB, xodimlar, bolimlar] = await Promise.all([
    getDavomatData(), getXodimlar(), getBolimlar()
  ]);

  const today = todayStr();
  const yesterday = yesterdayStr();

  let jami = 0, keldi = 0, kech = 0, yoq = 0, erta = 0, bosh = 0, yordam = 0;
  const bolimStats = {};
  const kelmaganlar = [];
  const kechikdilar = [];

  for (const b of bolimlar) {
    if (bolimFilter && b.id !== bolimFilter) continue;

    for (const s of b.smenalar) {
      if (smenaFilter && s !== smenaFilter) continue;

      // C smena bugun, boshqalar bugun (kunduzgi) + kecha (tungi)
      const dates = s === 'C' ? [today] : [today, yesterday];

      for (const date of dates) {
        const key = getDavKey(date, b.id, s);
        const dav = davomatDB[key];
        if (!dav) continue;

        const emps = xodimlar.filter(e => e.bolim === b.id && e.smena === s);
        if (!bolimStats[b.id]) bolimStats[b.id] = { nom: b.nom, keldi: 0, kech: 0, yoq: 0, jami: 0 };

        for (const e of emps) {
          jami++;
          bolimStats[b.id].jami++;
          const att = dav.attendance?.[e.id];
          if (!att || att.holat === 'keldi') {
            keldi++; bolimStats[b.id].keldi++;
          } else if (att.holat === 'kech') {
            kech++; bolimStats[b.id].kech++;
            kechikdilar.push({ ism: e.ism, tabel: e.tabel, bolim: b.id, smena: s, vaqt: att.kechVaqt || '?' });
          } else if (att.holat === 'erta') {
            erta++;
          } else {
            yoq++; bolimStats[b.id].yoq++;
            kelmaganlar.push({ ism: e.ism, tabel: e.tabel, bolim: b.id, smena: s, sabab: att.sabab || '?' });
          }
        }
        bosh += dav.boshCount || 0;
        yordam += (dav.yordamchilar || []).length;
      }
    }
  }

  return { jami, keldi, kech, yoq, erta, bosh, yordam, bolimStats, kelmaganlar, kechikdilar, date: today };
}

// 08:36 xisoboti uchun ma'lumot
async function calc0836Data() {
  const [davomatDB, xodimlar, bolimlar] = await Promise.all([
    getDavomatData(), getXodimlar(), getBolimlar()
  ]);

  const today = todayStr();
  const yesterday = yesterdayStr();
  const results = { kunduzi: [], tungi: [] };

  for (const b of bolimlar) {
    for (const s of b.smenalar) {
      // Kunduzgi — bugun
      const kKey = getDavKey(today, b.id, s);
      const kDav = davomatDB[kKey];
      if (kDav && kDav.smenaType === 'kunduzgi') {
        const emps = xodimlar.filter(e => e.bolim === b.id && e.smena === s);
        let k=0, ke=0, y=0, er=0;
        const kelmaganlar = [];
        for (const e of emps) {
          const att = kDav.attendance?.[e.id];
          if (!att || att.holat === 'keldi') k++;
          else if (att.holat === 'kech') { ke++; }
          else if (att.holat === 'erta') { er++; }
          else { y++; kelmaganlar.push(`${e.ism} [${att.sabab||'?'}]`); }
        }
        results.kunduzi.push({ bolim: b.id, bolimNom: b.nom, smena: s, keldi: k, kech: ke, yoq: y, erta: er, jami: emps.length, kelmaganlar, bosh: kDav.boshCount||0 });
      }

      // Tungi — kecha
      const tKey = getDavKey(yesterday, b.id, s);
      const tDav = davomatDB[tKey];
      if (tDav && tDav.smenaType === 'tungi') {
        const emps = xodimlar.filter(e => e.bolim === b.id && e.smena === s);
        let k=0, ke=0, y=0, er=0;
        const kelmaganlar = [];
        for (const e of emps) {
          const att = tDav.attendance?.[e.id];
          if (!att || att.holat === 'keldi') k++;
          else if (att.holat === 'kech') ke++;
          else if (att.holat === 'erta') er++;
          else { y++; kelmaganlar.push(`${e.ism} [${att.sabab||'?'}]`); }
        }
        results.tungi.push({ bolim: b.id, bolimNom: b.nom, smena: s, keldi: k, kech: ke, yoq: y, erta: er, jami: emps.length, kelmaganlar, bosh: tDav.boshCount||0 });
      }
    }
  }
  return results;
}

// Foydalanuvchini Telegram ID bo'yicha topish
async function findUserByTelegramId(telegramId) {
  const users = await getUsers();
  return users.find(u => u.telegram_id === String(telegramId)) || null;
}

// Foydalanuvchiga Telegram ID bog'lash
async function linkTelegramId(userId, telegramId, telegramUsername) {
  try {
    const data = await getData();
    const users = data?.users || [];
    const idx = users.findIndex(u => u.id === userId);
    if (idx === -1) return false;
    users[idx].telegram_id = String(telegramId);
    users[idx].telegram_username = telegramUsername || '';
    await db.ref('davomat/users').set(users);
    return true;
  } catch (e) {
    console.error('[Firebase] linkTelegramId error:', e);
    return false;
  }
}

module.exports = {
  initFirebase,
  getData, getDavomatData, getXodimlar, getBolimlar, getUsers, getGrafik,
  calcBugunJamlanma, calc0836Data,
  findUserByTelegramId, linkTelegramId,
  todayStr, yesterdayStr, getDavKey
};
