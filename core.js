// ==========================================
// CORE.JS：Firebase 設定、全域狀態、格式化工具、角色同步與資料庫讀寫
// ==========================================

// 1. Firebase 雲端即時資料庫設定
const firebaseConfig = {
    apiKey: "AIzaSyDjQS9NNkUwZ8bTeNb75WFp3at2jjKzWac",
    authDomain: "kingshot-game-alarm.firebaseapp.com",
    databaseURL: "https://kingshot-game-alarm-default-rtdb.firebaseio.com",
    projectId: "kingshot-game-alarm",
    storageBucket: "kingshot-game-alarm.firebasestorage.app",
    messagingSenderId: "935740408911",
    appId: "1:935740408911:web:ca2acd5a82822be227d63a"
};

let db = null;
let dbRef = null;
let profileDbRef = null;
let hasFirebase = false;

try {
    if (typeof firebase !== 'undefined' && firebase.initializeApp) {
        firebase.initializeApp(firebaseConfig);
        db = firebase.database();
        dbRef = db.ref("alarm_state_v1");
        profileDbRef = db.ref("account_profiles_v1");
        hasFirebase = true;
    }
} catch (e) {
    console.warn("Firebase 初始化略過，改用本地儲存模式", e);
}

// 2. 全域常數與狀態變數
const STORAGE_KEY = "multi_account_alarm_local_backup";
const PROFILE_STORAGE_KEY = "multi_account_profiles_backup";
const NOTIF_HISTORY_KEY = "multi_account_notif_history_v2";
const TRIGGERED_KEYS_STORAGE = "kingshot_triggered_keys_v1";
const ORIGINAL_TITLE = "多帳戶鬧鐘與職位助手";
const KVK_SITE_PASSWORD = "K1177-uaU9_hnlqA3Uc6MJEHhpn17AQA";

const accounts = [
    { id: 'h', name: 'h', isMain: false, faceFile: 'chara_face_2-1.png' },
    { id: 'z', name: 'z', isMain: true, faceFile: 'chara_face_1-1.png' },
    { id: 'p', name: 'p', isMain: false, faceFile: 'chara_face_4-1.png' }
];

function getBearFaceFile(accId) {
    const acc = accounts.find(a => a.id === accId);
    return acc ? `./assets/${acc.faceFile}` : './assets/chara_face_1-1.png';
}

let profiles = {
    h: {
        playerId: '220726476',
        queryName: 'Howard',
        queryAlliance: '777',
        name: 'Howard',
        alliance: '777',
        levelLabel: 'TG6-1',
        power: 291918083,
        powerRank: null,
        avatar: '',
        lastFetched: null
    },
    z: {
        playerId: '169845860',
        queryName: 'Zoey',
        queryAlliance: 'TER',
        name: 'Zoey',
        alliance: 'TER',
        levelLabel: 'TG8',
        power: 447651520,
        powerRank: 48,
        avatar: 'https://got-global-avatar.akamaized.net/avatar/2026/11/07/v9JxWg_1794050377.png',
        lastFetched: null
    },
    p: {
        playerId: '221660473',
        queryName: 'Patrick',
        queryAlliance: '777',
        name: 'Patrick',
        alliance: '777',
        levelLabel: 'TG6',
        power: 280422941,
        powerRank: null,
        avatar: '',
        lastFetched: null
    }
};

let showSunlightEvent = true;
let showAllTimelineDays = false;
let latestStateUpdatedAt = 0;
let isJobSelectActive = false;
let isTimerInputEditing = false;
let timerBlurUnlockHandle = null;
let lastEditingTimerKey = null;

let store = {
    h: {
        soldiers: [{ id: 1, d: 0, h: 0, m: 0, endTime: null, startedAt: null }],
        tech: [{ id: 2, d: 0, h: 0, m: 0, endTime: null, startedAt: null }],
        master: [{ id: 101, d: 0, h: 0, m: 10, endTime: null, startedAt: null }],
        sunlight: [{ id: 201, d: 0, h: 8, m: 0, endTime: null, startedAt: null }],
        soldierJobTime: '', soldierJobDate: null, soldierJobConfirmed: false, soldierJobManual: false, soldierLastConfirmedJobMs: null,
        techJobTime: '', techJobDate: null, techJobConfirmed: false, techJobManual: false, techLastConfirmedJobMs: null
    },
    z: {
        soldiers: [{ id: 3, d: 0, h: 0, m: 0, endTime: null, startedAt: null }],
        tech: [{ id: 4, d: 0, h: 0, m: 0, endTime: null, startedAt: null }],
        master: [{ id: 102, d: 0, h: 0, m: 10, endTime: null, startedAt: null }],
        sunlight: [{ id: 202, d: 0, h: 8, m: 0, endTime: null, startedAt: null }],
        soldierJobTime: '', soldierJobDate: null, soldierJobConfirmed: false, soldierJobManual: false, soldierLastConfirmedJobMs: null,
        techJobTime: '', techJobDate: null, techJobConfirmed: false, techJobManual: false, techLastConfirmedJobMs: null
    },
    p: {
        soldiers: [{ id: 5, d: 0, h: 0, m: 0, endTime: null, startedAt: null }],
        tech: [{ id: 6, d: 0, h: 0, m: 0, endTime: null, startedAt: null }],
        master: [{ id: 103, d: 0, h: 0, m: 10, endTime: null, startedAt: null }],
        sunlight: [{ id: 203, d: 0, h: 8, m: 0, endTime: null, startedAt: null }],
        soldierJobTime: '', soldierJobDate: null, soldierJobConfirmed: false, soldierJobManual: false, soldierLastConfirmedJobMs: null,
        techJobTime: '', techJobDate: null, techJobConfirmed: false, techJobManual: false, techLastConfirmedJobMs: null
    }
};

let notifHistory = [];
let triggeredEventKeys = new Set();
let nextId = 300;
let audioCtx = null;
let ringInterval = null;
let activeSystemNotifications = [];
let isInitialLoadDone = false;
let isFirebaseConnected = false;
let serverTimeOffsetMs = 0;
let cloudSyncHoldUntil = 0;
let lastProtectionCheckWallMs = Date.now();

let splashStartTime = 0;
let isFirebaseFirstLoaded = false;
let isSplashHidden = false;
let hasAutoSyncedProfilesOnLoad = false;
let autoSyncPollTimer = null;

function loadTriggeredEventKeys() {
    try {
        const raw = localStorage.getItem(TRIGGERED_KEYS_STORAGE);
        if (raw) {
            const arr = JSON.parse(raw);
            if (Array.isArray(arr)) {
                arr.forEach(k => { if (k) triggeredEventKeys.add(String(k)); });
            }
        }
    } catch (e) {}
}

function markTriggeredKey(key) {
    if (!key) return;
    triggeredEventKeys.add(key);
    try {
        const arr = Array.from(triggeredEventKeys).slice(-150);
        if (triggeredEventKeys.size > 150) {
            triggeredEventKeys = new Set(arr);
        }
        localStorage.setItem(TRIGGERED_KEYS_STORAGE, JSON.stringify(arr));
    } catch (e) {}
}

// 判斷目前是否處於雲端保護期（只檢查首次載入、連線狀態及主動呼叫的短暫保護鎖，避免背景節流誤鎖）
function isCloudSyncProtected() {
    if (!hasFirebase || !dbRef) return false;
    if (!isInitialLoadDone) return true;
    if (!isFirebaseConnected) return true;
    return Date.now() < cloudSyncHoldUntil;
}

function holdCloudSyncBriefly(ms = 2000) {
    if (!hasFirebase || !dbRef) return;
    const nowWall = Date.now();
    lastProtectionCheckWallMs = nowWall;
    cloudSyncHoldUntil = Math.max(cloudSyncHoldUntil, nowWall + ms);
}

// 網路恢復時短暫鎖定 1.5 秒等待雲端同步（不再於切分頁/點擊視窗時強行上鎖）
window.addEventListener('online', () => holdCloudSyncBriefly(1500));

// 3. 載入動畫 & 伺服器時間校準
function startSplashLoader() {
    const splash = document.getElementById('loadingSplash');
    if (!splash) return;
    splashStartTime = Date.now();
    splash.classList.remove('hidden', 'shaki');

    setTimeout(() => {
        if (!isSplashHidden) splash.classList.add('shaki');
    }, 300);

    setTimeout(() => {
        hideSplashScreen();
    }, 1100);
}

function notifyDataReadyForSplash() {
    if (isFirebaseFirstLoaded) return;
    isFirebaseFirstLoaded = true;
    const elapsed = Date.now() - splashStartTime;
    const remain = Math.max(0, 350 - elapsed);
    setTimeout(hideSplashScreen, remain);
}

function hideSplashScreen() {
    if (isSplashHidden) return;
    isSplashHidden = true;
    const splash = document.getElementById('loadingSplash');
    if (splash) {
        splash.classList.add('shaki');
        splash.classList.add('hidden');
    }
}

function getAccurateNow() {
    return new Date(Date.now() + serverTimeOffsetMs);
}

function setupAutoTimeSync() {
    if (!hasFirebase || !db) return;
    try {
        db.ref(".info/serverTimeOffset").on("value", (snap) => {
            const offset = snap.val();
            if (typeof offset === "number" && Math.abs(offset) < 12 * 3600 * 1000) {
                serverTimeOffsetMs = offset;
                if (!isTimerInputEditing && !isJobSelectActive && typeof renderGrid === 'function') renderGrid();
                if (typeof updateTimeline === 'function') updateTimeline(true);
            }
        });

        db.ref(".info/connected").on("value", (snap) => {
            isFirebaseConnected = (snap.val() === true);
            const syncBadge = document.getElementById('syncBadge');
            if (isFirebaseConnected) {
                if (!isInitialLoadDone) {
                    holdCloudSyncBriefly(1500);
                } else if (typeof hasPendingAutoSave !== 'undefined' && hasPendingAutoSave && !isCloudSyncProtected()) {
                    hasPendingAutoSave = false;
                    saveState(false);
                }
                if (isInitialLoadDone && syncBadge) {
                    syncBadge.className = 'sync-badge connected';
                    syncBadge.innerText = '🟢 雲端已同步';
                }
            } else if (isInitialLoadDone && syncBadge) {
                syncBadge.className = 'sync-badge error';
                syncBadge.innerText = '🟠 雲端斷線重連中';
            }
        });
    } catch (e) {
        serverTimeOffsetMs = 0;
    }
}

// 4. 格式化工具函式
function formatPad(n) {
    return String(Math.max(0, parseInt(n, 10) || 0)).padStart(2, '0');
}

function formatTimeHM(date) {
    if (!date || isNaN(date.getTime())) return '';
    return `${formatPad(date.getHours())}:${formatPad(date.getMinutes())}`;
}

function formatFullDateTime(date) {
    if (!date || isNaN(date.getTime())) return '';
    const m = formatPad(date.getMonth() + 1);
    const d = formatPad(date.getDate());
    const hm = formatTimeHM(date);
    return `${m}/${d} ${hm}`;
}

function formatCountdown(ms) {
    if (ms <= 0) return "00:00:00";
    const totalSec = Math.floor(ms / 1000);
    const d = Math.floor(totalSec / 86400);
    const h = Math.floor((totalSec % 86400) / 3600);
    const m = Math.floor((totalSec % 3600) / 60);
    const s = totalSec % 60;
    if (d > 0) return `${d}天 ${formatPad(h)}:${formatPad(m)}:${formatPad(s)}`;
    return `${formatPad(h)}:${formatPad(m)}:${formatPad(s)}`;
}

function formatPower(num) {
    if (!num || isNaN(num)) return '0.00M';
    const n = Number(num);
    return (n / 1e6).toFixed(2) + 'M';
}

function formatKingshotLevel(level) {
    const lv = Number(level) || 0;
    if (lv > 30) {
        const diff = lv - 30;
        const tg = Math.floor(diff / 5);
        const sub = diff % 5;
        return sub > 0 ? `TG${tg}-${sub}` : `TG${tg}`;
    }
    return lv > 0 ? `Lv.${lv}` : 'TG';
}

function getDayTagHtml(targetDate) {
    if (!targetDate || isNaN(targetDate.getTime())) return '';
    const now = getAccurateNow();
    const startToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const startTarget = new Date(targetDate.getFullYear(), targetDate.getMonth(), targetDate.getDate());
    const diffDays = Math.round((startTarget - startToday) / 86400000);

    if (diffDays === 0) return `<span class="day-hl today">今日</span>`;
    if (diffDays === 1) return `<span class="day-hl tomorrow">明日</span>`;
    return '';
}

function getDueBorderClass(targetDate) {
    if (!targetDate || isNaN(targetDate.getTime())) return '';
    const now = getAccurateNow();
    const diffMs = targetDate.getTime() - now.getTime();
    const startToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const startTarget = new Date(targetDate.getFullYear(), targetDate.getMonth(), targetDate.getDate());
    const diffDays = Math.round((startTarget - startToday) / 86400000);

    if (diffDays === 0) return 'due-today';
    if (diffDays === 1 && diffMs > 0 && diffMs <= 24 * 3600 * 1000) return 'due-tomorrow';
    return '';
}

function getDisplayAccountName(accId) {
    const p = profiles[accId];
    if (p && p.name) return p.name;
    return accId.toUpperCase();
}

function escapeAttr(str) {
    return String(str)
        .replace(/\\/g, "\\\\")
        .replace(/'/g, "\\'")
        .replace(/"/g, "&quot;");
}

// 5. 由 kingshot.net 帳號資料同步主頁 3 欄（優先以 playerId 對應，其次比對角色名）
function syncProfilesFromKingshotAccounts(ksAccounts, shouldSave = true) {
    if (!Array.isArray(ksAccounts) || ksAccounts.length === 0) return false;

    const norm = (s) => String(s || '').replace(/\s+/g, '').toLowerCase();
    const byPid = new Map();
    const byName = new Map();
    ksAccounts.forEach(a => {
        if (a && a.playerId) byPid.set(String(a.playerId), a);
        if (a && a.name) byName.set(norm(a.name), a);
    });

    let anyUpdated = false;
    const nowIso = new Date().toISOString();

    accounts.forEach(acc => {
        const p = profiles[acc.id];
        if (!p) return;

        let matched = p.playerId ? byPid.get(String(p.playerId)) : null;
        if (!matched && p.queryName) matched = byName.get(norm(p.queryName));
        if (!matched && p.name) matched = byName.get(norm(p.name));
        if (!matched) return;

        const nextName = matched.name || p.name;
        const nextAlliance = matched.allianceAbbr !== undefined
            ? String(matched.allianceAbbr || '')
            : (matched.alliance?.abbr ? String(matched.alliance.abbr) : p.alliance);
        const nextLevelLabel = formatKingshotLevel(matched.level);
        const nextPower = Number(matched.power || p.power || 0);
        const nextAvatar = matched.avatar !== undefined
            ? String(matched.avatar || '')
            : String(matched.profilePhoto || '');

        profiles[acc.id] = {
            ...p,
            playerId: String(matched.playerId || p.playerId || ''),
            queryName: nextName,
            name: nextName,
            queryAlliance: nextAlliance,
            alliance: nextAlliance,
            levelLabel: nextLevelLabel || p.levelLabel,
            power: nextPower,
            avatar: nextAvatar,
            lastFetched: nowIso
        };
        anyUpdated = true;
    });

    if (anyUpdated) {
        if (shouldSave) saveProfiles();
        if (!isTimerInputEditing && !isJobSelectActive && typeof renderGrid === 'function') renderGrid();
        if (typeof renderResourcesGrid === 'function') renderResourcesGrid();
        if (typeof renderMobilizationSection === 'function') renderMobilizationSection();
        if (typeof updateTimeline === 'function') updateTimeline(true);
    }

    return anyUpdated;
}

// 開網頁時自動經 Tampermonkey 靜默刷新並拉取 kingshot.net 最新資料
function triggerAutoKingshotSyncOnOpen() {
    if (hasAutoSyncedProfilesOnLoad) return true;
    if (typeof gcRequestSync !== 'function' || !window.__KS_SYNC_TM_READY__) return false;
    hasAutoSyncedProfilesOnLoad = true;
    if (autoSyncPollTimer) {
        clearInterval(autoSyncPollTimer);
        autoSyncPollTimer = null;
    }
    gcRequestSync({ silent: true });
    return true;
}

window.addEventListener('ks-tm-ready', () => {
    triggerAutoKingshotSyncOnOpen();
});

window.addEventListener('load', () => {
    setTimeout(triggerAutoKingshotSyncOnOpen, 250);
});

async function fetchAllProfiles() {
    if (typeof gcState !== 'undefined' && Array.isArray(gcState.accounts) && gcState.accounts.length > 0) {
        syncProfilesFromKingshotAccounts(gcState.accounts, false);
    }

    if (triggerAutoKingshotSyncOnOpen()) return;

    let tries = 0;
    if (autoSyncPollTimer) clearInterval(autoSyncPollTimer);
    autoSyncPollTimer = setInterval(() => {
        tries++;
        if (triggerAutoKingshotSyncOnOpen() || tries >= 50) {
            clearInterval(autoSyncPollTimer);
            autoSyncPollTimer = null;
        }
    }, 300);
}

let editingProfileAccId = null;

function editAccountQuery(accId) {
    const current = profiles[accId];
    if (!current) return;
    editingProfileAccId = accId;

    const nameInput = document.getElementById('modalProfileName');
    const allianceInput = document.getElementById('modalProfileAlliance');
    const modal = document.getElementById('profileEditModal');

    if (nameInput) nameInput.value = current.queryName || current.name || '';
    if (allianceInput) allianceInput.value = current.queryAlliance || current.alliance || '';
    if (modal) modal.classList.add('open');
    if (nameInput) setTimeout(() => nameInput.focus(), 50);
}

function closeProfileEditModal() {
    editingProfileAccId = null;
    const modal = document.getElementById('profileEditModal');
    if (modal) modal.classList.remove('open');
}

async function saveProfileEditModal() {
    if (!editingProfileAccId) return;
    const accId = editingProfileAccId;
    const current = profiles[accId];
    const nameInput = document.getElementById('modalProfileName');
    const allianceInput = document.getElementById('modalProfileAlliance');

    const newName = (nameInput ? nameInput.value : '').trim();
    const newAlliance = (allianceInput ? allianceInput.value : '').trim().toUpperCase();

    if (!newName) {
        alert('請輸入遊戲角色名稱！');
        return;
    }

    const norm = (s) => String(s || '').replace(/\s+/g, '').toLowerCase();
    const prevName = current.name || current.queryName || '';

    current.queryName = newName;
    current.name = newName;
    current.queryAlliance = newAlliance;
    current.alliance = newAlliance;

    if (typeof gcState !== 'undefined' && Array.isArray(gcState.accounts)) {
        const found = gcState.accounts.find(a => norm(a.name) === norm(newName));
        if (found) {
            current.playerId = String(found.playerId);
            syncProfilesFromKingshotAccounts([found], false);
        } else if (norm(newName) !== norm(prevName)) {
            current.playerId = '';
        }
    } else if (norm(newName) !== norm(prevName)) {
        current.playerId = '';
    }

    closeProfileEditModal();
    saveProfiles();
    if (typeof renderGrid === 'function') renderGrid();
    if (typeof renderResourcesGrid === 'function') renderResourcesGrid();
    if (typeof updateTimeline === 'function') updateTimeline(true);

    if (typeof gcRequestSync === 'function' && window.__KS_SYNC_TM_READY__) {
        gcRequestSync({ silent: true });
    }
}

// 6. Firebase 與本地儲存資料序列化
function serializeStore(customTimestamp = null) {
    const accurateNowMs = getAccurateNow().getTime();
    const stamp = typeof customTimestamp === 'number'
        ? customTimestamp
        : Math.max(accurateNowMs, latestStateUpdatedAt + 1);

    const out = {
        showSunlightEvent: showSunlightEvent,
        resources: typeof resourcesStore !== 'undefined' ? resourcesStore : {},
        mobilization: typeof serializeMobilizationStore === 'function' ? serializeMobilizationStore() : {},
        updatedAt: stamp
    };
    accounts.forEach(acc => {
        const s = store[acc.id];
        out[acc.id] = {
            soldiers: (s.soldiers || []).map(it => ({
                ...it,
                endTime: it.endTime ? it.endTime.getTime() : null,
                startedAt: it.startedAt ? Number(it.startedAt) : null
            })),
            tech: (s.tech || []).map(it => ({
                ...it,
                endTime: it.endTime ? it.endTime.getTime() : null,
                startedAt: it.startedAt ? Number(it.startedAt) : null
            })),
            master: (s.master || []).map(it => ({
                ...it,
                endTime: it.endTime ? it.endTime.getTime() : null,
                startedAt: it.startedAt ? Number(it.startedAt) : null
            })),
            sunlight: (s.sunlight || []).map(it => ({
                ...it,
                endTime: it.endTime ? it.endTime.getTime() : null,
                startedAt: it.startedAt ? Number(it.startedAt) : null
            })),
            soldierJobTime: s.soldierJobTime || '',
            soldierJobDate: s.soldierJobDate ? s.soldierJobDate.getTime() : null,
            soldierJobConfirmed: !!s.soldierJobConfirmed,
            soldierJobManual: !!s.soldierJobManual,
            soldierLastConfirmedJobMs: s.soldierLastConfirmedJobMs ? Number(s.soldierLastConfirmedJobMs) : null,
            techJobTime: s.techJobTime || '',
            techJobDate: s.techJobDate ? s.techJobDate.getTime() : null,
            techJobConfirmed: !!s.techJobConfirmed,
            techJobManual: !!s.techJobManual,
            techLastConfirmedJobMs: s.techLastConfirmedJobMs ? Number(s.techLastConfirmedJobMs) : null
        };
    });
    return out;
}

function applySerializedData(data) {
    if (!data || typeof data !== 'object') return;
    if (typeof data.updatedAt === 'number') {
        latestStateUpdatedAt = Math.max(latestStateUpdatedAt, data.updatedAt);
    }
    if (typeof data.showSunlightEvent === 'boolean') {
        showSunlightEvent = data.showSunlightEvent;
        if (typeof updateSunlightToggleBtnUI === 'function') updateSunlightToggleBtnUI();
    }
    if (data.resources && typeof resourcesStore !== 'undefined') {
        accounts.forEach(acc => {
            const incomingAccRes = data.resources[acc.id];
            if (!incomingAccRes || typeof incomingAccRes !== 'object') return;
            if (!resourcesStore[acc.id]) resourcesStore[acc.id] = {};
            ['bread', 'wood', 'stone', 'iron'].forEach(resKey => {
                if (incomingAccRes[resKey] && typeof incomingAccRes[resKey] === 'object') {
                    resourcesStore[acc.id][resKey] = {
                        val: incomingAccRes[resKey].val !== undefined ? String(incomingAccRes[resKey].val) : '',
                        unit: incomingAccRes[resKey].unit || 'M'
                    };
                }
            });
        });
    }
    if (data.mobilization && typeof applyMobilizationSerialized === 'function') {
        applyMobilizationSerialized(data.mobilization);
    }

    accounts.forEach(acc => {
        const d = data[acc.id];
        if (!d) return;
        ['soldiers', 'tech', 'master', 'sunlight'].forEach(cat => {
            const rawList = Array.isArray(d[cat])
                ? d[cat]
                : (d[cat] && typeof d[cat] === 'object' ? Object.values(d[cat]).filter(Boolean) : null);

            if (rawList && rawList.length > 0) {
                store[acc.id][cat] = rawList.map(it => {
                    const numId = Number(it.id) || nextId++;
                    if (numId >= nextId) nextId = numId + 1;
                    return {
                        id: numId,
                        d: Number(it.d) || 0,
                        h: Number(it.h) || 0,
                        m: Number(it.m) || 0,
                        endTime: it.endTime ? new Date(Number(it.endTime)) : null,
                        startedAt: it.startedAt ? Number(it.startedAt) : null
                    };
                });
            }
        });
        store[acc.id].soldierJobTime = d.soldierJobTime || '';
        store[acc.id].soldierJobDate = d.soldierJobDate ? new Date(Number(d.soldierJobDate)) : null;
        store[acc.id].soldierJobConfirmed = !!d.soldierJobConfirmed;
        store[acc.id].soldierJobManual = !!d.soldierJobManual;
        store[acc.id].soldierLastConfirmedJobMs = d.soldierLastConfirmedJobMs ? Number(d.soldierLastConfirmedJobMs) : null;

        store[acc.id].techJobTime = d.techJobTime || '';
        store[acc.id].techJobDate = d.techJobDate ? new Date(Number(d.techJobDate)) : null;
        store[acc.id].techJobConfirmed = !!d.techJobConfirmed;
        store[acc.id].techJobManual = !!d.techJobManual;
        store[acc.id].techLastConfirmedJobMs = d.techLastConfirmedJobMs ? Number(d.techLastConfirmedJobMs) : null;
    });

    if (typeof normalizeAllJobsConsistency === 'function') {
        normalizeAllJobsConsistency();
    }
}

function saveState(isUserAction = true) {
    if (hasFirebase && dbRef && !isInitialLoadDone) {
        console.warn("尚未完成首次雲端同步，已攔截寫入以防止舊資料覆蓋雲端");
        return;
    }

    const payload = serializeStore();
    try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
    } catch (e) {}

    if (!isUserAction && isCloudSyncProtected()) {
        return;
    }

    if (isUserAction) {
        lastProtectionCheckWallMs = Date.now();
    }
    latestStateUpdatedAt = payload.updatedAt;

    if (hasFirebase && dbRef) {
        dbRef.update(payload).catch(err => console.warn("Firebase 寫入失敗:", err));
    }
}

function saveProfiles() {
    try {
        localStorage.setItem(PROFILE_STORAGE_KEY, JSON.stringify(profiles));
    } catch (e) {}

    if (hasFirebase && profileDbRef) {
        profileDbRef.set(profiles).catch(err => console.warn("Profiles 寫入失敗:", err));
    }
}

function loadLocalBackups() {
    loadTriggeredEventKeys();
    try {
        const rawP = localStorage.getItem(PROFILE_STORAGE_KEY);
        if (rawP) {
            const parsedP = JSON.parse(rawP);
            accounts.forEach(acc => {
                if (parsedP && parsedP[acc.id]) {
                    profiles[acc.id] = { ...profiles[acc.id], ...parsedP[acc.id] };
                }
            });
        }
    } catch (e) {}

    try {
        const rawS = localStorage.getItem(STORAGE_KEY);
        if (rawS) applySerializedData(JSON.parse(rawS));
    } catch (e) {}
}

function parseTimerInputDigitSafe(rawVal, maxVal = null) {
    const hw = String(rawVal || '').replace(/[０-９]/g, ch => String.fromCharCode(ch.charCodeAt(0) - 0xFEE0));
    let num = Math.max(0, parseInt(hw.replace(/\D/g, ''), 10) || 0);
    if (maxVal !== null && num > maxVal) num = maxVal;
    return num;
}

function setupFirebaseListeners() {
    const syncBadge = document.getElementById('syncBadge');
    if (!hasFirebase || !dbRef) {
        isInitialLoadDone = true;
        cloudSyncHoldUntil = 0;
        if (syncBadge) {
            syncBadge.className = 'sync-badge error';
            syncBadge.innerText = '💾 本地儲存模式';
        }
        notifyDataReadyForSplash();
        return;
    }

    dbRef.on("value", (snap) => {
        const val = snap.val();
        const activeEl = document.activeElement;
        const isTypingResource = activeEl && activeEl.classList && activeEl.classList.contains('res-num-input');
        const isTypingMob = activeEl && activeEl.classList && activeEl.classList.contains('mob-march-input');
        const isTypingTimer = isTimerInputEditing || (activeEl && activeEl.classList && activeEl.classList.contains('time-input'));
        const isFrontSelectFocused = activeEl && activeEl.classList && activeEl.classList.contains('job-front-select');

        // 若正輸入中，暫存目前輸入格的值免被即時快照回寫
        let savedResDraft = null;
        if (isTypingResource && activeEl.id) {
            const m = activeEl.id.match(/^res_in_([hzp])_(.+)$/);
            if (m && typeof resourcesStore !== 'undefined' && resourcesStore[m[1]] && resourcesStore[m[1]][m[2]]) {
                savedResDraft = { accId: m[1], key: m[2], val: resourcesStore[m[1]][m[2]].val };
            }
        }
        let savedMobDraft = null;
        if (isTypingMob && activeEl.id) {
            const m = activeEl.id.match(/^mob_in_([hzp])_(\d+)$/);
            if (m && typeof mobByAccount !== 'undefined' && mobByAccount[m[1]] && mobByAccount[m[1]].marches && mobByAccount[m[1]].marches[Number(m[2])]) {
                savedMobDraft = { accId: m[1], idx: Number(m[2]), rawK: mobByAccount[m[1]].marches[Number(m[2])].rawK };
            }
        }

        // 保護正在輸入中的計時器（直接由 DOM 讀取當前 d/h/m，防止 1334 變 00:34）
        let savedTimerDraft = null;
        if (isTypingTimer) {
            let tInfo = lastEditingTimerKey;
            if (activeEl && activeEl.id) {
                const m = activeEl.id.match(/^in_[dhm]_([hzp])_([a-z]+)_(\d+)$/);
                if (m) {
                    tInfo = { accId: m[1], cat: m[2], id: Number(m[3]) };
                }
            }
            if (tInfo) {
                const dEl = document.getElementById(`in_d_${tInfo.accId}_${tInfo.cat}_${tInfo.id}`);
                const hEl = document.getElementById(`in_h_${tInfo.accId}_${tInfo.cat}_${tInfo.id}`);
                const mEl = document.getElementById(`in_m_${tInfo.accId}_${tInfo.cat}_${tInfo.id}`);
                if (dEl || hEl || mEl) {
                    savedTimerDraft = {
                        accId: tInfo.accId,
                        cat: tInfo.cat,
                        id: tInfo.id,
                        d: dEl ? parseTimerInputDigitSafe(dEl.value, 99) : 0,
                        h: hEl ? parseTimerInputDigitSafe(hEl.value, 23) : 0,
                        m: mEl ? parseTimerInputDigitSafe(mEl.value, 59) : 0
                    };
                }
            }
        }

        if (val) {
            if (isInitialLoadDone && isCloudSyncProtected()) {
                console.warn("雲端保護期內，已略過舊快照覆蓋");
                return;
            }
            if (isInitialLoadDone && typeof hasPendingAutoSave !== 'undefined' && hasPendingAutoSave) {
                console.warn("本地尚有未同步的鬧鐘完結狀態，已略過舊雲端快照並補寫");
                hasPendingAutoSave = false;
                saveState(false);
                return;
            }
            if (isInitialLoadDone && typeof val.updatedAt === 'number' && latestStateUpdatedAt > 0 && val.updatedAt < latestStateUpdatedAt) {
                console.warn("已攔截較舊的雲端快照，防止覆蓋最新計時");
                return;
            }
            if (!isInitialLoadDone && typeof val.updatedAt === 'number') {
                latestStateUpdatedAt = val.updatedAt;
            }
            applySerializedData(val);
            try { localStorage.setItem(STORAGE_KEY, JSON.stringify(val)); } catch (e) {}
        }

        if (savedResDraft && typeof resourcesStore !== 'undefined' && resourcesStore[savedResDraft.accId] && resourcesStore[savedResDraft.accId][savedResDraft.key]) {
            resourcesStore[savedResDraft.accId][savedResDraft.key].val = savedResDraft.val;
        }
        if (savedMobDraft && typeof mobByAccount !== 'undefined' && mobByAccount[savedMobDraft.accId] && mobByAccount[savedMobDraft.accId].marches && mobByAccount[savedMobDraft.accId].marches[savedMobDraft.idx]) {
            mobByAccount[savedMobDraft.accId].marches[savedMobDraft.idx].rawK = savedMobDraft.rawK;
        }
        if (savedTimerDraft && store[savedTimerDraft.accId] && Array.isArray(store[savedTimerDraft.accId][savedTimerDraft.cat])) {
            const targetItem = store[savedTimerDraft.accId][savedTimerDraft.cat].find(it => it.id === savedTimerDraft.id);
            if (targetItem && (!targetItem.endTime || isTypingTimer)) {
                targetItem.d = savedTimerDraft.d;
                targetItem.h = savedTimerDraft.h;
                targetItem.m = savedTimerDraft.m;
            }
        }

        isInitialLoadDone = true;
        isFirebaseConnected = true;
        cloudSyncHoldUntil = 0;
        lastProtectionCheckWallMs = Date.now();

        if (syncBadge) {
            syncBadge.className = 'sync-badge connected';
            syncBadge.innerText = '🟢 雲端已同步';
        }

        if (!isTypingTimer && !isJobSelectActive && !isFrontSelectFocused && typeof renderGrid === 'function') {
            renderGrid();
        }
        if (typeof renderResourcesGrid === 'function') {
            if (isTypingResource) {
                accounts.forEach(acc => {
                    if (typeof refreshAccountResourceVisualsOnly === 'function') {
                        refreshAccountResourceVisualsOnly(acc.id, activeEl.id);
                    }
                });
            } else {
                renderResourcesGrid();
            }
        }
        if (typeof renderMobilizationSection === 'function' && !isTypingMob) {
            renderMobilizationSection();
        }
        if (typeof updateTimeline === 'function') updateTimeline(true);
        if (typeof tickTimers === 'function') tickTimers();
        if (typeof renderBellUI === 'function') renderBellUI(false);
        notifyDataReadyForSplash();
    }, (err) => {
        isInitialLoadDone = true;
        cloudSyncHoldUntil = 0;
        if (syncBadge) {
            syncBadge.className = 'sync-badge error';
            syncBadge.innerText = '⚠️ 雲端連線異常';
        }
        notifyDataReadyForSplash();
    });

    if (profileDbRef) {
        profileDbRef.on("value", (snap) => {
            const val = snap.val();
            if (val) {
                accounts.forEach(acc => {
                    if (val[acc.id]) {
                        profiles[acc.id] = { ...profiles[acc.id], ...val[acc.id] };
                    }
                });
                try { localStorage.setItem(PROFILE_STORAGE_KEY, JSON.stringify(profiles)); } catch (e) {}
                if (!isTimerInputEditing && !isJobSelectActive && typeof renderGrid === 'function') renderGrid();
                if (typeof renderResourcesGrid === 'function') renderResourcesGrid();
                if (typeof renderMobilizationSection === 'function') renderMobilizationSection();
                if (typeof updateTimeline === 'function') updateTimeline(true);
            }
        });
    }
}
