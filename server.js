const http = require('http');
const fs = require('fs');
const path = require('path');
const WebSocket = require('ws');
const pkg = require('tiktok-live-connector');
const ConnectionClass = pkg.TikTokLiveConnection || pkg.WebcastPushConnection;

const PORT = process.env.PORT || 3000;
const CONFIG_FILE = path.join(__dirname, 'config.json');

let config = {
  username: process.env.TIKTOK_USERNAME || 'nova_scrolls',
  apiKey: process.env.EULER_API_KEY || 'euler_h373aXoDCVkDQmvrs8sTS6kvhyYwJL7adw68CXMax1G',
  paused: false
};

if (fs.existsSync(CONFIG_FILE)) {
  try { config = Object.assign(config, JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf8'))); } catch (e) {}
}
function saveConfig() {
  try { fs.writeFileSync(CONFIG_FILE, JSON.stringify(config, null, 2)); } catch (e) {}
}

let connection = null;
let isConnected = false;

// ذاكرة آخر دولة كتبها كل مشاهد (صالحة لمدة 15 دقيقة)
const userCountryMemory = new Map();
const MEMORY_MS = 15 * 60 * 1000;

// ✅ عداد لايكات لكل مستخدم (كل 100 لايك = 1 نقطة)
const userLikeAccum = new Map();

const HTML_GAME = `<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no, viewport-fit=cover">
<title>سباق الدول التفاعلي</title>
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; font-family: 'Segoe UI', Tahoma, Arial, sans-serif; user-select: none; -webkit-tap-highlight-color: transparent; }
  html, body { width: 100%; height: 100vh; height: 100dvh; background: #000; color: #fff; overflow: hidden; }
  body { display: flex; flex-direction: column; padding: env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left); }
  .top-bar { display: flex; justify-content: space-between; align-items: center; gap: 6px; padding: 8px 10px; background: linear-gradient(180deg, #111a0f 0%, #1c2919 100%); border-bottom: 2px solid #d4af37; z-index: 20; height: 74px; flex-shrink: 0; }
  .top-card { flex: 1; display: flex; align-items: center; justify-content: space-between; padding: 6px 10px; border-radius: 10px; background: rgba(20,30,20,0.9); border: 2px solid #555; font-weight: 800; box-shadow: 0 2px 6px rgba(0,0,0,0.6); overflow: hidden; gap: 4px; }
  .top-card.gold { border-color: #ffd700; background: linear-gradient(135deg, #3a2e0b, #1c1703); }
  .top-card.silver { border-color: #cfd8dc; background: linear-gradient(135deg, #2b3236, #16191b); }
  .top-card.bronze { border-color: #cd7f32; background: linear-gradient(135deg, #362214, #1a1009); }
  .top-card .medal-flag { display: flex; align-items: center; gap: 4px; font-size: 22px; }
  .top-card .score { font-size: 28px; direction: ltr; font-weight: 900; text-shadow: 0 2px 4px #000; }
  .top-card.gold .score { color: #ffeb3b; }
  .top-card.silver .score { color: #eceff1; }
  .top-card.bronze .score { color: #ffb74d; }
  .hint-bar { background: rgba(212,175,55,0.18); color: #ffd700; font-size: 13px; font-weight: 700; text-align: center; padding: 5px; border-bottom: 1px solid rgba(212,175,55,0.35); flex-shrink: 0; direction: rtl; }
  .track-container { flex: 1; position: relative; display: flex; flex-direction: column; background: #1e5b27; overflow: hidden; }
  .lane { flex: 1; position: relative; display: flex; align-items: center; border-bottom: 1px solid rgba(0,0,0,0.18); overflow: hidden; }
  .lane:nth-child(odd) { background: #2e7d32; }
  .lane:nth-child(even) { background: #256b29; }
  .lane::after { content: ''; position: absolute; left: 0; right: 0; top: 50%; border-top: 2px dashed rgba(255,255,255,0.08); pointer-events: none; }
  .lane-num { position: absolute; left: 5px; top: 50%; transform: translateY(-50%); background: rgba(0,0,0,0.8); color: #ffd700; font-size: 16px; font-weight: 900; padding: 3px 9px; border-radius: 8px; border: 1.5px solid rgba(255,215,0,0.65); z-index: 4; direction: ltr; min-width: 34px; text-align: center; box-shadow: 0 0 8px rgba(255,215,0,0.3); }
  .country-watermark { position: absolute; left: 22%; font-size: clamp(18px, 3vw, 28px); font-weight: 900; letter-spacing: 2px; color: rgba(255,255,255,0.14); text-transform: uppercase; pointer-events: none; z-index: 1; white-space: nowrap; }
  .finish-line { position: absolute; right: 0; top: 0; bottom: 0; width: 14px; background: repeating-linear-gradient(0deg, #fff 0px, #fff 10px, #111 10px, #111 20px); border-left: 2px solid #000; z-index: 10; }
  .horse-wrap { position: absolute; left: 5%; display: flex; align-items: center; gap: 5px; z-index: 5; transition: left 0.35s cubic-bezier(0.22,1,0.36,1); }
  .flag-pill { display: inline-flex; align-items: center; justify-content: center; background: rgba(0,0,0,0.55); border: 1px solid rgba(255,255,255,0.4); border-radius: 6px; padding: 2px 6px; font-size: 18px; line-height: 1; }
  .horse-sprite { font-size: 30px; line-height: 1; transform: scaleX(-1); filter: drop-shadow(0 0 8px #00ffcc) drop-shadow(0 0 14px #00e676); animation: gallop 0.45s infinite alternate ease-in-out; }
  .horse-wrap.gold .horse-sprite { filter: drop-shadow(0 0 8px #ffd700) drop-shadow(0 0 16px #ff9800); }
  .horse-wrap.cyan .horse-sprite { filter: drop-shadow(0 0 8px #00e5ff) drop-shadow(0 0 14px #00b0ff); }
  @keyframes gallop { from { transform: scaleX(-1) translateY(0px) rotate(0deg); } to { transform: scaleX(-1) translateY(-3px) rotate(-4deg); } }
  .mult-badge { position: absolute; direction: ltr; font-weight: 900; font-style: italic; font-size: 20px; color: #fff; text-shadow: 0 0 8px #00ff88, 0 2px 4px #000; opacity: 0; transition: opacity 0.25s, transform 0.25s; pointer-events: none; z-index: 8; transform: scale(0.8); }
  .mult-badge.show { opacity: 1; transform: scale(1.15); }
  .event-toast { position: absolute; left: 50%; transform: translateX(-50%); background: rgba(0,0,0,0.78); border: 1px solid #ffd700; color: #fff; padding: 3px 12px; border-radius: 12px; font-size: 13px; font-weight: bold; z-index: 15; animation: floatUp 1.4s forwards ease-out; pointer-events: none; white-space: nowrap; }
  @keyframes floatUp { 0% { opacity: 1; bottom: 5px; } 100% { opacity: 0; bottom: 42px; } }
  .winner-overlay { position: absolute; inset: 0; background: rgba(0,0,0,0.8); display: none; flex-direction: column; align-items: center; justify-content: center; z-index: 30; text-align: center; padding: 20px; }
  .winner-overlay.active { display: flex; }
  .winner-title { font-size: 24px; color: #ffd700; margin-bottom: 10px; }
  .winner-flag { font-size: 80px; margin-bottom: 8px; animation: pulseWin 0.8s infinite alternate; }
  .winner-name { font-size: 34px; font-weight: 900; color: #fff; text-shadow: 0 0 12px #00e676; }
  @keyframes pulseWin { from { transform: scale(1); } to { transform: scale(1.18); } }
  .status-bar { height: 54px; background: #0e150f; border-top: 1px solid #2e3d30; display: flex; align-items: center; justify-content: space-between; padding: 0 8px; font-size: 13px; flex-shrink: 0; gap: 6px; }
  .conn-status { display: flex; align-items: center; gap: 5px; font-weight: bold; }
  .dot { width: 11px; height: 11px; border-radius: 50%; background: #f44336; box-shadow: 0 0 6px #f44336; }
  .dot.online { background: #00e676; box-shadow: 0 0 8px #00e676; }
  .ctrl-btn { background: #263a28; color: #fff; border: 1px solid #4caf50; padding: 7px 10px; border-radius: 6px; font-size: 13px; font-weight: bold; cursor: pointer; }
  .ctrl-btn.red { background: #4a1c1c; border-color: #e53935; }
  .ctrl-btn.blue { background: #162c4a; border-color: #42a5f5; }
  .modal { position: fixed; inset: 0; background: rgba(0,0,0,0.82); display: none; align-items: center; justify-content: center; z-index: 100; padding: 16px; overflow-y: auto; }
  .modal.open { display: flex; }
  .modal-box { background: #182218; border: 2px solid #d4af37; border-radius: 14px; width: 100%; max-width: 420px; padding: 16px; display: flex; flex-direction: column; gap: 10px; margin: auto; }
  .modal-box h3 { color: #ffd700; text-align: center; font-size: 18px; }
  .modal-box label { font-size: 13px; color: #b0bec5; margin-bottom: -6px; }
  .modal-box input { background: #0d140d; border: 1px solid #455a64; color: #fff; padding: 10px; border-radius: 8px; font-size: 14px; direction: ltr; }
  .modal-actions { display: flex; gap: 8px; margin-top: 6px; flex-wrap: wrap; }
  .modal-actions button { flex: 1; padding: 10px; font-size: 13px; min-width: 110px; }
</style>
</head>
<body>

<div class="top-bar">
  <div class="top-card gold"><div class="medal-flag"><span>🥇</span><span id="top1-flag">🇸🇦</span></div><div class="score" id="top1-score">100</div></div>
  <div class="top-card silver"><div class="medal-flag"><span>🥈</span><span id="top2-flag">🇦🇪</span></div><div class="score" id="top2-score">72</div></div>
  <div class="top-card bronze"><div class="medal-flag"><span>🥉</span><span id="top3-flag">🇵🇰</span></div><div class="score" id="top3-score">22</div></div>
</div>

<div class="hint-bar">📝 اكتب رقم بلدك (1-12) أو اسمه في التعليقات لتفعيل الهدايا واللايكات</div>

<div class="track-container" id="track">
  <div class="finish-line"></div>
  <div class="winner-overlay" id="winnerOverlay">
    <div class="winner-title">🏆 الفائز بالسباق 🏆</div>
    <div class="winner-flag" id="winnerFlag">🇸🇦</div>
    <div class="winner-name" id="winnerName">السعودية</div>
  </div>
</div>

<div class="status-bar">
  <div class="conn-status"><span class="dot" id="wsDot"></span><span id="wsText">جاري الاتصال...</span></div>
  <div style="display:flex; gap:5px;">
    <button class="ctrl-btn blue" onclick="togglePause()" id="pauseBtn">⏸️ إيقاف</button>
    <button class="ctrl-btn" onclick="openSettings()">⚙️ الإعدادات</button>
  </div>
</div>

<div class="modal" id="settingsModal">
  <div class="modal-box">
    <h3>⚙️ إعدادات البث واللعبة</h3>
    <label>اسم حساب تيك توك (بدون @)</label>
    <input type="text" id="cfgUser" placeholder="nova_scrolls">
    <label>مفتاح EulerStream API</label>
    <input type="text" id="cfgKey" placeholder="euler_...">
    <div class="modal-actions">
      <button class="ctrl-btn" onclick="saveSettings()">💾 حفظ وإعادة اتصال</button>
      <button class="ctrl-btn red" onclick="closeSettings()">إغلاق</button>
    </div>
    <div class="modal-actions">
      <button class="ctrl-btn blue" onclick="toggleConnection()" id="connBtn">⏹️ إيقاف الربط</button>
      <button class="ctrl-btn" onclick="simulateGift()">🎁 هدية تجريبية</button>
      <button class="ctrl-btn" onclick="resetRace()">🔄 تصفير السباق</button>
    </div>
    <div class="modal-actions">
      <button class="ctrl-btn red" onclick="shutdownApp()">⏻ إيقاف التطبيق بالكامل</button>
    </div>
  </div>
</div>

<script>
const SYRIA_NEW_FLAG = '<svg viewBox="0 0 60 40" width="26" height="17" style="display:inline-block;vertical-align:middle;border-radius:2px;border:1px solid rgba(255,255,255,0.45);box-shadow:0 0 4px #000"><rect width="60" height="13.34" y="0" fill="#007A3D"/><rect width="60" height="13.34" y="13.33" fill="#FFFFFF"/><rect width="60" height="13.33" y="26.67" fill="#000000"/><g fill="#CE1126"><polygon points="0,-3.3 0.78,-1.02 3.14,-1.02 1.25,0.38 1.93,2.67 0,1.32 -1.93,2.67 -1.25,0.38 -3.14,-1.02 -0.78,-1.02" transform="translate(17,20)"/><polygon points="0,-3.3 0.78,-1.02 3.14,-1.02 1.25,0.38 1.93,2.67 0,1.32 -1.93,2.67 -1.25,0.38 -3.14,-1.02 -0.78,-1.02" transform="translate(30,20)"/><polygon points="0,-3.3 0.78,-1.02 3.14,-1.02 1.25,0.38 1.93,2.67 0,1.32 -1.93,2.67 -1.25,0.38 -3.14,-1.02 -0.78,-1.02" transform="translate(43,20)"/></g></svg>';

// ترتيب البلدان هنا لازم يطابق SERVER_COUNTRIES على السيرفر
const countries = [
  { id: 1,  nameAr: "السعودية",  nameEn: "SAUDI ARABIA", flags: ["🇸🇦"], aliases: ["سعودية","السعودية","ksa","saudi"], progress: 8, glow: "gold", icon: "📦" },
  { id: 2,  nameAr: "الإمارات",  nameEn: "UAE",          flags: ["🇦🇪"], aliases: ["امارات","الإمارات","uae","dubai"], progress: 14, glow: "cyan", icon: "💎" },
  { id: 3,  nameAr: "باكستان",   nameEn: "PAKISTAN",     flags: ["🇵🇰"], aliases: ["باكستان","pakistan","pak"], progress: 10, glow: "cyan", icon: "🏏" },
  { id: 4,  nameAr: "مصر",       nameEn: "EGYPT",        flags: ["🇪🇬"], aliases: ["مصر","egypt","masr"], progress: 26, glow: "cyan", icon: "🏺" },
  { id: 5,  nameAr: "قطر",       nameEn: "QATAR",        flags: ["🇶🇦"], aliases: ["قطر","qatar"], progress: 18, glow: "gold", icon: "⚽" },
  { id: 6,  nameAr: "اليمن",     nameEn: "YEMEN",        flags: ["🇾🇪"], aliases: ["يمن","اليمن","yemen"], progress: 12, glow: "gold", icon: "🗡️" },
  { id: 7,  nameAr: "العراق",    nameEn: "IRAQ",         flags: ["🇮🇶"], aliases: ["عراق","العراق","iraq"], progress: 22, glow: "cyan", icon: "🦁" },
  { id: 8,  nameAr: "فلسطين",    nameEn: "PALESTINE",    flags: ["🇵🇸"], aliases: ["فلسطين","palestine"], progress: 58, glow: "cyan", icon: "🕊️" },
  { id: 9,  nameAr: "سوريا",     nameEn: "SYRIA",        flags: ["🇸🇾"], flagSvg: SYRIA_NEW_FLAG, aliases: ["سوريا","سورية","syria"], progress: 52, glow: "gold", icon: "🌹" },
  { id: 10, nameAr: "الكويت",    nameEn: "KUWAIT",       flags: ["🇰🇼"], aliases: ["كويت","الكويت","kuwait"], progress: 30, glow: "cyan", icon: "🛢️" },
  { id: 11, nameAr: "الأردن",    nameEn: "JORDAN",       flags: ["🇯🇴"], aliases: ["اردن","الأردن","jordan"], progress: 16, glow: "cyan", icon: "⭐" },
  { id: 12, nameAr: "تركيا",     nameEn: "TURKEY",       flags: ["🇹🇷"], aliases: ["تركيا","turkey","turkiye"], progress: 24, glow: "gold", icon: "🌙" }
];

function getFlagHtml(c) { return c.flagSvg ? c.flagSvg : c.flags[0]; }

const MAX_PROGRESS = 100;
const track = document.getElementById('track');
const winnerOverlay = document.getElementById('winnerOverlay');
const winnerFlag = document.getElementById('winnerFlag');
const winnerName = document.getElementById('winnerName');
let raceFinished = false;
let isPaused = false;

function initRace() {
  track.querySelectorAll('.lane').forEach(el => el.remove());
  countries.forEach((c, idx) => {
    const lane = document.createElement('div'); lane.className = 'lane'; lane.id = 'lane-' + idx;
    const numBadge = document.createElement('div'); numBadge.className = 'lane-num'; numBadge.innerText = c.id;
    const watermark = document.createElement('div'); watermark.className = 'country-watermark'; watermark.innerText = c.nameEn;
    const multBadge = document.createElement('div'); multBadge.className = 'mult-badge'; multBadge.id = 'mult-' + idx;
    const horseWrap = document.createElement('div'); horseWrap.className = 'horse-wrap ' + c.glow; horseWrap.id = 'horse-' + idx; horseWrap.style.left = c.progress + '%';
    horseWrap.innerHTML = '<span class="flag-pill">' + getFlagHtml(c) + '</span><span class="horse-sprite">🐎</span>';
    lane.appendChild(watermark); lane.appendChild(numBadge); lane.appendChild(multBadge); lane.appendChild(horseWrap);
    track.appendChild(lane);
  });
  updateLeaderboard();
}

function boostHorse(idx, amount, sourceText, showMult, customMult) {
  if (raceFinished || isPaused) return;
  const c = countries[idx]; c.progress = Math.min(MAX_PROGRESS, c.progress + amount);
  const horseEl = document.getElementById('horse-' + idx); const laneEl = document.getElementById('lane-' + idx);
  if (horseEl) horseEl.style.left = c.progress + '%';
  if (showMult !== false && laneEl) {
    const badge = document.getElementById('mult-' + idx);
    if (badge) {
      badge.style.left = Math.min(72, Math.max(25, c.progress - 8)) + '%';
      badge.innerText = (customMult || amount) + 'x';
      badge.classList.add('show');
      clearTimeout(badge._timer); badge._timer = setTimeout(() => badge.classList.remove('show'), 1600);
    }
  }
  if (sourceText && laneEl) {
    const toast = document.createElement('div'); toast.className = 'event-toast'; toast.innerText = sourceText;
    laneEl.appendChild(toast); setTimeout(() => toast.remove(), 1500);
  }
  updateLeaderboard();
  if (c.progress >= MAX_PROGRESS) triggerWinner(idx);
}

function updateLeaderboard() {
  const sorted = [...countries].sort((a,b) => b.progress - a.progress);
  document.getElementById('top1-flag').innerHTML = getFlagHtml(sorted[0]); document.getElementById('top1-score').innerText = Math.round(sorted[0].progress * 1.5);
  document.getElementById('top2-flag').innerHTML = getFlagHtml(sorted[1]); document.getElementById('top2-score').innerText = Math.round(sorted[1].progress * 1.1);
  document.getElementById('top3-flag').innerHTML = getFlagHtml(sorted[2]); document.getElementById('top3-score').innerText = Math.round(sorted[2].progress * 0.8);
}

function triggerWinner(idx) {
  raceFinished = true; const w = countries[idx];
  winnerFlag.innerHTML = getFlagHtml(w); winnerName.innerText = w.nameAr; winnerOverlay.classList.add('active');
  setTimeout(() => { winnerOverlay.classList.remove('active'); resetRace(); }, 8000);
}

function resetRace() {
  raceFinished = false; winnerOverlay.classList.remove('active');
  countries.forEach((c, idx) => {
    c.progress = Math.floor(Math.random()*15) + 3;
    const horseEl = document.getElementById('horse-' + idx); if (horseEl) horseEl.style.left = c.progress + '%';
    const badge = document.getElementById('mult-' + idx); if (badge) badge.classList.remove('show');
  });
  updateLeaderboard();
}

function handleTikTokEvent(data) {
  if (raceFinished || isPaused) return;

  // ✅ تسجيل البلد فقط — عرض توست بدون تحريك
  if (data.type === 'register') {
    const idx = data.countryIdx;
    if (idx >= 0 && idx < countries.length) {
      const laneEl = document.getElementById('lane-' + idx);
      if (laneEl) {
        const toast = document.createElement('div');
        toast.className = 'event-toast';
        toast.style.borderColor = '#00e676';
        toast.innerText = '✅ ' + data.user + ' سجّل في ' + countries[idx].nameAr;
        laneEl.appendChild(toast);
        setTimeout(() => toast.remove(), 2000);
      }
    }
    return;
  }

  // ✅ الهدية تروح فقط للبلد المسجّل — لا يوجد fallback عشوائي
  if (data.type === 'gift') {
    const idx = data.countryIdx;
    if (idx >= 0 && idx < countries.length) {
      const giftLabel = data.gift + ' (' + data.coins + ' 🪙)';
      boostHorse(idx, data.boost, '🎁 ' + data.user + ': ' + giftLabel, true, data.mult);
    }
    return;
  }

  // ✅ اللايكات: تروح للبلد المسجّل فقط + كل 100 لايك = 1 نقطة (يُحسب على السيرفر)
  if (data.type === 'like') {
    const idx = data.countryIdx;
    const pts = data.points || 0;
    if (idx >= 0 && idx < countries.length && pts > 0) {
      boostHorse(idx, pts, '❤️ ' + data.user + ' (' + data.count + ' لايك)', false);
    }
    return;
  }
}

function simulateGift() {
  const target = Math.floor(Math.random()*countries.length);
  boostHorse(target, 14, '🎁 هدية تجريبية (50 🪙)', true, 50);
}

function togglePause() {
  isPaused = !isPaused;
  document.getElementById('pauseBtn').innerText = isPaused ? '▶️ تشغيل' : '⏸️ إيقاف';
  fetch('/api/pause', { method: 'POST', headers: {'Content-Type':'application/json'}, body: JSON.stringify({ paused: isPaused }) });
}

function openSettings() {
  document.getElementById('settingsModal').classList.add('open');
  fetch('/api/config').then(r => r.json()).then(c => {
    document.getElementById('cfgUser').value = c.username || '';
    document.getElementById('cfgKey').value = c.apiKey || '';
    document.getElementById('connBtn').innerText = c.connected ? '⏹️ إيقاف الربط' : '▶️ تشغيل الربط';
  });
}
function closeSettings() { document.getElementById('settingsModal').classList.remove('open'); }

function saveSettings() {
  const username = document.getElementById('cfgUser').value.trim();
  const apiKey = document.getElementById('cfgKey').value.trim();
  fetch('/api/config', {
    method: 'POST',
    headers: {'Content-Type':'application/json'},
    body: JSON.stringify({ username, apiKey })
  }).then(r => r.json()).then(res => {
    document.getElementById('connBtn').innerText = res.connected ? '⏹️ إيقاف الربط' : '▶️ تشغيل الربط';
    alert('تم الحفظ وإعادة الاتصال بـ @' + username);
    closeSettings();
  });
}

function toggleConnection() {
  fetch('/api/toggle', { method: 'POST' }).then(r => r.json()).then(res => {
    document.getElementById('connBtn').innerText = res.connected ? '⏹️ إيقاف الربط' : '▶️ تشغيل الربط';
  });
}

function shutdownApp() {
  if (!confirm('بدك توقف التطبيق والسيرفر بالكامل؟')) return;
  fetch('/api/shutdown', { method: 'POST' }).catch(()=>{});
  document.body.innerHTML = '<div style="display:flex;height:100vh;align-items:center;justify-content:center;background:#000;color:#ff5252;font-size:22px;font-weight:bold;">تم إيقاف التطبيق ⏻</div>';
  setTimeout(() => window.close(), 600);
}

const WS_URL = (location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host;
let ws = null;
function connectWebSocket() {
  ws = new WebSocket(WS_URL);
  ws.onopen = () => { document.getElementById('wsDot').classList.add('online'); document.getElementById('wsText').innerText = 'متصل ✅'; };
  ws.onclose = () => { document.getElementById('wsDot').classList.remove('online'); document.getElementById('wsText').innerText = 'انقطع - إعادة محاولة...'; setTimeout(connectWebSocket, 3000); };
  ws.onmessage = (event) => { try { handleTikTokEvent(JSON.parse(event.data)); } catch (e) {} };
}

initRace();
connectWebSocket();
</script>
</body>
</html>`;

// ✅ البلدان على السيرفر مع أرقام (1-12) — الترتيب يطابق frontend countries
const SERVER_COUNTRIES = [
  { id: 1,  aliases: ["سعودية","السعودية","ksa","saudi","saudi arabia"], flags: ["🇸🇦"] },
  { id: 2,  aliases: ["امارات","الإمارات","uae","dubai"], flags: ["🇦🇪"] },
  { id: 3,  aliases: ["باكستان","pakistan","pak"], flags: ["🇵🇰"] },
  { id: 4,  aliases: ["مصر","egypt","masr"], flags: ["🇪🇬"] },
  { id: 5,  aliases: ["قطر","qatar"], flags: ["🇶🇦"] },
  { id: 6,  aliases: ["يمن","اليمن","yemen"], flags: ["🇾🇪"] },
  { id: 7,  aliases: ["عراق","العراق","iraq"], flags: ["🇮🇶"] },
  { id: 8,  aliases: ["فلسطين","palestine"], flags: ["🇵🇸"] },
  { id: 9,  aliases: ["سوريا","سورية","syria"], flags: ["🇸🇾"] },
  { id: 10, aliases: ["كويت","الكويت","kuwait"], flags: ["🇰🇼"] },
  { id: 11, aliases: ["اردن","الأردن","jordan"], flags: ["🇯🇴"] },
  { id: 12, aliases: ["تركيا","turkey","turkiye"], flags: ["🇹🇷"] }
];

// تحويل الأرقام العربية إلى إنجليزية
function arabicToWestern(str) {
  return str.replace(/[٠-٩]/g, d => String(d.charCodeAt(0) - 0x0660));
}

// البحث عن البلد: يقبل الرقم (1-12) أو الاسم
function findServerCountryIndex(text) {
  if (!text) return -1;
  let clean = arabicToWestern(text.toString()).trim().toLowerCase();

  // 1) رقم صريح
  if (/^\d+$/.test(clean)) {
    const num = parseInt(clean, 10);
    if (num >= 1 && num <= SERVER_COUNTRIES.length) return num - 1;
  }

  // 2) تطابق تام مع alias
  for (let i = 0; i < SERVER_COUNTRIES.length; i++) {
    const c = SERVER_COUNTRIES[i];
    if (c.aliases.some(a => clean === a.toLowerCase())) return i;
  }

  // 3) تطابق جزئي (substring)
  for (let i = 0; i < SERVER_COUNTRIES.length; i++) {
    const c = SERVER_COUNTRIES[i];
    if (c.aliases.some(a => clean.includes(a.toLowerCase()))) return i;
    if (c.flags.some(f => clean.includes(f))) return i;
  }
  return -1;
}

// ✅ حساب نقاط الهدية:
// الوردة = 1 نقطة لكل وردة
// باقي الهدايا = حسب سعرها (coins)
function calculateGiftPower(giftName, giftId, totalCoins) {
  const isRose = (giftName || '').toLowerCase().includes('rose') || giftId === 5655;
  if (isRose) {
    const count = Math.max(1, totalCoins);
    return { boost: count, mult: count };
  }
  const pts = Math.max(1, totalCoins);
  return { boost: pts, mult: pts };
}

const server = http.createServer((req, res) => {
  if (req.url === '/api/health' || req.url === '/ping') {
    res.writeHead(200, { 'Content-Type': 'text/plain' });
    res.end('ok');
    return;
  }
  if (req.url === '/api/config' && req.method === 'GET') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ username: config.username, apiKey: config.apiKey, connected: isConnected, paused: config.paused }));
    return;
  }
  if (req.url === '/api/config' && req.method === 'POST') {
    let body = '';
    req.on('data', chunk => body += chunk);
    req.on('end', () => {
      try {
        const parsed = JSON.parse(body);
        if (parsed.username) config.username = parsed.username.replace(/^@/, '').trim();
        if (parsed.apiKey) config.apiKey = parsed.apiKey.trim();
        saveConfig();
        connectToTikTok();
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: true, connected: true }));
      } catch (e) {
        res.writeHead(400); res.end('bad request');
      }
    });
    return;
  }
  if (req.url === '/api/toggle' && req.method === 'POST') {
    if (isConnected) { stopTikTok(); res.writeHead(200, {'Content-Type':'application/json'}); res.end(JSON.stringify({ connected: false })); }
    else { connectToTikTok(); res.writeHead(200, {'Content-Type':'application/json'}); res.end(JSON.stringify({ connected: true })); }
    return;
  }
  if (req.url === '/api/pause' && req.method === 'POST') {
    let body = '';
    req.on('data', chunk => body += chunk);
    req.on('end', () => {
      try { config.paused = !!JSON.parse(body).paused; saveConfig(); } catch(e){}
      res.writeHead(200, {'Content-Type':'application/json'}); res.end(JSON.stringify({ paused: config.paused }));
    });
    return;
  }
  if (req.url === '/api/shutdown' && req.method === 'POST') {
    res.writeHead(200, {'Content-Type':'application/json'});
    res.end(JSON.stringify({ ok: true }));
    setTimeout(() => process.exit(0), 300);
    return;
  }
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
  res.end(HTML_GAME);
});

const wss = new WebSocket.Server({ server });
function broadcast(data) {
  wss.clients.forEach(client => { if (client.readyState === WebSocket.OPEN) client.send(JSON.stringify(data)); });
}

function stopTikTok() {
  if (connection) { try { connection.disconnect(); } catch (e) {} connection = null; }
  isConnected = false;
  console.log('⏹️ تم إيقاف الاتصال ببث تيك توك');
}

function connectToTikTok() {
  stopTikTok();
  if (!ConnectionClass) { console.error('❌ كلاس المكتبة غير موجود'); return; }
  try {
    connection = new ConnectionClass(config.username, {
      signApiKey: config.apiKey,
      processInitialData: false,
      enableExtendedGiftInfo: true
    });
    isConnected = true;
    connection.connect().then(state => {
      console.log('✅ متصل ببث @' + config.username + ' - roomId: ' + state.roomId);
    }).catch(err => {
      isConnected = false;
      console.error('❌ فشل الاتصال ببث @' + config.username + ':', err.message || err);
      setTimeout(() => { if (!isConnected) connectToTikTok(); }, 15000);
    });

    // ✅ التعليقات: تسجيل البلد فقط — لا تحريك للحصان
    connection.on('chat', data => {
      const user = data.user?.uniqueId || data.uniqueId || 'user';
      const msg = data.comment || data.content || '';
      const countryIdx = findServerCountryIndex(msg);

      if (countryIdx !== -1) {
        userCountryMemory.set(user, { idx: countryIdx, time: Date.now() });
        userLikeAccum.delete(user); // ✅ تصفير عداد اللايكات عند التسجيل
        console.log('💬 ' + user + ' سجّل في ' + SERVER_COUNTRIES[countryIdx].aliases[0] + ' (بدون تحريك)');
        broadcast({ type: 'register', user, countryIdx });
      }
      // ملاحظة: التعليقات العادية لا تُبثّ ولا تحرّك أي حصان
    });

    // ✅ الهدايا: تعمل فقط للمستخدم المسجَّل، والنقاط حسب السعر (الوردة=1)
    connection.on('gift', data => {
      const user = data.user?.uniqueId || data.uniqueId || 'user';
      const mem = userCountryMemory.get(user);

      // إذا ما سجّل بلد أو انتهت الذاكرة → تُتجاهل الهدية تماماً
      if (!mem || (Date.now() - mem.time) >= MEMORY_MS) {
        console.log('🎁 ' + user + ' أرسل هدية لكن ما سجّل بلد — تم تجاهلها');
        return;
      }

      const countryIdx = mem.idx;
      const giftName = data.giftName || data.gift?.name || 'Gift';
      const giftId = data.giftId || data.gift?.id;
      const count = data.repeatCount || data.repeat_count || 1;
      const singleCoins = data.diamondCount || data.gift?.diamond_count || 1;
      const totalCoins = Math.max(1, singleCoins * count);
      const { boost, mult } = calculateGiftPower(giftName, giftId, totalCoins);

      // تحديث وقت الذاكرة عند كل هدية
      userCountryMemory.set(user, { idx: countryIdx, time: Date.now() });

      console.log('🎁 ' + user + ' أرسل ' + giftName + ' x' + count + ' (' + totalCoins + ' coins) → +' + boost + ' نقطة لـ ' + SERVER_COUNTRIES[countryIdx].aliases[0]);
      broadcast({
        type: 'gift',
        user,
        gift: giftName,
        count,
        coins: totalCoins,
        boost,
        mult,
        countryIdx
      });
    });

    // ✅ اللايكات: لازم بلد مسجّل + كل 100 لايك = 1 نقطة
    connection.on('like', data => {
      const user = data.user?.uniqueId || data.uniqueId || 'user';
      const count = data.likeCount || data.like_count || 1;

      // لازم يكون المستخدم مسجّل بلد
      const mem = userCountryMemory.get(user);
      if (!mem || (Date.now() - mem.time) >= MEMORY_MS) return;

      // تجميع اللايكات — كل 100 لايك = 1 نقطة
      const acc = (userLikeAccum.get(user) || 0) + count;
      const points = Math.floor(acc / 100);
      const remainder = acc % 100;
      userLikeAccum.set(user, remainder);

      if (points >= 1) {
        console.log('❤️ ' + user + ' أرسل ' + count + ' لايك → +' + points + ' نقطة لـ ' + SERVER_COUNTRIES[mem.idx].aliases[0]);
        broadcast({ type: 'like', user, count, points, countryIdx: mem.idx });
      }
    });

    connection.on('disconnected', () => {
      isConnected = false;
      console.log('⚠️ انقطع الاتصال ببث تيك توك، إعادة المحاولة بعد 10 ثواني...');
      setTimeout(() => { if (!isConnected) connectToTikTok(); }, 10000);
    });
    connection.on('error', err => console.error('⚠️ خطأ تيك توك:', err.message || err));
  } catch (err) {
    isConnected = false;
    console.error('❌ خطأ اتصال:', err.message);
  }
}

process.on('uncaughtException', err => console.error('⚠️ خطأ عام:', err.message));
process.on('unhandledRejection', err => console.error('⚠️ خطأ وعد:', err));

server.listen(PORT, '0.0.0.0', () => {
  console.log('✅ التطبيق شغال على البورت ' + PORT);
  connectToTikTok();
});
