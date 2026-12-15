// ==========================================
// EVENTS.JS：⚔️ 活動鬧鐘 3 大區、統一 UTC/HKT 總掣、整天 UTC 完結才跳日、舊年份自動修復
// ==========================================

const EVENTS_STORAGE_KEY = 'kingshot_events_alarm_v1';
const EVENTS_DB_PATH = 'events_v1';

const EV_ALLIANCES = ['777', 'ter'];

// 活動時段設定（UTC）
const EV_PLACEHOLDER_SLOTS = {
    swordland: ['02:00', '12:00', '14:00', '19:00'],
    tac: ['02:00', '09:00', '14:00', '19:00', '21:00'],
    eternity: ['03:00', '05:00', '11:00', '14:00', '16:00', '18:00', '21:00']
};

const EV_ALLIANCE_META = {
    bt: { title: 'Bear Hunt', icon: './assets/Bear Hunt.png', durationMin: 30 },
    cesares: { title: 'Cesares Fury', icon: './assets/Cesares Fury.png', durationMin: 30 },
    swordland: { title: 'Swordland Showdown', icon: './assets/Swordland Showdown.png', durationMin: 60 },
    tac: { title: 'Tri-Alliance Clash', icon: './assets/Tri-Alliance Clash.png', durationMin: 60 },
    viking: { title: 'Viking Vengeance', icon: './assets/Viking Vengeance.png', durationMin: 30 }
};

function evCreateDefaultAllianceBlock(allianceKey) {
    return {
        bt: {
            date: '2026-12-06',
            time: '13:00',
            tz: 'UTC',
            lit: []
        },
        cesares: {
            lit: [],
            expanded: false,
            splitMode: false,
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
            time: '15:00',
            tz: 'UTC',
            lit: []
        }
    };
}

function evCreateDefaultState() {
    return {
        globalTz: 'UTC',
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
let evManualEditGraceUntil = 0;

function evInjectStylesIfNeeded() {
    if (document.getElementById('ev-enhanced-styles')) return;
    const style = document.createElement('style');
    style.id = 'ev-enhanced-styles';
    style.textContent = `
        .ev-global-tz-btn {
            display: inline-flex;
            align-items: center;
            gap: 5px;
            padding: 4px 12px;
            border-radius: 999px;
            font-size: 12px;
            font-weight: 800;
            cursor: pointer;
            border: 1.5px solid #D9C3AE;
            background: #FFFDF9;
            color: #5C4332;
            transition: all 0.15s ease;
        }
        .ev-global-tz-btn.utc {
            background: #EEF6FF;
            border-color: #8FB8E8;
            color: #1E4E8C;
        }
        .ev-global-tz-btn.hkt {
            background: #FFF1E6;
            border-color: #E8A87C;
            color: #9C3D0C;
        }
        .ev-global-tz-btn:hover {
            transform: translateY(-1px);
            box-shadow: 0 2px 6px rgba(92, 67, 50, 0.14);
        }
        .ev-er-nextday-tag {
            font-size: 10.5px;
            font-weight: 800;
            color: #B43C00;
            background: #FFE8D9;
            padding: 1px 5px;
            border-radius: 6px;
            white-space: nowrap;
        }
        #evInPageBannerWrap {
            position: fixed;
            top: 14px;
            left: 50%;
            transform: translateX(-50%);
            z-index: 99999;
            display: flex;
            flex-direction: column;
            gap: 8px;
            width: min(92vw, 480px);
            pointer-events: none;
        }
        .ev-inpage-banner {
            pointer-events: auto;
            display: flex;
            align-items: center;
            gap: 10px;
            padding: 12px 14px;
            border-radius: 14px;
            background: linear-gradient(135deg, #FFF7EC 0%, #FFE6D5 100%);
            border: 2px solid #E57A44;
            box-shadow: 0 10px 26px rgba(92, 52, 24, 0.25);
            color: #4A2E1B;
            animation: evBannerPop 0.22s ease-out;
        }
        @keyframes evBannerPop {
            from { opacity: 0; transform: translateY(-12px) scale(0.97); }
            to { opacity: 1; transform: translateY(0) scale(1); }
        }
        .ev-inpage-banner-icon {
            width: 38px;
            height: 38px;
            object-fit: contain;
            flex-shrink: 0;
        }
        .ev-inpage-banner-body {
            flex: 1;
            min-width: 0;
        }
        .ev-inpage-banner-title {
            font-size: 13.5px;
            font-weight: 900;
            color: #B43C00;
            margin-bottom: 2px;
        }
        .ev-inpage-banner-msg {
            font-size: 12.5px;
            font-weight: 700;
            color: #4A2E1B;
            line-height: 1.35;
        }
        .ev-inpage-banner-close {
            flex-shrink: 0;
            padding: 6px 12px;
            border-radius: 10px;
            border: none;
            background: #D95D24;
            color: #FFF;
            font-size: 12px;
            font-weight: 800;
            cursor: pointer;
        }
        .ev-inpage-banner-close:hover {
            background: #B84714;
        }
    `;
    document.head.appendChild(style);
}

function evShowInPageEventBanner(payload) {
    if (!payload) return;
    evInjectStylesIfNeeded();
    let wrap = document.getElementById('evInPageBannerWrap');
    if (!wrap) {
        wrap = document.createElement('div');
        wrap.id = 'evInPageBannerWrap';
        document.body.appendChild(wrap);
    }
    const bannerId = `ev_banner_${String(payload.id || Date.now()).replace(/[^a-zA-Z0-9_-]/g, '_')}`;
    if (document.getElementById(bannerId)) return;

    const fallbackIcon = './assets/chara_face_1-1.png';
    const iconSrc = payload.icon || fallbackIcon;
    const esc = (s) => String(s || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');

    const card = document.createElement('div');
    card.className = 'ev-inpage-banner';
    card.id = bannerId;
    card.innerHTML = `
        <img class="ev-inpage-banner-icon" src="${esc(iconSrc)}" alt="" onerror="this.src='${fallbackIcon}'">
        <div class="ev-inpage-banner-body">
            <div class="ev-inpage-banner-title">${esc(payload.title || '⚔️ 活動鬧鐘提醒')}</div>
            <div class="ev-inpage-banner-msg">${esc(payload.message || '')}</div>
        </div>
        <button type="button" class="ev-inpage-banner-close" onclick="evDismissInPageBanner('${bannerId}')">知道了</button>
    `;
    wrap.appendChild(card);
}

function evDismissInPageBanner(bannerId) {
    const el = document.getElementById(bannerId);
    if (el) el.remove();
    if (typeof stopRinging === 'function' && (typeof hasActiveRingingReason !== 'function' || !hasActiveRingingReason())) {
        stopRinging();
    }
}

function evMarkEditingActive(ms = 10000) {
    evManualEditGraceUntil = Math.max(evManualEditGraceUntil, Date.now() + ms);
}

// --- 純數字手打日期（畫面顯示 MM-DD，內部存 YYYY-MM-DD）與時間（HHMM -> HH:MM）解析器 ---
function evToHalfWidth(str) {
    return String(str || '').replace(/[０-９]/g, ch => String.fromCharCode(ch.charCodeAt(0) - 0xFEE0));
}

function evFormatShortDateDisplay(dateStr) {
    if (!dateStr) return '';
    const m = String(dateStr).match(/^\d{4}-(\d{2}-\d{2})$/);
    return m ? m[1] : String(dateStr);
}

// 若舊資料年份落後於今年（例如 2025-12-15 畫面只顯示 12-15），自動升級為今年，避免誤判過期 1 年
function evRepairStaleYear(dateStr) {
    if (!dateStr) return dateStr;
    const m = String(dateStr).match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!m) return dateStr;
    const now = typeof getAccurateNow === 'function' ? getAccurateNow() : new Date();
    const curY = now.getFullYear();
    const curM = now.getMonth() + 1;
    let y = Number(m[1]);
    const mo = Number(m[2]);
    const da = Number(m[3]);
    if (y < curY) {
        y = (curM >= 11 && mo <= 2) ? curY + 1 : curY;
        const maxDay = new Date(Date.UTC(y, mo, 0)).getUTCDate();
        const safeD = Math.min(da, maxDay);
        return `${y}-${String(mo).padStart(2, '0')}-${String(safeD).padStart(2, '0')}`;
    }
    return dateStr;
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

    const fullMatch = hw.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/);
    if (fullMatch) {
        y = Number(fullMatch[1]);
        m = Number(fullMatch[2]);
        d = Number(fullMatch[3]);
    } else {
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

function evCommitManualDate(inputEl, scope, key, lvIdx = null, syncAllLevels = false) {
    evMarkEditingActive(8000);
    let oldVal = '';
    if (scope === 'er') oldVal = eventsState.personal.eternity.date || '';
    else if (key === 'cesares' && lvIdx !== null) oldVal = eventsState.alliances[scope].cesares.levels[lvIdx]?.date || '';
    else oldVal = eventsState.alliances[scope]?.[key]?.date || '';

    const shortOld = evFormatShortDateDisplay(oldVal);
    const normalized = evNormalizeManualDateInput(inputEl.value);
    if (normalized === null || normalized === '') {
        inputEl.value = shortOld;
        return;
    }

    inputEl.value = evFormatShortDateDisplay(normalized);
    if (syncAllLevels && key === 'cesares') {
        evUpdateCesaresUnified(scope, 'date', normalized, true);
    } else if (normalized !== oldVal) {
        evUpdateField(scope, key, 'date', normalized, lvIdx, true);
    }
}

function evCommitManualTime(inputEl, scope, key, lvIdx = null, syncAllLevels = false) {
    evMarkEditingActive(8000);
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
    if (syncAllLevels && key === 'cesares') {
        evUpdateCesaresUnified(scope, 'time', normalized, true);
    } else if (normalized !== oldVal) {
        evUpdateField(scope, key, 'time', normalized, lvIdx, true);
    }
}

function evHandleManualKeydown(event, inputEl) {
    evMarkEditingActive(10000);
    if (event.key === 'Enter' || event.key === 'Escape') {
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

// 個人活動 Eternity's Reach：在 HKT 模式下 00:00~05:59 為該輪 UTC 日期之翌日清晨 (+1 日)
function evParseErSlotDate(erDateStr, slotTimeStr, tz = 'UTC') {
    const baseDt = evParseDateTime(erDateStr, slotTimeStr, tz);
    if (!baseDt) return null;
    if (tz === 'HKT') {
        const hh = Number(String(slotTimeStr).split(':')[0]);
        if (!isNaN(hh) && hh < 8) {
            return new Date(baseDt.getTime() + 24 * 3600 * 1000);
        }
    }
    return baseDt;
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

// 計算該活動所屬 UTC 日期完全結束的時間戳（即翌日 00:00:00 UTC）
function evGetUtcDayEndMsFromDateObj(dateObj) {
    const utcInfo = evFormatPartsInTz(dateObj, 'UTC');
    if (!utcInfo) return 0;
    const [y, m, d] = utcInfo.dateStr.split('-').map(Number);
    return Date.UTC(y, m - 1, d + 1, 0, 0, 0, 0);
}

function evGetUtcDayEndMsFromDateStr(dateStr) {
    if (!dateStr) return 0;
    const parts = String(dateStr).split('-').map(Number);
    if (parts.length !== 3) return 0;
    const [y, m, d] = parts;
    if (!y || !m || !d) return 0;
    return Date.UTC(y, m - 1, d + 1, 0, 0, 0, 0);
}

function evAddDaysToUtcAndFormat(dateObj, addDays, targetTz) {
    const utcInfo = evFormatPartsInTz(dateObj, 'UTC');
    if (!utcInfo) return null;
    const [y, m, d] = utcInfo.dateStr.split('-').map(Number);
    const [hh, mm] = utcInfo.timeStr.split(':').map(Number);
    const nextUtcMs = Date.UTC(y, m - 1, d + addDays, hh, mm, 0, 0);
    return evFormatPartsInTz(new Date(nextUtcMs), targetTz);
}

// 維京專用：嚴格鎖定下一個 UTC 星期二(2) 或 星期四(4)，永不跳去其他星期
function evGetNextVikingDateInTz(curDt, targetTz) {
    const utcInfo = evFormatPartsInTz(curDt, 'UTC');
    if (!utcInfo) return null;
    const [y, m, d] = utcInfo.dateStr.split('-').map(Number);
    const [hh, mm] = utcInfo.timeStr.split(':').map(Number);

    let stepDays = 1;
    if (utcInfo.utcDay === 2) {
        stepDays = 2;
    } else if (utcInfo.utcDay === 4) {
        stepDays = 12;
    } else {
        for (let offset = 1; offset <= 7; offset++) {
            const testDay = new Date(Date.UTC(y, m - 1, d + offset, hh, mm, 0, 0)).getUTCDay();
            if (testDay === 2 || testDay === 4) {
                stepDays = offset;
                break;
            }
        }
    }
    const nextUtcMs = Date.UTC(y, m - 1, d + stepDays, hh, mm, 0, 0);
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

function evAreCesaresLevelsUniform(ces) {
    if (!ces || !Array.isArray(ces.levels) || ces.levels.length === 0) return true;
    const base = ces.levels[0];
    return ces.levels.every(l =>
        (l.date || '') === (base.date || '') &&
        (l.time || '') === (base.time || '')
    );
}

// 將單一項目由 fromTz 統一轉至 toTz
function evConvertItemToTz(obj, key, fromTz, toTz) {
    if (!obj) return;
    if (obj.date) obj.date = evRepairStaleYear(obj.date);
    const srcTz = fromTz || obj.tz || 'UTC';
    if (srcTz === toTz) {
        obj.tz = toTz;
        return;
    }
    const dt = evParseDateTime(obj.date, obj.time, srcTz);
    obj.tz = toTz;
    if (key === 'swordland' || key === 'tac') {
        const baseList = EV_PLACEHOLDER_SLOTS[key];
        const idx = baseList.findIndex(t => evConvertSlotTimeFromUtc(t, srcTz) === obj.time);
        if (idx >= 0) obj.time = evConvertSlotTimeFromUtc(baseList[idx], toTz);
        else if (dt) obj.time = evFormatPartsInTz(dt, toTz).timeStr;
        if (dt) obj.date = evFormatPartsInTz(dt, toTz).dateStr;
    } else if (dt) {
        const conv = evFormatPartsInTz(dt, toTz);
        obj.date = conv.dateStr;
        obj.time = conv.timeStr;
    }
}

// --- Firebase 與本地讀寫 ---
function evMergeWithDefaults(raw) {
    const def = evCreateDefaultState();
    if (!raw || typeof raw !== 'object') return def;

    const gTz = (raw.globalTz === 'HKT' || raw.globalTz === 'UTC') ? raw.globalTz : 'UTC';
    def.globalTz = gTz;

    EV_ALLIANCES.forEach(al => {
        const srcAl = raw.alliances?.[al];
        if (!srcAl) return;

        ['bt', 'swordland', 'tac', 'viking'].forEach(key => {
            if (srcAl[key]) {
                const itemTz = srcAl[key].tz || gTz;
                def.alliances[al][key] = {
                    ...def.alliances[al][key],
                    ...srcAl[key],
                    date: evRepairStaleYear(srcAl[key].date || def.alliances[al][key].date),
                    lit: Array.isArray(srcAl[key].lit) ? [...srcAl[key].lit] : []
                };
                evConvertItemToTz(def.alliances[al][key], key, itemTz, gTz);
            } else {
                def.alliances[al][key].tz = gTz;
            }
        });

        const sw = def.alliances[al].swordland;
        const validSwTimes = EV_PLACEHOLDER_SLOTS.swordland.map(t => evConvertSlotTimeFromUtc(t, gTz));
        if (!validSwTimes.includes(sw.time)) {
            sw.time = evConvertSlotTimeFromUtc(EV_PLACEHOLDER_SLOTS.swordland[2], gTz);
        }

        if (srcAl.cesares) {
            const cesDef = def.alliances[al].cesares;
            cesDef.lit = Array.isArray(srcAl.cesares.lit) ? [...srcAl.cesares.lit] : [];
            cesDef.expanded = !!srcAl.cesares.expanded;
            if (Array.isArray(srcAl.cesares.levels)) {
                cesDef.levels = cesDef.levels.map((lvDef, idx) => {
                    const srcLv = srcAl.cesares.levels[idx] || {};
                    const lvTz = srcLv.tz || gTz;
                    const merged = {
                        ...lvDef,
                        ...srcLv,
                        date: evRepairStaleYear(srcLv.date || lvDef.date),
                        lv: idx + 1,
                        checked: !!srcLv.checked
                    };
                    evConvertItemToTz(merged, 'cesares', lvTz, gTz);
                    return merged;
                });
            }
            if (typeof srcAl.cesares.splitMode === 'boolean') {
                cesDef.splitMode = srcAl.cesares.splitMode || !evAreCesaresLevelsUniform(cesDef);
            } else {
                cesDef.splitMode = !evAreCesaresLevelsUniform(cesDef);
            }
        }
    });

    const srcEr = raw.personal?.eternity;
    if (srcEr) {
        const oldErTz = srcEr.tz || gTz;
        def.personal.eternity.date = evRepairStaleYear(srcEr.date || def.personal.eternity.date);
        def.personal.eternity.tz = gTz;
        def.personal.eternity.expanded = !!srcEr.expanded;

        const litByUtcSlot = {};
        if (Array.isArray(srcEr.slots)) {
            srcEr.slots.forEach((s, i) => {
                if (s && Array.isArray(s.lit) && s.lit.length > 0) {
                    const utcMatch = EV_PLACEHOLDER_SLOTS.eternity.find(u => evConvertSlotTimeFromUtc(u, oldErTz) === s.time)
                        || EV_PLACEHOLDER_SLOTS.eternity[i];
                    if (utcMatch) litByUtcSlot[utcMatch] = [...s.lit];
                }
            });
        }

        def.personal.eternity.slots = EV_PLACEHOLDER_SLOTS.eternity.map((utcT, idx) => {
            const dispT = evConvertSlotTimeFromUtc(utcT, gTz);
            return {
                idx,
                time: dispT,
                lit: litByUtcSlot[utcT] ? [...litByUtcSlot[utcT]] : []
            };
        });
    } else {
        def.personal.eternity.tz = gTz;
        def.personal.eternity.slots.forEach((s, i) => {
            s.time = evConvertSlotTimeFromUtc(EV_PLACEHOLDER_SLOTS.eternity[i], gTz);
        });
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
    evInjectStylesIfNeeded();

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
    evMarkEditingActive(4000);

    if (scope === '777' || scope === 'ter') {
        const otherScope = scope === '777' ? 'ter' : '777';
        const targetObj = eventsState.alliances[scope][subKey];
        const otherObj = eventsState.alliances[otherScope][subKey];
        if (!targetObj) return;

        if (targetObj.date) targetObj.date = evRepairStaleYear(targetObj.date);
        if (subKey === 'cesares' && Array.isArray(targetObj.levels)) {
            targetObj.levels.forEach(l => { if (l.date) l.date = evRepairStaleYear(l.date); });
        }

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
        if (er.date) er.date = evRepairStaleYear(er.date);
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
    evMarkEditingActive(4000);

    if ((targetScope === '777' || targetScope === 'ter') && (scope === '777' || scope === 'ter')) {
        if (subKey !== String(targetSubKey)) return;
        const srcObj = eventsState.alliances[scope][subKey];
        const dstObj = eventsState.alliances[targetScope][targetSubKey];
        if (!dstObj) return;

        if (dstObj.date) dstObj.date = evRepairStaleYear(dstObj.date);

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
        if (er.date) er.date = evRepairStaleYear(er.date);
        const dstSlot = er.slots[Number(targetSubKey)];
        if (!dstSlot) return;
        er.slots.forEach(s => { s.lit = s.lit.filter(id => id !== accId); });
        dstSlot.lit.push(accId);
        evSaveState();
        renderEventsView();
    }
}

// --- 輸入、Cesares 統一/分開切換、全局時區總掣與摺疊操作 ---
function evUpdateField(scope, key, field, val, lvIdx = null, deferRender = false) {
    evMarkEditingActive(8000);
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

function evUpdateCesaresUnified(al, field, val, deferRender = false) {
    evMarkEditingActive(8000);
    const ces = eventsState.alliances[al]?.cesares;
    if (!ces) return;
    ces.levels.forEach(lvObj => {
        lvObj[field] = val;
    });
    evSaveState();
    if (deferRender) {
        evScheduleSafeRender();
    } else {
        renderEventsView();
    }
}

function evToggleCesaresLevel(al, lvIdx) {
    const lvObj = eventsState.alliances[al]?.cesares?.levels?.[lvIdx];
    if (!lvObj) return;
    lvObj.checked = !lvObj.checked;
    evSaveState();
    renderEventsView();
}

function evSetCesaresSplitMode(al, split, copyFromLv1 = false) {
    const ces = eventsState.alliances[al]?.cesares;
    if (!ces) return;
    if (copyFromLv1 && ces.levels.length > 0) {
        const base = ces.levels[0];
        ces.levels.forEach((lvObj, i) => {
            if (i > 0) {
                lvObj.date = base.date;
                lvObj.time = base.time;
                lvObj.tz = base.tz;
            }
        });
    }
    ces.splitMode = !!split;
    evSaveState();
    renderEventsView();
}

// 唯一全局時區總開關（UTC ⇄ HKT）：一按全頁所有活動同步換算
function evToggleGlobalTz() {
    const oldTz = eventsState.globalTz || 'UTC';
    const newTz = oldTz === 'UTC' ? 'HKT' : 'UTC';
    eventsState.globalTz = newTz;

    EV_ALLIANCES.forEach(al => {
        const block = eventsState.alliances[al];
        ['bt', 'swordland', 'tac', 'viking'].forEach(key => {
            evConvertItemToTz(block[key], key, block[key].tz || oldTz, newTz);
        });
        block.cesares.levels.forEach(lvObj => {
            evConvertItemToTz(lvObj, 'cesares', lvObj.tz || oldTz, newTz);
        });
    });

    const er = eventsState.personal.eternity;
    if (er.date) er.date = evRepairStaleYear(er.date);
    er.tz = newTz;
    er.slots.forEach((slot, i) => {
        slot.time = evConvertSlotTimeFromUtc(EV_PLACEHOLDER_SLOTS.eternity[i], newTz);
    });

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

// --- 蒐集所有已啟用且尚未結束的活動項目供頂部條與背景響鬧使用 ---
function evCollectActiveEntries(nowRef = null) {
    const entries = [];
    const accOrder = typeof accounts !== 'undefined' ? accounts.map(a => a.id) : ['h', 'z', 'p'];
    const gTz = eventsState.globalTz || 'UTC';
    const nowMs = (nowRef || (typeof getAccurateNow === 'function' ? getAccurateNow() : new Date())).getTime();

    EV_ALLIANCES.forEach(al => {
        const block = eventsState.alliances[al];
        const alLabel = al.toUpperCase();

        ['bt', 'swordland', 'tac', 'viking'].forEach(key => {
            const obj = block[key];
            const lit = (obj.lit || []).filter(id => accOrder.includes(id));
            if (lit.length === 0) return;
            const startDate = evParseDateTime(obj.date, obj.time, obj.tz || gTz);
            if (!startDate) return;
            const meta = EV_ALLIANCE_META[key];
            if (nowMs >= startDate.getTime() + meta.durationMin * 60 * 1000) return;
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
                tz: obj.tz || gTz
            });
        });

        const ces = block.cesares;
        const cesLit = (ces.lit || []).filter(id => accOrder.includes(id));
        if (cesLit.length > 0) {
            ces.levels.forEach((lvObj, idx) => {
                if (!lvObj.checked) return;
                const startDate = evParseDateTime(lvObj.date, lvObj.time, lvObj.tz || gTz);
                if (!startDate) return;
                if (nowMs >= startDate.getTime() + EV_ALLIANCE_META.cesares.durationMin * 60 * 1000) return;
                entries.push({
                    id: `${al}_cesares_lv${lvObj.lv}`,
                    scope: al,
                    key: 'cesares',
                    lv: lvObj.lv,
                    lvIdx: idx,
                    groupLabel: alLabel,
                    title: `Cesares Fury LV${lvObj.lv}`,
                    icon: EV_ALLIANCE_META.cesares.icon,
                    durationMin: EV_ALLIANCE_META.cesares.durationMin,
                    lit: cesLit,
                    startDate,
                    tz: lvObj.tz || gTz
                });
            });
        }
    });

    const er = eventsState.personal.eternity;
    er.slots.forEach((slot, idx) => {
        const lit = (slot.lit || []).filter(id => accOrder.includes(id));
        if (lit.length === 0) return;
        const startDate = evParseErSlotDate(er.date, slot.time, er.tz || gTz);
        if (!startDate) return;
        if (nowMs >= startDate.getTime() + 60 * 60 * 1000) return;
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
            tz: er.tz || gTz
        });
    });

    entries.sort((a, b) => a.startDate - b.startDate);
    return entries;
}

// 把同聯盟、同開打時間的 Cesares Fury LV1-5 合併為一粒
function evFormatLevelList(lvs) {
    const sorted = [...new Set(lvs)].sort((a, b) => a - b);
    const parts = [];
    let i = 0;
    while (i < sorted.length) {
        const start = sorted[i];
        let end = start;
        while (i + 1 < sorted.length && sorted[i + 1] === end + 1) {
            end = sorted[i + 1];
            i++;
        }
        parts.push(start === end ? `${start}` : `${start}–${end}`);
        i++;
    }
    return `LV${parts.join(',')}`;
}

function evBuildUpcomingDisplayItems(entries) {
    const grouped = [];
    const cesMap = new Map();

    entries.forEach(ent => {
        if (ent.key === 'cesares') {
            const gKey = `${ent.scope}_cesares_${ent.startDate.getTime()}_${ent.lit.join(',')}`;
            if (cesMap.has(gKey)) {
                const grp = cesMap.get(gKey);
                grp.lvs.push(ent.lv);
                grp.lvIdxs.push(ent.lvIdx);
                grp.title = `Cesares Fury ${evFormatLevelList(grp.lvs)}`;
            } else {
                const grp = {
                    ...ent,
                    displayId: gKey,
                    lvs: [ent.lv],
                    lvIdxs: [ent.lvIdx]
                };
                cesMap.set(gKey, grp);
                grouped.push(grp);
            }
        } else {
            grouped.push({
                ...ent,
                displayId: ent.id
            });
        }
    });

    return grouped;
}

// --- 每秒背景倒數、前 5 分 / 0 分合併響鬧、單場完場熄燈、整天 UTC 完結才跳日 ---
function tickEventAlarms() {
    if (!isEvInitDone) initEventsAlarm();
    if (typeof isCloudSyncProtected === 'function' && isCloudSyncProtected()) return;

    const now = typeof getAccurateNow === 'function' ? getAccurateNow() : new Date();
    const nowMs = now.getTime();
    let changed = false;

    const entries = evCollectActiveEntries(now);
    const displayItems = evBuildUpcomingDisplayItems(entries);

    // 1. 更新頂部倒數與發送通知（桌面通知＋頁面頂部橫幅雙重保險，不彈改日子彈窗）
    displayItems.forEach(item => {
        const startMs = item.startDate.getTime();
        const diff = startMs - nowMs;

        const topCdEl = document.getElementById(`ev_top_cd_${item.displayId}`);
        if (topCdEl) {
            topCdEl.innerText = diff > 0 ? `還有 ${evFormatShortCountdown(diff)}` : '🔥 進行中';
        }

        const whoNames = item.lit.map(id => evGetAccountLabel(id)).join('、');
        const hktInfo = evFormatPartsInTz(item.startDate, 'HKT');
        const timeHint = hktInfo ? `香港 ${hktInfo.shortDate} ${hktInfo.timeStr}` : '';

        if (diff > 0 && diff <= 5 * 60 * 1000) {
            const preKey = `ev_${item.displayId}_pre5_${startMs}`;
            if (typeof triggeredEventKeys !== 'undefined' && !triggeredEventKeys.has(preKey)) {
                triggeredEventKeys.add(preKey);
                const alertPayload = {
                    id: preKey,
                    accId: item.lit[0],
                    category: 'event_alarm',
                    icon: item.icon,
                    title: `⚔️ 5分鐘後開打｜${item.groupLabel}`,
                    message: `【${item.groupLabel} · ${whoNames}】5 分鐘後 ${item.title}（${timeHint}）`,
                    timestamp: nowMs,
                    unread: false
                };
                evShowInPageEventBanner(alertPayload);
                if (typeof pushNotificationEvent === 'function') {
                    pushNotificationEvent(alertPayload, true);
                }
            }
        }

        if (diff <= 0 && diff > -10 * 60 * 1000) {
            const startKey = `ev_${item.displayId}_start_${startMs}`;
            if (typeof triggeredEventKeys !== 'undefined' && !triggeredEventKeys.has(startKey)) {
                triggeredEventKeys.add(startKey);
                const alertPayload = {
                    id: startKey,
                    accId: item.lit[0],
                    category: 'event_alarm',
                    icon: item.icon,
                    title: `🔥 活動開始｜${item.groupLabel}`,
                    message: `【${item.groupLabel} · ${whoNames}】${item.title} 開始了！（${timeHint}）`,
                    timestamp: nowMs,
                    unread: false
                };
                evShowInPageEventBanner(alertPayload);
                if (typeof pushNotificationEvent === 'function') {
                    pushNotificationEvent(alertPayload, true);
                }
            }
        }
    });

    // 若使用者正在編輯輸入框或剛輸入完日期/時間/點燈（編輯緩衝期內），暫緩自動更新
    if (evIsAnyInputFocused() || nowMs < evManualEditGraceUntil) {
        return;
    }

    const gTz = eventsState.globalTz || 'UTC';

    // 2. 聯盟活動：單場完場先熄燈，整天 UTC 結束（00:00 UTC）先跳去下一輪日期
    EV_ALLIANCES.forEach(al => {
        const block = eventsState.alliances[al];

        // Bear Hunt：維持亮燈狀態，整天 UTC 完結才跳 +2 天
        const btTz = block.bt.tz || gTz;
        const btStart = evParseDateTime(block.bt.date, block.bt.time, btTz);
        if (btStart) {
            const btUtcDayEndMs = evGetUtcDayEndMsFromDateObj(btStart);
            if (btUtcDayEndMs > 0 && nowMs >= btUtcDayEndMs) {
                let curDt = btStart;
                let guard = 0;
                while (curDt && evGetUtcDayEndMsFromDateObj(curDt) <= nowMs && guard < 60) {
                    const nextParts = evAddDaysToUtcAndFormat(curDt, 2, btTz);
                    if (!nextParts) break;
                    block.bt.date = nextParts.dateStr;
                    block.bt.time = nextParts.timeStr;
                    curDt = evParseDateTime(block.bt.date, block.bt.time, btTz);
                    guard++;
                    changed = true;
                }
            }
        }

        // Swordland Showdown：完場先熄燈，整天 UTC 完結才跳 +14 天
        const swTz = block.swordland.tz || gTz;
        const swStart = evParseDateTime(block.swordland.date, block.swordland.time, swTz);
        if (swStart) {
            if (nowMs >= swStart.getTime() + EV_ALLIANCE_META.swordland.durationMin * 60 * 1000 && (block.swordland.lit || []).length > 0) {
                block.swordland.lit = [];
                changed = true;
            }
            const swUtcDayEndMs = evGetUtcDayEndMsFromDateObj(swStart);
            if (swUtcDayEndMs > 0 && nowMs >= swUtcDayEndMs) {
                let curDt = swStart;
                let guard = 0;
                while (curDt && evGetUtcDayEndMsFromDateObj(curDt) <= nowMs && guard < 30) {
                    const nextParts = evAddDaysToUtcAndFormat(curDt, 14, swTz);
                    if (!nextParts) break;
                    block.swordland.date = nextParts.dateStr;
                    curDt = evParseDateTime(block.swordland.date, block.swordland.time, swTz);
                    guard++;
                    changed = true;
                }
            }
        }

        // Tri-Alliance Clash：完場先熄燈，整天 UTC 完結才跳 +28 天
        const tacTz = block.tac.tz || gTz;
        const tacStart = evParseDateTime(block.tac.date, block.tac.time, tacTz);
        if (tacStart) {
            if (nowMs >= tacStart.getTime() + EV_ALLIANCE_META.tac.durationMin * 60 * 1000 && (block.tac.lit || []).length > 0) {
                block.tac.lit = [];
                changed = true;
            }
            const tacUtcDayEndMs = evGetUtcDayEndMsFromDateObj(tacStart);
            if (tacUtcDayEndMs > 0 && nowMs >= tacUtcDayEndMs) {
                let curDt = tacStart;
                let guard = 0;
                while (curDt && evGetUtcDayEndMsFromDateObj(curDt) <= nowMs && guard < 20) {
                    const nextParts = evAddDaysToUtcAndFormat(curDt, 28, tacTz);
                    if (!nextParts) break;
                    block.tac.date = nextParts.dateStr;
                    curDt = evParseDateTime(block.tac.date, block.tac.time, tacTz);
                    guard++;
                    changed = true;
                }
            }
        }

        // Viking Vengeance：完場先熄燈，整天 UTC 完結才嚴格跳下一個 UTC 星期二/四
        const vkTz = block.viking.tz || gTz;
        const vkStart = evParseDateTime(block.viking.date, block.viking.time, vkTz);
        if (vkStart) {
            if (nowMs >= vkStart.getTime() + EV_ALLIANCE_META.viking.durationMin * 60 * 1000 && (block.viking.lit || []).length > 0) {
                block.viking.lit = [];
                changed = true;
            }
            const vkUtcDayEndMs = evGetUtcDayEndMsFromDateObj(vkStart);
            if (vkUtcDayEndMs > 0 && nowMs >= vkUtcDayEndMs) {
                let curDt = vkStart;
                let guard = 0;
                while (curDt && evGetUtcDayEndMsFromDateObj(curDt) <= nowMs && guard < 30) {
                    const nextParts = evGetNextVikingDateInTz(curDt, vkTz);
                    if (!nextParts) break;
                    block.viking.date = nextParts.dateStr;
                    curDt = evParseDateTime(block.viking.date, block.viking.time, vkTz);
                    guard++;
                    changed = true;
                }
            }
        }

        // Cesares Fury：完場逐層取消勾選，全部結束後熄燈
        const ces = block.cesares;
        if ((ces.lit || []).length > 0) {
            ces.levels.forEach(lvObj => {
                if (!lvObj.checked) return;
                const lvStart = evParseDateTime(lvObj.date, lvObj.time, lvObj.tz || gTz);
                if (lvStart && nowMs >= lvStart.getTime() + EV_ALLIANCE_META.cesares.durationMin * 60 * 1000) {
                    lvObj.checked = false;
                    changed = true;
                }
            });
            if (!ces.levels.some(l => l.checked)) {
                ces.lit = [];
                ces.expanded = false;
                changed = true;
            }
        }
    });

    // 3. 個人活動 Eternity's Reach：單一時段完場只熄該時段燈，整天 UTC 完結（00:00 UTC）先跳 +14 天
    const er = eventsState.personal.eternity;
    const erTz = er.tz || gTz;

    er.slots.forEach(slot => {
        if ((slot.lit || []).length === 0) return;
        const sStart = evParseErSlotDate(er.date, slot.time, erTz);
        if (!sStart) return;
        const sEndMs = sStart.getTime() + 60 * 60 * 1000;
        if (nowMs >= sEndMs) {
            slot.lit = [];
            changed = true;
        }
    });

    const erUtcDayEndMs = evGetUtcDayEndMsFromDateStr(er.date);
    if (erUtcDayEndMs > 0 && nowMs >= erUtcDayEndMs) {
        let guard = 0;
        while (evGetUtcDayEndMsFromDateStr(er.date) <= nowMs && guard < 30) {
            const [y, m, d] = er.date.split('-').map(Number);
            const nextBase = new Date(Date.UTC(y, m - 1, d + 14, 12, 0, 0));
            const nextParts = evFormatPartsInTz(nextBase, 'UTC');
            if (!nextParts) break;
            er.date = nextParts.dateStr;
            guard++;
            changed = true;
        }
        er.slots.forEach(s => {
            if ((s.lit || []).length > 0) {
                s.lit = [];
                changed = true;
            }
        });
        er.expanded = false;
    }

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

function evRenderSimpleMetaText(startDate, litCount, durationMin = 30, now = null) {
    if (litCount === 0) return `點亮右側頭像即啟用`;
    if (!startDate) return `請填齊日期與時間`;
    const hkt = evFormatPartsInTz(startDate, 'HKT');
    const nowMs = (now || (typeof getAccurateNow === 'function' ? getAccurateNow() : new Date())).getTime();
    const isDoneToday = nowMs >= startDate.getTime() + durationMin * 60 * 1000;
    return `🇭🇰 ${hkt.shortDate}(${hkt.weekday}) ${hkt.timeStr}${isDoneToday ? ' · 今日已完' : ''}`;
}

function evRenderAllianceColumn(al, now) {
    const block = eventsState.alliances[al];
    const alLabel = al.toUpperCase();
    const gTz = eventsState.globalTz || 'UTC';

    const renderSimpleCard = (key) => {
        const obj = block[key];
        const meta = EV_ALLIANCE_META[key];
        const lit = obj.lit || [];
        const hasLit = lit.length > 0;
        const startDate = evParseDateTime(obj.date, obj.time, obj.tz || gTz);
        const dueClass = (hasLit && startDate) ? evGetDueClass(startDate, now) : '';
        const isDropdown = (key === 'swordland' || key === 'tac');

        let timeInputHtml = '';
        if (isDropdown) {
            const baseSlots = EV_PLACEHOLDER_SLOTS[key];
            const isConfirmed = (key === 'swordland');
            const optionsHtml = baseSlots.map((utcT, idx) => {
                const dispT = evConvertSlotTimeFromUtc(utcT, obj.tz || gTz);
                const selected = obj.time === dispT ? 'selected' : '';
                const label = isConfirmed ? dispT : `${dispT} (佔位${idx + 1})`;
                return `<option value="${dispT}" ${selected}>${label}</option>`;
            }).join('');
            timeInputHtml = `
                <select class="ev-time-select" onfocus="evMarkEditingActive()" onchange="evUpdateField('${al}', '${key}', 'time', this.value)">
                    ${optionsHtml}
                </select>
            `;
        } else {
            timeInputHtml = `
                <input type="text" inputmode="numeric" class="ev-time-input" value="${obj.time || ''}"
                    placeholder="HHMM" maxlength="5" title="直打 4 碼時間（例：1900 ➔ 19:00）"
                    onfocus="evMarkEditingActive(); this.select()"
                    onkeydown="evHandleManualKeydown(event, this)"
                    onblur="evCommitManualTime(this, '${al}', '${key}')">
            `;
        }

        return `
            <div class="ev-card ${hasLit ? 'has-lit' : ''} ${dueClass}"
                ondragover="evOnDragOver(event, this.querySelector('.ev-avatar-zone'))"
                ondragleave="evOnDragLeave(this.querySelector('.ev-avatar-zone'))"
                ondrop="evOnDrop(event, '${al}', '${key}', this.querySelector('.ev-avatar-zone'))">
                <div class="ev-card-top">
                    <button type="button" class="ev-icon-btn" title="${meta.title}" onclick="evToggleAvatar('${al}', '${key}', 'z')">
                        <img src="${meta.icon}" alt="${meta.title}">
                    </button>
                    <div class="ev-title-col">
                        <div class="ev-card-title">${meta.title}</div>
                        <div class="ev-meta-line">${evRenderSimpleMetaText(startDate, lit.length, meta.durationMin, now)}</div>
                    </div>
                    ${evRenderAvatarButtons(al, key, lit)}
                </div>
                <div class="ev-datetime-line">
                    <input type="text" inputmode="numeric" class="ev-date-input"
                        value="${evFormatShortDateDisplay(obj.date)}"
                        placeholder="MMDD" maxlength="10"
                        title="目前時區：${gTz} · 完整日期 ${obj.date || ''} · 直打 4 碼月日"
                        onfocus="evMarkEditingActive(); this.select()"
                        onkeydown="evHandleManualKeydown(event, this)"
                        onblur="evCommitManualDate(this, '${al}', '${key}')">
                    ${timeInputHtml}
                    <span class="ev-hkt-inline" style="margin-left:auto;">${gTz}</span>
                </div>
            </div>
        `;
    };

    const ces = block.cesares;
    const cesLit = ces.lit || [];
    const cesHasLit = cesLit.length > 0;
    const checkedLevels = ces.levels.filter(l => l.checked);
    const isSplit = !!ces.splitMode || !evAreCesaresLevelsUniform(ces);

    let nextCesDate = null;
    const checkedLvNums = [];
    checkedLevels.forEach(l => {
        checkedLvNums.push(l.lv);
        const dt = evParseDateTime(l.date, l.time, l.tz || gTz);
        if (dt && (!nextCesDate || dt < nextCesDate)) {
            nextCesDate = dt;
        }
    });
    const cesDueClass = (cesHasLit && nextCesDate) ? evGetDueClass(nextCesDate, now) : '';

    let cesMetaText = '點亮頭像展開 LV1–5';
    if (cesHasLit) {
        if (checkedLevels.length === 0) cesMetaText = '請勾選挑戰層數';
        else if (!nextCesDate) cesMetaText = '請填寫活動時間';
        else {
            const hkt = evFormatPartsInTz(nextCesDate, 'HKT');
            const lvTag = isSplit ? `最近 ${evFormatLevelList(checkedLvNums)}` : evFormatLevelList(checkedLvNums);
            cesMetaText = `${lvTag} · 🇭🇰 ${hkt.shortDate} ${hkt.timeStr}`;
        }
    }

    let cesDrawerHtml = '';
    if (ces.expanded) {
        if (!isSplit) {
            const base = ces.levels[0] || { date: '', time: '', tz: gTz };
            const baseDt = evParseDateTime(base.date, base.time, base.tz || gTz);
            const hktBase = baseDt ? evFormatPartsInTz(baseDt, 'HKT') : null;

            cesDrawerHtml = `
                <div class="ev-drawer">
                    <div class="ev-cesares-toolbar">
                        <div class="ev-cesares-pills">
                            ${ces.levels.map((lvObj, idx) => `
                                <button type="button" class="ev-lv-pill ${lvObj.checked ? 'checked' : ''}"
                                    onclick="evToggleCesaresLevel('${al}', ${idx})">
                                    ${lvObj.checked ? '✔ ' : ''}LV${lvObj.lv}
                                </button>
                            `).join('')}
                        </div>
                        <button type="button" class="ev-mode-btn" title="如各層日子或時間不同，按此分開設定"
                            onclick="evSetCesaresSplitMode('${al}', true)">分開時間</button>
                    </div>
                    <div class="ev-datetime-line">
                        <input type="text" inputmode="numeric" class="ev-date-input"
                            value="${evFormatShortDateDisplay(base.date)}"
                            placeholder="MMDD" maxlength="10"
                            title="目前時區：${gTz} · 完整日期 ${base.date || ''} · 同步套用至 LV1–5"
                            onfocus="evMarkEditingActive(); this.select()"
                            onkeydown="evHandleManualKeydown(event, this)"
                            onblur="evCommitManualDate(this, '${al}', 'cesares', 0, true)">
                        <input type="text" inputmode="numeric" class="ev-time-input"
                            value="${base.time || ''}"
                            placeholder="HHMM" maxlength="5"
                            title="直打 4 碼時間（${gTz}）· 同步套用至 LV1–5"
                            onfocus="evMarkEditingActive(); this.select()"
                            onkeydown="evHandleManualKeydown(event, this)"
                            onblur="evCommitManualTime(this, '${al}', 'cesares', 0, true)">
                        ${hktBase && gTz === 'UTC' ? `<span class="ev-hkt-inline">🇭🇰 ${hktBase.timeStr}</span>` : `<span class="ev-hkt-inline">${gTz}</span>`}
                    </div>
                </div>
            `;
        } else {
            cesDrawerHtml = `
                <div class="ev-drawer">
                    <div class="ev-cesares-toolbar">
                        <span style="font-size:11px; font-weight:700; color:var(--cocoa-light);">各層自訂時間（${gTz}）</span>
                        <button type="button" class="ev-mode-btn active" title="將 LV1 日期與時間複製到 LV2–5 並切回統一模式"
                            onclick="evSetCesaresSplitMode('${al}', false, true)">🔗 全部套用 LV1</button>
                    </div>
                    ${ces.levels.map((lvObj, idx) => {
                        const lvDate = evParseDateTime(lvObj.date, lvObj.time, lvObj.tz || gTz);
                        const hktLv = lvDate ? evFormatPartsInTz(lvDate, 'HKT') : null;
                        return `
                            <div class="ev-cesares-row ${lvObj.checked ? 'checked' : ''}">
                                <label class="ev-lv-check-label">
                                    <input type="checkbox" ${lvObj.checked ? 'checked' : ''}
                                        onchange="evUpdateField('${al}', 'cesares', 'checked', this.checked, ${idx})">
                                    <span>LV${lvObj.lv}</span>
                                </label>
                                <div class="ev-cesares-inputs">
                                    <input type="text" inputmode="numeric" class="ev-date-input compact"
                                        value="${evFormatShortDateDisplay(lvObj.date)}"
                                        placeholder="MMDD" maxlength="10"
                                        title="完整日期 ${lvObj.date || ''}"
                                        onfocus="evMarkEditingActive(); this.select()"
                                        onkeydown="evHandleManualKeydown(event, this)"
                                        onblur="evCommitManualDate(this, '${al}', 'cesares', ${idx})">
                                    <input type="text" inputmode="numeric" class="ev-time-input compact"
                                        value="${lvObj.time || ''}"
                                        placeholder="HHMM" maxlength="5"
                                        onfocus="evMarkEditingActive(); this.select()"
                                        onkeydown="evHandleManualKeydown(event, this)"
                                        onblur="evCommitManualTime(this, '${al}', 'cesares', ${idx})">
                                </div>
                                ${hktLv && gTz === 'UTC' ? `<span class="ev-hkt-inline">🇭🇰${hktLv.timeStr}</span>` : ''}
                            </div>
                        `;
                    }).join('')}
                </div>
            `;
        }
    }

    const cesaresCardHtml = `
        <div class="ev-card ${cesHasLit ? 'has-lit' : ''} ${cesDueClass}"
            ondragover="evOnDragOver(event, this.querySelector('.ev-avatar-zone'))"
            ondragleave="evOnDragLeave(this.querySelector('.ev-avatar-zone'))"
            ondrop="evOnDrop(event, '${al}', 'cesares', this.querySelector('.ev-avatar-zone'))">
            <div class="ev-card-top">
                <button type="button" class="ev-icon-btn" title="Cesares Fury（點擊展開 / 收起）"
                    onclick="evToggleExpand('${al}', 'cesares')">
                    <img src="${EV_ALLIANCE_META.cesares.icon}" alt="Cesares Fury">
                    <span class="ev-icon-corner-badge ${checkedLevels.length === 0 ? 'muted' : ''}">${checkedLevels.length}</span>
                </button>
                <div class="ev-title-col">
                    <div class="ev-card-title">Cesares Fury</div>
                    <div class="ev-meta-line">${cesMetaText}</div>
                </div>
                ${evRenderAvatarButtons(al, 'cesares', cesLit)}
            </div>
            <div class="ev-datetime-line" style="justify-content:space-between;">
                <span style="font-size:11.5px; color:var(--cocoa-light); font-weight:700;">
                    ${isSplit ? '各層獨立時間' : 'LV1–5 同步模式'}
                </span>
                <button type="button" class="ev-expand-btn" onclick="evToggleExpand('${al}', 'cesares')">
                    ${ces.expanded ? '收起 ▲' : `展開 (${checkedLevels.length}/5) ▼`}
                </button>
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
    const gTz = eventsState.globalTz || 'UTC';
    const erTz = er.tz || gTz;
    let totalLitSlots = 0;
    let nextErDate = null;

    er.slots.forEach(slot => {
        const lit = slot.lit || [];
        if (lit.length > 0) {
            totalLitSlots++;
            const dt = evParseErSlotDate(er.date, slot.time, erTz);
            if (dt && (!nextErDate || dt < nextErDate)) nextErDate = dt;
        }
    });

    const erDueClass = (totalLitSlots > 0 && nextErDate) ? evGetDueClass(nextErDate, now) : '';

    let erMetaText = '展開後為各號選擇時段';
    if (totalLitSlots > 0) {
        if (!nextErDate) erMetaText = '請填寫活動日期';
        else {
            const hkt = evFormatPartsInTz(nextErDate, 'HKT');
            erMetaText = `最近 🇭🇰 ${hkt.shortDate}(${hkt.weekday}) ${hkt.timeStr}`;
        }
    }

    const slotsDrawerHtml = er.expanded ? `
        <div class="ev-drawer">
            ${er.slots.map((slot, idx) => {
                const slotLit = slot.lit || [];
                const hasLit = slotLit.length > 0;
                const slotDate = evParseErSlotDate(er.date, slot.time, erTz);
                const hktSlot = slotDate ? evFormatPartsInTz(slotDate, 'HKT') : null;
                const slotHh = Number(String(slot.time || '').split(':')[0]);
                const isNextMorningHkt = (erTz === 'HKT' && !isNaN(slotHh) && slotHh < 8);

                return `
                    <div class="ev-er-slot-row ${hasLit ? 'has-lit' : ''}"
                        ondragover="evOnDragOver(event, this.querySelector('.ev-avatar-zone'))"
                        ondragleave="evOnDragLeave(this.querySelector('.ev-avatar-zone'))"
                        ondrop="evOnDrop(event, 'er', '${idx}', this.querySelector('.ev-avatar-zone'))">
                        <div class="ev-er-slot-left">
                            <input type="text" inputmode="numeric" class="ev-time-input compact" value="${slot.time || ''}"
                                placeholder="HHMM" maxlength="5" title="直打 4 碼時間（例：1900 ➔ 19:00）"
                                onfocus="evMarkEditingActive(); this.select()"
                                onkeydown="evHandleManualKeydown(event, this)"
                                onblur="evCommitManualTime(this, 'er', 'eternity', ${idx})">
                            ${isNextMorningHkt
                                ? `<span class="ev-er-nextday-tag">+1日清晨</span>`
                                : (hktSlot && erTz === 'UTC' ? `<span class="ev-hkt-inline">🇭🇰 ${hktSlot.timeStr}</span>` : '')}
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
                <div class="ev-card-top">
                    <button type="button" class="ev-icon-btn" title="Eternity's Reach（點擊展開 / 收起 7 個時段）"
                        onclick="evToggleExpand('er', 'eternity')">
                        <img src="./assets/Eternity's Reach.png" alt="Eternity's Reach">
                        <span class="ev-icon-corner-badge ${totalLitSlots === 0 ? 'muted' : ''}">${totalLitSlots}</span>
                    </button>
                    <div class="ev-title-col">
                        <div class="ev-card-title">Eternity's Reach</div>
                        <div class="ev-meta-line">${erMetaText}</div>
                    </div>
                    <button type="button" class="ev-expand-btn" onclick="evToggleExpand('er', 'eternity')">
                        ${er.expanded ? '收起 ▲' : '7 個時段 ▼'}
                    </button>
                </div>
                <div class="ev-datetime-line">
                    <input type="text" inputmode="numeric" class="ev-date-input"
                        value="${evFormatShortDateDisplay(er.date)}"
                        placeholder="MMDD" maxlength="10"
                        title="目前時區：${gTz} · 完整日期 ${er.date || ''} · 直打 4 碼月日"
                        onfocus="evMarkEditingActive(); this.select()"
                        onkeydown="evHandleManualKeydown(event, this)"
                        onblur="evCommitManualDate(this, 'er', 'eternity')">
                    <span class="ev-hkt-inline" style="margin-left:auto;">${gTz}</span>
                </div>
                ${slotsDrawerHtml}
            </div>
        </div>
    `;
}

function evRenderUpcomingBar(now) {
    const entries = evCollectActiveEntries(now);
    const displayItems = evBuildUpcomingDisplayItems(entries);
    const nowMs = now.getTime();
    const visible = displayItems.slice(0, 6);
    const gTz = eventsState.globalTz || 'UTC';

    const pillsHtml = visible.length === 0
        ? `<div style="font-size:12px; color:var(--cocoa-light);">暫未點亮任何活動人頭。點擊各活動右側頭像（或直接拖拉過去對面聯盟）即可啟用倒數同響鬧。</div>`
        : visible.map(item => {
            const diff = item.startDate.getTime() - nowMs;
            const isUrgent = diff > 0 && diff <= 30 * 60 * 1000;
            const isRunning = diff <= 0;
            const hkt = evFormatPartsInTz(item.startDate, 'HKT');
            const avsHtml = item.lit.map(id => `<img class="ev-upcoming-mini-av" src="${evGetAvatarSrc(id)}" alt="${evGetAccountLabel(id)}">`).join('');

            return `
                <div class="ev-upcoming-pill ${isRunning ? 'active-now' : (isUrgent ? 'urgent' : '')}">
                    <img class="ev-upcoming-icon" src="${item.icon}" alt="">
                    <div class="ev-upcoming-text">
                        <span style="font-weight:800;">[${item.groupLabel}] ${item.title}</span>
                        <span style="font-size:11px; color:var(--cocoa-light); white-space:nowrap;">
                            🇭🇰 ${hkt.shortDate}(${hkt.weekday}) ${hkt.timeStr} ·
                            <strong id="ev_top_cd_${item.displayId}" style="color:${isRunning ? '#B43C00' : 'var(--cocoa)'}; white-space:nowrap;">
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
                <span>🔔 即將開打日程（已亮燈 ${displayItems.length} 項）</span>
                <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
                    <span class="ev-upcoming-hint">開打前 5 分鐘 & 準時 0 分鐘響鬧 · 整天 UTC 完結後自動跳下輪</span>
                    <button type="button" class="ev-global-tz-btn ${gTz === 'HKT' ? 'hkt' : 'utc'}"
                        title="點擊一鍵將全頁所有活動切換為 UTC 或 HKT"
                        onclick="evToggleGlobalTz()">
                        🌐 統一時區：${gTz}
                    </button>
                </div>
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
