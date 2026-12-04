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
    if (tgFallback) return `TG${tgFallback}`;
    return lv > 0 ? `Lv.${lv}` : 'TG';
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
                levelLabel: m.tier || (m.tg ? `TG${m.tg}` : (m.tc ? gcFormatLevel(m.tc) : '')),
                avatar: m.avatar || m.profilePhoto || m.avatarUrl || ''
            }))
            .filter(m => m.name);
    }

    const list = Array.isArray(root) ? root : (root.alliances || []);
    if (Array.isArray(list)) {
        const terAlliance = list.find(a => {
            const tag = String(a?.tag || a?.abbr || a?.shortName || a?.alliance || '').trim().toUpperCase();
            const fullName = String(a?.name || '').trim().toLowerCase();
            return tag === 'TER' || fullName === 'edgerunners';
        });
        const terMembers = terAlliance?.members || terAlliance?.players || terAlliance?.roster || [];
        return (terMembers || []).map(m => ({
            name: String(m.name || m.nickname || '').trim(),
            power: Number(m.power || 0),
            tg: m.tg || m.TG || null,
            tc: m.tc || m.townCenter || m.level || null,
            tier: m.tier || '',
            levelLabel: m.tier || (m.tg ? `TG${m.tg}` : (m.tc ? gcFormatLevel(m.tc) : '')),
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
            <div class="gc-card ${isSel ? 'selected' : ''}" onclick="gcToggleSelect('${acc.playerId}')">
                <span class="gc-check-pill">✓</span>
                ${gcRenderAvatarHtml(acc.avatar, acc.name, 'gc-avatar-box')}
                <div class="gc-card-info">
                    <div class="gc-card-name-row">
                        <span class="gc-card-name" title="${gcEscapeHtml(acc.name)}">${gcEscapeHtml(acc.name)}</span>
                        ${acc.isPrimary ? '<span class="gc-default-pill">Default</span>' : ''}
                    </div>
                    <div class="gc-card-meta-line">#${acc.playerId} · Kingdom ${acc.kingdom || 1177}</div>
                    <div class="gc-card-stats-line">
                        <span class="gc-mini-tag tg">${lvLabel}</span>
                        <span class="gc-mini-tag power">${gcFormatShortPower(acc.power)}</span>
                        ${acc.allianceAbbr ? `<span class="gc-mini-tag alliance">[${gcEscapeHtml(acc.allianceAbbr)}]</span>` : ''}
                    </div>
                </div>
            </div>
        `;
    }).join('');

    const chunks = [];
    for (let i = 0; i < terRanking.length; i += 10) {
        chunks.push(terRanking.slice(i, i + 10));
    }

    const rankingHtml = chunks.length === 0
        ? `<div class="gc-empty-box">未有 TER 戰力榜資料，請點擊右上角「同步」</div>`
        : chunks.map((col, colIdx) => {
            const startRank = colIdx * 10 + 1;
            const endRank = startRank + col.length - 1;
            const rowsHtml = col.map((m, rowIdx) => {
                const rank = startRank + rowIdx;
                const rankClass = rank <= 3 ? `rank-${rank}` : '';
                const isSel = m.hasId && selectedSet.has(m.playerId);
                const clickAttr = m.hasId ? `onclick="gcToggleSelect('${m.playerId}')"` : '';
                return `
                    <div class="gc-rank-row ${rankClass} ${isSel ? 'selected' : ''} ${!m.hasId ? 'no-id' : ''}" ${clickAttr}>
                        ${m.hasId
                            ? `<span class="gc-row-check">✓</span>`
                            : `<span class="gc-noid-badge" title="未喺 kingshot.net 綁定 ID">無ID</span>`}
                        <span class="gc-rank-num">${rank}</span>
                        ${gcRenderAvatarHtml(m.avatar, m.name, 'gc-rank-avatar')}
                        <span class="gc-rank-name" title="${gcEscapeHtml(m.name)}">${gcEscapeHtml(m.name)}</span>
                        <span class="gc-rank-power">${gcFormatFullPower(m.power)}</span>
                    </div>
                `;
            }).join('');

            return `
                <div class="gc-rank-col">
                    <div class="gc-rank-col-head">
                        <span>第 ${startRank} – ${endRank} 名</span>
                        <span>戰力</span>
                    </div>
                    ${rowsHtml}
                </div>
            `;
        }).join('');

    // 用於顯示玩家現時頭像 ICON（唔記換頭像記錄，只取最新頭像顯示）
    const avatarByPid = new Map();
    (gcState.accounts || []).forEach(a => {
        if (a.playerId && a.avatar) avatarByPid.set(String(a.playerId), a.avatar);
    });
    terRanking.forEach(m => {
        if (m.playerId && m.avatar) avatarByPid.set(String(m.playerId), m.avatar);
    });

    // 合併「已保留嘅改名記錄」同「今次即時比對發現嘅改名」（同一人歸為 1 格，顯示最新名＋曾用名＋現時 ICON）
    const savedList = gcNormalizeRenameHistory(gcState.renameHistory);
    const displayRenames = savedList.map((item, idx) => ({
        playerId: item.playerId,
        currentName: item.currentName,
        pastNames: [...(item.pastNames || [])],
        avatar: avatarByPid.get(String(item.playerId)) || '',
        reason: item.reason || '名稱變更',
        updatedAt: item.updatedAt || null,
        historyIdx: idx
    }));

    renamed.forEach(r => {
        const pid = String(r.playerId || '');
        const existing = displayRenames.find(d => String(d.playerId) === pid);
        if (existing) {
            if (!existing.avatar && r.avatar) existing.avatar = r.avatar;
            if (gcNormName(existing.currentName) !== gcNormName(r.newName)) {
                const prevCurr = existing.currentName;
                if (!existing.pastNames.some(p => gcNormName(p) === gcNormName(prevCurr))) {
                    existing.pastNames.push(prevCurr);
                }
                if (r.oldName && gcNormName(r.oldName) !== gcNormName(r.newName) && !existing.pastNames.some(p => gcNormName(p) === gcNormName(r.oldName))) {
                    existing.pastNames.push(r.oldName);
                }
                existing.currentName = r.newName;
                existing.reason = r.reason || existing.reason;
            }
        } else {
            displayRenames.unshift({
                playerId: pid,
                currentName: r.newName,
                pastNames: [r.oldName],
                avatar: r.avatar || avatarByPid.get(pid) || '',
                reason: r.reason || '頭像／戰力吻合',
                updatedAt: null,
                historyIdx: -1
            });
        }
    });

    const renderRenameBoxHtml = () => {
        if (displayRenames.length === 0) return '';
        return `
            <div class="gc-diff-box renamed">
                <div class="gc-diff-box-title">
                    <span>✏️ 改名記錄（共 ${displayRenames.length} 人）</span>
                    ${savedList.length > 0 ? `<button type="button" class="gc-btn-copy-mini" onclick="gcClearRenameHistory()">清空記錄</button>` : ''}
                </div>
                ${displayRenames.map(r => `
                    <div class="gc-diff-item">
                        ${gcRenderAvatarHtml(r.avatar, r.currentName, 'gc-rank-avatar')}
                        <div class="gc-diff-item-text">
                            <div><strong>${gcEscapeHtml(r.currentName)}</strong> <span style="color:var(--cocoa-light);font-size:11.5px;">#${gcEscapeHtml(r.playerId)}</span></div>
                            <div style="color:#7A5C4D;margin-top:2px;">曾用名：${r.pastNames.map(p => gcEscapeHtml(p)).join(' ➔ ')}</div>
                            <div style="color:var(--cocoa-light);font-size:11px;margin-top:1px;">${gcEscapeHtml(r.reason)}${r.updatedAt ? ` · ${gcFormatCompactTime(r.updatedAt)}` : ''}</div>
                        </div>
                        ${r.historyIdx >= 0 ? `<button type="button" class="gc-btn-copy-mini" title="刪除此記錄" onclick="gcDeleteRenameRecord(${r.historyIdx})">✕</button>` : ''}
                    </div>
                `).join('')}
            </div>
        `;
    };

    let diffHtml = '';
    if (gcState.k1177Ter.length === 0) {
        diffHtml = `<div class="gc-empty-box">未同步 k1177ks 全盟名單，撳右上角「同步」就會自動核對新人、改名同退盟成員。</div>`;
        if (displayRenames.length > 0) {
            diffHtml += `<div class="gc-diff-groups" style="margin-top:12px;">${renderRenameBoxHtml()}</div>`;
        }
    } else if (newcomers.length === 0 && leftTer.length === 0) {
        diffHtml = `<div class="gc-diff-ok">✅ TER 名單同 kingshot.net 完全同步（共 ${terRanking.length} 人），目前冇待抓 ID 新人或退盟成員！</div>`;
        if (displayRenames.length > 0) {
            diffHtml += `<div class="gc-diff-groups" style="margin-top:12px;">${renderRenameBoxHtml()}</div>`;
        }
    } else {
        diffHtml = `<div class="gc-diff-groups">`;

        if (newcomers.length > 0) {
            diffHtml += `
                <div class="gc-diff-box newcomer">
                    <div class="gc-diff-box-title">
                        <span>🆕 新加入 TER（請去遊戲抓 ID）</span>
                        <span>${newcomers.length} 人</span>
                    </div>
                    ${newcomers.map(n => `
                        <div class="gc-diff-item">
                            ${gcRenderAvatarHtml(n.avatar, n.name, 'gc-rank-avatar')}
                            <div class="gc-diff-item-text">
                                <div>${gcEscapeHtml(n.name)} <span style="color:#9C5A00;">${gcEscapeHtml(n.levelLabel)}</span></div>
                                <div style="color:var(--cocoa-light);">戰力：${gcFormatFullPower(n.power)}</div>
                            </div>
                            <button type="button" class="gc-btn-copy-mini" onclick="gcCopyText('${gcEscapeJsAttr(n.name)}', this)">複製名</button>
                        </div>
                    `).join('')}
                </div>
            `;
        }

        diffHtml += renderRenameBoxHtml();

        if (leftTer.length > 0) {
            diffHtml += `
                <div class="gc-diff-box left">
                    <div class="gc-diff-box-title">
                        <span>🚪 已離開 TER（k1177ks 名單已消失）</span>
                        <span>${leftTer.length} 人</span>
                    </div>
                    ${leftTer.map(l => `
                        <div class="gc-diff-item">
                            ${gcRenderAvatarHtml(l.avatar, l.name, 'gc-rank-avatar')}
                            <div class="gc-diff-item-text">
                                <div>${gcEscapeHtml(l.name)}</div>
                                <div style="color:var(--cocoa-light);">#${l.playerId} · 建議去 kingshot.net 更新其聯盟狀態</div>
                            </div>
                        </div>
                    `).join('')}
                </div>
            `;
        }

        diffHtml += `</div>`;
    }

    const nonTerHtml = nonTerOthers.length === 0
        ? `<div class="gc-empty-box">目前除咗 My Friend 之外，未有其他非 TER 綁定成員</div>`
        : `<div class="gc-cards-grid">${nonTerOthers.map(acc => {
            const isSel = selectedSet.has(acc.playerId);
            const lvLabel = gcFormatLevel(acc.level);
            return `
                <div class="gc-card ${isSel ? 'selected' : ''}" onclick="gcToggleSelect('${acc.playerId}')">
                    <span class="gc-check-pill">✓</span>
                    ${gcRenderAvatarHtml(acc.avatar, acc.name, 'gc-avatar-box')}
                    <div class="gc-card-info">
                        <div class="gc-card-name-row">
                            <span class="gc-card-name" title="${gcEscapeHtml(acc.name)}">${gcEscapeHtml(acc.name)}</span>
                        </div>
                        <div class="gc-card-meta-line">#${acc.playerId} · Kingdom ${acc.kingdom || 1177}</div>
                        <div class="gc-card-stats-line">
                            <span class="gc-mini-tag tg">${lvLabel}</span>
                            <span class="gc-mini-tag power">${gcFormatShortPower(acc.power)}</span>
                            ${acc.allianceAbbr ? `<span class="gc-mini-tag alliance">[${gcEscapeHtml(acc.allianceAbbr)}]</span>` : ''}
                        </div>
                    </div>
                </div>
            `;
        }).join('')}</div>`;

    container.innerHTML = `
        ${tmStatusHtml}

        <div class="gc-section">
            <div class="gc-section-header">
                <div class="gc-section-title">💖 My Friend</div>
                <div class="gc-section-right-tools">
                    <span class="gc-section-sub">固定置頂 ${friends.length} 位好友（與下方 TER 重疊者會自動同步勾選）</span>
                    ${gcRenderHeaderTick('全選', allFriendsSelected, 'friends')}
                </div>
            </div>
            <div class="gc-cards-grid">${friendsHtml}</div>
        </div>

        <div class="gc-section">
            <div class="gc-section-header">
                <div class="gc-section-title">⚔️ TER 戰力榜</div>
                <div class="gc-section-right-tools">
                    <span class="gc-section-sub">共 ${terRanking.length} 人 · 每 10 個 1 欄（向左右滑動瀏覽）</span>
                    ${terValidIds.length > 0 ? gcRenderHeaderTick('全選', allTerSelected, 'ter') : ''}
                </div>
            </div>
            <div class="gc-rank-scroller">${rankingHtml}</div>
        </div>

        <div class="gc-section">
            <div class="gc-section-header">
                <div class="gc-section-title">🔔 人事變動提示</div>
                <div class="gc-section-sub">交叉核對 k1177ks 同 kingshot.net</div>
            </div>
            ${diffHtml}
        </div>

        <div class="gc-section">
            <div class="gc-section-header">
                <div class="gc-section-title">📦 非 TER 成員</div>
                <div class="gc-section-right-tools">
                    <span class="gc-section-sub">其他已綁定／已離開 TER 成員（共 ${nonTerOthers.length} 人）</span>
                    ${nonTerValidIds.length > 0 ? gcRenderHeaderTick('全選', allNonTerSelected, 'nonTer') : ''}
                </div>
            </div>
            ${nonTerHtml}
        </div>
    `;
}

// --- 互動操作 ---
function gcToggleSelect(playerId) {
    if (!playerId) return;
    const set = new Set(gcState.selectedIds || []);
    if (set.has(playerId)) set.delete(playerId);
    else set.add(playerId);
    gcState.selectedIds = [...set];
    gcSaveState();
    renderGiftcodeView();
}

function gcToggleGroupTick(groupName) {
    const { friends, terRanking, nonTerOthers } = gcBuildMergedViews();
    let targetIds = [];
    if (groupName === 'friends') {
        targetIds = friends.map(f => f.playerId).filter(Boolean);
    } else if (groupName === 'ter') {
        targetIds = terRanking.filter(m => m.hasId && m.playerId).map(m => m.playerId);
    } else if (groupName === 'nonTer') {
        targetIds = nonTerOthers.map(a => a.playerId).filter(Boolean);
    }
    if (targetIds.length === 0) return;

    const set = new Set(gcState.selectedIds || []);
    const allSelected = targetIds.every(id => set.has(id));
    if (allSelected) {
        targetIds.forEach(id => set.delete(id));
    } else {
        targetIds.forEach(id => set.add(id));
    }
    gcState.selectedIds = [...set];
    gcSaveState();
    renderGiftcodeView();
}

function gcSelectGroup(groupType) {
    const accounts = gcState.accounts || [];
    const friendSet = new Set(gcState.friendIds || DEFAULT_MY_FRIEND_IDS);
    let next = new Set(gcState.selectedIds || []);

    if (groupType === 'none') {
        next.clear();
    } else if (groupType === 'all') {
        const { friends, terRanking } = gcBuildMergedViews();
        next.clear();
        friends.forEach(a => {
            if (a && a.playerId) next.add(a.playerId);
        });
        terRanking.forEach(m => {
            if (m && m.hasId && m.playerId) next.add(m.playerId);
        });
    } else if (groupType === 'friends') {
        accounts.filter(a => friendSet.has(a.playerId)).forEach(a => next.add(a.playerId));
    } else if (groupType === 'ter') {
        const { terRanking } = gcBuildMergedViews();
        terRanking.filter(m => m.hasId && m.playerId).forEach(m => next.add(m.playerId));
    }

    gcState.selectedIds = [...next];
    gcSaveState();
    renderGiftcodeView();
}

function gcUpdateGiftCodeInput(val) {
    gcState.lastGiftCode = String(val || '').trim();
    try {
        const raw = localStorage.getItem(GC_STORAGE_KEY);
        const obj = raw ? JSON.parse(raw) : {};
        obj.lastGiftCode = gcState.lastGiftCode;
        localStorage.setItem(GC_STORAGE_KEY, JSON.stringify(obj));
    } catch (e) {}
}

function gcCopyText(text, btnEl) {
    if (!navigator.clipboard) return;
    navigator.clipboard.writeText(text).then(() => {
        if (!btnEl) return;
        const old = btnEl.innerText;
        btnEl.innerText = '已複製!';
        setTimeout(() => { btnEl.innerText = old; }, 1200);
    });
}

// --- 觸發 Tampermonkey 腳本 1：背景刷新並同步最新名單 ---
function gcResetSyncBtn() {
    isGcSyncing = false;
    if (gcSyncTimeoutTimer) {
        clearTimeout(gcSyncTimeoutTimer);
        gcSyncTimeoutTimer = null;
    }
    const btn = document.getElementById('gcSyncBtn');
    if (btn) {
        btn.classList.remove('loading');
        btn.innerText = '同步';
    }
}

function gcRequestSync(opts = {}) {
    const silent = !!(opts && opts.silent);
    const shouldRefresh = opts.refresh !== false;

    if (isGcSyncing) {
        if (!silent && isGcSilentSync) {
            isGcSilentSync = false;
            const btn = document.getElementById('gcSyncBtn');
            if (btn) {
                btn.classList.add('loading');
                btn.innerText = '同步中';
            }
        }
        return;
    }

    if (!window.__KS_SYNC_TM_READY__) {
        if (!silent) {
            alert('未偵測到「名單同步助手」Tampermonkey 腳本！請先確認已安裝並啟用腳本，然後重新整理網頁。');
        }
        return;
    }

    isGcSilentSync = silent;
    const btn = document.getElementById('gcSyncBtn');
    isGcSyncing = true;
    if (btn && !silent) {
        btn.classList.add('loading');
        btn.innerText = '同步中';
    }

    // 配合 kingshot.net sync-all 全帳刷新需時約 10-25 秒，將逾時放寬至 65 秒
    if (gcSyncTimeoutTimer) clearTimeout(gcSyncTimeoutTimer);
    gcSyncTimeoutTimer = setTimeout(() => {
        if (isGcSyncing) {
            const wasSilent = isGcSilentSync;
            isGcSilentSync = false;
            gcResetSyncBtn();
            if (!wasSilent) {
                alert('同步逾時（超過 65 秒無回應），請再試一次。');
            }
        }
    }, 65000);

    const pwd = typeof KVK_SITE_PASSWORD !== 'undefined' ? KVK_SITE_PASSWORD : '';
    window.dispatchEvent(new CustomEvent('ks-request-sync', {
        detail: {
            password: pwd,
            refresh: shouldRefresh
        }
    }));
}

window.addEventListener('ks-sync-result', (e) => {
    const wasSilent = isGcSilentSync;
    isGcSilentSync = false;
    gcResetSyncBtn();

    const res = e.detail || {};
    const errors = [];
    const nowTs = Date.now();
    const prevAccountsMap = new Map((gcState.accounts || []).map(a => [String(a.playerId), a]));

    if (res.kingshotRefreshed === false && res.kingshotRefreshErr) {
        console.warn('kingshot.net 背景 sync-all 略過或失敗（仍繼續讀取名單）:', res.kingshotRefreshErr);
    }

    if (res.kingshotOk && res.kingshotData?.data?.accounts) {
        const nextAccounts = res.kingshotData.data.accounts.map(a => ({
            playerId: String(a.playerId),
            name: String(a.name || ''),
            kingdom: Number(a.kingdom || 1177),
            allianceAbbr: String(a.alliance?.abbr || ''),
            allianceName: String(a.alliance?.name || ''),
            level: Number(a.level || 0),
            power: Number(a.power || 0),
            isPrimary: !!a.isPrimary,
            avatar: a.profilePhoto || ''
        }));

        nextAccounts.forEach(newAcc => {
            const oldAcc = prevAccountsMap.get(newAcc.playerId);
            if (oldAcc && oldAcc.name && newAcc.name && gcNormName(oldAcc.name) !== gcNormName(newAcc.name)) {
                gcPushRenameRecord({
                    playerId: newAcc.playerId,
                    oldName: oldAcc.name,
                    newName: newAcc.name,
                    reason: 'kingshot.net 名稱更新',
                    updatedAt: nowTs
                });
            }
        });

        gcState.accounts = nextAccounts;

        // 同步更新主頁 3 欄（Howard / Zoey / Patrick）
        if (typeof syncProfilesFromKingshotAccounts === 'function') {
            syncProfilesFromKingshotAccounts(nextAccounts, true);
        }
    } else {
        errors.push(`kingshot.net 讀取失敗（${res.kingshotErr || '請先登入 kingshot.net'}）`);
    }

    if (res.k1177Ok && res.k1177Data) {
        const parsedTer = gcParseK1177Intelligence(res.k1177Data);
        if (parsedTer.length > 0) {
            gcState.k1177Ter = parsedTer;
        } else {
            errors.push('k1177ks 回傳入面搵唔到 TER 成員清單');
        }
    } else {
        errors.push(`k1177ks 讀取失敗（${res.k1177Err || '請確認網路或密碼'}）`);
    }

    if (res.kingshotOk || res.k1177Ok) {
        const { renamed } = gcBuildMergedViews();
        renamed.forEach(r => {
            gcPushRenameRecord({
                playerId: r.playerId,
                oldName: r.oldName,
                newName: r.newName,
                reason: r.reason,
                updatedAt: nowTs
            });
        });

        gcState.lastSyncAt = nowTs;
        gcSaveState();
        if (document.getElementById('giftcodeView')?.style.display === 'flex') {
            renderGiftcodeView();
        }
    }

    if (errors.length > 0) {
        if (wasSilent) {
            console.warn('開頁自動同步部分失敗:', errors);
        } else {
            alert('同步出現部分問題：\n• ' + errors.join('\n• '));
        }
    }
});

// --- 觸發 Tampermonkey 腳本 2：儲存待兌換清單並跳去官方網 ---
function gcStartRedeemFlow() {
    const codeInput = document.getElementById('gcGiftCodeInput');
    const giftCode = (codeInput ? codeInput.value : gcState.lastGiftCode || '').trim();
    if (!giftCode) {
        alert('請先輸入禮包碼！');
        if (codeInput) codeInput.focus();
        return;
    }
    if (!window.__KS_REDEEM_TM_READY__) {
        alert('未偵測到「官方禮包碼自動兌換助手」Tampermonkey 腳本！請先確認已安裝並啟用腳本。');
        return;
    }

    const accountsMap = new Map((gcState.accounts || []).map(a => [a.playerId, a]));
    const selectedSet = new Set(gcState.selectedIds || []);

    const queue = [];
    const seen = new Set();
    const pushIfSelected = (pid) => {
        if (!pid || seen.has(pid) || !selectedSet.has(pid)) return;
        const acc = accountsMap.get(pid);
        if (!acc) return;
        seen.add(pid);
        queue.push({
            playerId: acc.playerId,
            name: acc.name,
            kingdom: Number(acc.kingdom || 1177),
            alliance: acc.allianceAbbr || ''
        });
    };

    (gcState.friendIds || DEFAULT_MY_FRIEND_IDS).forEach(pushIfSelected);
    (gcState.accounts || []).forEach(a => pushIfSelected(a.playerId));

    if (queue.length === 0) {
        alert('請最少勾選 1 位玩家！');
        return;
    }

    gcState.lastGiftCode = giftCode;
    gcSaveState();

    window.dispatchEvent(new CustomEvent('ks-prepare-redeem', {
        detail: {
            giftCode,
            queue,
            createdAt: Date.now()
        }
    }));

    setTimeout(() => {
        window.open('https://ks-giftcode.centurygame.com/', '_blank');
    }, 120);
}

window.addEventListener('ks-tm-ready', () => {
    if (document.getElementById('giftcodeView')?.style.display === 'flex') {
        renderGiftcodeView();
    }
});
