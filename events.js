// ==========================================
// EVENTS.JS：⚔️ 活動鬧鐘 3 大區（777 / TER / 個人活動）、純手打日期時間、點亮與拖拉互斥、自動跳日與兩段響鬧
// ==========================================

const EVENTS_STORAGE_KEY = 'kingshot_events_alarm_v1';
const EVENTS_DB_PATH = 'events_v1';

const EV_ALLIANCES = ['777', 'ter'];

// 佔位固定時段（UTC），之後你有實際遊戲時段可直接改呢幾行陣列
const EV_PLACEHOLDER_SLOTS = {
    swordland: ['02:00', '09:00', '14:00', '19:00', '21:00'],
    tac: ['02:00', '09:00', '14:00', '19:00', '21:00'],
    eternity: ['01:00', '06:00', '12:00', '18:00', '22:00']
};

const EV_ALLIANCE_META = {
    bt: { title: 'Bear Hunt', icon: './assets/Bear Hunt.png', durationMin: 30, defaultTz: 'HKT' },
    cesares: { title: 'Cesares Fury', icon: './assets/Cesares Fury.png', durationMin: 30, defaultTz: 'UTC' },
    swordland: { title: 'Swordland Showdown', icon: './assets/Swordland Showdown.png', durationMin: 60, defaultTz: 'UTC' },
    tac: { title: 'Tri-Alliance Clash', icon: './assets/Tri-Alliance Clash.png', durationMin: 60, defaultTz: 'UTC' },
    viking: { title: 'Viking Vengeance', icon: './assets/Viking Vengeance.png', durationMin: 30, defaultTz: 'UTC' }
};

function evCreateDefaultAllianceBlock(allianceKey) {
    return {
        bt: {
            date: '2026-12-06',
            time: '21:00',
            tz: 'HKT',
            lit: []
        },
        cesares: {
            lit: [],
            expanded: false,
            levels: [1, 2, 3, 4, 5].map(lv => ({
                lv,
                checked: false,
                date: '2026-12-08',
                time: '',
                tz: 'UTC'
            }))
        },
        swordland: {
            date: '2026-12-13',
            time: EV_PLACEHOLDER_SLOTS.swordland[2],
            tz: 'UTC',
            lit: []
        },
        tac: {
            date: '2026-12-26',
            time: EV_PLACEHOLDER_SLOTS.tac[2],
            tz: 'UTC',
            lit: []
        },
        viking: {
            date: '2026-12-15',
            time: '12:00',
            tz: 'UTC',
            lit: []
        }
    };
}

function evCreateDefaultState() {
    return {
        alliances: {
            '777': evCreateDefaultAllianceBlock('777'),
            'ter': evCreateDefaultAllianceBlock('ter')
        },
        personal: {
            eternity: {
                date: '2026-12-15',
                tz: 'UTC',
                expanded: false,
                slots: EV_PLACEHOLDER_SLOTS.eternity.map((t, idx) => ({
                    idx,
                    time: t,
                    lit: []
                }))
            }
        },
        updatedAt: 0
    };
}

let eventsState = evCreateDefaultState();
let evDbRef = null;
let isEvInitDone = false;
let evDragPayload = null;
let evBlurRenderTimer = null;

// --- 純數字手打日期（MMDD -> YYYY-MM-DD）與時間（HHMM -> HH:MM）解析器 ---
function evToHalfWidth(str) {
    return String(str || '').replace(/[０-９]/g, ch => String.fromCharCode(ch.charCodeAt(0) - 0xFEE0));
}

function evNormalizeManualDateInput(rawVal) {
    const hw = evToHalfWidth(rawVal).trim();
    if (!hw) return '';

    const now = typeof getAccurateNow === 'function' ? getAccurateNow() : new Date();
    const curY = now.getFullYear();
    const curM = now.getMonth() + 1;

    let y = curY;
    let m = 0;
    let d = 0;

    // 支援 2026-12-08 或 2026/12/08
    const fullMatch = hw.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/);
    if (fullMatch) {
        y = Number(fullMatch[1]);
        m = Number(fullMatch[2]);
        d = Number(fullMatch[3]);
    } else {
        // 支援 12/08 或 12-08
        const mdMatch = hw.match(/^(\d{1,2})[-/](\d{1,2})$/);
        if (mdMatch) {
            m = Number(mdMatch[1]);
            d = Number(mdMatch[2]);
        } else {
            const digits = hw.replace(/\D/g, '');
            if (!digits) return null;
            if (digits.length === 8) {
                y = Number(digits.slice(0, 4));
                m = Number(digits.slice(4, 6));
                d = Number(digits.slice(6, 8));
            } else if (digits.length === 4) {
                m = Number(digits.slice(0, 2));
                d = Number(digits.slice(2, 4));
            } else if (digits.length === 3) {
                // 例：125 -> 1月25日 或 12月5日，優先取 1位月+2位日（若合理）
                const m1 = Number(digits.slice(0, 1));
                const d1 = Number(digits.slice(1, 3));
                if (m1 >= 1 && d1 >= 1 && d1 <= 31) {
                    m = m1;
                    d = d1;
                } else {
                    m = Number(digits.slice(0, 2));
                    d = Number(digits.slice(2, 3));
                }
            } else {
                return null;
            }
        }
        if (curM >= 11 && m <= 2) y = curY + 1;
        else if (curM <= 2 && m >= 11) y = curY - 1;
    }

    if (!y || m < 1 || m > 12 || d < 1) return null;
    const maxDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
    if (d > maxDay) d = maxDay;

    const p = (n) => String(n).padStart(2, '0');
    return `${y}-${p(m)}-${p(d)}`;
}

function evNormalizeManualTimeInput(rawVal, allowEmpty = false) {
    const hw = evToHalfWidth(rawVal).trim();
    if (!hw) return allowEmpty ? '' : null;

    let hh = 0;
    let mm = 0;

    const colonMatch = hw.match(/^(\d{1,2}):(\d{1,2})$/);
    if (colonMatch) {
        hh = Number(colonMatch[1]);
        mm = Number(colonMatch[2]);
    } else {
        const digits = hw.replace(/\D/g, '');
        if (!digits) return allowEmpty ? '' : null;
        if (digits.length <= 2) {
            hh = Number(digits);
            mm = 0;
        } else if (digits.length === 3) {
            hh = Number(digits.slice(0, 1));
            mm = Number(digits.slice(1, 3));
        } else {
            hh = Number(digits.slice(0, 2));
            mm = Number(digits.slice(2, 4));
        }
    }

    if (isNaN(hh) || isNaN(mm)) return null;
    hh = Math.min(23, Math.max(0, hh));
    mm = Math.min(59, Math.max(0, mm));
    const p = (n) => String(n).padStart(2, '0');
    return `${p(hh)}:${p(mm)}`;
}

function evIsAnyInputFocused() {
    const el = document.activeElement;
    const view = document.getElementById('eventsView');
    if (!el || !view || !view.contains(el)) return false;
    return el.tagName === 'INPUT' || el.tagName === 'SELECT';
}

function evScheduleSafeRender() {
    if (evBlurRenderTimer) clearTimeout(evBlurRenderTimer);
    evBlurRenderTimer = setTimeout(() => {
        evBlurRenderTimer = null;
        if (document.getElementById('eventsView')?.style.display === 'flex' && !evIsAnyInputFocused()) {
            renderEventsView();
        }
    }, 160);
}

function evCommitManualDate(inputEl, scope, key, lvIdx = null) {
    let oldVal = '';
    if (scope === 'er') oldVal = eventsState.personal.eternity.date || '';
    else if (key === 'cesares' && lvIdx !== null) oldVal = eventsState.alliances[scope].cesares.levels[lvIdx]?.date || '';
    else oldVal = eventsState.alliances[scope]?.[key]?.date || '';

    const normalized = evNormalizeManualDateInput(inputEl.value);
    if (normalized === null || normalized === '') {
        inputEl.value = oldVal;
        return;
    }

    inputEl.value = normalized;
    if (normalized !== oldVal) {
        evUpdateField(scope, key, 'date', normalized, lvIdx, true);
    }
}

function evCommitManualTime(inputEl, scope, key, lvIdx = null) {
    let oldVal = '';
    if (scope === 'er' && lvIdx !== null) oldVal = eventsState.personal.eternity.slots[lvIdx]?.time || '';
    else if (key === 'cesares' && lvIdx !== null) oldVal = eventsState.alliances[scope].cesares.levels[lvIdx]?.time || '';
    else oldVal = eventsState.alliances[scope]?.[key]?.time || '';

    const allowEmpty = (key === 'cesares');
    const normalized = evNormalizeManualTimeInput(inputEl.value, allowEmpty);
    if (normalized === null) {
        inputEl.value = oldVal;
        return;
    }

    inputEl.value = normalized;
    if (normalized !== oldVal) {
        evUpdateField(scope, key, 'time', normalized, lvIdx, true);
    }
}

function evHandleManualKeydown(event, inputEl) {
    if (event.key === 'Enter') {
        event.preventDefault();
        inputEl.blur();
    } else if (event.key === 'Escape') {
        event.preventDefault();
        inputEl.blur();
    }
}

// --- 時間與時區換算工具（UTC ⇄ HKT）---
function evParseDateTime(dateStr, timeStr, tz = 'UTC') {
    if (!dateStr || !timeStr) return null;
    const dParts = String(dateStr).split('-').map(Number);
    const tParts = String(timeStr).split(':').map(Number);
    if (dParts.length !== 3 || tParts.length < 2) return null;
    const [y, m, d] = dParts;
    const [hh, mm] = tParts;
    if (!y || !m || !d || isNaN(hh) || isNaN(mm)) return null;

    const offsetH = (tz === 'HKT') ? 8 : 0;
    const ms = Date.UTC(y, m - 1, d, hh - offsetH, mm, 0, 0);
    const dt = new Date(ms);
    return isNaN(dt.getTime()) ? null : dt;
}

function evFormatPartsInTz(dateObj, tz = 'HKT') {
    if (!dateObj || isNaN(dateObj.getTime())) return null;
    const offsetMs = (tz === 'HKT') ? 8 * 3600 * 1000 : 0;
    const shifted = new Date(dateObj.getTime() + offsetMs);
    const p = (n) => String(n).padStart(2, '0');
    const y = shifted.getUTCFullYear();
    const m = p(shifted.getUTCMonth() + 1);
    const d = p(shifted.getUTCDate());
    const hh = p(shifted.getUTCHours());
    const mm = p(shifted.getUTCMinutes());
    const weekdays = ['日', '一', '二', '三', '四', '五', '六'];
    return {
        dateStr: `${y}-${m}-${d}`,
        shortDate: `${m}/${d}`,
        timeStr: `${hh}:${mm}`,
        weekday: weekdays[shifted.getUTCDay()],
        utcDay: shifted.getUTCDay()
    };
}

function evAddDaysToUtcAndFormat(dateObj, addDays, targetTz) {
    const utcInfo = evFormatPartsInTz(dateObj, 'UTC');
    if (!utcInfo) return null;
    const [y, m, d] = utcInfo.dateStr.split('-').map(Number);
    const [hh, mm] = utcInfo.timeStr.split(':').map(Number);
    const nextUtcMs = Date.UTC(y, m - 1, d + addDays, hh, mm, 0, 0);
    return evFormatPartsInTz(new Date(nextUtcMs), targetTz);
}

function evFormatShortCountdown(ms) {
    if (ms <= 0) return '00:00';
    const totalSec = Math.floor(ms / 1000);
    const d = Math.floor(totalSec / 86400);
    const h = Math.floor((totalSec % 86400) / 3600);
    const m = Math.floor((totalSec % 3600) / 60);
    const s = totalSec % 60;
    const p = (n) => String(n).padStart(2, '0');
    if (d > 0) return `${d}天 ${p(h)}:${p(m)}`;
    if (h > 0) return `${h}:${p(m)}:${p(s)}`;
    return `${p(m)}:${p(s)}`;
}

function evConvertSlotTimeFromUtc(utcTimeStr, targetTz) {
    if (!utcTimeStr) return '';
    if (targetTz !== 'HKT') return utcTimeStr;
    const [hh, mm] = utcTimeStr.split(':').map(Number);
    const nextH = (hh + 8) % 24;
    return `${String(nextH).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}

function evGetDueClass(startDate, now) {
    if (!startDate) return '';
    const hktTarget = evFormatPartsInTz(startDate, 'HKT');
    const hktNow = evFormatPartsInTz(now, 'HKT');
    if (!hktTarget || !hktNow) return '';
    if (hktTarget.dateStr === hktNow.dateStr) return 'due-today';
    const [ny, nm, nd] = hktNow.dateStr.split('-').map(Number);
    const tomDate = new Date(Date.UTC(ny, nm - 1, nd + 1));
    const tomStr = `${tomDate.getUTCFullYear()}-${String(tomDate.getUTCMonth() + 1).padStart(2, '0')}-${String(tomDate.getUTCDate()).padStart(2, '0')}`;
    if (hktTarget.dateStr === tomStr && (startDate.getTime() - now.getTime()) <= 24 * 3600 * 1000) {
        return 'due-tomorrow';
    }
    return '';
}

function evGetAvatarSrc(accId) {
    const p = typeof profiles !== 'undefined' ? profiles[accId] : null;
    if (p && p.avatar) return p.avatar;
    return typeof getBearFaceFile === 'function' ? getBearFaceFile(accId) : './assets/chara_face_1-1.png';
}

function evGetAccountLabel(accId) {
    return typeof getDisplayAccountName === 'function' ? getDisplayAccountName(accId) : accId.toUpperCase();
}

// --- Firebase 與本地讀寫 ---
function evMergeWithDefaults(raw) {
    const def = evCreateDefaultState();
    if (!raw || typeof raw !== 'object') return def;

    EV_ALLIANCES.forEach(al => {
        const srcAl = raw.alliances?.[al];
        if (!srcAl) return;

        ['bt', 'swordland', 'tac', 'viking'].forEach(key => {
            if (srcAl[key]) {
                def.alliances[al][key] = {
                    ...def.alliances[al][key],
                    ...srcAl[key],
                    lit: Array.isArray(srcAl[key].lit) ? [...srcAl[key].lit] : []
                };
            }
        });

        if (srcAl.cesares) {
            def.alliances[al].cesares.lit = Array.isArray(srcAl.cesares.lit) ? [...srcAl.cesares.lit] : [];
            def.alliances[al].cesares.expanded = !!srcAl.cesares.expanded;
            if (Array.isArray(srcAl.cesares.levels)) {
                def.alliances[al].cesares.levels = def.alliances[al].cesares.levels.map((lvDef, idx) => {
                    const srcLv = srcAl.cesares.levels[idx] || {};
                    return { ...lvDef, ...srcLv, lv: idx + 1, checked: !!srcLv.checked };
                });
            }
        }
    });

    const srcEr = raw.personal?.eternity;
    if (srcEr) {
        def.personal.eternity.date = srcEr.date || def.personal.eternity.date;
        def.personal.eternity.tz = srcEr.tz || 'UTC';
        def.personal.eternity.expanded = !!srcEr.expanded;
        if (Array.isArray(srcEr.slots)) {
            def.personal.eternity.slots = def.personal.eternity.slots.map((sDef, idx) => {
                const srcS = srcEr.slots[idx] || {};
                return {
                    ...sDef,
                    ...srcS,
                    idx,
                    lit: Array.isArray(srcS.lit) ? [...srcS.lit] : []
                };
            });
        }
    }

    if (typeof raw.updatedAt === 'number') def.updatedAt = raw.updatedAt;
    return def;
}

function evSaveState() {
    eventsState.updatedAt = Date.now();
    try {
        localStorage.setItem(EVENTS_STORAGE_KEY, JSON.stringify(eventsState));
    } catch (e) {}

    if (typeof hasFirebase !== 'undefined' && hasFirebase && evDbRef) {
        evDbRef.set(eventsState).catch(err => console.warn('Events Firebase 寫入失敗:', err));
    }
}

function initEventsAlarm() {
    if (isEvInitDone) return;
    isEvInitDone = true;

    try {
        const raw = localStorage.getItem(EVENTS_STORAGE_KEY);
        if (raw) eventsState = evMergeWithDefaults(JSON.parse(raw));
    } catch (e) {}

    if (typeof hasFirebase !== 'undefined' && hasFirebase && typeof db !== 'undefined' && db) {
        evDbRef = db.ref(EVENTS_DB_PATH);
        evDbRef.on('value', (snap) => {
            const val = snap.val();
            if (val && typeof val === 'object') {
                eventsState = evMergeWithDefaults(val);
                try {
                    localStorage.setItem(EVENTS_STORAGE_KEY, JSON.stringify(eventsState));
                } catch (e) {}
                if (document.getElementById('eventsView')?.style.display === 'flex' && !evIsAnyInputFocused()) {
                    renderEventsView();
                }
            }
        });
    }
}

// --- 互動操作：人頭點亮 / 拖拉互斥 ---
function evToggleAvatar(scope, subKey, accId) {
    if (typeof ensureAudioContextUnlocked === 'function') ensureAudioContextUnlocked();

    if (scope === '777' || scope === 'ter') {
        const otherScope = scope === '777' ? 'ter' : '777';
        const targetObj = eventsState.alliances[scope][subKey];
        const otherObj = eventsState.alliances[otherScope][subKey];
        if (!targetObj) return;

        const wasEmpty = targetObj.lit.length === 0;
        const idx = targetObj.lit.indexOf(accId);
        if (idx >= 0) {
            targetObj.lit.splice(idx, 1);
            if (subKey === 'cesares' && targetObj.lit.length === 0) {
                targetObj.expanded = false;
                targetObj.levels.forEach(l => { l.checked = false; });
            }
        } else {
            targetObj.lit.push(accId);
            if (otherObj && Array.isArray(otherObj.lit)) {
                otherObj.lit = otherObj.lit.filter(id => id !== accId);
                if (subKey === 'cesares' && otherObj.lit.length === 0) {
                    otherObj.expanded = false;
                    otherObj.levels.forEach(l => { l.checked = false; });
                }
            }
            if (subKey === 'cesares' && wasEmpty) {
                targetObj.expanded = true;
                targetObj.levels.forEach(l => { l.checked = true; });
            }
        }
    } else if (scope === 'er') {
        const slotIdx = Number(subKey);
        const er = eventsState.personal.eternity;
        const slot = er.slots[slotIdx];
        if (!slot) return;

        const idx = slot.lit.indexOf(accId);
        if (idx >= 0) {
            slot.lit.splice(idx, 1);
        } else {
            er.slots.forEach(s => {
                s.lit = s.lit.filter(id => id !== accId);
            });
            slot.lit.push(accId);
        }
    }

    evSaveState();
    renderEventsView();
}

function evOnDragStart(event, scope, subKey, accId) {
    evDragPayload = { scope, subKey: String(subKey), accId };
    if (event.dataTransfer) {
        event.dataTransfer.effectAllowed = 'move';
        event.dataTransfer.setData('text/plain', `${scope}:${subKey}:${accId}`);
    }
}

function evOnDragOver(event, zoneEl) {
    event.preventDefault();
    if (zoneEl) zoneEl.classList.add('drag-over');
}

function evOnDragLeave(zoneEl) {
    if (zoneEl) zoneEl.classList.remove('drag-over');
}

function evOnDrop(event, targetScope, targetSubKey, zoneEl) {
    event.preventDefault();
    if (zoneEl) zoneEl.classList.remove('drag-over');
    if (!evDragPayload) return;

    const { scope, subKey, accId } = evDragPayload;
    evDragPayload = null;

    if ((targetScope === '777' || targetScope === 'ter') && (scope === '777' || scope === 'ter')) {
        if (subKey !== String(targetSubKey)) return;
        const srcObj = eventsState.alliances[scope][subKey];
        const dstObj = eventsState.alliances[targetScope][targetSubKey];
        if (!dstObj) return;

        if (scope === targetScope) {
            if (!dstObj.lit.includes(accId)) evToggleAvatar(targetScope, targetSubKey, accId);
            return;
        }

        if (srcObj) {
            srcObj.lit = srcObj.lit.filter(id => id !== accId);
            if (subKey === 'cesares' && srcObj.lit.length === 0) {
                srcObj.expanded = false;
                srcObj.levels.forEach(l => { l.checked = false; });
            }
        }

        const wasEmpty = dstObj.lit.length === 0;
        if (!dstObj.lit.includes(accId)) dstObj.lit.push(accId);
        if (targetSubKey === 'cesares' && wasEmpty) {
            dstObj.expanded = true;
            dstObj.levels.forEach(l => { l.checked = true; });
        }
        evSaveState();
        renderEventsView();
        return;
    }

    if (targetScope === 'er' && scope === 'er') {
        const er = eventsState.personal.eternity;
        const dstSlot = er.slots[Number(targetSubKey)];
        if (!dstSlot) return;
        er.slots.forEach(s => { s.lit = s.lit.filter(id => id !== accId); });
        dstSlot.lit.push(accId);
        evSaveState();
        renderEventsView();
    }
}

// --- 輸入與摺疊操作 ---
function evUpdateField(scope, key, field, val, lvIdx = null, deferRender = false) {
    if (scope === 'er') {
        const er = eventsState.personal.eternity;
        if (field === 'date') er.date = val;
        else if (lvIdx !== null && er.slots[lvIdx]) er.slots[lvIdx][field] = val;
    } else if (key === 'cesares' && lvIdx !== null) {
        const lvObj = eventsState.alliances[scope].cesares.levels[lvIdx];
        if (!lvObj) return;
        lvObj[field] = val;
        if (lvIdx === 0 && field === 'date' && val) {
            eventsState.alliances[scope].cesares.levels.forEach((other, i) => {
                if (i > 0 && !other.date) other.date = val;
            });
        }
    } else {
        eventsState.alliances[scope][key][field] = val;
    }
    evSaveState();
    if (deferRender) {
        evScheduleSafeRender();
    } else {
        renderEventsView();
    }
}

function evToggleTz(scope, key, lvIdx = null) {
    if (scope === 'er') {
        const er = eventsState.personal.eternity;
        const oldTz = er.tz || 'UTC';
        const newTz = oldTz === 'UTC' ? 'HKT' : 'UTC';
        er.tz = newTz;
        er.slots.forEach((slot, i) => {
            slot.time = evConvertSlotTimeFromUtc(EV_PLACEHOLDER_SLOTS.eternity[i], newTz);
        });
    } else if (key === 'cesares' && lvIdx !== null) {
        const lvObj = eventsState.alliances[scope].cesares.levels[lvIdx];
        if (!lvObj) return;
        const oldTz = lvObj.tz || 'UTC';
        const newTz = oldTz === 'UTC' ? 'HKT' : 'UTC';
        const dt = evParseDateTime(lvObj.date, lvObj.time, oldTz);
        lvObj.tz = newTz;
        if (dt) {
            const conv = evFormatPartsInTz(dt, newTz);
            lvObj.date = conv.dateStr;
            lvObj.time = conv.timeStr;
        }
    } else {
        const obj = eventsState.alliances[scope][key];
        const oldTz = obj.tz || 'UTC';
        const newTz = oldTz === 'UTC' ? 'HKT' : 'UTC';
        const dt = evParseDateTime(obj.date, obj.time, oldTz);
        obj.tz = newTz;
        if (key === 'swordland' || key === 'tac') {
            const baseList = EV_PLACEHOLDER_SLOTS[key];
            const idx = baseList.findIndex(t => evConvertSlotTimeFromUtc(t, oldTz) === obj.time);
            if (idx >= 0) obj.time = evConvertSlotTimeFromUtc(baseList[idx], newTz);
            else if (dt) obj.time = evFormatPartsInTz(dt, newTz).timeStr;
            if (dt) obj.date = evFormatPartsInTz(dt, newTz).dateStr;
        } else if (dt) {
            const conv = evFormatPartsInTz(dt, newTz);
            obj.date = conv.dateStr;
            obj.time = conv.timeStr;
        }
    }
    evSaveState();
    renderEventsView();
}

function evToggleExpand(scope, key) {
    if (scope === 'er') {
        eventsState.personal.eternity.expanded = !eventsState.personal.eternity.expanded;
    } else if (key === 'cesares') {
        eventsState.alliances[scope].cesares.expanded = !eventsState.alliances[scope].cesares.expanded;
    }
    evSaveState();
    renderEventsView();
}

// --- 蒐集所有已啟用（有亮燈）活動項目供頂部條與背景響鬧使用 ---
function evCollectActiveEntries() {
    const entries = [];
    const accOrder = typeof accounts !== 'undefined' ? accounts.map(a => a.id) : ['h', 'z', 'p'];

    EV_ALLIANCES.forEach(al => {
        const block = eventsState.alliances[al];
        const alLabel = al.toUpperCase();

        ['bt', 'swordland', 'tac', 'viking'].forEach(key => {
            const obj = block[key];
            const lit = (obj.lit || []).filter(id => accOrder.includes(id));
            if (lit.length === 0) return;
            const startDate = evParseDateTime(obj.date, obj.time, obj.tz);
            if (!startDate) return;
            const meta = EV_ALLIANCE_META[key];
            entries.push({
                id: `${al}_${key}`,
                scope: al,
                key,
                groupLabel: alLabel,
                title: meta.title,
                icon: meta.icon,
                durationMin: meta.durationMin,
                lit,
                startDate,
                tz: obj.tz
            });
        });

        const ces = block.cesares;
        const cesLit = (ces.lit || []).filter(id => accOrder.includes(id));
        if (cesLit.length > 0) {
            ces.levels.forEach((lvObj, idx) => {
                if (!lvObj.checked) return;
                const startDate = evParseDateTime(lvObj.date, lvObj.time, lvObj.tz);
                if (!startDate) return;
                entries.push({
                    id: `${al}_cesares_lv${lvObj.lv}`,
                    scope: al,
                    key: 'cesares',
                    lvIdx: idx,
                    groupLabel: alLabel,
                    title: `Cesares Fury LV${lvObj.lv}`,
                    icon: EV_ALLIANCE_META.cesares.icon,
                    durationMin: EV_ALLIANCE_META.cesares.durationMin,
                    lit: cesLit,
                    startDate,
                    tz: lvObj.tz
                });
            });
        }
    });

    const er = eventsState.personal.eternity;
    er.slots.forEach((slot, idx) => {
        const lit = (slot.lit || []).filter(id => accOrder.includes(id));
        if (lit.length === 0) return;
        const startDate = evParseDateTime(er.date, slot.time, er.tz);
        if (!startDate) return;
        entries.push({
            id: `er_slot_${idx}`,
            scope: 'er',
            key: 'eternity',
            slotIdx: idx,
            groupLabel: '個人活動',
            title: "Eternity's Reach",
            icon: "./assets/Eternity's Reach.png",
            durationMin: 60,
            lit,
            startDate,
            tz: er.tz
        });
    });

    entries.sort((a, b) => a.startDate - b.startDate);
    return entries;
}

// --- 每秒背景倒數、前 5 分 / 0 分響鬧（帶活動圖示）、打完自動熄燈與跳日 ---
function tickEventAlarms() {
    if (typeof isCloudSyncProtected === 'function' && isCloudSyncProtected()) return;

    const now = typeof getAccurateNow === 'function' ? getAccurateNow() : new Date();
    const nowMs = now.getTime();
    let changed = false;

    const entries = evCollectActiveEntries();

    entries.forEach(ent => {
        const startMs = ent.startDate.getTime();
        const endMs = startMs + ent.durationMin * 60 * 1000;
        const diff = startMs - nowMs;

        const cdEl = document.getElementById(`ev_cd_${ent.id}`);
        if (cdEl) {
            if (diff > 0) {
                cdEl.className = 'ev-cd-chip';
                cdEl.innerText = `還有 ${evFormatShortCountdown(diff)}`;
            } else if (nowMs < endMs) {
                cdEl.className = 'ev-cd-chip running';
                cdEl.innerText = '🔥 進行中';
            }
        }
        const topCdEl = document.getElementById(`ev_top_cd_${ent.id}`);
        if (topCdEl) {
            topCdEl.innerText = diff > 0 ? `還有 ${evFormatShortCountdown(diff)}` : '🔥 進行中';
        }

        const whoNames = ent.lit.map(id => evGetAccountLabel(id)).join('、');
        const hktInfo = evFormatPartsInTz(ent.startDate, 'HKT');
        const timeHint = hktInfo ? `香港 ${hktInfo.shortDate} ${hktInfo.timeStr}` : '';
        const eventMetaPayload = {
            scope: ent.scope,
            key: ent.key,
            lvIdx: ent.lvIdx ?? null,
            slotIdx: ent.slotIdx ?? null,
            title: ent.title,
            groupLabel: ent.groupLabel,
            icon: ent.icon
        };

        // 1) 開打前 5 分鐘響鬧（帶活動 ICON，唔入待辦）
        if (diff > 0 && diff <= 5 * 60 * 1000) {
            const preKey = `ev_${ent.id}_pre5_${startMs}`;
            if (typeof triggeredEventKeys !== 'undefined' && !triggeredEventKeys.has(preKey)) {
                triggeredEventKeys.add(preKey);
                if (typeof pushNotificationEvent === 'function') {
                    pushNotificationEvent({
                        id: preKey,
                        accId: ent.lit[0],
                        category: 'event_alarm',
                        icon: ent.icon,
                        eventMeta: eventMetaPayload,
                        title: `⚔️ 5分鐘後開打｜${ent.groupLabel}`,
                        message: `【${ent.groupLabel} · ${whoNames}】5 分鐘後 ${ent.title}（${timeHint}）`,
                        timestamp: nowMs,
                        unread: false
                    }, true);
                }
            }
        }

        // 2) 準時 0 分鐘開打響鬧（帶活動 ICON，唔入待辦）
        if (diff <= 0 && diff > -10 * 60 * 1000) {
            const startKey = `ev_${ent.id}_start_${startMs}`;
            if (typeof triggeredEventKeys !== 'undefined' && !triggeredEventKeys.has(startKey)) {
                triggeredEventKeys.add(startKey);
                if (typeof pushNotificationEvent === 'function') {
                    pushNotificationEvent({
                        id: startKey,
                        accId: ent.lit[0],
                        category: 'event_alarm',
                        icon: ent.icon,
                        eventMeta: eventMetaPayload,
                        title: `🔥 活動開始｜${ent.groupLabel}`,
                        message: `【${ent.groupLabel} · ${whoNames}】${ent.title} 開始了！（${timeHint}）`,
                        timestamp: nowMs,
                        unread: false
                    }, true);
                }
            }
        }

        // 3) 活動完結（開始＋時長）自動處理熄燈與跳日
        if (nowMs >= endMs) {
            if (ent.scope === '777' || ent.scope === 'ter') {
                const block = eventsState.alliances[ent.scope];
                if (ent.key === 'bt') {
                    const nextParts = evAddDaysToUtcAndFormat(ent.startDate, 2, block.bt.tz);
                    if (nextParts) {
                        block.bt.date = nextParts.dateStr;
                        block.bt.time = nextParts.timeStr;
                    }
                    changed = true;
                } else if (ent.key === 'swordland') {
                    const nextParts = evAddDaysToUtcAndFormat(ent.startDate, 14, block.swordland.tz);
                    if (nextParts) block.swordland.date = nextParts.dateStr;
                    block.swordland.lit = [];
                    changed = true;
                } else if (ent.key === 'tac') {
                    const nextParts = evAddDaysToUtcAndFormat(ent.startDate, 28, block.tac.tz);
                    if (nextParts) block.tac.date = nextParts.dateStr;
                    block.tac.lit = [];
                    changed = true;
                } else if (ent.key === 'viking') {
                    const utcInfo = evFormatPartsInTz(ent.startDate, 'UTC');
                    let addDays = 2;
                    if (utcInfo && utcInfo.utcDay === 2) addDays = 2;
                    else if (utcInfo && utcInfo.utcDay === 4) addDays = 12;
                    else addDays = 12;
                    const nextParts = evAddDaysToUtcAndFormat(ent.startDate, addDays, block.viking.tz);
                    if (nextParts) block.viking.date = nextParts.dateStr;
                    block.viking.lit = [];
                    changed = true;
                } else if (ent.key === 'cesares') {
                    const ces = block.cesares;
                    const lvObj = ces.levels[ent.lvIdx];
                    if (lvObj) {
                        lvObj.checked = false;
                        changed = true;
                    }
                    if (!ces.levels.some(l => l.checked)) {
                        ces.lit = [];
                        ces.expanded = false;
                    }
                }
            } else if (ent.scope === 'er') {
                const er = eventsState.personal.eternity;
                const slot = er.slots[ent.slotIdx];
                if (slot) {
                    slot.lit = [];
                    changed = true;
                }
                const anyStillLit = er.slots.some(s => (s.lit || []).length > 0);
                if (!anyStillLit) {
                    const nextParts = evAddDaysToUtcAndFormat(ent.startDate, 14, er.tz);
                    if (nextParts) er.date = nextParts.dateStr;
                    er.expanded = false;
                }
            }
        }
    });

    if (changed) {
        evSaveState();
        if (document.getElementById('eventsView')?.style.display === 'flex' && !evIsAnyInputFocused()) {
            renderEventsView();
        }
    }
}

// --- HTML 渲染 ---
function evRenderAvatarButtons(scope, subKey, litList) {
    const accIds = typeof accounts !== 'undefined' ? accounts.map(a => a.id) : ['h', 'z', 'p'];
    const litSet = new Set(litList || []);

    return `
        <div class="ev-avatar-zone"
            ondragover="evOnDragOver(event, this)"
            ondragleave="evOnDragLeave(this)"
            ondrop="evOnDrop(event, '${scope}', '${subKey}', this)">
            ${accIds.map(accId => {
                const isLit = litSet.has(accId);
                const label = evGetAccountLabel(accId);
                const avSrc = evGetAvatarSrc(accId);
                const fallback = typeof getBearFaceFile === 'function' ? getBearFaceFile(accId) : './assets/chara_face_1-1.png';
                return `
                    <button type="button"
                        class="ev-avatar-btn ${isLit ? 'lit' : ''}"
                        draggable="true"
                        title="${label}（點擊亮燈/熄燈，或拖拉至另一邊聯盟）"
                        ondragstart="evOnDragStart(event, '${scope}', '${subKey}', '${accId}')"
                        onclick="evToggleAvatar('${scope}', '${subKey}', '${accId}')">
                        <img src="${avSrc}" alt="${label}" onerror="this.src='${fallback}'">
                    </button>
                `;
            }).join('')}
        </div>
    `;
}

function evRenderMetaLine(entryId, startDate, tz, litCount, now) {
    if (litCount === 0) {
        return `<span>點亮人頭即啟用鬧鐘</span><span class="ev-cd-chip idle">未啟用</span>`;
    }
    if (!startDate) {
        return `<span>請填齊日期及時間</span><span class="ev-cd-chip idle">待設定</span>`;
    }
    const hkt = evFormatPartsInTz(startDate, 'HKT');
    const diff = startDate.getTime() - now.getTime();
    const hktText = `🇭🇰 ${hkt.shortDate}(${hkt.weekday}) ${hkt.timeStr}`;
    const cdHtml = diff > 0
        ? `<span class="ev-cd-chip" id="ev_cd_${entryId}">還有 ${evFormatShortCountdown(diff)}</span>`
        : `<span class="ev-cd-chip running" id="ev_cd_${entryId}">🔥 進行中</span>`;
    return `<span>${hktText}</span>${cdHtml}`;
}

function evRenderAllianceColumn(al, now) {
    const block = eventsState.alliances[al];
    const alLabel = al.toUpperCase();

    const renderSimpleCard = (key) => {
        const obj = block[key];
        const meta = EV_ALLIANCE_META[key];
        const lit = obj.lit || [];
        const hasLit = lit.length > 0;
        const startDate = evParseDateTime(obj.date, obj.time, obj.tz);
        const dueClass = (hasLit && startDate) ? evGetDueClass(startDate, now) : '';
        const isDropdown = (key === 'swordland' || key === 'tac');

        let timeInputHtml = '';
        if (isDropdown) {
            const baseSlots = EV_PLACEHOLDER_SLOTS[key];
            const optionsHtml = baseSlots.map((utcT, idx) => {
                const dispT = evConvertSlotTimeFromUtc(utcT, obj.tz);
                const selected = obj.time === dispT ? 'selected' : '';
                return `<option value="${dispT}" ${selected}>${dispT} (佔位${idx + 1})</option>`;
            }).join('');
            timeInputHtml = `
                <select class="ev-time-select" onchange="evUpdateField('${al}', '${key}', 'time', this.value)">
                    ${optionsHtml}
                </select>
            `;
        } else {
            timeInputHtml = `
                <input type="text" inputmode="numeric" class="ev-time-input" value="${obj.time || ''}"
                    placeholder="HHMM" maxlength="5" title="直打 4 碼時間（例：1900 ➔ 19:00）"
                    onfocus="this.select()"
                    onkeydown="evHandleManualKeydown(event, this)"
                    onblur="evCommitManualTime(this, '${al}', '${key}')">
            `;
        }

        return `
            <div class="ev-card ${hasLit ? 'has-lit' : ''} ${dueClass}"
                ondragover="evOnDragOver(event, this.querySelector('.ev-avatar-zone'))"
                ondragleave="evOnDragLeave(this.querySelector('.ev-avatar-zone'))"
                ondrop="evOnDrop(event, '${al}', '${key}', this.querySelector('.ev-avatar-zone'))">
                <div class="ev-card-main-row">
                    <div class="ev-icon-btn" title="${meta.title}" onclick="evToggleAvatar('${al}', '${key}', 'z')">
                        <img src="${meta.icon}" alt="${meta.title}">
                    </div>
                    <div class="ev-center-inputs">
                        <div class="ev-datetime-line">
                            <input type="text" inputmode="numeric" class="ev-date-input" value="${obj.date || ''}"
                                placeholder="MMDD" maxlength="10" title="直打 4 碼月日（例：1208 ➔ 2026-12-08）"
                                onfocus="this.select()"
                                onkeydown="evHandleManualKeydown(event, this)"
                                onblur="evCommitManualDate(this, '${al}', '${key}')">
                            ${timeInputHtml}
                            <button type="button" class="ev-tz-btn ${obj.tz === 'HKT' ? 'hkt' : 'utc'}"
                                onclick="evToggleTz('${al}', '${key}')">${obj.tz}</button>
                        </div>
                        <div class="ev-meta-line">
                            ${evRenderMetaLine(`${al}_${key}`, startDate, obj.tz, lit.length, now)}
                        </div>
                    </div>
                    ${evRenderAvatarButtons(al, key, lit)}
                </div>
            </div>
        `;
    };

    const ces = block.cesares;
    const cesLit = ces.lit || [];
    const cesHasLit = cesLit.length > 0;
    const checkedLevels = ces.levels.filter(l => l.checked);

    let nextCesDate = null;
    let nextCesLv = null;
    checkedLevels.forEach(l => {
        const dt = evParseDateTime(l.date, l.time, l.tz);
        if (dt && (!nextCesDate || dt < nextCesDate)) {
            nextCesDate = dt;
            nextCesLv = l;
        }
    });
    const cesDueClass = (cesHasLit && nextCesDate) ? evGetDueClass(nextCesDate, now) : '';

    let cesMetaHtml = '';
    if (!cesHasLit) {
        cesMetaHtml = `<span>點亮人頭展開 LV1–LV5</span><span class="ev-cd-chip idle">未啟用</span>`;
    } else if (checkedLevels.length === 0) {
        cesMetaHtml = `<span>請展開並勾選挑戰層數</span><span class="ev-cd-chip idle">待勾選</span>`;
    } else if (!nextCesDate) {
        cesMetaHtml = `<span>請設定已勾選層數時間</span><span class="ev-cd-chip idle">待設定</span>`;
    } else {
        const hkt = evFormatPartsInTz(nextCesDate, 'HKT');
        const diff = nextCesDate.getTime() - now.getTime();
        cesMetaHtml = `
            <span>LV${nextCesLv.lv} · 🇭🇰 ${hkt.shortDate} ${hkt.timeStr}</span>
            <span class="ev-cd-chip ${diff <= 0 ? 'running' : ''}">${diff > 0 ? `還有 ${evFormatShortCountdown(diff)}` : '🔥 進行中'}</span>
        `;
    }

    const cesDrawerHtml = ces.expanded ? `
        <div class="ev-drawer">
            ${ces.levels.map((lvObj, idx) => {
                const lvDate = evParseDateTime(lvObj.date, lvObj.time, lvObj.tz);
                const hktLv = lvDate ? evFormatPartsInTz(lvDate, 'HKT') : null;
                return `
                    <div class="ev-cesares-row ${lvObj.checked ? 'checked' : ''}">
                        <label class="ev-lv-check-label">
                            <input type="checkbox" ${lvObj.checked ? 'checked' : ''}
                                onchange="evUpdateField('${al}', 'cesares', 'checked', this.checked, ${idx})">
                            <span>LV${lvObj.lv}</span>
                        </label>
                        <div class="ev-cesares-inputs">
                            <input type="text" inputmode="numeric" class="ev-date-input" value="${lvObj.date || ''}"
                                placeholder="MMDD" maxlength="10" title="直打 4 碼月日（例：1208 ➔ 2026-12-08）"
                                onfocus="this.select()"
                                onkeydown="evHandleManualKeydown(event, this)"
                                onblur="evCommitManualDate(this, '${al}', 'cesares', ${idx})">
                            <input type="text" inputmode="numeric" class="ev-time-input" value="${lvObj.time || ''}"
                                placeholder="HHMM" maxlength="5" title="直打 4 碼時間（例：1900 ➔ 19:00）"
                                onfocus="this.select()"
                                onkeydown="evHandleManualKeydown(event, this)"
                                onblur="evCommitManualTime(this, '${al}', 'cesares', ${idx})">
                            <button type="button" class="ev-tz-btn ${lvObj.tz === 'HKT' ? 'hkt' : 'utc'}"
                                onclick="evToggleTz('${al}', 'cesares', ${idx})">${lvObj.tz}</button>
                        </div>
                        ${(cesHasLit && lvObj.checked && lvDate)
                            ? `<span class="ev-cd-chip" id="ev_cd_${al}_cesares_lv${lvObj.lv}" title="香港 ${hktLv.shortDate} ${hktLv.timeStr}">${evFormatShortCountdown(lvDate.getTime() - now.getTime())}</span>`
                            : ''}
                    </div>
                `;
            }).join('')}
        </div>
    ` : '';

    const cesaresCardHtml = `
        <div class="ev-card ${cesHasLit ? 'has-lit' : ''} ${cesDueClass}"
            ondragover="evOnDragOver(event, this.querySelector('.ev-avatar-zone'))"
            ondragleave="evOnDragLeave(this.querySelector('.ev-avatar-zone'))"
            ondrop="evOnDrop(event, '${al}', 'cesares', this.querySelector('.ev-avatar-zone'))">
            <div class="ev-card-main-row">
                <button type="button" class="ev-icon-btn" title="Cesares Fury（點擊展開 / 收起 LV1–LV5）"
                    onclick="evToggleExpand('${al}', 'cesares')">
                    <img src="${EV_ALLIANCE_META.cesares.icon}" alt="Cesares Fury">
                    <span class="ev-icon-corner-badge ${checkedLevels.length === 0 ? 'muted' : ''}">${checkedLevels.length}</span>
                </button>
                <div class="ev-center-inputs">
                    <div class="ev-datetime-line" style="justify-content:space-between;">
                        <span style="font-size:12.5px; font-weight:800; color:var(--cocoa);">Cesares Fury</span>
                        <button type="button" class="ev-expand-btn" onclick="evToggleExpand('${al}', 'cesares')">
                            ${ces.expanded ? '收起 ▲' : `展開 LV1–5 (${checkedLevels.length}) ▼`}
                        </button>
                    </div>
                    <div class="ev-meta-line">
                        ${cesMetaHtml}
                    </div>
                </div>
                ${evRenderAvatarButtons(al, 'cesares', cesLit)}
            </div>
            ${cesDrawerHtml}
        </div>
    `;

    const litCount = ['bt', 'swordland', 'tac', 'viking'].reduce((n, k) => n + ((block[k].lit || []).length > 0 ? 1 : 0), 0) + (cesHasLit ? 1 : 0);

    return `
        <div class="ev-column col-${al}">
            <div class="ev-col-header">
                <span class="ev-col-title">🏰 [${alLabel}] 聯盟活動</span>
                <span class="ev-col-badge">${litCount} 項啟用</span>
            </div>
            ${renderSimpleCard('bt')}
            ${cesaresCardHtml}
            ${renderSimpleCard('swordland')}
            ${renderSimpleCard('tac')}
            ${renderSimpleCard('viking')}
        </div>
    `;
}

function evRenderPersonalColumn(now) {
    const er = eventsState.personal.eternity;
    let totalLitSlots = 0;
    let nextErDate = null;

    er.slots.forEach(slot => {
        const lit = slot.lit || [];
        if (lit.length > 0) {
            totalLitSlots++;
            const dt = evParseDateTime(er.date, slot.time, er.tz);
            if (dt && (!nextErDate || dt < nextErDate)) nextErDate = dt;
        }
    });

    const erDueClass = (totalLitSlots > 0 && nextErDate) ? evGetDueClass(nextErDate, now) : '';

    let erMetaHtml = '';
    if (totalLitSlots === 0) {
        erMetaHtml = `<span>展開後為各帳戶選擇時段</span><span class="ev-cd-chip idle">未啟用</span>`;
    } else if (!nextErDate) {
        erMetaHtml = `<span>請設定活動日期</span><span class="ev-cd-chip idle">待設定</span>`;
    } else {
        const hkt = evFormatPartsInTz(nextErDate, 'HKT');
        const diff = nextErDate.getTime() - now.getTime();
        erMetaHtml = `
            <span>最近 🇭🇰 ${hkt.shortDate} ${hkt.timeStr}</span>
            <span class="ev-cd-chip ${diff <= 0 ? 'running' : ''}">${diff > 0 ? `還有 ${evFormatShortCountdown(diff)}` : '🔥 進行中'}</span>
        `;
    }

    const slotsDrawerHtml = er.expanded ? `
        <div class="ev-drawer">
            ${er.slots.map((slot, idx) => {
                const slotLit = slot.lit || [];
                const hasLit = slotLit.length > 0;
                const slotDate = evParseDateTime(er.date, slot.time, er.tz);
                const hktSlot = slotDate ? evFormatPartsInTz(slotDate, 'HKT') : null;
                const diff = slotDate ? (slotDate.getTime() - now.getTime()) : 0;

                return `
                    <div class="ev-er-slot-row ${hasLit ? 'has-lit' : ''}"
                        ondragover="evOnDragOver(event, this.querySelector('.ev-avatar-zone'))"
                        ondragleave="evOnDragLeave(this.querySelector('.ev-avatar-zone'))"
                        ondrop="evOnDrop(event, 'er', '${idx}', this.querySelector('.ev-avatar-zone'))">
                        <div class="ev-er-slot-left">
                            <div class="ev-er-slot-top">
                                <input type="text" inputmode="numeric" class="ev-time-input" value="${slot.time || ''}"
                                    placeholder="HHMM" maxlength="5" title="直打 4 碼時間（例：1900 ➔ 19:00）"
                                    onfocus="this.select()"
                                    onkeydown="evHandleManualKeydown(event, this)"
                                    onblur="evCommitManualTime(this, 'er', 'eternity', ${idx})">
                                ${hktSlot ? `<span style="font-size:11px; color:#365B96; font-weight:700;">🇭🇰 ${hktSlot.timeStr}</span>` : ''}
                            </div>
                            ${(hasLit && slotDate)
                                ? `<span class="ev-cd-chip ${diff <= 0 ? 'running' : ''}" id="ev_cd_er_slot_${idx}">${diff > 0 ? `還有 ${evFormatShortCountdown(diff)}` : '🔥 進行中'}</span>`
                                : `<span style="font-size:10.5px; color:#7A92BA;">佔位時段 ${idx + 1}</span>`}
                        </div>
                        ${evRenderAvatarButtons('er', idx, slotLit)}
                    </div>
                `;
            }).join('')}
        </div>
    ` : '';

    return `
        <div class="ev-column col-personal">
            <div class="ev-col-header">
                <span class="ev-col-title">✨ 個人活動</span>
                <span class="ev-col-badge">${totalLitSlots} 個時段啟用</span>
            </div>
            <div class="ev-card ${totalLitSlots > 0 ? 'has-lit' : ''} ${erDueClass}">
                <div class="ev-card-main-row">
                    <button type="button" class="ev-icon-btn" title="Eternity's Reach（點擊展開 / 收起 5 個時段）"
                        onclick="evToggleExpand('er', 'eternity')">
                        <img src="./assets/Eternity's Reach.png" alt="Eternity's Reach">
                        <span class="ev-icon-corner-badge ${totalLitSlots === 0 ? 'muted' : ''}">${totalLitSlots}</span>
                    </button>
                    <div class="ev-center-inputs">
                        <div class="ev-datetime-line">
                            <input type="text" inputmode="numeric" class="ev-date-input" value="${er.date || ''}"
                                placeholder="MMDD" maxlength="10" title="直打 4 碼月日（例：1215 ➔ 2026-12-15）"
                                onfocus="this.select()"
                                onkeydown="evHandleManualKeydown(event, this)"
                                onblur="evCommitManualDate(this, 'er', 'eternity')">
                            <button type="button" class="ev-tz-btn ${er.tz === 'HKT' ? 'hkt' : 'utc'}"
                                onclick="evToggleTz('er', 'eternity')">${er.tz}</button>
                            <button type="button" class="ev-expand-btn" onclick="evToggleExpand('er', 'eternity')">
                                ${er.expanded ? '收起 ▲' : '5 個時段 ▼'}
                            </button>
                        </div>
                        <div class="ev-meta-line">
                            ${erMetaHtml}
                        </div>
                    </div>
                </div>
                ${slotsDrawerHtml}
            </div>
        </div>
    `;
}

function evRenderUpcomingBar(now) {
    const entries = evCollectActiveEntries();
    const nowMs = now.getTime();
    const visible = entries.slice(0, 6);

    const pillsHtml = visible.length === 0
        ? `<div style="font-size:12px; color:var(--cocoa-light);">暫未點亮任何活動人頭。點擊各活動右側頭像（或直接拖拉過去對面聯盟）即可啟用倒數同響鬧。</div>`
        : visible.map(ent => {
            const diff = ent.startDate.getTime() - nowMs;
            const isUrgent = diff > 0 && diff <= 30 * 60 * 1000;
            const isRunning = diff <= 0;
            const hkt = evFormatPartsInTz(ent.startDate, 'HKT');
            const avsHtml = ent.lit.map(id => `<img class="ev-upcoming-mini-av" src="${evGetAvatarSrc(id)}" alt="${evGetAccountLabel(id)}">`).join('');

            return `
                <div class="ev-upcoming-pill ${isRunning ? 'active-now' : (isUrgent ? 'urgent' : '')}">
                    <img class="ev-upcoming-icon" src="${ent.icon}" alt="">
                    <div class="ev-upcoming-text">
                        <span style="font-weight:800;">[${ent.groupLabel}] ${ent.title}</span>
                        <span style="font-size:11px; color:var(--cocoa-light);">
                            🇭🇰 ${hkt.shortDate}(${hkt.weekday}) ${hkt.timeStr} ·
                            <strong id="ev_top_cd_${ent.id}" style="color:${isRunning ? '#B43C00' : 'var(--cocoa)'};">
                                ${isRunning ? '🔥 進行中' : `還有 ${evFormatShortCountdown(diff)}`}
                            </strong>
                        </span>
                    </div>
                    <div class="ev-upcoming-avatars">${avsHtml}</div>
                </div>
            `;
        }).join('');

    return `
        <div class="ev-upcoming-bar">
            <div class="ev-upcoming-header">
                <span>🔔 即將開打日程（已亮燈 ${entries.length} 項）</span>
                <span class="ev-upcoming-hint">開打前 5 分鐘 & 準時 0 分鐘響鬧 · 完場自動跳下輪</span>
            </div>
            <div class="ev-upcoming-list">
                ${pillsHtml}
            </div>
        </div>
    `;
}

function renderEventsView() {
    const container = document.getElementById('eventsView');
    if (!container) return;

    const now = typeof getAccurateNow === 'function' ? getAccurateNow() : new Date();
    container.innerHTML = `
        ${evRenderUpcomingBar(now)}
        <div class="events-grid">
            ${evRenderAllianceColumn('777', now)}
            ${evRenderAllianceColumn('ter', now)}
            ${evRenderPersonalColumn(now)}
        </div>
    `;
}
