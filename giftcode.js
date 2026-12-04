// ==========================================
// GIFTCODE.JS：My Friend、TER 戰力榜、人事變動核對與一鍵兌換分頁
// ==========================================

const GC_STORAGE_KEY = 'kingshot_giftcode_state_v1';
const GC_DB_PATH = 'giftcode_v1';

const DEFAULT_MY_FRIEND_IDS = [
    '169845860', // Zoey (TER)
    '191597938', // P~Pump (AFK)
    '169648611', // Bronko (TER)
    '221660473', // Patrick (777)
    '220726476', // Howard (777)
    '171107218', // BallerKing (TER)
    '173039458', // CHARMING H (404)
    '172640795'  // Kuttiᴮᴵᴳ (BIG)
];

const INITIAL_FRIEND_PROFILES = [
    { playerId: '169845860', name: 'Zoey', kingdom: 1177, allianceAbbr: 'TER', level: 70, power: 447651520, isPrimary: true, avatar: 'https://got-global-avatar.akamaized.net/avatar/2026/11/07/v9JxWg_1794050377.png' },
    { playerId: '191597938', name: 'P~Pump', kingdom: 1177, allianceAbbr: 'AFK', level: 40, power: 53828567, isPrimary: false, avatar: 'https://got-global-avatar.akamaized.net/avatar/2026/06/26/62q4Jz_1782500312.png' },
    { playerId: '169648611', name: 'Bronko', kingdom: 1177, allianceAbbr: 'TER', level: 70, power: 475404339, isPrimary: false, avatar: 'https://got-global-avatar.akamaized.net/avatar/2026/09/19/BR9DGY_1789778147.png' },
    { playerId: '221660473', name: 'Patrick', kingdom: 1177, allianceAbbr: '777', level: 60, power: 280422941, isPrimary: false, avatar: '' },
    { playerId: '220726476', name: 'Howard', kingdom: 1177, allianceAbbr: '777', level: 61, power: 291918083, isPrimary: false, avatar: '' },
    { playerId: '171107218', name: 'BallerKing', kingdom: 1177, allianceAbbr: 'TER', level: 70, power: 411081224, isPrimary: false, avatar: 'https://got-global-avatar.akamaized.net/avatar/2026/08/21/DJEY3y_1787298337.png' },
    { playerId: '173039458', name: 'CHARMING H', kingdom: 1099, allianceAbbr: '404', level: 55, power: 261882166, isPrimary: false, avatar: 'https://got-global-avatar.akamaized.net/avatar/2026/11/23/gQq0vj_1795463205.png' },
    { playerId: '172640795', name: 'Kuttiᴮᴵᴳ', kingdom: 1119, allianceAbbr: 'BIG', level: 65, power: 287734212, isPrimary: false, avatar: 'https://got-global-avatar.akamaized.net/avatar/2026/11/25/3KPgZA_1795599498.png' }
];

let gcState = {
    accounts: [...INITIAL_FRIEND_PROFILES],
    k1177Ter: [],
    friendIds: [...DEFAULT_MY_FRIEND_IDS],
    selectedIds: [],
    renameHistory: [],
    lastGiftCode: '',
    lastSyncAt: null,
    updatedAt: 0
};

let gcDbRef = null;
let isGcSyncing = false;
let isGcSilentSync = false;
let gcSyncTimeoutTimer = null;
let isGcInitDone = false;

// --- 工具函式 ---
function gcNormName(name) {
    return String(name || '').replace(/\s+/g, '').toLowerCase();
}

function gcNormAvatar(url) {
    if (!url) return '';
    return String(url).split('?')[0].replace(/^https?:\/\//i, '').trim();
}

function gcFormatLevel(level, tgFallback, tierLabel) {
    if (tierLabel) return String(tierLabel);
    const lv = Number(level) || 0;
    if (lv > 30) {
        const diff = lv - 30;
        const tg = Math.floor(diff / 5);
        const sub = diff % 5;
        return sub > 0 ? `TG${tg}-${sub}` : `TG${tg}`;
    }
    if (tgFallback) return `TG${tgFallback}`; return lv > 0 ? `Lv.${lv}` : 'TG';
}

function gcFormatShortPower(num) {
    const n = Number(num) || 0;
    return (n / 1e6).toFixed(1) + 'M';
}

function gcFormatFullPower(num) {
    const n = Number(num) || 0;
    return n.toLocaleString('en-US');
}

function gcFormatCompactTime(ts) {
    const dt = new Date(ts);
    const p = (n) => String(n).padStart(2, '0');
    return `${p(dt.getMonth() + 1)}/${p(dt.getDate())} ${p(dt.getHours())}:${p(dt.getMinutes())}`;
}

function gcEscapeHtml(str) {
    return String(str || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

function gcEscapeJsAttr(str) {
    return gcEscapeHtml(str).replace(/'/g, '&#39;');
}

function gcRenderAvatarHtml(avatarUrl, name, boxClass = 'gc-avatar-box') {
    const initial = gcEscapeHtml((String(name || '?').trim()[0] || '?').toUpperCase());
    if (!avatarUrl) {
        return `<div class="${boxClass}">${initial}</div>`;
    }
    return `
        <div class="${boxClass}">
            <img src="${gcEscapeHtml(avatarUrl)}" alt="${gcEscapeHtml(name)}"
                onerror="this.parentElement.innerText='${initial}'">
        </div>
    `;
}

// --- 改名記錄讀寫、合併與清理（只記改名，唔記換頭像） ---
function gcNormalizeRenameHistory(list) {
    if (!Array.isArray(list)) return [];
    const sorted = [...list].sort((a, b) => Number(a?.updatedAt || 0) - Number(b?.updatedAt || 0));
    const byPid = new Map();

    sorted.forEach(item => {
        if (!item || typeof item !== 'object') return;
        const pid = String(item.playerId || '').trim();
        if (!pid) return;

        const seq = [];
        if (Array.isArray(item.pastNames)) {
            item.pastNames.forEach(n => { if (n) seq.push(String(n).trim()); });
        }
        if (item.oldName) seq.push(String(item.oldName).trim());
        if (item.newName) seq.push(String(item.newName).trim());
        if (item.currentName) seq.push(String(item.currentName).trim());

        const cleanSeq = seq.filter(Boolean);
        if (cleanSeq.length === 0) return;

        let entry = byPid.get(pid);
        if (!entry) {
            entry = {
                playerId: pid,
                names: [],
                reason: String(item.reason || '名稱變更'),
                updatedAt: Number(item.updatedAt || Date.now())
            };
            byPid.set(pid, entry);
        }

        cleanSeq.forEach(name => {
            const last = entry.names[entry.names.length - 1];
            if (!last || gcNormName(last) !== gcNormName(name)) {
                entry.names.push(name);
            }
        });

        if (item.reason) entry.reason = String(item.reason);
        if (item.updatedAt && Number(item.updatedAt) >= entry.updatedAt) {
            entry.updatedAt = Number(item.updatedAt);
        }
    });

    return Array.from(byPid.values())
        .filter(e => e.names.length >= 2)
        .map(e => {
            const currentName = e.names[e.names.length - 1];
            const pastNames = [];
            const seenPast = new Set();
            for (let i = 0; i < e.names.length - 1; i++) {
                const n = e.names[i];
                const nn = gcNormName(n);
                if (nn !== gcNormName(currentName) && !seenPast.has(nn)) {
                    seenPast.add(nn);
                    pastNames.push(n);
                }
            }
            return {
                playerId: e.playerId,
                currentName,
                pastNames,
                reason: e.reason,
                updatedAt: e.updatedAt
            };
        })
        .filter(e => e.pastNames.length > 0)
        .sort((a, b) => Number(b.updatedAt || 0) - Number(a.updatedAt || 0))
        .slice(0, 100);
}

function gcPushRenameRecord({ playerId, oldName, newName, reason, updatedAt }) {
    const pid = String(playerId || '').trim();
    const oldStr = String(oldName || '').trim();
    const newStr = String(newName || '').trim();
    if (!pid || !oldStr || !newStr) return false;
    if (gcNormName(oldStr) === gcNormName(newStr)) return false;

    gcState.renameHistory = gcNormalizeRenameHistory(gcState.renameHistory);
    const idx = gcState.renameHistory.findIndex(item => String(item.playerId) === pid);
    const ts = updatedAt || Date.now();

    if (idx >= 0) {
        const existing = gcState.renameHistory[idx];
        if (gcNormName(existing.currentName) === gcNormName(newStr)) {
            return false;
        }
        const pastNames = [...(existing.pastNames || [])];
        const pushPast = (n) => {
            const nn = gcNormName(n);
            if (nn && nn !== gcNormName(newStr) && !pastNames.some(p => gcNormName(p) === nn)) {
                pastNames.push(n);
            }
        };
        pushPast(existing.currentName);
        pushPast(oldStr);

        const updated = {
            playerId: pid,
            currentName: newStr,
            pastNames,
            reason: String(reason || existing.reason || '名稱變更'),
            updatedAt: ts
        };
        gcState.renameHistory.splice(idx, 1);
        gcState.renameHistory.unshift(updated);
        return true;
    }

    gcState.renameHistory.unshift({
        playerId: pid,
        currentName: newStr,
        pastNames: [oldStr],
        reason: String(reason || '名稱變更'),
        updatedAt: ts
    });

    if (gcState.renameHistory.length > 100) {
        gcState.renameHistory = gcState.renameHistory.slice(0, 100);
    }
    return true;
}

function gcDeleteRenameRecord(idx) {
    if (!Array.isArray(gcState.renameHistory)) return;
    if (idx < 0 || idx >= gcState.renameHistory.length) return;
    gcState.renameHistory.splice(idx, 1);
    gcSaveState();
    renderGiftcodeView();
}

function gcClearRenameHistory() {
    if (!Array.isArray(gcState.renameHistory) || gcState.renameHistory.length === 0) return;
    if (!confirm('確定要清空所有改名記錄？')) return;
    gcState.renameHistory = [];
    gcSaveState();
    renderGiftcodeView();
}

// --- Firebase 與本地讀寫 ---
function gcLoadLocal() {
    try {
        const raw = localStorage.getItem(GC_STORAGE_KEY);
        if (raw) {
            const parsed = JSON.parse(raw);
            if (parsed && typeof parsed === 'object') {
                gcApplyData(parsed);
            }
        }
    } catch (e) {}
}

function gcApplyData(data) {
    if (!data || typeof data !== 'object') return;
    if (Array.isArray(data.accounts) && data.accounts.length > 0) gcState.accounts = data.accounts;
    if (Array.isArray(data.k1177Ter)) gcState.k1177Ter = data.k1177Ter;
    if (Array.isArray(data.friendIds) && data.friendIds.length > 0) gcState.friendIds = data.friendIds;
    if (Array.isArray(data.selectedIds)) gcState.selectedIds = data.selectedIds;
    if (Array.isArray(data.renameHistory)) gcState.renameHistory = gcNormalizeRenameHistory(data.renameHistory);
    if (typeof data.lastGiftCode === 'string') gcState.lastGiftCode = data.lastGiftCode;
    if (data.lastSyncAt) gcState.lastSyncAt = data.lastSyncAt;
    if (typeof data.updatedAt === 'number') gcState.updatedAt = data.updatedAt;
}

function gcSaveState() {
    gcState.updatedAt = Date.now();
    gcState.renameHistory = gcNormalizeRenameHistory(gcState.renameHistory);
    const payload = {
        accounts: gcState.accounts,
        k1177Ter: gcState.k1177Ter,
        friendIds: gcState.friendIds,
        selectedIds: gcState.selectedIds,
        renameHistory: gcState.renameHistory || [],
        lastGiftCode: gcState.lastGiftCode,
        lastSyncAt: gcState.lastSyncAt,
        updatedAt: gcState.updatedAt
    };
    try {
        localStorage.setItem(GC_STORAGE_KEY, JSON.stringify(payload));
    } catch (e) {}

    if (typeof hasFirebase !== 'undefined' && hasFirebase && gcDbRef) {
        gcDbRef.set(payload).catch(err => console.warn('Giftcode Firebase 寫入失敗:', err));
    }
}

function initGiftcodeSync() {
    if (isGcInitDone) return;
    isGcInitDone = true;
    gcLoadLocal();

    if (typeof hasFirebase !== 'undefined' && hasFirebase && typeof db !== 'undefined' && db) {
        gcDbRef = db.ref(GC_DB_PATH);
        gcDbRef.on('value', (snap) => {
            const val = snap.val();
            if (val && typeof val === 'object') {
                gcApplyData(val);
                try { localStorage.setItem(GC_STORAGE_KEY, JSON.stringify(val)); } catch (e) {}
                if (document.getElementById('giftcodeView')?.style.display === 'flex') {
                    renderGiftcodeView();
                }
            }
        });
    }
}

// --- 解析 k1177ks /api/intelligence 回傳 ---
function gcParseK1177Intelligence(rawJson) {
    if (!rawJson || typeof rawJson !== 'object') return [];

    const root = rawJson.data && typeof rawJson.data === 'object' && Array.isArray(rawJson.data.players)
        ? rawJson.data
        : rawJson;

    if (Array.isArray(root.players) && root.players.length > 0) {
        return root.players
            .filter(p => {
                const abbr = String(p?.alliance || p?.allianceAbbr || p?.tag || '').trim().toUpperCase();
                return abbr === 'TER';
            })
            .map(m => ({
                name: String(m.name || m.nickname || '').trim(),
                power: Number(m.power || 0),
                tg: m.tg || m.TG || null,
                tc: m.tc || m.townCenter || m.level || null,
                tier: m.tier || '',
                levelLabel: m.tier || (m.tg ? `TG${m.tg}` : (m.tc ? gcFormatLevel(m.tc) : '')), avatar: m.avatar \vert{}\vert{} m.profilePhoto \vert{}\vert{} m.avatarUrl \vert{}\vert{} '' })) .filter(m => m.name); }  const list = Array.isArray(root) ? root : (root.alliances \vert{}\vert{} []); if (Array.isArray(list)) { const terAlliance = list.find(a => { const tag = String(a?.tag \vert{}\vert{} a?.abbr \vert{}\vert{} a?.shortName \vert{}\vert{} a?.alliance \vert{}\vert{} '').trim().toUpperCase(); const fullName = String(a?.name \vert{}\vert{} '').trim().toLowerCase(); return tag === 'TER' \vert{}\vert{} fullName === 'edgerunners'; }); const terMembers = terAlliance?.members \vert{}\vert{} terAlliance?.players \vert{}\vert{} terAlliance?.roster \vert{}\vert{} []; return (terMembers \vert{}\vert{} []).map(m => ({ name: String(m.name \vert{}\vert{} m.nickname \vert{}\vert{} '').trim(), power: Number(m.power \vert{}\vert{} 0), tg: m.tg \vert{}\vert{} m.TG \vert{}\vert{} null, tc: m.tc \vert{}\vert{} m.townCenter \vert{}\vert{} m.level \vert{}\vert{} null, tier: m.tier \vert{}\vert{} '', levelLabel: m.tier \vert{}\vert{} (m.tg ? `TG${m.tg}` : (m.tc ? gcFormatLevel(m.tc) : '')),
            avatar: m.avatar || m.profilePhoto || m.avatarUrl || ''
        })).filter(m => m.name);
    }

    return [];
}

function gcBuildMergedViews() {
    const accounts = gcState.accounts || [];
    const friendSet = new Set(gcState.friendIds || DEFAULT_MY_FRIEND_IDS);
    const selectedSet = new Set(gcState.selectedIds || []);

    const byNormName = new Map();
    const byAvatar = new Map();
    accounts.forEach(acc => {
        const nn = gcNormName(acc.name);
        if (nn) byNormName.set(nn, acc);
        const av = gcNormAvatar(acc.avatar);
        if (av) byAvatar.set(av, acc);
    });

    const matchedPlayerIds = new Set();
    const k1177List = gcState.k1177Ter || [];
    const newcomers = [];
    const renamed = [];

    let terRanking = [];
    if (k1177List.length > 0) {
        terRanking = k1177List.map(k => {
            const nn = gcNormName(k.name);
            const av = gcNormAvatar(k.avatar);
            let matchedAcc = byNormName.get(nn);
            let matchType = 'name';

            if (!matchedAcc && av && byAvatar.has(av)) {
                matchedAcc = byAvatar.get(av);
                matchType = 'avatar';
            }
            if (!matchedAcc) {
                matchedAcc = accounts.find(a =>
                    !matchedPlayerIds.has(a.playerId) &&
                    String(a.allianceAbbr || '').toUpperCase() === 'TER' &&
                    k.power > 0 && a.power > 0 &&
                    Math.abs(a.power - k.power) / Math.max(a.power, k.power) < 0.02
                );
                if (matchedAcc) matchType = 'power';
            }

            if (matchedAcc) {
                matchedPlayerIds.add(matchedAcc.playerId);
                if (matchType !== 'name') {
                    renamed.push({
                        oldName: matchedAcc.name,
                        newName: k.name,
                        playerId: matchedAcc.playerId,
                        avatar: k.avatar || matchedAcc.avatar,
                        reason: matchType === 'avatar' ? '頭像網址相同' : '戰力數值接近'
                    });
                }
                return {
                    playerId: matchedAcc.playerId,
                    name: k.name,
                    avatar: k.avatar || matchedAcc.avatar,
                    power: Math.max(k.power || 0, matchedAcc.power || 0),
                    tgLabel: k.levelLabel || gcFormatLevel(matchedAcc.level, k.tg, k.tier),
                    hasId: true
                };
            } else {
                newcomers.push(k);
                return {
                    playerId: null,
                    name: k.name,
                    avatar: k.avatar,
                    power: k.power,
                    tgLabel: k.levelLabel || '',
                    hasId: false
                };
            }
        });
    } else {
        terRanking = accounts
            .filter(a => String(a.allianceAbbr || '').toUpperCase() === 'TER')
            .map(a => {
                matchedPlayerIds.add(a.playerId);
                return {
                    playerId: a.playerId,
                    name: a.name,
                    avatar: a.avatar,
                    power: Number(a.power || 0),
                    tgLabel: gcFormatLevel(a.level),
                    hasId: true
                };
            });
    }

    terRanking.sort((a, b) => b.power - a.power);

    const leftTer = (k1177List.length > 0)
        ? accounts.filter(a => String(a.allianceAbbr || '').toUpperCase() === 'TER' && !matchedPlayerIds.has(a.playerId))
        : [];

    const friends = (gcState.friendIds || DEFAULT_MY_FRIEND_IDS)
        .map(id => accounts.find(a => a.playerId === id))
        .filter(Boolean);

    const nonTerOthers = accounts
        .filter(a =>
            !friendSet.has(a.playerId) &&
            !matchedPlayerIds.has(a.playerId) &&
            String(a.allianceAbbr || '').toUpperCase() !== 'TER'
        )
        .sort((a, b) => Number(b.power || 0) - Number(a.power || 0));

    return { friends, terRanking, nonTerOthers, newcomers, renamed, leftTer, selectedSet };
}

function gcRenderHeaderTick(labelText, isChecked, groupName) {
    return `
        <label class="gc-header-tick ${isChecked ? 'checked' : ''}" onclick="gcToggleGroupTick('${groupName}')">
            <span class="gc-header-tick-box">${isChecked ? '✓' : ''}</span>
            <span>${labelText}</span>
        </label>
    `;
}

// --- 渲染分頁與同步頂部列 ---
function renderGiftcodeView() {
    initGiftcodeSync();
    const container = document.getElementById('giftcodeView');
    if (!container) return;

    const { friends, terRanking, nonTerOthers, newcomers, renamed, leftTer, selectedSet } = gcBuildMergedViews();
    const tmSyncReady = !!window.__KS_SYNC_TM_READY__;
    const tmRedeemReady = !!window.__KS_REDEEM_TM_READY__;

    const syncBadge = document.getElementById('gcLastSyncBadge');
    if (syncBadge) {
        syncBadge.innerText = gcState.lastSyncAt ? gcFormatCompactTime(gcState.lastSyncAt) : '尚未同步';
    }

    const allValidIds = new Set((gcState.accounts || []).map(a => a.playerId));
    const selectedCount = [...selectedSet].filter(id => allValidIds.has(id)).length;
    const countEl = document.getElementById('gcHeaderSelectedCount');
    if (countEl) {
        countEl.innerText = `已選 ${selectedCount} 人`;
    }

    const codeInputEl = document.getElementById('gcGiftCodeInput');
    if (codeInputEl && document.activeElement !== codeInputEl && codeInputEl.value !== (gcState.lastGiftCode || '')) {
        codeInputEl.value = gcState.lastGiftCode || '';
    }

    const friendValidIds = friends.map(f => f.playerId).filter(Boolean);
    const allFriendsSelected = friendValidIds.length > 0 && friendValidIds.every(id => selectedSet.has(id));

    const terValidIds = terRanking.filter(m => m.hasId && m.playerId).map(m => m.playerId);
    const allTerSelected = terValidIds.length > 0 && terValidIds.every(id => selectedSet.has(id));

    const nonTerValidIds = nonTerOthers.map(a => a.playerId).filter(Boolean);
    const allNonTerSelected = nonTerValidIds.length > 0 && nonTerValidIds.every(id => selectedSet.has(id));

    const tmStatusHtml = (tmSyncReady && tmRedeemReady)
        ? ''
        : `<div class="gc-tm-notice">
                <span>⚠️ 未偵測到完整 Tampermonkey 腳本（同步：${tmSyncReady ? '✅' : '❌'} ｜ 兌換：${tmRedeemReady ? '✅' : '❌'}）— 請先喺 Tampermonkey 安裝並啟用兩隻腳本</span>
                <a href="https://kingshot.net/" target="_blank" style="color:#8F5400;text-decoration:underline;">開啟 kingshot.net</a>
           </div>`;

    const friendsHtml = friends.map(acc => {
        const isSel = selectedSet.has(acc.playerId);
        const lvLabel = gcFormatLevel(acc.level);
        return `
            <div class="gc-card
