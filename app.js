/* Davetkar Yönetim — rezervasyon, kasa, iş akışı.
   Veriler cihazda (IndexedDB) tutulur, isteğe bağlı olarak gizli bir GitHub deposundaki data.json ile eşitlenir.
   Dış kütüphane yok: yıllarca bakım gerektirmeden çalışması için düz JavaScript. */
'use strict';

const APP_VERSION = '1.2.0';
const SCHEMA = 1;
const COLLS = ['customers', 'events', 'payments', 'expenses'];
const STATUSES = ['Opsiyon', 'Kesin', 'Tamamlandı', 'İptal'];
// Kayıtta kısa anahtar tutulur, ekranda açık adı gösterilir (eski kayıtlar da aynen çalışır)
const STATUS_LABEL = { Opsiyon: 'Anlaşma aşamasında', Kesin: 'Anlaşma yapıldı', Tamamlandı: 'Tamamlandı', İptal: 'İptal edildi' };
const sl = s => STATUS_LABEL[s] || s;
const METHODS = ['Nakit', 'Kredi kartı', 'Havale/EFT'];
const KINDS = ['Kapora', 'Ara ödeme', 'Kalan ödeme', 'İade'];
// WhatsApp mesaj şablonları — Ayarlar'dan değiştirilebilir. {alan} yerine kayıttaki bilgi yazılır.
const WA_DEFAULTS = {
  bilgi: 'Merhaba {musteri}, {isletme} olarak {tur} rezervasyonunuzu onaylıyoruz 🤍\n📅 {tarih} {saat}\n💰 İş bedeli: {bedel}\n✅ Alınan kapora: {kapora}\n⏳ Kalan: {kalan}\n📍 {adres}\nBizi tercih ettiğiniz için teşekkür ederiz ✨',
  hatirlat: 'Merhaba {musteri}, {tarih} {saat} tarihindeki {tur} etkinliğinizi hatırlatmak isteriz. Sizi ağırlamak için sabırsızlanıyoruz ✨\n⏳ Kalan ödeme: {kalan}\n📍 {adres}\n{isletme} · {telefon}',
  odeme: 'Merhaba {musteri}, {tarih} tarihli {tur} etkinliğiniz için kalan ödemeniz {kalan}. Bilginize sunarız.\n{isletme} · {telefon}'
};
const WA_LABELS = { bilgi: 'Rezervasyon bilgisi', hatirlat: 'Etkinlik hatırlatma', odeme: 'Ödeme hatırlatma' };
const WA_FIELDS = '{musteri} {is} {tur} {tarih} {saat} {kisi} {bedel} {kapora} {odenen} {kalan} {isletme} {adres} {telefon}';

const DEFAULT_SETTINGS = () => ({
  updatedAt: 0,
  bizName: 'Davetkar Event & More',
  bizPhone: '0505 792 46 83',
  bizAddress: 'Myvia 414, Bornova / İzmir',
  eventTypes: ['Kız isteme', 'Söz', 'Nişan', 'Kına', 'Doğum günü', 'After party', 'Özel davet', 'Diğer'],
  salons: ['Ana salon'],
  services: [
    { name: 'Pasta', price: 0 }, { name: 'Dış çekim', price: 0 }, { name: 'Arka fon / dekor', price: 0 },
    { name: 'Fotoğrafçı', price: 0 }, { name: 'Makyaj', price: 0 }, { name: 'DJ / müzik', price: 0 },
    { name: 'İkram menüsü', price: 0 }
  ],
  expenseCats: ['Kira', 'Personel', 'Malzeme', 'Pasta', 'Dekor / çiçek', 'Fatura', 'Reklam', 'Vergi', 'Diğer'],
  waTemplates: { ...WA_DEFAULTS },
  reminderDays: 3,
  taskTemplates: {
    'Genel': ['Kapora alındı', 'Menü ve ikram netleşti', 'Dekor / arka fon planlandı', 'Pasta siparişi verildi',
      'Ekip ve personel ayarlandı', 'Müşteriye 3 gün önce hatırlatma', 'Salon hazırlığı yapıldı', 'Kalan ödeme alındı'],
    'Kına': ['Kapora alındı', 'Kına tepsisi ve bindallı hazır', 'Menü ve ikram netleşti', 'Dekor / arka fon planlandı',
      'Pasta siparişi verildi', 'Müzik listesi alındı', 'Müşteriye 3 gün önce hatırlatma', 'Salon hazırlığı yapıldı', 'Kalan ödeme alındı'],
    'Kız isteme': ['Kapora alındı', 'Çikolata / çiçek hazırlığı', 'Oturma düzeni planlandı', 'İkram menüsü netleşti',
      'Müşteriye 3 gün önce hatırlatma', 'Salon hazırlığı yapıldı', 'Kalan ödeme alındı']
  }
});

/* ---------- küçük yardımcılar ---------- */
const $ = (s, el = document) => el.querySelector(s);
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const pad = n => String(n).padStart(2, '0');
const ymd = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const today = () => ymd(new Date());
const parseYmd = s => { const [y, m, d] = String(s).split('-').map(Number); return new Date(y, (m || 1) - 1, d || 1); };
const addDays = (s, n) => { const d = parseYmd(s); d.setDate(d.getDate() + n); return ymd(d); };
const fmtDate = (s, o = { day: 'numeric', month: 'long', year: 'numeric', weekday: 'short' }) => s ? parseYmd(s).toLocaleDateString('tr-TR', o) : '';
const monthName = (y, m) => new Date(y, m, 1).toLocaleDateString('tr-TR', { month: 'long', year: 'numeric' });
const TRY = new Intl.NumberFormat('tr-TR', { style: 'currency', currency: 'TRY', maximumFractionDigits: 2, minimumFractionDigits: 0 });
const money = n => TRY.format(Math.round((Number(n) || 0) * 100) / 100);
function parseMoney(v) {
  let s = String(v ?? '').trim().replace(/[\s₺TL]/gi, '');
  if (!s) return 0;
  if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
  else if (/^\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, '');
  const n = Number(s);
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : 0;
}
const moneyInput = n => (Number(n) || 0) ? String(n).replace('.', ',') : '';
function waPhone(p) {
  let d = String(p || '').replace(/\D/g, '');
  if (d.startsWith('00')) d = d.slice(2);
  if (d.startsWith('0')) d = '90' + d.slice(1);
  if (d.length === 10 && d.startsWith('5')) d = '90' + d;
  return d;
}
const norm = s => String(s || '').toLocaleLowerCase('tr-TR');
function toast(msg, ms = 2600) {
  const t = $('#toast'); t.textContent = msg; t.classList.add('show');
  clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.remove('show'), ms);
}

/* ---------- kalıcı depolama (IndexedDB, olmazsa localStorage) ---------- */
const KV = (() => {
  let dbp = null;
  const open = () => dbp || (dbp = new Promise((res, rej) => {
    const r = indexedDB.open('davetkar', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('kv');
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  }));
  const tx = async (mode, fn) => {
    const db = await open();
    return new Promise((res, rej) => {
      const t = db.transaction('kv', mode); const st = t.objectStore('kv'); const q = fn(st);
      t.oncomplete = () => res(q && q.result); t.onerror = () => rej(t.error); t.onabort = () => rej(t.error);
    });
  };
  const ls = {
    get: async k => { const v = localStorage.getItem('dk:' + k); return v == null ? undefined : JSON.parse(v); },
    set: async (k, v) => localStorage.setItem('dk:' + k, JSON.stringify(v)),
    del: async k => localStorage.removeItem('dk:' + k),
    keys: async () => Object.keys(localStorage).filter(k => k.startsWith('dk:')).map(k => k.slice(3))
  };
  const idb = {
    get: k => tx('readonly', s => s.get(k)),
    set: (k, v) => tx('readwrite', s => s.put(v, k)),
    del: k => tx('readwrite', s => s.delete(k)),
    keys: () => tx('readonly', s => s.getAllKeys())
  };
  let impl = idb;
  return {
    async init() { try { await open(); } catch (e) { console.warn('IndexedDB yok, localStorage kullanılıyor', e); impl = ls; } },
    get: k => impl.get(k), set: (k, v) => impl.set(k, v), del: k => impl.del(k), keys: () => impl.keys()
  };
})();

/* ---------- durum ---------- */
let S = emptyState();
let META = { gh: { owner: '', repo: '', path: 'data.json', token: '' }, lastSync: 0, dirty: false, lastError: '' };
const UI = { calY: new Date().getFullYear(), calM: new Date().getMonth(), calSel: today(), kasaMonth: today().slice(0, 7), kasaTab: 'ozet', resFilter: 'yaklasan', resStatus: '', q: '' };

function emptyState() { return { schema: SCHEMA, customers: [], events: [], payments: [], expenses: [], settings: DEFAULT_SETTINGS() }; }
function normalizeState(x) {
  const s = emptyState();
  if (!x || typeof x !== 'object') return s;
  for (const c of COLLS) s[c] = Array.isArray(x[c]) ? x[c].filter(r => r && r.id) : [];
  s.settings = Object.assign(DEFAULT_SETTINGS(), x.settings || {});
  return s;
}
const live = c => S[c].filter(r => !r.deleted);
const byId = (c, id) => S[c].find(r => r.id === id && !r.deleted);

let editSeq = 0;
async function persist(markDirty = true) {
  if (markDirty) editSeq++;
  await KV.set('state', S);
  if (markDirty) { META.dirty = true; await KV.set('meta', META); scheduleSync(); }
  updateSyncBadge();
}
function upsert(c, rec) {
  rec.updatedAt = Date.now();
  const i = S[c].findIndex(r => r.id === rec.id);
  if (i >= 0) S[c][i] = rec; else S[c].push(rec);
  return persist();
}
function remove(c, id) {
  const r = S[c].find(x => x.id === id); if (!r) return;
  for (const k of Object.keys(r)) if (!['id'].includes(k)) delete r[k];
  r.deleted = true; r.updatedAt = Date.now();
  return persist();
}
function saveSettings() { S.settings.updatedAt = Date.now(); return persist(); }

/* son 14 günün günlük yedeği cihazda saklanır */
async function dailyBackup() {
  const key = 'bk-' + today();
  if (!(await KV.get(key))) await KV.set(key, S);
  const keys = (await KV.keys()).filter(k => String(k).startsWith('bk-')).sort();
  while (keys.length > 14) await KV.del(keys.shift());
}

/* ---------- hesaplar ---------- */
const eventTotal = e => (Number(e.basePrice) || 0) + (e.services || []).reduce((a, s) => a + (Number(s.price) || 0), 0) - (Number(e.discount) || 0);
const eventPayments = id => live('payments').filter(p => p.eventId === id).sort((a, b) => a.date.localeCompare(b.date));
const signed = p => p.kind === 'İade' ? -(Number(p.amount) || 0) : (Number(p.amount) || 0);
const eventPaid = id => eventPayments(id).reduce((a, p) => a + signed(p), 0);
const eventBalance = e => e.status === 'İptal' ? 0 : eventTotal(e) - eventPaid(e.id);
const taskProgress = e => { const t = e.tasks || []; return t.length ? Math.round(100 * t.filter(x => x.done).length / t.length) : 0; };
const custOf = e => byId('customers', e.customerId) || { name: '(müşteri silinmiş)', phone: '' };
const evTitle = e => e.title || `${custOf(e).name} · ${e.type}`;
const sortEv = (a, b) => (a.date + (a.start || '')).localeCompare(b.date + (b.start || ''));
const toMin = t => { if (!t) return null; const [h, m] = t.split(':').map(Number); return h * 60 + (m || 0); };
function conflicts(ev) {
  const s1 = toMin(ev.start) ?? 0, e1raw = toMin(ev.end) ?? 24 * 60, e1 = e1raw <= s1 ? e1raw + 1440 : e1raw;
  return live('events').filter(o => o.id !== ev.id && o.date === ev.date && o.status !== 'İptal' && (o.salon || '') === (ev.salon || '')).filter(o => {
    const s2 = toMin(o.start) ?? 0, e2raw = toMin(o.end) ?? 24 * 60, e2 = e2raw <= s2 ? e2raw + 1440 : e2raw;
    return s1 < e2 && s2 < e1;
  });
}

/* ---------- GitHub eşitleme ---------- */
function b64enc(str) {
  const bytes = new TextEncoder().encode(str); let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}
function b64dec(b64) {
  const bin = atob(String(b64).replace(/\s/g, '')); const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new TextDecoder().decode(bytes);
}
const ghReady = () => META.gh.owner && META.gh.repo && META.gh.token;
async function gh(path, opts = {}) {
  const g = META.gh;
  const r = await fetch(`https://api.github.com/repos/${encodeURIComponent(g.owner)}/${encodeURIComponent(g.repo)}/${path}`, {
    ...opts, cache: 'no-store',
    headers: { Authorization: `Bearer ${g.token}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', ...(opts.headers || {}) }
  });
  return r;
}
const ghPath = () => (META.gh.path || 'data.json').split('/').map(encodeURIComponent).join('/');
async function ghError(r) {
  let msg = ''; try { msg = (await r.json()).message; } catch (_) {}
  if (r.status === 401) return 'Anahtar (token) geçersiz veya süresi dolmuş';
  if (r.status === 403) return 'Erişim reddedildi — token\'ın bu depoya "Contents: Read and write" izni olmalı';
  if (r.status === 404) return 'Depo bulunamadı — kullanıcı adı / depo adını ve token izinlerini kontrol edin';
  return `GitHub hatası ${r.status}${msg ? ': ' + msg : ''}`;
}
async function ghRead() {
  const r = await gh(`contents/${ghPath()}?t=${Date.now()}`);
  if (r.status === 404) {
    const repo = await gh('');
    if (!repo.ok) throw new Error(await ghError(repo));
    return { sha: null, data: null };
  }
  if (!r.ok) throw new Error(await ghError(r));
  const j = await r.json();
  let b64 = j.content;
  if (!b64 || j.encoding === 'none') {
    const b = await gh(`git/blobs/${j.sha}`);
    if (!b.ok) throw new Error(await ghError(b));
    b64 = (await b.json()).content;
  }
  return { sha: j.sha, data: JSON.parse(b64dec(b64)) };
}
async function ghWrite(data, sha) {
  const body = { message: `Davetkar kayıt güncellemesi ${new Date().toLocaleString('tr-TR')}`, content: b64enc(JSON.stringify(data, null, 1)) };
  if (sha) body.sha = sha;
  const r = await gh(`contents/${ghPath()}`, { method: 'PUT', body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' } });
  if (r.status === 409 || r.status === 422) return { conflict: true };
  if (!r.ok) throw new Error(await ghError(r));
  return { conflict: false };
}
function mergeState(a, b) {
  const out = normalizeState(a); const other = normalizeState(b);
  for (const c of COLLS) {
    const m = new Map();
    for (const r of out[c]) m.set(r.id, r);
    for (const r of other[c]) { const cur = m.get(r.id); if (!cur || (r.updatedAt || 0) > (cur.updatedAt || 0)) m.set(r.id, r); }
    out[c] = [...m.values()].sort((x, y) => x.id.localeCompare(y.id));
  }
  out.settings = (other.settings.updatedAt || 0) > (out.settings.updatedAt || 0) ? other.settings : out.settings;
  return out;
}
let syncing = false, syncTimer = null;
function scheduleSync(ms = 4000) { if (!ghReady()) return; clearTimeout(syncTimer); syncTimer = setTimeout(() => sync(), ms); }
async function sync(manual = false) {
  if (!ghReady()) { if (manual) { location.hash = '#/ayarlar'; toast('Önce Ayarlar\'dan GitHub bağlantısını kurun'); } return; }
  if (syncing) { scheduleSync(3000); return; }
  syncing = true; updateSyncBadge();
  const seqAtStart = editSeq;
  try {
    for (let attempt = 0; attempt < 4; attempt++) {
      const remote = await ghRead();
      const merged = remote.data ? mergeState(S, remote.data) : normalizeState(S);
      const mergedJson = JSON.stringify(merged);
      const changedLocal = mergedJson !== JSON.stringify(mergeState(S, {}));
      S = merged;
      await KV.set('state', S);
      if (!remote.data || mergedJson !== JSON.stringify(mergeState(remote.data, {}))) {
        const w = await ghWrite(S, remote.sha);
        if (w.conflict) continue;
      }
      META.dirty = editSeq !== seqAtStart; META.lastSync = Date.now(); META.lastError = '';
      if (META.dirty) scheduleSync(1500);
      await KV.set('meta', META);
      if (changedLocal) render();
      if (manual) toast('Eşitlendi ✓');
      return;
    }
    throw new Error('Çakışma çözülemedi, birazdan tekrar deneyin');
  } catch (e) {
    META.lastError = navigator.onLine ? (e.message || String(e)) : 'İnternet yok — kayıtlar cihazda, bağlantı gelince gönderilecek';
    await KV.set('meta', META);
    if (manual) toast(META.lastError, 4500);
  } finally { syncing = false; updateSyncBadge(); }
}
function updateSyncBadge() {
  const b = $('#syncBtn'), t = $('#syncText'); if (!b) return;
  b.className = 'sync';
  if (!ghReady()) { t.textContent = 'Eşitleme kapalı'; b.title = 'GitHub bağlantısı kurulmadı'; return; }
  if (syncing) { b.classList.add('busy'); t.textContent = 'Eşitleniyor…'; return; }
  if (META.lastError) { b.classList.add('err'); t.textContent = 'Eşitleme hatası'; b.title = META.lastError; return; }
  if (META.dirty) { b.classList.add('pending'); t.textContent = 'Gönderilmeyi bekliyor'; return; }
  b.classList.add('ok');
  t.textContent = META.lastSync ? 'Eşitlendi ' + new Date(META.lastSync).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' }) : 'Eşitlendi';
  b.title = 'Şimdi eşitlemek için dokunun';
}

/* ---------- görünümler ---------- */
const VIEWS = {};
const AFTER = {};
function render(o = {}) {
  const h = location.hash.replace(/^#\/?/, '');
  let [name, id] = h.split('/');
  if (name === 'kasa') name = 'finans';
  const v = VIEWS[name || 'pano'] ? (name || 'pano') : 'pano';
  document.querySelectorAll('#nav a').forEach(a => {
    const r = a.dataset.r; a.classList.toggle('on', r === v || (v === 'etkinlik' && r === 'rezervasyonlar') || (v === 'musteri' && r === 'musteriler'));
  });
  const y = window.scrollY;
  $('#view').innerHTML = VIEWS[v](id ? decodeURIComponent(id) : undefined);
  if (AFTER[v]) AFTER[v]();
  window.scrollTo(0, o.keep ? y : 0);
}

function evRow(e, opts = {}) {
  const d = parseYmd(e.date); const bal = eventBalance(e); const c = custOf(e);
  return `<a class="row" href="#/etkinlik/${e.id}">
    <div class="date-chip"><b>${d.getDate()}</b><small>${d.toLocaleDateString('tr-TR', { month: 'short' })}</small></div>
    <div class="grow"><div class="t">${esc(evTitle(e))}</div>
      <div class="m">${e.title ? esc(e.type) + ' · ' : ''}${esc(fmtDate(e.date, { weekday: 'long' }))}${e.start ? ' · ' + esc(e.start) + (e.end ? '–' + esc(e.end) : '') : ''}${e.guests ? ' · ' + esc(e.guests) + ' kişi' : ''}${opts.tasks && (e.tasks || []).length ? ' · görev %' + taskProgress(e) : ''}</div></div>
    <div class="r"><span class="badge b-${esc(e.status)}">${esc(sl(e.status))}</span>
      <div class="m ${bal > 0 ? 'neg' : ''}">${bal > 0 ? 'Kalan ' + money(bal) : (e.status === 'İptal' ? '' : 'Ödendi')}</div></div></a>`;
}

function waCard() {
  const due = dueReminders(), info = missingInfo().filter(e => !due.includes(e));
  if (!due.length && !info.length) return '';
  const row = (e, kind, label) => `<div class="row"><div class="date-chip"><b>${parseYmd(e.date).getDate()}</b><small>${esc(parseYmd(e.date).toLocaleDateString('tr-TR', { month: 'short' }))}</small></div>
    <a class="grow" href="#/etkinlik/${e.id}" style="text-decoration:none"><div class="t">${esc(evTitle(e))}</div><div class="m">${esc(custOf(e).phone || 'telefon yok')}</div></a>${waBtn(e, kind, label)}</div>`;
  return `<div class="card wa-card"><h2>WhatsApp — gönderilecekler</h2>
    ${due.length ? `<h3>Hatırlatma zamanı gelenler <span class="m">(${remindDays()} gün kala)</span></h3><div class="list">${due.map(e => row(e, 'hatirlat', 'Hatırlat')).join('')}</div>` : ''}
    ${info.length ? `<h3 style="margin-top:${due.length ? 14 : 0}px">Rezervasyon bilgisi gönderilmeyenler</h3><div class="list">${info.slice(0, 8).map(e => row(e, 'bilgi', 'Gönder')).join('')}</div>${info.length > 8 ? `<p class="m">+${info.length - 8} iş daha</p>` : ''}` : ''}
  </div>`;
}

VIEWS.pano = () => {
  const t = today(), mon = t.slice(0, 7);
  const evs = live('events');
  const monthEv = evs.filter(e => e.date.startsWith(mon) && e.status !== 'İptal');
  const inc = live('payments').filter(p => p.date.startsWith(mon)).reduce((a, p) => a + signed(p), 0);
  const exp = live('expenses').filter(x => x.date.startsWith(mon)).reduce((a, x) => a + (Number(x.amount) || 0), 0);
  const recv = evs.filter(e => e.status !== 'İptal').reduce((a, e) => a + Math.max(0, eventBalance(e)), 0);
  const upcoming = evs.filter(e => e.date >= t && e.date <= addDays(t, 30) && e.status !== 'İptal').sort(sortEv);
  const opsiyon = evs.filter(e => e.status === 'Opsiyon' && e.date >= t).sort(sortEv);
  const overdue = evs.filter(e => e.date < t && e.status === 'Kesin').sort(sortEv);
  const tasks = [];
  for (const e of evs.filter(e => e.date >= t && e.date <= addDays(t, 7) && e.status !== 'İptal').sort(sortEv))
    for (const k of (e.tasks || [])) if (!k.done) tasks.push({ e, k });
  const hello = new Date().getHours() < 12 ? 'Günaydın' : new Date().getHours() < 18 ? 'İyi günler' : 'İyi akşamlar';
  return `<div class="head"><div><h1>${hello}</h1><p class="sub">${esc(fmtDate(t, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }))}</p></div></div>
  <div class="grid g4" style="margin-bottom:16px">
    <div class="card stat"><div class="k">Bu ay etkinlik</div><div class="v">${monthEv.length}</div></div>
    <div class="card stat"><div class="k">Bu ay tahsilat</div><div class="v gold">${money(inc)}</div></div>
    <div class="card stat"><div class="k">Bu ay gider</div><div class="v">${money(exp)}</div></div>
    <div class="card stat"><div class="k">Bekleyen alacak</div><div class="v ${recv > 0 ? 'neg' : ''}">${money(recv)}</div></div>
  </div>
  <div class="grid g2">
    <div class="card"><h2>Yaklaşan etkinlikler <span class="m">(30 gün)</span></h2><div class="list">${upcoming.map(e => evRow(e, { tasks: true })).join('') || '<div class="empty">Önümüzdeki 30 günde etkinlik yok.</div>'}</div></div>
    <div class="grid" style="align-content:start">
      ${waCard()}
      <div class="card"><h2>Bu haftanın yapılacakları</h2><div class="list">${tasks.slice(0, 12).map(({ e, k }) => `
        <label class="check"><input type="checkbox" data-act="toggleTask" data-ev="${e.id}" data-task="${k.id}"><span class="grow"><b>${esc(k.title)}</b><br><small class="m">${esc(evTitle(e))} · ${esc(fmtDate(e.date, { day: 'numeric', month: 'short' }))}</small></span></label>`).join('') || '<div class="empty">Bu hafta bekleyen görev yok.</div>'}
        ${tasks.length > 12 ? `<div class="m" style="padding-top:8px">+${tasks.length - 12} görev daha</div>` : ''}</div></div>
      ${opsiyon.length ? `<div class="card"><h2>Anlaşma aşamasında — takip edilecek</h2><div class="list">${opsiyon.map(e => evRow(e)).join('')}</div></div>` : ''}
      ${overdue.length ? `<div class="card"><h2>Geçmiş ama kapatılmamış</h2><p class="m" style="margin-top:-6px">Kalan ödemeyi alıp “Tamamlandı” yapın.</p><div class="list">${overdue.map(e => evRow(e)).join('')}</div></div>` : ''}
    </div>
  </div>`;
};

VIEWS.takvim = () => {
  const y = UI.calY, m = UI.calM, t = today();
  const first = new Date(y, m, 1); const startOff = (first.getDay() + 6) % 7;
  const start = new Date(y, m, 1 - startOff);
  const evs = live('events');
  const byDate = {}; for (const e of evs) (byDate[e.date] = byDate[e.date] || []).push(e);
  let cells = '';
  for (let i = 0; i < 42; i++) {
    const d = new Date(start); d.setDate(start.getDate() + i); const k = ymd(d);
    if (i >= 35 && d.getMonth() !== m) break;
    const list = (byDate[k] || []).sort(sortEv);
    cells += `<div class="day ${d.getMonth() !== m ? 'out' : ''} ${k === t ? 'today' : ''} ${k === UI.calSel ? 'sel' : ''}" data-act="calDay" data-d="${k}">
      <span class="n">${d.getDate()}</span>
      ${list.slice(0, 3).map(e => `<span class="ev ${esc(e.status)}">${esc(e.start || '')} ${esc(e.title || custOf(e).name)}</span>`).join('')}${list.length > 3 ? `<span class="m">+${list.length - 3}</span>` : ''}
      <span class="dots">${list.map(e => `<i class="${esc(e.status)}"></i>`).join('')}</span></div>`;
  }
  const sel = (byDate[UI.calSel] || []).sort(sortEv);
  return `<div class="head"><div><h1>Takvim</h1><p class="sub">Bir güne dokunun, o günün rezervasyonlarını görün.</p></div></div>
  <div class="card"><div class="cal-head">
    <button class="btn sm" data-act="calMove" data-n="-1" aria-label="Önceki ay">‹</button>
    <h2>${esc(monthName(y, m))}</h2>
    <button class="btn sm" data-act="calToday">Bugün</button>
    <button class="btn sm" data-act="calMove" data-n="1" aria-label="Sonraki ay">›</button></div>
    <div class="cal">${['Pzt', 'Sal', 'Çar', 'Per', 'Cum', 'Cmt', 'Paz'].map(w => `<div class="wd">${w}</div>`).join('')}${cells}</div></div>
  <div class="card" style="margin-top:16px"><div class="head" style="margin-bottom:6px"><h2 style="margin:0">${esc(fmtDate(UI.calSel))}</h2>
    <button class="btn gold sm" data-act="newEvent" data-date="${UI.calSel}">+ Bu güne rezervasyon</button></div>
    <div class="list">${sel.map(e => evRow(e, { tasks: true })).join('') || '<div class="empty">Bu gün boş.</div>'}</div></div>`;
};

VIEWS.rezervasyonlar = () => {
  const t = today(); const q = norm(UI.q);
  let evs = live('events');
  if (UI.resFilter === 'yaklasan') evs = evs.filter(e => e.date >= t);
  if (UI.resFilter === 'gecmis') evs = evs.filter(e => e.date < t);
  if (UI.resFilter === 'borclu') evs = evs.filter(e => eventBalance(e) > 0);
  if (UI.resStatus) evs = evs.filter(e => e.status === UI.resStatus);
  if (q) evs = evs.filter(e => { const c = custOf(e); return norm((e.title || '') + ' ' + c.name + ' ' + c.phone + ' ' + (c.email || '') + ' ' + e.type + ' ' + e.notes + ' ' + e.date).includes(q); });
  evs.sort(sortEv); if (UI.resFilter === 'gecmis') evs.reverse();
  return `<div class="head"><div><h1>Rezervasyonlar</h1><p class="sub">${evs.length} kayıt</p></div><button class="btn gold" data-act="newEvent">+ Yeni rezervasyon</button></div>
  <div class="tabs">${[['yaklasan', 'Yaklaşan'], ['gecmis', 'Geçmiş'], ['borclu', 'Bakiyesi olan'], ['tumu', 'Tümü']].map(([k, l]) => `<button class="${UI.resFilter === k ? 'on' : ''}" data-act="resFilter" data-k="${k}">${l}</button>`).join('')}</div>
  <div class="toolbar"><input type="search" placeholder="Ara: isim, telefon, tür…" value="${esc(UI.q)}" data-input="resQ">
    <select data-input="resStatus"><option value="">Tüm durumlar</option>${STATUSES.map(s => `<option value="${s}" ${UI.resStatus === s ? 'selected' : ''}>${sl(s)}</option>`).join('')}</select></div>
  <div class="card"><div class="list" id="resList">${evs.map(e => evRow(e, { tasks: true })).join('') || '<div class="empty">Kayıt bulunamadı.</div>'}</div></div>`;
};

VIEWS.etkinlik = id => {
  const e = byId('events', id);
  if (!e) return `<div class="card empty">Rezervasyon bulunamadı. <a href="#/rezervasyonlar">Listeye dön</a></div>`;
  const c = custOf(e), total = eventTotal(e), paid = eventPaid(e.id), bal = eventBalance(e);
  const pays = eventPayments(e.id);
  const exps = live('expenses').filter(x => x.eventId === e.id);
  const expSum = exps.reduce((a, x) => a + (Number(x.amount) || 0), 0);
  const conf = e.status !== 'İptal' ? conflicts(e) : [];
  const pct = total > 0 ? Math.min(100, Math.round(100 * paid / total)) : 0;
  return `<div class="head"><div><p class="m no-print"><a href="#/rezervasyonlar">‹ Rezervasyonlar</a></p><h1>${esc(evTitle(e))}</h1>
    <p class="sub">${e.title ? esc(e.type) + ' · ' : ''}${esc(fmtDate(e.date, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }))}${e.start ? ' · ' + esc(e.start) + (e.end ? '–' + esc(e.end) : '') : ''} <span class="badge b-${esc(e.status)}">${esc(sl(e.status))}</span></p></div>
    <div class="btns no-print"><button class="btn" data-act="editEvent" data-id="${e.id}">Düzenle</button><button class="btn" data-act="print">Yazdır</button></div></div>
  ${conf.length ? `<div class="warnbox">⚠︎ Aynı salonda saat çakışması: ${conf.map(o => `<a href="#/etkinlik/${o.id}">${esc(evTitle(o))} ${esc(o.start || '')}</a>`).join(', ')}</div>` : ''}
  <div class="grid g2">
    <div class="grid" style="align-content:start">
      <div class="card"><h2>Ödeme durumu</h2>
        <div class="money"><div><small>İş bedeli</small><b>${money(total)}</b></div><div><small>Alınan kapora</small><b>${money(kapSum(pays))}</b></div><div><small>Toplam ödenen</small><b class="pos">${money(paid)}</b></div><div><small>Kalan</small><b class="${bal > 0 ? 'neg' : ''}">${money(bal)}</b></div></div>
        <div class="bar"><i style="width:${pct}%"></i></div>
        <h3 style="margin-top:16px">Tahsilatlar</h3>
        <table><tbody>${pays.map(p => `<tr><td>${esc(fmtDate(p.date, { day: 'numeric', month: 'short', year: '2-digit' }))}</td><td>${esc(p.kind)}<br><small class="m">${esc(p.method)}${p.note ? ' · ' + esc(p.note) : ''}</small></td><td class="num ${p.kind === 'İade' ? 'neg' : ''}">${p.kind === 'İade' ? '−' : ''}${money(p.amount)}</td><td class="num no-print"><button class="btn sm" data-act="editPayment" data-id="${p.id}">Düzenle</button></td></tr>`).join('') || '<tr><td colspan="4" class="empty">Henüz ödeme yok.</td></tr>'}</tbody></table>
        <div class="btns no-print" style="margin-top:12px"><button class="btn gold" data-act="newPayment" data-ev="${e.id}">+ Ödeme al</button><button class="btn" data-act="newExpense" data-ev="${e.id}">+ Bu etkinliğe gider</button></div>
        ${exps.length ? `<h3 style="margin-top:16px">Etkinlik giderleri</h3><table><tbody>${exps.map(x => `<tr><td>${esc(x.category)}${x.note ? ' · <small class="m">' + esc(x.note) + '</small>' : ''}</td><td class="num">${money(x.amount)}</td><td class="num no-print"><button class="btn sm" data-act="editExpense" data-id="${x.id}">Düzenle</button></td></tr>`).join('')}</tbody></table>
          <p class="m">Etkinlik kârı (tahsilat − gider): <b>${money(paid - expSum)}</b></p>` : ''}
      </div>
      <div class="card"><h2>Detaylar</h2><dl class="kv">
        <dt>Müşteri</dt><dd><a href="#/musteri/${e.customerId}">${esc(c.name)}</a></dd>
        <dt>Telefon</dt><dd>${c.phone ? `<a href="tel:${esc(c.phone)}">${esc(c.phone)}</a>` : '—'}</dd>
        <dt>E-posta</dt><dd>${c.email ? `<a href="mailto:${esc(c.email)}">${esc(c.email)}</a>` : '—'}</dd>
        <dt>İş türü</dt><dd>${esc(e.type)}</dd>
        ${S.settings.salons.length > 1 ? `<dt>Salon</dt><dd>${esc(e.salon || '—')}</dd>` : ''}
        <dt>Kişi sayısı</dt><dd>${esc(e.guests || '—')}</dd>
        <dt>İş bedeli</dt><dd>${money(e.basePrice)}</dd>
        ${(e.services || []).map(s => `<dt>${esc(s.name)}</dt><dd>${money(s.price)}</dd>`).join('')}
        ${Number(e.discount) ? `<dt>İndirim</dt><dd class="neg">−${money(e.discount)}</dd>` : ''}
        ${e.notes ? `<dt>Notlar</dt><dd style="white-space:pre-wrap;font-weight:400">${esc(e.notes)}</dd>` : ''}
      </dl></div>
    </div>
    <div class="grid" style="align-content:start">
      <div class="card"><h2>İş akışı <span class="m">%${taskProgress(e)}</span></h2>
        <div class="bar" style="margin:-4px 0 10px"><i style="width:${taskProgress(e)}%"></i></div>
        <div class="list">${(e.tasks || []).map(k => `<label class="check ${k.done ? 'done' : ''}"><input type="checkbox" ${k.done ? 'checked' : ''} data-act="toggleTask" data-ev="${e.id}" data-task="${k.id}"><span class="grow">${esc(k.title)}</span><button class="btn sm no-print" data-act="delTask" data-ev="${e.id}" data-task="${k.id}" aria-label="Görevi sil">×</button></label>`).join('') || '<div class="empty">Görev yok.</div>'}</div>
        <form class="toolbar no-print" style="margin:12px 0 0" data-form="addTask" data-ev="${e.id}"><input name="title" placeholder="Yeni görev ekle…" required><button class="btn">Ekle</button></form>
      </div>
      <div class="card no-print"><h2>WhatsApp</h2>${c.phone ? `<div class="list">
        ${['bilgi', 'hatirlat', ...(bal > 0 ? ['odeme'] : [])].map(k => `<div class="row"><div class="grow"><div class="t">${WA_LABELS[k]}</div>${sentNote(waSentAt(e, k))}${k === 'hatirlat' && !waSentAt(e, k) ? `<small class="m"> · ${esc(fmtDate(addDays(e.date, -remindDays()), { day: 'numeric', month: 'short' }))} günü gönderilmeli</small>` : ''}</div>${waBtn(e, k, waSentAt(e, k) ? 'Tekrar gönder' : 'Gönder')}</div>`).join('')}</div>` : '<p class="m">Müşterinin telefonu yok. <a href="#" data-act="editEvent" data-id="' + e.id + '">Telefon ekle</a></p>'}</div>
      <div class="card no-print"><h2>Durum</h2><div class="btns">${STATUSES.map(s => `<button class="btn sm ${e.status === s ? 'pri' : ''}" data-act="setStatus" data-id="${e.id}" data-s="${s}">${sl(s)}</button>`).join('')}</div>
        <p style="margin:14px 0 0"><button class="btn sm danger" data-act="delEvent" data-id="${e.id}">Rezervasyonu sil</button></p></div>
    </div>
  </div>`;
};
function waMessage(e, kind) {
  const c = custOf(e), st = S.settings;
  const tpl = (st.waTemplates && st.waTemplates[kind]) || WA_DEFAULTS[kind];
  const vals = {
    musteri: c.name, is: evTitle(e), tur: e.type,
    tarih: fmtDate(e.date, { day: 'numeric', month: 'long', year: 'numeric', weekday: 'long' }),
    saat: e.start ? 'saat ' + e.start : '', kisi: e.guests || '-',
    bedel: money(eventTotal(e)), kapora: money(kapSum(eventPayments(e.id))), odenen: money(eventPaid(e.id)), kalan: money(Math.max(0, eventBalance(e))),
    isletme: st.bizName, adres: st.bizAddress, telefon: st.bizPhone
  };
  return tpl.replace(/\{(\w+)\}/g, (m, k) => k in vals ? vals[k] : m).replace(/[ \t]+\n/g, '\n').replace(/ {2,}/g, ' ').trim();
}
const waLink = (e, kind) => `https://wa.me/${waPhone(custOf(e).phone)}?text=${encodeURIComponent(waMessage(e, kind))}`;
const waSentAt = (e, kind) => (e.wa || {})[kind];
function waBtn(e, kind, label = WA_LABELS[kind], cls = 'btn wa sm') {
  if (!custOf(e).phone) return `<button class="btn sm" data-act="editEvent" data-id="${e.id}">Telefon ekle</button>`;
  return `<a class="${cls}" target="_blank" rel="noopener" href="${waLink(e, kind)}" data-act="waSent" data-pass="1" data-id="${e.id}" data-kind="${kind}">${esc(label)}</a>`;
}
const sentNote = ts => ts ? `<small class="m">✓ ${esc(new Date(ts).toLocaleString('tr-TR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }))} gönderildi</small>` : '<small class="m">Gönderilmedi</small>';
const remindDays = () => { const n = parseInt(S.settings.reminderDays, 10); return Number.isFinite(n) && n >= 0 ? n : 3; };
// Hatırlatma zamanı gelmiş, anlaşması yapılmış ve henüz hatırlatılmamış işler
const dueReminders = () => { const t = today(), lim = addDays(t, remindDays()); return live('events').filter(e => e.status === 'Kesin' && e.date >= t && e.date <= lim && !waSentAt(e, 'hatirlat')).sort(sortEv); };
const missingInfo = () => { const t = today(); return live('events').filter(e => e.status === 'Kesin' && e.date >= t && !waSentAt(e, 'bilgi')).sort(sortEv); };
function waPrompt(id) {
  const e = byId('events', id); if (!e || !custOf(e).phone) return;
  openModal(`${mhead('Rezervasyon kaydedildi ✓')}
    <p style="margin-top:0">Müşteriye WhatsApp'tan rezervasyon bilgisi gönderilsin mi? Mesaj hazır açılır, siz “gönder”e basarsınız.</p>
    <div class="wa-preview">${esc(waMessage(e, 'bilgi'))}</div>
    <div class="mfoot"><button type="button" class="btn" data-act="close">Şimdi değil</button>${waBtn(e, 'bilgi', 'WhatsApp ile gönder', 'btn wa')}</div>`);
}

VIEWS.musteriler = () => {
  const q = norm(UI.q);
  let cs = live('customers').sort((a, b) => a.name.localeCompare(b.name, 'tr'));
  if (q) cs = cs.filter(c => norm(c.name + ' ' + c.phone + ' ' + (c.email || '') + ' ' + (c.notes || '')).includes(q));
  return `<div class="head"><div><h1>Müşteriler</h1><p class="sub">${cs.length} kişi</p></div><button class="btn" data-act="newCustomer">+ Müşteri</button></div>
  <div class="toolbar"><input type="search" placeholder="İsim veya telefon ara…" value="${esc(UI.q)}" data-input="custQ"></div>
  <div class="card"><div class="list">${cs.map(c => {
    const evs = live('events').filter(e => e.customerId === c.id); const bal = evs.reduce((a, e) => a + Math.max(0, eventBalance(e)), 0);
    return `<a class="row" href="#/musteri/${c.id}"><div class="grow"><div class="t">${esc(c.name)}</div><div class="m">${esc(c.phone || 'telefon yok')} · ${evs.length} etkinlik</div></div><div class="r ${bal > 0 ? 'neg' : 'm'}">${bal > 0 ? money(bal) : ''}</div></a>`;
  }).join('') || '<div class="empty">Müşteri yok.</div>'}</div></div>`;
};
VIEWS.musteri = id => {
  const c = byId('customers', id); if (!c) return `<div class="card empty">Müşteri bulunamadı.</div>`;
  const evs = live('events').filter(e => e.customerId === c.id).sort(sortEv).reverse();
  const paid = evs.reduce((a, e) => a + eventPaid(e.id), 0);
  return `<div class="head"><div><p class="m"><a href="#/musteriler">‹ Müşteriler</a></p><h1>${esc(c.name)}</h1><p class="sub">${c.phone ? `<a href="tel:${esc(c.phone)}">${esc(c.phone)}</a>` : 'telefon yok'}${c.email ? ` · <a href="mailto:${esc(c.email)}">${esc(c.email)}</a>` : ''} · toplam ödeme ${money(paid)}</p></div>
  <div class="btns">${c.phone ? `<a class="btn wa" target="_blank" rel="noopener" href="https://wa.me/${waPhone(c.phone)}">WhatsApp</a>` : ''}<button class="btn" data-act="editCustomer" data-id="${c.id}">Düzenle</button><button class="btn gold" data-act="newEvent" data-cust="${c.id}">+ Rezervasyon</button></div></div>
  ${c.notes ? `<div class="card" style="margin-bottom:16px;white-space:pre-wrap">${esc(c.notes)}</div>` : ''}
  <div class="card"><h2>Etkinlikleri</h2><div class="list">${evs.map(e => evRow(e)).join('') || '<div class="empty">Etkinlik yok.</div>'}</div></div>`;
};

const kapSum = list => list.filter(p => p.kind === 'Kapora').reduce((a, p) => a + (Number(p.amount) || 0), 0);
function monthAgg(k) {
  const pays = live('payments').filter(p => p.date.startsWith(k));
  const kap = kapSum(pays), all = pays.reduce((a, p) => a + signed(p), 0);
  const gid = live('expenses').filter(x => x.date.startsWith(k)).reduce((a, x) => a + (Number(x.amount) || 0), 0);
  const n = live('events').filter(e => e.date.startsWith(k) && e.status !== 'İptal').length;
  return { k, kap, oth: all - kap, all, gid, n };
}
const monLong = k => new Date(+k.slice(0, 4), +k.slice(5, 7) - 1, 1).toLocaleDateString('tr-TR', { month: 'long', year: 'numeric' });
const COMPACT = new Intl.NumberFormat('tr-TR', { notation: 'compact', maximumFractionDigits: 1 });
const niceStep = x => { const p = Math.pow(10, Math.floor(Math.log10(x || 1))), n = x / p; return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * p; };
function barPath(x, y, w, h, r) { // yalnız üst uç yuvarlak, taban düz
  if (h <= 0) return ''; r = Math.min(r, h, w / 2);
  return `M${x},${y + h}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h}Z`;
}
function drawFinChart() {
  const box = $('#finChart'); if (!box) return;
  const yy = UI.kasaMonth.slice(0, 4), sel = UI.kasaMonth;
  const rows = Array.from({ length: 12 }, (_, i) => monthAgg(`${yy}-${pad(i + 1)}`));
  const W = Math.max(300, Math.round(box.clientWidth)), H = W < 500 ? 210 : 250, L = W < 500 ? 38 : 48, R = 4, T = 10, B = 26, ph = H - T - B;
  const gw = (W - L - R) / 12, bw = Math.max(5, Math.min(18, gw * 0.3));
  const max = Math.max(1, ...rows.map(r => Math.max(r.kap + Math.max(0, r.oth), r.gid)));
  const step = niceStep(max / 4), top = Math.ceil(max / step) * step, base = T + ph;
  let g = '';
  for (let v = 0; v <= top + step / 2; v += step) { const y = base - (v / top) * ph; g += `<line x1="${L}" x2="${W - R}" y1="${y}" y2="${y}" class="${v ? 'grid' : 'base'}"/><text x="${L - 6}" y="${y + 4}" class="ax" text-anchor="end">${v ? COMPACT.format(v) : '0'}</text>`; }
  rows.forEach((r, i) => {
    const x0 = L + gw * i, cx = x0 + gw / 2, on = r.k === sel;
    if (on) g = `<rect x="${x0 + 1}" y="${T}" width="${gw - 2}" height="${ph}" rx="6" class="selbg"/>` + g;
    const x1 = cx - bw - 1, x2 = cx + 1, kh = (r.kap / top) * ph, oh = (Math.max(0, r.oth) / top) * ph, gh = (r.gid / top) * ph;
    if (kh > 0) g += `<path d="${barPath(x1, base - kh, bw, kh, oh > 0 ? 0 : 4)}" class="s1"/>`;
    if (oh > 0) g += `<path d="${barPath(x1, base - kh - (kh > 0 ? 2 : 0) - oh, bw, oh, 4)}" class="s2"/>`;
    if (gh > 0) g += `<path d="${barPath(x2, base - gh, bw, gh, 4)}" class="s3"/>`;
    const m = new Date(+yy, i, 1).toLocaleDateString('tr-TR', { month: 'short' });
    g += `<text x="${cx}" y="${H - 8}" class="ax${on ? ' on' : ''}" text-anchor="middle">${esc(gw < 22 ? m.slice(0, 1) : m.slice(0, 3))}</text>`;
    const tip = [monLong(r.k), `s1|Kapora|${money(r.kap)}`, `s2|Diğer tahsilat|${money(r.oth)}`, `s3|Gider|${money(r.gid)}`, `|Net|${money(r.all - r.gid)}`].join('~');
    g += `<rect x="${x0}" y="0" width="${gw}" height="${H}" class="hit" data-act="chartMonth" data-k="${r.k}" data-tip="${esc(tip)}"/>`;
  });
  box.innerHTML = `<div class="legend"><span><i class="s1"></i>Kapora</span><span><i class="s2"></i>Diğer tahsilat</span><span><i class="s3"></i>Gider</span></div>
    <div class="chart"><svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(yy)} aylık kapora, tahsilat ve gider grafiği">${g}</svg><div class="tip" hidden></div></div>`;
}
AFTER.finans = drawFinChart;
let resizeT; window.addEventListener('resize', () => { clearTimeout(resizeT); resizeT = setTimeout(drawFinChart, 150); });
function showTip(e) {
  const hit = e.target.closest && e.target.closest('.hit'); const chart = hit && hit.closest('.chart');
  document.querySelectorAll('.chart .tip').forEach(t => { if (!chart || !chart.contains(t)) t.hidden = true; });
  if (!hit || e.pointerType === 'touch') return;
  const tip = chart.querySelector('.tip'); const [head, ...lines] = hit.dataset.tip.split('~');
  tip.innerHTML = `<b>${esc(head)}</b>` + lines.map(l => { const [c, k, v] = l.split('|'); return `<div>${c ? `<i class="${c}"></i>` : '<i></i>'}${esc(k)}: <b>${esc(v)}</b></div>`; }).join('');
  tip.hidden = false;
  const cr = chart.getBoundingClientRect(), x = e.clientX - cr.left, w = tip.offsetWidth;
  tip.style.left = Math.max(0, Math.min(cr.width - w, x + 14 > cr.width - w ? x - w - 14 : x + 14)) + 'px';
  tip.style.top = Math.max(0, e.clientY - cr.top - tip.offsetHeight / 2) + 'px';
}
document.addEventListener('pointermove', showTip);
document.addEventListener('pointerleave', () => document.querySelectorAll('.chart .tip').forEach(t => t.hidden = true), true);

VIEWS.finans = () => {
  const mon = UI.kasaMonth;
  const pays = live('payments').filter(p => p.date.startsWith(mon)).sort((a, b) => b.date.localeCompare(a.date));
  const exps = live('expenses').filter(x => x.date.startsWith(mon)).sort((a, b) => b.date.localeCompare(a.date));
  const cur = monthAgg(mon);
  const byMethod = {}; for (const p of pays) byMethod[p.method] = (byMethod[p.method] || 0) + signed(p);
  const byCat = {}; for (const x of exps) byCat[x.category] = (byCat[x.category] || 0) + (Number(x.amount) || 0);
  const yy = Number(mon.slice(0, 4));
  const yearRows = Array.from({ length: 12 }, (_, i) => monthAgg(`${yy}-${pad(i + 1)}`));
  const sum = (arr, f) => arr.reduce((a, r) => a + f(r), 0);
  const tab = UI.kasaTab;
  const evName = id => { const e = byId('events', id); return e ? evTitle(e) : '—'; };
  const custName = id => { const e = byId('events', id); return e ? custOf(e).name : '—'; };
  let body;
  if (tab === 'kapora') {
    const ks = pays.filter(p => p.kind === 'Kapora');
    body = `<p class="m" style="margin-top:0">${esc(monLong(mon))} içinde alınan kaporalar</p>
    <table><thead><tr><th>Tarih</th><th>Müşteri / iş</th><th class="hide-sm">Çalışma tarihi</th><th class="hide-sm">Yöntem</th><th class="num">Kapora</th></tr></thead><tbody>${ks.map(p => { const e = byId('events', p.eventId); return `<tr data-act="editPayment" data-id="${p.id}" style="cursor:pointer"><td>${esc(fmtDate(p.date, { day: 'numeric', month: 'short' }))}</td><td>${esc(custName(p.eventId))}<br><small class="m">${esc(evName(p.eventId))}</small></td><td class="hide-sm">${e ? esc(fmtDate(e.date, { day: 'numeric', month: 'short', year: 'numeric' })) : '—'}</td><td class="hide-sm">${esc(p.method)}</td><td class="num">${money(p.amount)}</td></tr>`; }).join('') || '<tr><td colspan="5" class="empty">Bu ay kapora alınmadı.</td></tr>'}
    ${ks.length ? `<tr><th colspan="2">Toplam ${ks.length} kapora</th><th class="hide-sm"></th><th class="hide-sm"></th><th class="num">${money(kapSum(ks))}</th></tr>` : ''}</tbody></table>`;
  } else if (tab === 'is') {
    const evs = live('events').filter(e => e.date.startsWith(mon) && e.status !== 'İptal').sort(sortEv);
    const r = evs.map(e => { const ps = eventPayments(e.id); return { e, total: eventTotal(e), kap: kapSum(ps), paid: eventPaid(e.id), bal: eventBalance(e) }; });
    body = `<p class="m" style="margin-top:0">Çalışma tarihi ${esc(monLong(mon))} olan işler — kimden ne kadar kapora ve tahsilat alındı</p>
    <table><thead><tr><th>Müşteri / iş</th><th class="num hide-sm">İş bedeli</th><th class="num">Kapora</th><th class="num hide-sm">Tahsilat</th><th class="num">Kalan</th></tr></thead><tbody>${r.map(x => `<tr data-act="go" data-h="#/etkinlik/${x.e.id}" style="cursor:pointer"><td>${esc(custOf(x.e).name)}<br><small class="m">${esc(fmtDate(x.e.date, { day: 'numeric', month: 'short' }))} · ${esc(x.e.type)} · ${esc(sl(x.e.status))}</small></td><td class="num hide-sm">${money(x.total)}</td><td class="num">${money(x.kap)}</td><td class="num hide-sm">${money(x.paid)}</td><td class="num ${x.bal > 0 ? 'neg' : ''}">${money(x.bal)}</td></tr>`).join('') || '<tr><td colspan="5" class="empty">Bu ay çalışma tarihi olan iş yok.</td></tr>'}
    ${r.length ? `<tr><th>Toplam</th><th class="num hide-sm">${money(sum(r, x => x.total))}</th><th class="num">${money(sum(r, x => x.kap))}</th><th class="num hide-sm">${money(sum(r, x => x.paid))}</th><th class="num">${money(sum(r, x => x.bal))}</th></tr>` : ''}</tbody></table>`;
  } else if (tab === 'tahsilat') body = `<table><thead><tr><th>Tarih</th><th>Müşteri / iş</th><th class="hide-sm">Tür / yöntem</th><th class="num">Tutar</th></tr></thead><tbody>${pays.map(p => `<tr data-act="editPayment" data-id="${p.id}" style="cursor:pointer"><td>${esc(fmtDate(p.date, { day: 'numeric', month: 'short' }))}</td><td>${esc(custName(p.eventId))}<br><small class="m">${esc(p.kind)}</small></td><td class="hide-sm">${esc(p.kind)} · ${esc(p.method)}</td><td class="num ${p.kind === 'İade' ? 'neg' : ''}">${p.kind === 'İade' ? '−' : ''}${money(p.amount)}</td></tr>`).join('') || '<tr><td colspan="4" class="empty">Bu ay tahsilat yok.</td></tr>'}</tbody></table>`;
  else if (tab === 'gider') body = `<div class="head" style="margin-bottom:8px"><p class="m" style="margin:0">${esc(monLong(mon))} giderleri</p><button class="btn gold sm" data-act="newExpense">+ Gider ekle</button></div>
    <table><thead><tr><th>Tarih</th><th>Kategori</th><th class="hide-sm">Açıklama</th><th class="num">Tutar</th></tr></thead><tbody>${exps.map(x => `<tr data-act="editExpense" data-id="${x.id}" style="cursor:pointer"><td>${esc(fmtDate(x.date, { day: 'numeric', month: 'short' }))}</td><td>${esc(x.category)}</td><td class="hide-sm">${esc(x.note || '')}${x.eventId ? ' · ' + esc(evName(x.eventId)) : ''}</td><td class="num">${money(x.amount)}</td></tr>`).join('') || '<tr><td colspan="4" class="empty">Bu ay gider yok.</td></tr>'}
    ${exps.length ? `<tr><th colspan="3">Toplam</th><th class="num">${money(cur.gid)}</th></tr>` : ''}</tbody></table>`;
  else if (tab === 'yil') body = `<table><thead><tr><th>${yy}</th><th class="num hide-sm">İş</th><th class="num">Kapora</th><th class="num">Tahsilat</th><th class="num">Gider</th><th class="num hide-sm">Net</th></tr></thead><tbody>${yearRows.map(r => `<tr data-act="chartMonth" data-k="${r.k}" style="cursor:pointer"><td style="text-transform:capitalize">${new Date(yy, Number(r.k.slice(5)) - 1, 1).toLocaleDateString('tr-TR', { month: 'long' })}</td><td class="num hide-sm">${r.n}</td><td class="num">${money(r.kap)}</td><td class="num">${money(r.all)}</td><td class="num">${money(r.gid)}</td><td class="num hide-sm ${r.all - r.gid < 0 ? 'neg' : ''}">${money(r.all - r.gid)}</td></tr>`).join('')}
    <tr><th>Toplam</th><th class="num hide-sm">${sum(yearRows, r => r.n)}</th><th class="num">${money(sum(yearRows, r => r.kap))}</th><th class="num">${money(sum(yearRows, r => r.all))}</th><th class="num">${money(sum(yearRows, r => r.gid))}</th><th class="num hide-sm">${money(sum(yearRows, r => r.all - r.gid))}</th></tr></tbody></table>`;
  else body = `<div class="grid g2"><div><h3>Tahsilat yöntemleri</h3><table><tbody>${Object.entries(byMethod).map(([k, v]) => `<tr><td>${esc(k)}</td><td class="num">${money(v)}</td></tr>`).join('') || '<tr><td class="empty">—</td></tr>'}</tbody></table></div>
    <div><h3>Gider kategorileri</h3><table><tbody>${Object.entries(byCat).sort((a, b) => b[1] - a[1]).map(([k, v]) => `<tr><td>${esc(k)}</td><td class="num">${money(v)}</td></tr>`).join('') || '<tr><td class="empty">—</td></tr>'}</tbody></table></div></div>`;
  return `<div class="head"><div><h1>Finans</h1><p class="sub">Kapora, tahsilat, gider ve aylık rapor</p></div>
    <div class="btns"><button class="btn" data-act="newExpense">+ Gider</button><button class="btn gold" data-act="newPayment">+ Tahsilat</button></div></div>
  <div class="toolbar"><input type="month" value="${mon}" data-input="kasaMonth" style="max-width:220px" aria-label="Ay seçin"><button class="btn" data-act="csv">Excel'e aktar (CSV)</button></div>
  <p class="m" style="margin:-4px 0 10px;text-transform:capitalize"><b>${esc(monLong(mon))}</b></p>
  <div class="grid g4" style="margin-bottom:16px">
    <div class="card stat"><div class="k">Toplam tahsilat</div><div class="v gold">${money(cur.all)}</div></div>
    <div class="card stat"><div class="k">Alınan kapora</div><div class="v">${money(cur.kap)}</div></div>
    <div class="card stat"><div class="k">Gider</div><div class="v">${money(cur.gid)}</div></div>
    <div class="card stat"><div class="k">Net</div><div class="v ${cur.all - cur.gid < 0 ? 'neg' : 'pos'}">${money(cur.all - cur.gid)}</div></div></div>
  <div class="card" style="margin-bottom:16px"><div class="head" style="margin-bottom:6px"><h2 style="margin:0">${yy} aylık rapor</h2><span class="m">Bir aya dokunun, o ayı açar</span></div><div id="finChart"></div></div>
  <div class="tabs">${[['ozet', 'Özet'], ['kapora', 'Kaporalar'], ['is', 'İş bazında'], ['tahsilat', 'Tahsilatlar'], ['gider', 'Giderler'], ['yil', 'Yıllık tablo']].map(([k, l]) => `<button class="${tab === k ? 'on' : ''}" data-act="kasaTab" data-k="${k}">${l}</button>`).join('')}</div>
  <div class="card">${body}</div>`;
};

VIEWS.ayarlar = () => {
  const st = S.settings, g = META.gh;
  const tpl = Object.entries(st.taskTemplates || {});
  return `<div class="head"><div><h1>Ayarlar</h1><p class="sub">Sürüm ${APP_VERSION}</p></div></div>
  <div class="grid g2">
    <div class="grid" style="align-content:start">
      <form class="card" data-form="gh"><h2>GitHub bulut eşitleme</h2>
        <div class="infobox" style="margin-bottom:14px">Kayıtlar gizli bir GitHub deposunda <b>data.json</b> olarak saklanır; telefon ve bilgisayar aynı veriyi görür, GitHub her değişikliğin geçmişini tutar.
          <ol><li>github.com'da <b>Private</b> (gizli) yeni bir depo açın, ör. <code>davetkar-veri</code>.</li>
          <li>Settings → Developer settings → <b>Fine-grained tokens</b> → Generate. Repository access: yalnız bu depo. Permissions → <b>Contents: Read and write</b>.</li>
          <li>Aşağıya kullanıcı adınızı, depo adını ve token'ı girin. Her cihazda bir kez yapılır.</li></ol></div>
        <div class="fr"><div class="f"><label>GitHub kullanıcı adı</label><input name="owner" value="${esc(g.owner)}" autocapitalize="off" autocomplete="off"></div>
        <div class="f"><label>Depo adı</label><input name="repo" value="${esc(g.repo)}" placeholder="davetkar-veri" autocapitalize="off" autocomplete="off"></div></div>
        <div class="f"><label>Token</label><input name="token" type="password" value="${esc(g.token)}" placeholder="github_pat_…" autocomplete="off"></div>
        <div class="f"><label>Dosya yolu</label><input name="path" value="${esc(g.path || 'data.json')}" autocapitalize="off"></div>
        ${META.lastError ? `<div class="warnbox">${esc(META.lastError)}</div>` : ''}
        <p class="m">${META.lastSync ? 'Son eşitleme: ' + new Date(META.lastSync).toLocaleString('tr-TR') : 'Henüz eşitlenmedi.'} Token yalnız bu cihazda saklanır, depoya yazılmaz.</p>
        <div class="btns"><button class="btn pri">Kaydet ve eşitle</button>${ghReady() ? '<button type="button" class="btn danger" data-act="ghOff">Bağlantıyı kaldır</button>' : ''}</div></form>
      <div class="card"><h2>Yedek</h2><p class="m" style="margin-top:-4px">Cihaz son 14 günün günlük yedeğini otomatik tutar. Ayda bir dosya yedeği almanız önerilir.</p>
        <div class="btns"><button class="btn" data-act="exportJson">Yedek dosyası indir</button><label class="btn" style="margin:0;color:var(--ink)">Yedekten geri yükle<input type="file" accept=".json,application/json" data-input="importJson" hidden></label><button class="btn" data-act="showBackups">Günlük yedekler</button></div></div>
    </div>
    <div class="grid" style="align-content:start">
      <form class="card" data-form="biz"><h2>İşletme</h2>
        <div class="f"><label>İşletme adı</label><input name="bizName" value="${esc(st.bizName)}"></div>
        <div class="fr"><div class="f"><label>Telefon</label><input name="bizPhone" value="${esc(st.bizPhone)}"></div><div class="f"><label>Adres</label><input name="bizAddress" value="${esc(st.bizAddress)}"></div></div>
        <div class="f"><label>Etkinlik türleri (her satıra bir)</label><textarea name="eventTypes">${esc(st.eventTypes.join('\n'))}</textarea></div>
        <div class="f"><label>Salonlar (her satıra bir)</label><textarea name="salons" style="min-height:50px">${esc(st.salons.join('\n'))}</textarea></div>
        <div class="f"><label>Ek hizmetler — “Ad = fiyat” (her satıra bir)</label><textarea name="services">${esc(st.services.map(s => `${s.name} = ${s.price || 0}`).join('\n'))}</textarea></div>
        <div class="f"><label>Gider kategorileri (her satıra bir)</label><textarea name="expenseCats">${esc(st.expenseCats.join('\n'))}</textarea></div>
        <h3 style="margin-top:6px">İş akışı şablonları</h3><p class="m" style="margin-top:-4px">Yeni rezervasyonda türüne göre görev listesi otomatik oluşur; türün şablonu yoksa “Genel” kullanılır.</p>
        ${tpl.map(([k, v]) => `<div class="f"><label>${esc(k)}</label><textarea name="tpl:${esc(k)}">${esc(v.join('\n'))}</textarea></div>`).join('')}
        <div class="f"><label>Yeni şablon ekle — tür adı</label><input name="newTplName" placeholder="ör. Nişan"></div>
        <h3 style="margin-top:16px">WhatsApp mesajları</h3>
        <p class="m" style="margin-top:-4px">Kullanılabilir alanlar: ${esc(WA_FIELDS)}</p>
        <div class="f"><label>Hatırlatma kaç gün önce gönderilsin</label><input name="reminderDays" type="number" min="0" max="30" inputmode="numeric" value="${esc(remindDays())}" style="max-width:120px"></div>
        ${Object.keys(WA_DEFAULTS).map(k => `<div class="f"><label>${WA_LABELS[k]}</label><textarea name="wa:${k}" style="min-height:120px">${esc((st.waTemplates || {})[k] || WA_DEFAULTS[k])}</textarea></div>`).join('')}
        <button class="btn pri">Kaydet</button></form>
    </div>
  </div>`;
};

/* ---------- formlar (modal) ---------- */
function openModal(html) { $('#modalBody').innerHTML = html; const d = $('#modal'); if (!d.open) d.showModal(); const f = d.querySelector('input:not([type=hidden]):not([type=checkbox]),select'); if (f && matchMedia('(min-width:761px)').matches) f.focus(); }
function closeModal() { const d = $('#modal'); if (d.open) d.close(); }
const mhead = t => `<div class="mhead"><h2>${t}</h2><button type="button" class="x" data-act="close" aria-label="Kapat">×</button></div>`;
const opts = (list, sel) => list.map(o => `<option ${o === sel ? 'selected' : ''}>${esc(o)}</option>`).join('');

function eventForm(e) {
  const st = S.settings, isNew = !e.id;
  const c = e.customerId ? byId('customers', e.customerId) : null;
  const chosen = new Map((e.services || []).map(s => [s.name, s]));
  const catalog = [...st.services]; for (const s of e.services || []) if (!catalog.find(x => x.name === s.name)) catalog.push(s);
  const kaps = e.id ? eventPayments(e.id).filter(p => p.kind === 'Kapora') : [];
  const types = !e.type || st.eventTypes.includes(e.type) ? st.eventTypes : [...st.eventTypes, e.type];
  const extrasOpen = !isNew && ((e.services || []).length || Number(e.discount) || e.guests);
  openModal(`<form data-form="event" data-id="${e.id || ''}">${mhead(isNew ? 'Yeni rezervasyon' : 'Rezervasyonu düzenle')}
    <datalist id="custList">${live('customers').map(x => `<option value="${esc(x.name)}">${esc(x.phone || '')}</option>`).join('')}</datalist>
    <div class="f"><label>İş adı</label><input name="title" value="${esc(e.title || '')}" placeholder="ör. Beren & Enes nişanı — boş kalırsa müşteri adı yazılır"></div>
    <div class="f"><label>Müşteri adı *</label><input name="cname" list="custList" required value="${esc(c ? c.name : '')}" data-input="custPick" autocomplete="off"></div>
    <div class="fr"><div class="f"><label>Müşteri telefonu</label><input name="cphone" type="tel" inputmode="tel" value="${esc(c ? c.phone : '')}" placeholder="05xx xxx xx xx"></div>
    <div class="f"><label>Müşteri e-posta</label><input name="cemail" type="email" inputmode="email" autocapitalize="off" value="${esc(c ? c.email || '' : '')}" placeholder="ornek@mail.com"></div></div>
    <div class="fr"><div class="f"><label>İş türü</label><select name="type">${opts(types, e.type || st.eventTypes[0])}</select></div>
    <div class="f"><label>Durum</label><select name="status">${STATUSES.map(s => `<option value="${s}" ${s === (e.status || 'Kesin') ? 'selected' : ''}>${sl(s)}</option>`).join('')}</select></div></div>
    <div class="fr3"><div class="f"><label>Çalışma tarihi *</label><input name="date" type="date" required value="${esc(e.date || today())}"></div>
    <div class="f"><label>Başlangıç saati</label><input name="start" type="time" value="${esc(e.start || '')}"></div>
    <div class="f"><label>Bitiş saati</label><input name="end" type="time" value="${esc(e.end || '')}"></div></div>
    <div class="fr keep"><div class="f"><label>İş bedeli ₺</label><input name="basePrice" inputmode="decimal" value="${esc(moneyInput(e.basePrice))}" placeholder="0"></div>
    <div class="f"><label>Alınan kapora ₺</label><input name="deposit" inputmode="decimal" value="${esc(moneyInput(kapSum(kaps)))}" placeholder="0" ${kaps.length > 1 ? 'readonly' : ''}></div></div>
    ${kaps.length > 1 ? '<p class="m" style="margin:-6px 0 12px">Bu işte birden çok kapora kaydı var; tek tek ödeme listesinden düzenlenir.</p>' : ''}
    <div class="f"><label>Notlar</label><textarea name="notes" placeholder="Menü, tema, renkler, özel istekler…">${esc(e.notes || '')}</textarea></div>
    <details class="more" ${extrasOpen ? 'open' : ''}><summary>Diğer ayrıntılar (isteğe bağlı)</summary>
      <div class="fr"><div class="f"><label>Kişi sayısı</label><input name="guests" type="number" min="0" inputmode="numeric" value="${esc(e.guests || '')}"></div>
      <div class="f"><label>Kapora ödeme yöntemi</label><select name="depMethod">${opts(METHODS, (kaps[0] && kaps[0].method) || 'Nakit')}</select></div></div>
      ${st.salons.length > 1 ? `<div class="f"><label>Salon</label><select name="salon">${opts(st.salons, e.salon || st.salons[0])}</select></div>` : `<input type="hidden" name="salon" value="${esc(e.salon || st.salons[0] || '')}">`}
      <label>Ek hizmetler (iş bedeline eklenir)</label><div class="f">${catalog.map((s, i) => { const on = chosen.has(s.name); return `<div class="svc"><input type="checkbox" name="svc${i}" ${on ? 'checked' : ''} aria-label="${esc(s.name)}"><span>${esc(s.name)}</span><input name="svcp${i}" inputmode="decimal" placeholder="₺" value="${esc(moneyInput(on ? chosen.get(s.name).price : s.price))}" data-name="${esc(s.name)}"></div>`; }).join('')}</div>
      <div class="f"><label>İndirim ₺</label><input name="discount" inputmode="decimal" value="${esc(moneyInput(e.discount))}" placeholder="0"></div>
    </details>
    <div id="conflictBox"></div>
    <div class="mfoot"><button type="button" class="btn" data-act="close">Vazgeç</button><button class="btn pri">Kaydet</button></div></form>`);
}
function paymentForm(p) {
  const evs = live('events').filter(e => e.status !== 'İptal' || e.id === p.eventId).sort(sortEv).reverse();
  const ev = p.eventId ? byId('events', p.eventId) : null;
  openModal(`<form data-form="payment" data-id="${p.id || ''}">${mhead(p.id ? 'Ödemeyi düzenle' : 'Ödeme al')}
    <div class="f"><label>Etkinlik *</label><select name="eventId" required><option value="">Seçin…</option>${evs.map(e => `<option value="${e.id}" ${e.id === p.eventId ? 'selected' : ''}>${esc(fmtDate(e.date, { day: '2-digit', month: '2-digit', year: 'numeric' }))} · ${esc(evTitle(e))}${eventBalance(e) > 0 ? ' · kalan ' + money(eventBalance(e)) : ''}</option>`).join('')}</select></div>
    <div class="fr"><div class="f"><label>Tutar ₺ *</label><input name="amount" inputmode="decimal" required value="${esc(moneyInput(p.amount ?? (ev ? Math.max(0, eventBalance(ev)) : '')))}"></div>
    <div class="f"><label>Tarih</label><input name="date" type="date" value="${esc(p.date || today())}"></div></div>
    <div class="fr"><div class="f"><label>Ödeme türü</label><select name="kind">${opts(KINDS, p.kind || (ev && eventPaid(ev.id) === 0 ? 'Kapora' : 'Ara ödeme'))}</select></div>
    <div class="f"><label>Yöntem</label><select name="method">${opts(METHODS, p.method || 'Nakit')}</select></div></div>
    <div class="f"><label>Not</label><input name="note" value="${esc(p.note || '')}"></div>
    <div class="mfoot">${p.id ? '<button type="button" class="btn danger" data-act="delPayment" data-id="' + p.id + '" style="margin-right:auto">Sil</button>' : ''}<button type="button" class="btn" data-act="close">Vazgeç</button><button class="btn pri">Kaydet</button></div></form>`);
}
function expenseForm(x) {
  const evs = live('events').sort(sortEv).reverse().slice(0, 200);
  openModal(`<form data-form="expense" data-id="${x.id || ''}">${mhead(x.id ? 'Gideri düzenle' : 'Gider ekle')}
    <div class="fr"><div class="f"><label>Tutar ₺ *</label><input name="amount" inputmode="decimal" required value="${esc(moneyInput(x.amount))}"></div>
    <div class="f"><label>Tarih</label><input name="date" type="date" value="${esc(x.date || today())}"></div></div>
    <div class="f"><label>Kategori</label><select name="category">${opts(S.settings.expenseCats, x.category || S.settings.expenseCats[0])}</select></div>
    <div class="f"><label>Açıklama</label><input name="note" value="${esc(x.note || '')}"></div>
    <div class="f"><label>İlgili etkinlik (isteğe bağlı)</label><select name="eventId"><option value="">—</option>${evs.map(e => `<option value="${e.id}" ${e.id === x.eventId ? 'selected' : ''}>${esc(fmtDate(e.date, { day: '2-digit', month: '2-digit', year: 'numeric' }))} · ${esc(evTitle(e))}</option>`).join('')}</select></div>
    <div class="mfoot">${x.id ? '<button type="button" class="btn danger" data-act="delExpense" data-id="' + x.id + '" style="margin-right:auto">Sil</button>' : ''}<button type="button" class="btn" data-act="close">Vazgeç</button><button class="btn pri">Kaydet</button></div></form>`);
}
function customerForm(c) {
  openModal(`<form data-form="customer" data-id="${c.id || ''}">${mhead(c.id ? 'Müşteriyi düzenle' : 'Yeni müşteri')}
    <div class="f"><label>Ad soyad *</label><input name="name" required value="${esc(c.name || '')}"></div>
    <div class="fr"><div class="f"><label>Telefon</label><input name="phone" type="tel" value="${esc(c.phone || '')}"></div>
    <div class="f"><label>E-posta</label><input name="email" type="email" autocapitalize="off" value="${esc(c.email || '')}"></div></div>
    <div class="f"><label>Notlar</label><textarea name="notes">${esc(c.notes || '')}</textarea></div>
    <div class="mfoot">${c.id ? '<button type="button" class="btn danger" data-act="delCustomer" data-id="' + c.id + '" style="margin-right:auto">Sil</button>' : ''}<button type="button" class="btn" data-act="close">Vazgeç</button><button class="btn pri">Kaydet</button></div></form>`);
}

function findOrCreateCustomer(name, phone, email = '') {
  name = name.trim(); phone = phone.trim(); email = email.trim(); const p = waPhone(phone);
  let c = live('customers').find(x => p && waPhone(x.phone) === p) || live('customers').find(x => norm(x.name) === norm(name) && (!p || !x.phone));
  if (c) {
    if (c.name !== name || (phone && c.phone !== phone) || (email && c.email !== email)) { c = { ...c, name, phone: phone || c.phone, email: email || c.email || '' }; upsert('customers', c); }
    return c;
  }
  c = { id: uid(), name, phone, email, notes: '', createdAt: Date.now() };
  upsert('customers', c); return c;
}

const FORMS = {
  async event(f, fd) {
    const id = f.dataset.id; const old = id ? byId('events', id) : null;
    const c = findOrCreateCustomer(fd.get('cname'), fd.get('cphone') || '', fd.get('cemail') || '');
    const services = [];
    f.querySelectorAll('.svc').forEach((row, i) => { if (row.querySelector(`[name=svc${i}]`).checked) { const pi = row.querySelector(`[name=svcp${i}]`); services.push({ name: pi.dataset.name, price: parseMoney(pi.value) }); } });
    const type = fd.get('type');
    const e = {
      ...(old || {}), id: id || uid(), customerId: c.id, title: String(fd.get('title') || '').trim(), type, status: fd.get('status'), date: fd.get('date'),
      start: fd.get('start'), end: fd.get('end'), guests: fd.get('guests'), salon: fd.get('salon'),
      basePrice: parseMoney(fd.get('basePrice')), discount: parseMoney(fd.get('discount')), services, notes: fd.get('notes').trim()
    };
    if (!old) {
      e.createdAt = Date.now();
      const tpl = S.settings.taskTemplates[type] || S.settings.taskTemplates['Genel'] || [];
      e.tasks = tpl.map(t => ({ id: uid(), title: t, done: false }));
    }
    const conf = e.status !== 'İptal' ? conflicts(e) : [];
    if (conf.length && !f.dataset.confirmed) {
      f.dataset.confirmed = '1';
      $('#conflictBox').innerHTML = `<div class="warnbox">⚠︎ Bu saatte aynı salonda başka rezervasyon var: ${conf.map(o => esc(evTitle(o) + ' ' + (o.start || '') + '–' + (o.end || ''))).join(', ')}. Yine de kaydetmek için tekrar “Kaydet”e basın.</div>`;
      return false;
    }
    await upsert('events', e);
    // Alınan kapora: işin tek kapora kaydını oluşturur / günceller / siler
    const dep = parseMoney(fd.get('deposit')), method = fd.get('depMethod') || 'Nakit';
    const kaps = eventPayments(e.id).filter(p => p.kind === 'Kapora');
    if (kaps.length <= 1) {
      const k = kaps[0];
      if (dep > 0 && (!k || Number(k.amount) !== dep || k.method !== method))
        await upsert('payments', { ...(k || { id: uid(), eventId: e.id, date: today(), kind: 'Kapora', note: '' }), amount: dep, method });
      else if (dep <= 0 && k) await remove('payments', k.id);
    }
    if (dep > 0) { const t = (e.tasks || []).find(t => /kapora/i.test(t.title)); if (t && !t.done) { t.done = true; await upsert('events', e); } }
    toast(old ? 'Rezervasyon güncellendi' : 'Rezervasyon kaydedildi');
    if (!old) location.hash = '#/etkinlik/' + e.id;
    if (e.status === 'Kesin' && !waSentAt(e, 'bilgi') && (!old || old.status !== 'Kesin')) setTimeout(() => waPrompt(e.id), 120);
  },
  async payment(f, fd) {
    const amount = parseMoney(fd.get('amount')); if (amount <= 0) { toast('Tutar girin'); return false; }
    const old = f.dataset.id ? byId('payments', f.dataset.id) : {};
    await upsert('payments', { ...old, id: f.dataset.id || uid(), eventId: fd.get('eventId'), amount, date: fd.get('date') || today(), kind: fd.get('kind'), method: fd.get('method'), note: fd.get('note').trim() });
    toast('Ödeme kaydedildi');
  },
  async expense(f, fd) {
    const amount = parseMoney(fd.get('amount')); if (amount <= 0) { toast('Tutar girin'); return false; }
    const old = f.dataset.id ? byId('expenses', f.dataset.id) : {};
    await upsert('expenses', { ...old, id: f.dataset.id || uid(), amount, date: fd.get('date') || today(), category: fd.get('category'), note: fd.get('note').trim(), eventId: fd.get('eventId') || '' });
    toast('Gider kaydedildi');
  },
  async customer(f, fd) {
    const old = f.dataset.id ? byId('customers', f.dataset.id) : {};
    await upsert('customers', { ...old, id: f.dataset.id || uid(), name: fd.get('name').trim(), phone: fd.get('phone').trim(), email: fd.get('email').trim(), notes: fd.get('notes').trim() });
    toast('Müşteri kaydedildi');
  },
  async addTask(f, fd) {
    const e = byId('events', f.dataset.ev); const title = fd.get('title').trim(); if (!e || !title) return false;
    e.tasks = [...(e.tasks || []), { id: uid(), title, done: false }]; await upsert('events', e);
  },
  async gh(f, fd) {
    META.gh = { owner: fd.get('owner').trim(), repo: fd.get('repo').trim(), token: fd.get('token').trim(), path: fd.get('path').trim() || 'data.json' };
    META.lastError = ''; await KV.set('meta', META);
    if (!ghReady()) { toast('Kullanıcı adı, depo ve token gerekli'); return false; }
    await sync(true);
  },
  async biz(f, fd) {
    const lines = k => String(fd.get(k) || '').split('\n').map(s => s.trim()).filter(Boolean);
    const st = S.settings;
    st.bizName = fd.get('bizName').trim(); st.bizPhone = fd.get('bizPhone').trim(); st.bizAddress = fd.get('bizAddress').trim();
    st.eventTypes = lines('eventTypes').length ? lines('eventTypes') : st.eventTypes;
    st.salons = lines('salons').length ? lines('salons') : st.salons;
    st.expenseCats = lines('expenseCats').length ? lines('expenseCats') : st.expenseCats;
    st.services = lines('services').map(l => { const [n, p] = l.split('='); return { name: n.trim(), price: parseMoney(p) }; }).filter(s => s.name);
    const tt = {};
    for (const [k, v] of fd.entries()) if (k.startsWith('tpl:')) { const arr = String(v).split('\n').map(s => s.trim()).filter(Boolean); if (arr.length) tt[k.slice(4)] = arr; }
    const nn = String(fd.get('newTplName') || '').trim(); if (nn && !tt[nn]) tt[nn] = [...(tt['Genel'] || [])];
    if (!tt['Genel']) tt['Genel'] = DEFAULT_SETTINGS().taskTemplates['Genel'];
    st.taskTemplates = tt;
    st.waTemplates = {}; for (const k of Object.keys(WA_DEFAULTS)) { const v = String(fd.get('wa:' + k) || '').trim(); st.waTemplates[k] = v || WA_DEFAULTS[k]; }
    { const n = parseInt(fd.get('reminderDays'), 10); st.reminderDays = Number.isFinite(n) ? Math.max(0, Math.min(30, n)) : 3; }
    await saveSettings(); toast('Ayarlar kaydedildi');
  }
};

/* ---------- etkileşimler ---------- */
const ACT = {
  close: () => closeModal(),
  sync: () => sync(true),
  print: () => window.print(),
  newEvent: el => {
    const st = S.settings;
    eventForm({ date: el.dataset.date || (location.hash.startsWith('#/takvim') ? UI.calSel : today()), customerId: el.dataset.cust || '', status: 'Kesin', type: st.eventTypes[0] });
  },
  editEvent: el => eventForm(byId('events', el.dataset.id)),
  newPayment: el => paymentForm({ eventId: el.dataset.ev || '' }),
  editPayment: el => paymentForm(byId('payments', el.dataset.id)),
  newExpense: el => expenseForm({ eventId: el.dataset.ev || '' }),
  editExpense: el => expenseForm(byId('expenses', el.dataset.id)),
  newCustomer: () => customerForm({}),
  editCustomer: el => customerForm(byId('customers', el.dataset.id)),
  async delPayment(el) { if (confirm('Bu ödeme silinsin mi?')) { await remove('payments', el.dataset.id); closeModal(); render(); toast('Silindi'); } },
  async delExpense(el) { if (confirm('Bu gider silinsin mi?')) { await remove('expenses', el.dataset.id); closeModal(); render(); toast('Silindi'); } },
  async delCustomer(el) {
    const n = live('events').filter(e => e.customerId === el.dataset.id).length;
    if (n) { alert(`Bu müşterinin ${n} rezervasyonu var. Önce rezervasyonları silin.`); return; }
    if (confirm('Müşteri silinsin mi?')) { await remove('customers', el.dataset.id); closeModal(); location.hash = '#/musteriler'; toast('Silindi'); }
  },
  async delEvent(el) {
    const pays = eventPayments(el.dataset.id);
    if (!confirm(`Rezervasyon${pays.length ? ' ve ' + pays.length + ' ödeme kaydı' : ''} silinsin mi? İptal etmek için “İptal” durumunu kullanmanız önerilir.`)) return;
    for (const p of pays) await remove('payments', p.id);
    await remove('events', el.dataset.id); location.hash = '#/rezervasyonlar'; toast('Silindi');
  },
  async setStatus(el) {
    const cur = byId('events', el.dataset.id); const e = { ...cur, status: el.dataset.s };
    if (e.status === 'Tamamlandı' && eventBalance(e) > 0 && !confirm(`Kalan bakiye ${money(eventBalance(e))}. Yine de tamamlandı olarak işaretlensin mi?`)) return;
    await upsert('events', e); render({ keep: true });
    if (e.status === 'Kesin' && cur.status !== 'Kesin' && !waSentAt(e, 'bilgi')) waPrompt(e.id);
  },
  async waSent(el) {
    // Bağlantı WhatsApp'ı açar; burada yalnızca “gönderildi” işaretlenir
    const e = byId('events', el.dataset.id); if (!e) return; const kind = el.dataset.kind;
    e.wa = { ...(e.wa || {}), [kind]: Date.now() };
    if (kind === 'hatirlat') for (const t of e.tasks || []) if (/hatırlat/i.test(t.title)) t.done = true;
    await upsert('events', e);
    setTimeout(() => { closeModal(); render({ keep: true }); }, 400);
  },
  async toggleTask(el, ev) {
    ev.stopPropagation();
    const e = byId('events', el.dataset.ev); const k = (e.tasks || []).find(t => t.id === el.dataset.task); if (!k) return;
    k.done = el.checked; await upsert('events', e);
    const lab = el.closest('.check'); if (lab) lab.classList.toggle('done', k.done);
    if (location.hash.startsWith('#/etkinlik')) render();
  },
  async delTask(el, ev) {
    ev.preventDefault();
    const e = byId('events', el.dataset.ev); e.tasks = (e.tasks || []).filter(t => t.id !== el.dataset.task); await upsert('events', e); render();
  },
  calDay: el => { UI.calSel = el.dataset.d; const d = parseYmd(el.dataset.d); UI.calY = d.getFullYear(); UI.calM = d.getMonth(); render(); setTimeout(() => document.querySelectorAll('.card')[1]?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 30); },
  calMove: el => { UI.calM += Number(el.dataset.n); if (UI.calM < 0) { UI.calM = 11; UI.calY--; } if (UI.calM > 11) { UI.calM = 0; UI.calY++; } render({ keep: true }); },
  calToday: () => { const d = new Date(); UI.calY = d.getFullYear(); UI.calM = d.getMonth(); UI.calSel = today(); render(); },
  resFilter: el => { UI.resFilter = el.dataset.k; render({ keep: true }); },
  kasaTab: el => { UI.kasaTab = el.dataset.k; render({ keep: true }); },
  chartMonth: el => { UI.kasaMonth = el.dataset.k; render({ keep: true }); },
  go: el => { location.hash = el.dataset.h; },
  async ghOff() { if (!confirm('GitHub bağlantısı bu cihazdan kaldırılsın mı? Veriler cihazda kalır.')) return; META.gh = { owner: '', repo: '', path: 'data.json', token: '' }; META.lastError = ''; await KV.set('meta', META); render(); updateSyncBadge(); },
  exportJson: () => download(`davetkar-yedek-${today()}.json`, JSON.stringify(S, null, 1), 'application/json'),
  async showBackups() {
    const keys = (await KV.keys()).filter(k => String(k).startsWith('bk-')).sort().reverse();
    openModal(`${mhead('Günlük yedekler')}<p class="m">Cihaz her gün ilk açılışta bir yedek alır. Geri yüklemek mevcut verinin yerine geçer (önce bugünün yedeği alınır).</p>
      <div class="list">${keys.map(k => `<div class="row"><div class="grow t">${esc(fmtDate(k.slice(3)))}</div><button class="btn sm" data-act="restoreBk" data-k="${esc(k)}">Geri yükle</button></div>`).join('') || '<div class="empty">Henüz yedek yok.</div>'}</div>`);
  },
  async restoreBk(el) {
    if (!confirm('Bu yedek geri yüklensin mi? Şu anki veriler bu yedekle değiştirilecek.')) return;
    const data = await KV.get(el.dataset.k); await replaceAll(data); closeModal();
  },
  csv: () => {
    const mon = UI.kasaMonth; const rows = [['Tarih', 'Tür', 'Kategori/Ödeme türü', 'Yöntem', 'Etkinlik', 'Açıklama', 'Tutar']];
    for (const p of live('payments').filter(p => p.date.startsWith(mon))) { const e = byId('events', p.eventId); rows.push([p.date, 'Tahsilat', p.kind, p.method, e ? evTitle(e) : '', p.note || '', String(signed(p)).replace('.', ',')]); }
    for (const x of live('expenses').filter(x => x.date.startsWith(mon))) { const e = byId('events', x.eventId); rows.push([x.date, 'Gider', x.category, '', e ? evTitle(e) : '', x.note || '', String(-(Number(x.amount) || 0)).replace('.', ',')]); }
    rows.sort((a, b) => a === rows[0] ? -1 : b === rows[0] ? 1 : a[0].localeCompare(b[0]));
    download(`davetkar-finans-${mon}.csv`, '﻿' + rows.map(r => r.map(v => `"${String(v).replace(/"/g, '""')}"`).join(';')).join('\r\n'), 'text/csv');
  }
};
async function replaceAll(data) {
  await KV.set('bk-' + today() + '-once-' + Date.now().toString(36), S);
  const incoming = normalizeState(data); const now = Date.now();
  // geri yüklenen kayıtlar en yeni sayılsın; yedekte olmayanlar silinmiş işaretlensin ki eşitlemede geri gelmesin
  const ids = {}; for (const c of COLLS) { ids[c] = new Set(incoming[c].map(r => r.id)); incoming[c].forEach(r => r.updatedAt = now); }
  for (const c of COLLS) for (const r of S[c]) if (!ids[c].has(r.id)) incoming[c].push({ id: r.id, deleted: true, updatedAt: now });
  incoming.settings.updatedAt = now;
  S = incoming; await persist(); render(); toast('Geri yüklendi');
}
function download(name, text, type) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name;
  document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}

document.addEventListener('click', e => {
  const el = e.target.closest('[data-act]'); if (!el) return;
  const fn = ACT[el.dataset.act]; if (!fn) return;
  if (el.tagName !== 'INPUT' && !el.dataset.pass) e.preventDefault();
  fn(el, e);
});
document.addEventListener('submit', async e => {
  const f = e.target.closest('[data-form]'); if (!f) return; e.preventDefault();
  const btn = f.querySelector('button:not([type=button])'); if (btn) btn.disabled = true;
  try {
    const r = await FORMS[f.dataset.form](f, new FormData(f));
    if (r !== false) { if (f.closest('dialog')) closeModal(); render(); }
  } catch (err) { console.error(err); toast('Hata: ' + (err.message || err), 5000); }
  finally { if (btn) btn.disabled = false; }
});
let inputT;
document.addEventListener('input', e => {
  const k = e.target.dataset.input; if (!k) return;
  if (k === 'resQ' || k === 'custQ') { UI.q = e.target.value; clearTimeout(inputT); inputT = setTimeout(() => { const pos = e.target.selectionStart; render(); const i = $(`[data-input=${k}]`); if (i) { i.focus(); try { i.setSelectionRange(pos, pos); } catch (_) {} } }, 200); }
  if (k === 'custPick') { const c = live('customers').find(x => x.name === e.target.value); const ph = e.target.form?.cphone; if (c && ph && !ph.value) ph.value = c.phone || ''; }
});
document.addEventListener('change', async e => {
  const k = e.target.dataset.input; if (!k) return;
  if (k === 'resStatus') { UI.resStatus = e.target.value; render(); }
  if (k === 'kasaMonth' && e.target.value) { UI.kasaMonth = e.target.value; render(); }
  if (k === 'importJson') {
    const file = e.target.files[0]; if (!file) return;
    try {
      const data = JSON.parse(await file.text());
      if (!data || !Array.isArray(data.events)) throw new Error('Bu bir Davetkar yedek dosyası değil');
      if (confirm(`Yedekte ${data.events.length} rezervasyon, ${(data.payments || []).length} ödeme var. Mevcut verilerin yerine geçsin mi?`)) await replaceAll(data);
    } catch (err) { toast('Dosya okunamadı: ' + err.message, 5000); }
    e.target.value = '';
  }
});
$('#modal').addEventListener('click', e => { if (e.target.id === 'modal') closeModal(); });
window.addEventListener('hashchange', () => { UI.q = ''; closeModal(); render(); });
window.addEventListener('online', () => scheduleSync(500));
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') scheduleSync(300); });

/* ---------- açılış ---------- */
(async function boot() {
  await KV.init();
  try { if (navigator.storage && navigator.storage.persist) await navigator.storage.persist(); } catch (_) {}
  const st = await KV.get('state'); if (st) S = normalizeState(st);
  const m = await KV.get('meta'); if (m) META = Object.assign(META, m, { gh: Object.assign(META.gh, m.gh || {}) });
  await dailyBackup().catch(() => {});
  render(); updateSyncBadge();
  if (ghReady()) sync();
  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) navigator.serviceWorker.register('sw.js').catch(() => {});
})();
