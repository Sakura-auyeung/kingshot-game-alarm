// ==========================================
// NOTIFICATIONS.JS：鈴聲提示（響1聲 vs 一直響）、待辦生命週期、彈窗兩步曲與自動銷案
// ==========================================
let lastNotifCloudJson = '';
let activeQuickNotifPayload = null;
let quickEventModalTz = 'UTC';
const activeJobAlarmRings = new Map();

function isNonTodoCategory(category) {
    return category === 'event_alarm' ||
        category === 'wait_job' ||
        category === 'job_gentle_soldier' ||
        category === 'job_gentle_tech' ||
        category === 'cooldown_gentle_soldier' ||
        category === 'cooldown_gentle_tech';
}

function getJobRingKey(accId, jType) {
    return `${accId}_${jType}`;
}

function registerJobAlarmRing(accId, jType, durationMs = 10 * 60 * 1000) {
    if (!accId || !jType) return;
    activeJobAlarmRings.set(getJobRingKey(accId, jType), getAccurateNow().getTime() + durationMs);
}

function resolveJobAlarmRing(accId, jType) {
    if (!accId || !jType) return;
    const deleted = activeJobAlarmRings.delete(getJobRingKey(accId, jType));
    if (deleted && !hasActiveRingingReason()) {
        stopRinging();
    }
}

function hasActiveRingingReason() {
    const unreadCount = notifHistory.filter(n => n.unread).length;
    const hasOpenPopup = Array.isArray(activeSystemNotifications) && activeSystemNotifications.length > 0;
    const nowMs = getAccurateNow().getTime();
    for (const [key, expMs] of activeJobAlarmRings.entries()) {
        if (expMs <= nowMs) activeJobAlarmRings.delete(key);
    }
    return unreadCount > 0 || hasOpenPopup || activeJobAlarmRings.size > 0;
}

function resolveNotifIconUrl(iconPath) {
    if (!iconPath) return new URL('./assets/chara_face_1-1.png', window.location.href).href;
    try {
        return new URL(iconPath, window.location.href).href;
    } catch (e) {
        return './assets/chara_face_1-1.png';
    }
}

function getQuickAccAvatarHtml(accId) {
    const fallback = typeof getBearFaceFile === 'function' ? getBearFaceFile(accId) : './assets/chara_face_1-1.png';
    const avSrc = (typeof profiles !== 'undefined' && profiles[accId]?.avatar) ? profiles[accId].avatar : fallback;
    return `<img class="quick-notif-acc-icon" src="${escapeAttr(avSrc)}" alt="" onerror="this.src='${escapeAttr(fallback)}'">`;
}

function getQuickAccChipHtml(accId, accName) {
    const fallback = typeof getBearFaceFile === 'function' ? getBearFaceFile(accId) : './assets/chara_face_1-1.png';
    const hasCustomAvatar = !!(typeof profiles !== 'undefined' && profiles[accId]?.avatar);
    const avSrc = hasCustomAvatar ? profiles[accId].avatar : fallback;
    const subBadgeHtml = hasCustomAvatar
        ? `<img class="quick-notif-acc-subbadge" src="${escapeAttr(fallback)}" alt="">`
        : '';

    return `
        <span class="quick-notif-acc-chip acc-${escapeAttr(accId)}">
            <span class="quick-notif-acc-avatar-wrap">
                <img class="quick-notif-acc-icon" src="${escapeAttr(avSrc)}" alt="" onerror="this.src='${escapeAttr(fallback)}'">
                ${subBadgeHtml}
            </span>
            <span class="quick-notif-acc-name">${escapeAttr(accName)}</span>
        </span>
    `;
}

function resolveRecommendedSlotDate(accId, jType, eventObj) {
    const jCat = jType === 'soldier' ? 'soldiers' : 'tech';
    if (typeof getLatestActiveCategoryEndDate === 'function' && typeof getRecommendedJobSlotFromDate === 'function') {
        const latestEnd = getLatestActiveCategoryEndDate(accId, jCat);
        const latestSlot = latestEnd ? getRecommendedJobSlotFromDate(latestEnd) : null;
        if (latestSlot && !isNaN(latestSlot.getTime())) return latestSlot;
    }
    if (eventObj && eventObj.recommendedAtMs) {
        const d = new Date(Number(eventObj.recommendedAtMs));
        if (!isNaN(d.getTime()) && d.getTime() > getAccurateNow().getTime()) return d;
    }
    if (eventObj && eventObj.recommendedTime && typeof parseJobSlotTimeToDate === 'function') {
        const d = parseJobSlotTimeToDate(eventObj.recommendedTime);
        if (d && !isNaN(d.getTime())) return d;
    }
    return null;
}

function formatDayDateTimeHighlightHtml(slotDate, fallbackHM = '') {
    if (slotDate && !isNaN(slotDate.getTime())) {
        const dayTag = typeof getDayTagHtml === 'function' ? getDayTagHtml(slotDate) : '';
        const md = typeof formatMonthDayOnly === 'function'
            ? formatMonthDayOnly(slotDate)
            : `${formatPad(slotDate.getMonth() + 1)}/${formatPad(slotDate.getDate())}`;
        const hm = typeof formatTimeHM === 'function' ? formatTimeHM(slotDate) : fallbackHM;
        return `<span class="rec-slot-badge">${dayTag}<span class="rec-slot-date">${md}</span><span class="rec-slot-time-hl">${hm}</span></span>`;
    }
    if (fallbackHM) {
        return `<span class="rec-slot-badge"><span class="rec-slot-time-hl">${escapeAttr(fallbackHM)}</span></span>`;
    }
    return `<span class="rec-slot-empty">尚未有進行中隊列，請自行選擇時段</span>`;
}

async function ensureAudioContextUnlocked() {
    try {
        if (!audioCtx) {
            const AudioContext = window.AudioContext || window.webkitAudioContext;
            if (AudioContext) audioCtx = new AudioContext();
        }
        if (audioCtx && audioCtx.state === 'suspended') {
            await audioCtx.resume();
        }
    } catch (e) {}
}

function setupGlobalAudioUnlock() {
    const unlockHandler = () => {
        ensureAudioContextUnlocked();
    };
    ['pointerdown', 'keydown', 'touchstart'].forEach(evtName => {
        document.addEventListener(evtName, unlockHandler, { passive: true });
    });
}

async function playSingleChime() {
    try {
        await ensureAudioContextUnlocked();
        if (!audioCtx || audioCtx.state !== 'running') return;
        const notes = [523.25, 659.25, 783.99, 1046.50];
        const now = audioCtx.currentTime;
        notes.forEach((freq, idx) => {
            const osc = audioCtx.createOscillator();
            const gain = audioCtx.createGain();
            osc.type = 'sine';
            osc.frequency.setValueAtTime(freq, now + idx * 0.12);
            gain.gain.setValueAtTime(0.001, now + idx * 0.12);
            gain.gain.exponentialRampToValueAtTime(0.22, now + idx * 0.12 + 0.03);
            gain.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.12 + 0.45);
            osc.connect(gain);
            gain.connect(audioCtx.destination);
            osc.start(now + idx * 0.12);
            osc.stop(now + idx * 0.12 + 0.5);
        });
    } catch (e) {}
}

function startRinging() {
    playSingleChime();
    if (ringInterval) return;
    ringInterval = setInterval(() => {
        if (hasActiveRingingReason()) {
            playSingleChime();
        } else {
            stopRinging();
        }
    }, 8000);
}

function stopRinging() {
    if (ringInterval) {
        clearInterval(ringInterval);
        ringInterval = null;
    }
}

function updateNotifBadgeUI() {
    const badge = document.getElementById('notifBadge');
    if (!badge || !('Notification' in window)) return;
    if (Notification.permission === 'granted') {
        badge.classList.add('granted');
        badge.innerText = '🔔 桌面彈窗已開啟';
    } else if (Notification.permission === 'denied') {
        badge.innerText = '🔕 桌面通知已封鎖';
    } else {
        badge.innerText = '🔔 點擊開啟右下角桌面彈窗';
    }
}

function requestDesktopNotificationPermission() {
    ensureAudioContextUnlocked();
    if (!('Notification' in window)) return;
    if (Notification.permission === 'default') {
        Notification.requestPermission().then(() => updateNotifBadgeUI());
    }
}

function sendDesktopNotification(title, body, tagId = '', iconUrl = '', notifPayload = null, isGentle = false) {
    if (!('Notification' in window)) return;
    if (Notification.permission === 'granted') {
        try {
            const resolvedIcon = resolveNotifIconUrl(iconUrl);
            const n = new Notification(title, {
                body: body,
                icon: resolvedIcon,
                tag: tagId || `alarm_${Date.now()}`,
                renotify: true,
                requireInteraction: !isGentle,
                silent: true
            });

            // 響 1 聲嘅過渡通知：點落去只關閉通知唔遮畫面，唔強行拉起網頁或開彈窗
            if (isGentle) {
                n.onclick = () => {
                    try { n.close(); } catch (e) {}
                };
                return;
            }

            activeSystemNotifications.push(n);

            n.onclose = () => {
                const idx = activeSystemNotifications.indexOf(n);
                if (idx !== -1) activeSystemNotifications.splice(idx, 1);
                if (!hasActiveRingingReason()) {
                    stopRinging();
                }
            };

            n.onclick = () => {
                const idx = activeSystemNotifications.indexOf(n);
                if (idx !== -1) activeSystemNotifications.splice(idx, 1);
                if (notifPayload && (notifPayload.category === 'job_soldier' || notifPayload.category === 'job_tech')) {
                    const pAcc = notifPayload.accId || inferAccIdFromMessage(notifPayload.message);
                    const jType = notifPayload.category === 'job_soldier' ? 'soldier' : 'tech';
                    activeJobAlarmRings.delete(getJobRingKey(pAcc, jType));
                }
                stopRinging();
                try { window.focus(); } catch (e) {}
                n.close();
                if (notifPayload) {
                    setTimeout(() => openQuickNotifModal(notifPayload), 60);
                }
            };
        } catch (e) {}
    } else if (!isGentle && Notification.permission === 'default') {
        Notification.requestPermission().then((perm) => {
            updateNotifBadgeUI();
            if (perm === 'granted') {
                sendDesktopNotification(title, body, tagId, iconUrl, notifPayload, false);
            }
        });
    }
}

function testAlarm() {
    ensureAudioContextUnlocked();
    const nowMs = getAccurateNow().getTime();
    const msg = `【測試】 [${getDisplayAccountName('z')}] 士兵訓練 已完成！`;
    const evObj = {
        id: `test_${nowMs}`,
        accId: 'z',
        category: 'soldiers',
        itemId: null,
        message: msg,
        timestamp: nowMs,
        unread: true
    };
    pushNotificationEvent(evObj, false);
    startRinging();
    sendDesktopNotification('⏰ 遊戲鬧鐘測試提醒（點擊通知即彈手打視窗）', msg, evObj.id, '', evObj, false);
}

// 待辦清單（只入要一直響同待處理項目；活動 / 過渡響1聲輕提示 均唔入待辦）
function loadNotifHistory() {
    try {
        const raw = localStorage.getItem(NOTIF_HISTORY_KEY);
        if (raw) notifHistory = (JSON.parse(raw) || []).filter(n => n && !isNonTodoCategory(n.category));
    } catch (e) {
        notifHistory = [];
    }
    notifHistory.forEach(n => {
        if (n && n.id) triggeredEventKeys.add(n.id);
    });
    renderBellUI(true);
}

function saveNotifHistory(skipCloudSync = false) {
    notifHistory = notifHistory.filter(n => n && !isNonTodoCategory(n.category)).slice(0, 40);
    try {
        localStorage.setItem(NOTIF_HISTORY_KEY, JSON.stringify(notifHistory));
    } catch (e) {}

    if (!skipCloudSync && typeof dbRef !== 'undefined' && dbRef) {
        const json = JSON.stringify(notifHistory);
        if (json !== lastNotifCloudJson) {
            lastNotifCloudJson = json;
            dbRef.child('notifHistory').set(notifHistory).catch(err => {
                console.warn('待辦雲端同步失敗:', err);
            });
        }
    }
}

function initNotifCloudSync() {
    if (typeof dbRef === 'undefined' || !dbRef) return;
    dbRef.child('notifHistory').on('value', (snap) => {
        const val = snap.val();
        if (val === null || val === undefined) {
            if (notifHistory.length > 0) {
                saveNotifHistory(false);
            }
            return;
        }
        const arr = (Array.isArray(val) ? val : Object.values(val)).filter(n => n && !isNonTodoCategory(n.category));
        const json = JSON.stringify(arr);
        if (json === lastNotifCloudJson) return;
        lastNotifCloudJson = json;
        notifHistory = arr;
        notifHistory.forEach(n => {
            if (n && n.id) triggeredEventKeys.add(n.id);
        });
        try {
            localStorage.setItem(NOTIF_HISTORY_KEY, json);
        } catch (e) {}
        renderBellUI(false);
        if (!hasActiveRingingReason()) {
            stopRinging();
        }
    });
}

function pushNotificationEvent(eventObj, shouldAlert = true) {
    if (!eventObj || !eventObj.id) return;

    // 活動開打 / 過渡響 1 聲提示（wait_job、job_gentle_*、cooldown_gentle_*）：唔入待辦清單
    if (isNonTodoCategory(eventObj.category)) {
        if (shouldAlert) {
            const isGentle = !!eventObj.gentle || eventObj.category !== 'event_alarm';
            if (isGentle) {
                playSingleChime();
            } else {
                startRinging();
            }
            const titleText = eventObj.title || (eventObj.category === 'event_alarm' ? '⚔️ 活動鬧鐘提醒' : '🏛️ 職位提醒');
            sendDesktopNotification(titleText, eventObj.message, eventObj.id, eventObj.icon || '', eventObj, isGentle);
        }
        return;
    }

    if (notifHistory.some(n => n.id === eventObj.id)) return;

    const record = {
        id: eventObj.id,
        accId: eventObj.accId || 'z',
        category: eventObj.category || 'soldiers',
        itemId: eventObj.itemId ?? null,
        recommendedTime: eventObj.recommendedTime || '',
        recommendedAtMs: eventObj.recommendedAtMs || null,
        icon: eventObj.icon || '',
        message: eventObj.message,
        timestamp: eventObj.timestamp || getAccurateNow().getTime(),
        unread: true
    };

    notifHistory.unshift(record);
    saveNotifHistory(false);
    renderBellUI(false);

    if (shouldAlert) {
        if (record.category === 'job_soldier' || record.category === 'job_tech') {
            const jType = record.category === 'job_soldier' ? 'soldier' : 'tech';
            registerJobAlarmRing(record.accId, jType);
        }
        startRinging();
        const titleText = eventObj.title || '⏰ 遊戲鬧鐘提醒';
        sendDesktopNotification(titleText, record.message, record.id, record.icon || '', record, false);
    }
}

// 開新計時或確認職位時，自動幫對應項目銷案（同步本地＋Firebase＋停聲）
function autoResolveTodosForAction(accId, categories, itemId = null) {
    const catList = Array.isArray(categories) ? categories : [categories];

    if (catList.includes('soldiers') || catList.includes('job_soldier')) {
        activeJobAlarmRings.delete(getJobRingKey(accId, 'soldier'));
    }
    if (catList.includes('tech') || catList.includes('job_tech')) {
        activeJobAlarmRings.delete(getJobRingKey(accId, 'tech'));
    }

    let changed = false;

    notifHistory.forEach(n => {
        if (!n || !n.unread) return;
        const nAcc = n.accId || inferAccIdFromMessage(n.message);
        if (nAcc !== accId || !catList.includes(n.category)) return;

        if (itemId !== null && itemId !== undefined && n.itemId !== null && n.itemId !== undefined) {
            if (String(n.itemId) !== String(itemId)) return;
        }
        n.unread = false;
        changed = true;
    });

    if (changed) {
        saveNotifHistory(false);
        renderBellUI(true);
    }
    if (!hasActiveRingingReason()) {
        stopRinging();
    }
}

function toggleBellDropdown(event) {
    if (event) event.stopPropagation();
    ensureAudioContextUnlocked();
    const navDrop = document.getElementById('navDropdown');
    if (navDrop) navDrop.classList.remove('open');

    const drop = document.getElementById('notifDropdown');
    if (drop) {
        drop.classList.toggle('open');
        if (drop.classList.contains('open')) {
            renderBellUI(true);
        }
    }
}

function toggleTodoDone(notifId) {
    const item = notifHistory.find(n => n.id === notifId);
    if (!item) return;
    item.unread = !item.unread;
    saveNotifHistory(false);
    renderBellUI(true);
    if (!hasActiveRingingReason()) stopRinging();
}

function markAllNotifsRead() {
    notifHistory.forEach(n => { n.unread = false; });
    activeJobAlarmRings.clear();
    saveNotifHistory(false);
    renderBellUI(true);
    if (!hasActiveRingingReason()) stopRinging();
}

function clearAllNotifs() {
    notifHistory = notifHistory.filter(n => n.unread);
    saveNotifHistory(false);
    renderBellUI(true);
}

function formatRelativeAgo(timestampMs) {
    const diffSec = Math.max(0, Math.floor((getAccurateNow().getTime() - timestampMs) / 1000));
    if (diffSec < 60) return "剛剛";
    const diffMin = Math.floor(diffSec / 60);
    if (diffMin < 60) return `${diffMin} 分鐘前`;
    const diffHr = Math.floor(diffMin / 60);
    if (diffHr < 24) return `${diffHr} 小時 ${diffMin % 60} 分前`;
    const diffDay = Math.floor(diffHr / 24);
    return `${diffDay} 天前`;
}

function getCategoryEmoji(category, message = '') {
    if (category === 'event_alarm') return '🏆';
    if (category === 'job_soldier' || category === 'job_tech' || category === 'cooldown_soldier' || category === 'cooldown_tech' || message.includes('職位')) return '🏛️';
    if (category === 'soldiers') return '⚔️';
    if (category === 'tech') return '🔬';
    if (category === 'master') return '📖';
    if (category === 'sunlight') return '☀️';
    if (message.includes('科技')) return '🔬';
    if (message.includes('大師')) return '📖';
    if (message.includes('沐光')) return '☀️';
    return '⚔️';
}

function inferAccIdFromMessage(msg) {
    if (!msg) return 'z';
    if (msg.includes(getDisplayAccountName('h')) || msg.includes('[h]')) return 'h';
    if (msg.includes(getDisplayAccountName('p')) || msg.includes('[p]')) return 'p';
    return 'z';
}

function getDefaultDurationForCategory(accId, category, itemId) {
    if (category === 'master') return { d: 0, h: 0, m: 10 };
    if (category === 'sunlight') return { d: 0, h: 8, m: 0 };
    return { d: 0, h: 0, m: 0 };
}

function parseTodoNumber(rawVal) {
    if (rawVal === null || rawVal === undefined) return 0;
    const halfWidth = String(rawVal).replace(/[０-９]/g, ch => String.fromCharCode(ch.charCodeAt(0) - 0xFEE0));
    const digits = halfWidth.replace(/\D/g, '');
    return Math.max(0, parseInt(digits, 10) || 0);
}

function onQuickInputFocus(inputEl) {
    const initVal = inputEl.value;
    inputEl.dataset.justFocused = '1';
    inputEl.select();
    requestAnimationFrame(() => {
        if (document.activeElement === inputEl && inputEl.value === initVal) {
            inputEl.select();
        }
    });
}

function onQuickInputMouseUp(event, inputEl) {
    if (inputEl.dataset.justFocused === '1') {
        delete inputEl.dataset.justFocused;
        event.preventDefault();
    }
}

function handleTodoNumberInput(event, inputEl, field, nextIdStr) {
    delete inputEl.dataset.justFocused;
    const halfWidth = String(inputEl.value).replace(/[０-９]/g, ch => String.fromCharCode(ch.charCodeAt(0) - 0xFEE0));
    let clean = halfWidth.replace(/\D/g, '').slice(0, 2);
    if (field === 'h' && Number(clean) > 23) clean = '23';
    if (field === 'm' && Number(clean) > 59) clean = '59';
    if (inputEl.value !== clean) {
        inputEl.value = clean;
    }

    if (!nextIdStr) return;
    if (event && ['Tab', 'Shift', 'ArrowLeft', 'ArrowRight', 'Backspace', 'Delete', 'Enter'].includes(event.key)) return;
    if (clean.length >= 2) {
        const nextEl = document.getElementById(nextIdStr);
        if (nextEl) {
            nextEl.focus();
            nextEl.select();
        }
    }
}

function handleTodoArrowNav(event, prevIdStr, nextIdStr, idx, notifId, accId, category, itemId) {
    if (event.key === 'ArrowLeft' && prevIdStr) {
        event.preventDefault();
        const prevEl = document.getElementById(prevIdStr);
        if (prevEl) { prevEl.focus(); prevEl.select(); }
    } else if (event.key === 'ArrowRight' && nextIdStr) {
        event.preventDefault();
        const nextEl = document.getElementById(nextIdStr);
        if (nextEl) { nextEl.focus(); nextEl.select(); }
    } else if (event.key === 'Enter') {
        event.preventDefault();
        submitTodoCustomRound(idx, notifId, accId, category, itemId);
    }
}

function hasAnyIdleSlotInCategory(accId, category) {
    const rawList = store[accId]?.[category];
    const list = Array.isArray(rawList) ? rawList : (rawList ? Object.values(rawList).filter(Boolean) : []);
    if (list.length === 0) return false;
    const nowMs = getAccurateNow().getTime();
    return list.some(it => !it.endTime || it.endTime.getTime() <= nowMs);
}

function startNewRoundFromTodo(notifId, accId, category, itemId, d, h, m, options = {}) {
    ensureAudioContextUnlocked();
    const safeD = Math.max(0, parseInt(d, 10) || 0);
    const safeH = Math.min(23, Math.max(0, parseInt(h, 10) || 0));
    const safeM = Math.min(59, Math.max(0, parseInt(m, 10) || 0));

    const totalMs = ((safeD * 24 + safeH) * 60 + safeM) * 60 * 1000;
    if (totalMs <= 0) {
        alert('請先輸入新一輪的倒數時間！');
        return { started: false, resolvedCooldownEvent: null };
    }

    let resolvedCooldownEvent = null;

    if (!store[accId] || !store[accId][category]) {
        return { started: false, resolvedCooldownEvent: null };
    }

    if (!Array.isArray(store[accId][category])) {
        store[accId][category] = Object.values(store[accId][category]).filter(Boolean);
    }
    const list = store[accId][category];
    const nowMs = getAccurateNow().getTime();

    let target = (itemId !== null && itemId !== undefined && itemId !== '')
        ? list.find(it => String(it.id) === String(itemId))
        : null;

    if (target && target.endTime && target.endTime.getTime() > nowMs) {
        target = list.find(it => !it.endTime || it.endTime.getTime() <= nowMs) || null;
    } else if (!target) {
        target = list.find(it => !it.endTime || it.endTime.getTime() <= nowMs) || null;
    }

    if (!target) {
        alert('目前所有隊列都在倒數中，已保留原計時不會覆蓋！如需修改請到主畫面操作。');
        return { started: false, resolvedCooldownEvent: null };
    }

    target.d = safeD;
    target.h = safeH;
    target.m = safeM;

    if (typeof startTimer === 'function') {
        const startRes = startTimer(accId, category, target.id, {
            skipCooldownResolve: !!options.skipCooldownResolve,
            fromTodo: true
        });
        if (startRes && startRes.resolvedCooldownEvent) {
            resolvedCooldownEvent = startRes.resolvedCooldownEvent;
        }
    } else {
        const endDate = new Date(nowMs + totalMs);
        target.endTime = endDate;
        target.startedAt = nowMs;
        if (category === 'soldiers' && typeof autoSyncJobFromTimer === 'function') {
            autoSyncJobFromTimer(accId, 'soldier', endDate);
        }
        if (category === 'tech' && typeof autoSyncJobFromTimer === 'function') {
            autoSyncJobFromTimer(accId, 'tech', endDate);
        }
        if (typeof renderGrid === 'function') renderGrid();
        if (typeof updateTimeline === 'function') updateTimeline(true);
        saveState();
    }

    const notifItem = notifHistory.find(n => n.id === notifId);
    if (notifItem) notifItem.unread = false;
    const resolveCats = category === 'soldiers'
        ? ['soldiers', 'job_soldier']
        : (category === 'tech' ? ['tech', 'job_tech'] : [category]);
    autoResolveTodosForAction(accId, resolveCats, target.id);

    saveNotifHistory(false);
    renderBellUI(true);
    if (!hasActiveRingingReason()) stopRinging();

    return { started: true, resolvedCooldownEvent };
}

function submitTodoCustomRound(idx, notifId, accId, category, itemId) {
    const d = parseTodoNumber(document.getElementById(`todo_d_${idx}`)?.value);
    const h = parseTodoNumber(document.getElementById(`todo_h_${idx}`)?.value);
    const m = parseTodoNumber(document.getElementById(`todo_m_${idx}`)?.value);
    const timerCat = category === 'job_soldier' ? 'soldiers' : (category === 'job_tech' ? 'tech' : category);
    const res = startNewRoundFromTodo(notifId, accId, timerCat, itemId, d, h, m);

    // 若由待辦清單入完新一輪時職位冷卻已經好咗，關閉下拉並即時入第 2 步約職位視窗
    if (res && res.started && res.resolvedCooldownEvent) {
        const drop = document.getElementById('notifDropdown');
        if (drop) drop.classList.remove('open');
        setTimeout(() => {
            openQuickNotifModal(res.resolvedCooldownEvent, '✅ 已開新一輪！推薦預約');
        }, 80);
    }
}

function fillTodoReverseInputs(idx, d, h, m) {
    const dEl = document.getElementById(`todo_d_${idx}`);
    const hEl = document.getElementById(`todo_h_${idx}`);
    const mEl = document.getElementById(`todo_m_${idx}`);
    if (dEl) dEl.value = String(d);
    if (hEl) hEl.value = formatPad(h);
    if (mEl) {
        mEl.value = formatPad(m);
        mEl.focus();
        mEl.select();
    }
}

function onTodoReverseJobChange(idx, accId, timeStr) {
    const hintEl = document.getElementById(`todo_rev_hint_${idx}`);
    if (!hintEl) return;
    if (!timeStr || typeof parseJobSlotTimeToDate !== 'function' || typeof getSoldierReversePlan !== 'function') {
        hintEl.innerHTML = '';
        return;
    }

    const slotDate = parseJobSlotTimeToDate(timeStr);
    const revPlan = slotDate ? getSoldierReversePlan(accId, slotDate) : null;
    if (!revPlan) {
        hintEl.innerHTML = `<div class="reverse-hint-bar wait">⏳ 距離 ${escapeAttr(timeStr)} 不足 30 分鐘，等上 Buff 先開練即可</div>`;
        return;
    }

    hintEl.innerHTML = `
        <div class="reverse-hint-bar stacked">
            <div class="reverse-hint-top">🎯 趕 ${revPlan.jobTimeHM} 職位：</div>
            <div class="reverse-hint-bottom">
                <span>建議練 <strong class="reverse-range-strong">${revPlan.rangeText}</strong></span>
                <button type="button" class="btn-fill-reverse" onclick="fillTodoReverseInputs(${idx}, ${revPlan.fillD}, ${revPlan.fillH}, ${revPlan.fillM})">填入（前5分）</button>
            </div>
        </div>
    `;
}

// 在待辦區切換下拉時段時，即時同步預覽到職位區（未鎖定狀態下）
function onTodoJobSelectChange(accId, jType, timeStr) {
    if (!store[accId]) return;
    const timeKey = jType === 'soldier' ? 'soldierJobTime' : 'techJobTime';
    const dateKey = jType === 'soldier' ? 'soldierJobDate' : 'techJobDate';
    const confKey = jType === 'soldier' ? 'soldierJobConfirmed' : 'techJobConfirmed';
    const manualKey = jType === 'soldier' ? 'soldierJobManual' : 'techJobManual';

    if (store[accId][confKey]) return;

    if (!timeStr) {
        store[accId][timeKey] = '';
        store[accId][dateKey] = null;
        store[accId][manualKey] = false;
    } else {
        const [h, m] = timeStr.split(':').map(Number);
        const d = getAccurateNow();
        d.setHours(h, m, 0, 0);
        if (d.getTime() < getAccurateNow().getTime() - 10 * 60 * 1000) {
            d.setDate(d.getDate() + 1);
        }
        store[accId][timeKey] = formatTimeHM(d);
        store[accId][dateKey] = d;
        store[accId][manualKey] = true;
    }

    if (typeof renderGrid === 'function') renderGrid();
    if (typeof updateTimeline === 'function') updateTimeline(true);
    if (typeof saveState === 'function') saveState();
}

function confirmJobFromTodo(notifId, accId, jType, timeStr) {
    if (!timeStr) {
        alert('請先選擇預約時段！');
        return;
    }

    const markTodoComplete = () => {
        const notifItem = notifHistory.find(n => n.id === notifId);
        if (notifItem) notifItem.unread = false;
        autoResolveTodosForAction(accId, [`job_${jType}`, `cooldown_${jType}`]);

        saveNotifHistory(false);
        renderBellUI(true);
        if (!hasActiveRingingReason()) stopRinging();
    };

    if (typeof setJobTime === 'function') {
        const drop = document.getElementById('notifDropdown');
        if (drop) drop.classList.remove('open');
        setJobTime(accId, jType, timeStr, true, markTodoComplete);
    } else {
        markTodoComplete();
    }
}

function submitTodoJobConfirm(idx, notifId, accId, jType) {
    const sel = document.getElementById(`todo_job_sel_${idx}`);
    confirmJobFromTodo(notifId, accId, jType, sel ? sel.value : '');
}

// --- 點擊 Windows 桌面通知後彈出快速手打視窗 ---
function closeQuickNotifModal() {
    if (activeQuickNotifPayload && (activeQuickNotifPayload.category === 'job_soldier' || activeQuickNotifPayload.category === 'job_tech')) {
        const accId = activeQuickNotifPayload.accId || inferAccIdFromMessage(activeQuickNotifPayload.message);
        const jType = activeQuickNotifPayload.category === 'job_soldier' ? 'soldier' : 'tech';
        resolveJobAlarmRing(accId, jType);
    }
    const modal = document.getElementById('quickNotifModal');
    if (modal) modal.classList.remove('open');
    activeQuickNotifPayload = null;
}

function handleQuickTimerArrowNav(event, prevIdStr, nextIdStr) {
    if (event.key === 'ArrowLeft' && prevIdStr) {
        event.preventDefault();
        const prevEl = document.getElementById(prevIdStr);
        if (prevEl) { prevEl.focus(); prevEl.select(); }
    } else if (event.key === 'ArrowRight' && nextIdStr) {
        event.preventDefault();
        const nextEl = document.getElementById(nextIdStr);
        if (nextEl) { nextEl.focus(); nextEl.select(); }
    } else if (event.key === 'Enter') {
        event.preventDefault();
        saveQuickNotifModal();
    } else if (event.key === 'Escape') {
        event.preventDefault();
        closeQuickNotifModal();
    }
}

function applyQuickReverseFill(d, h, m) {
    const dEl = document.getElementById('quick_d');
    const hEl = document.getElementById('quick_h');
    const mEl = document.getElementById('quick_m');
    if (dEl) dEl.value = String(d);
    if (hEl) hEl.value = formatPad(h);
    if (mEl) {
        mEl.value = formatPad(m);
        mEl.focus();
        mEl.select();
    }
}

function onQuickReverseJobChange(accId) {
    const sel = document.getElementById('quick_reverse_job_sel');
    const hintWrap = document.getElementById('quick_reverse_hint_wrap');
    const confirmWrap = document.getElementById('quick_reverse_confirm_wrap');
    if (!sel || !hintWrap) return;

    const val = sel.value;
    if (!val) {
        hintWrap.innerHTML = '';
        if (confirmWrap) confirmWrap.style.display = 'none';
        return;
    }

    if (confirmWrap) confirmWrap.style.display = 'flex';
    const slotDate = typeof parseJobSlotTimeToDate === 'function' ? parseJobSlotTimeToDate(val) : null;
    const revPlan = slotDate && typeof getSoldierReversePlan === 'function' ? getSoldierReversePlan(accId, slotDate) : null;

    if (!revPlan) {
        hintWrap.innerHTML = `<div class="reverse-hint-bar wait">⏳ 距離 ${escapeAttr(val)} 職位不足 30 分鐘，等上 Buff 先開練即可</div>`;
        return;
    }

    hintWrap.innerHTML = `
        <div class="reverse-hint-bar stacked">
            <div class="reverse-hint-top">🎯 趕 ${revPlan.jobTimeHM} 職位：</div>
            <div class="reverse-hint-bottom">
                <span>建議練 <strong class="reverse-range-strong">${revPlan.rangeText}</strong></span>
                <button type="button" class="btn-fill-reverse" onclick="applyQuickReverseFill(${revPlan.fillD}, ${revPlan.fillH}, ${revPlan.fillM})">填入（前5分）</button>
            </div>
        </div>
    `;
}

function startQuickPreset(d, h, m) {
    if (!activeQuickNotifPayload) return;
    const { id, accId, category, itemId } = activeQuickNotifPayload;
    const timerCat = category === 'job_soldier' ? 'soldiers' : (category === 'job_tech' ? 'tech' : category);
    closeQuickNotifModal();
    const res = startNewRoundFromTodo(id, accId, timerCat, itemId, d, h, m);
    if (res && res.started && res.resolvedCooldownEvent) {
        setTimeout(() => {
            openQuickNotifModal(res.resolvedCooldownEvent, '✅ 已開新一輪！推薦預約');
        }, 80);
    }
}

function toggleQuickEventTz() {
    const dateInput = document.getElementById('quick_ev_date');
    const timeInput = document.getElementById('quick_ev_time');
    const tzBtn = document.getElementById('quick_ev_tz_btn');
    if (!tzBtn) return;

    const oldTz = quickEventModalTz;
    const newTz = oldTz === 'UTC' ? 'HKT' : 'UTC';

    if (dateInput && timeInput && typeof evParseDateTime === 'function' && typeof evFormatPartsInTz === 'function') {
        const curDate = typeof evNormalizeManualDateInput === 'function'
            ? evNormalizeManualDateInput(dateInput.value)
            : dateInput.value;
        const curTime = timeInput.tagName === 'SELECT'
            ? timeInput.value
            : (typeof evNormalizeManualTimeInput === 'function' ? evNormalizeManualTimeInput(timeInput.value, true) : timeInput.value);

        const dt = evParseDateTime(curDate, curTime, oldTz);
        if (dt) {
            const conv = evFormatPartsInTz(dt, newTz);
            if (conv) {
                dateInput.value = conv.dateStr;
                if (timeInput.tagName === 'SELECT' && activeQuickNotifPayload?.eventMeta) {
                    const key = activeQuickNotifPayload.eventMeta.key;
                    const baseList = (typeof EV_PLACEHOLDER_SLOTS !== 'undefined' && EV_PLACEHOLDER_SLOTS[key]) || [];
                    const isConfirmed = (key === 'swordland');
                    const idx = baseList.findIndex(t => typeof evConvertSlotTimeFromUtc === 'function' && evConvertSlotTimeFromUtc(t, oldTz) === curTime);
                    timeInput.innerHTML = baseList.map((utcT, i) => {
                        const dispT = evConvertSlotTimeFromUtc(utcT, newTz);
                        const sel = (i === idx || dispT === conv.timeStr) ? 'selected' : '';
                        const label = isConfirmed ? dispT : `${dispT} (佔位${i + 1})`;
                        return `<option value="${dispT}" ${sel}>${label}</option>`;
                    }).join('');
                } else {
                    timeInput.value = conv.timeStr;
                }
            }
        }
    }

    quickEventModalTz = newTz;
    tzBtn.className = `quick-tz-btn ${newTz === 'HKT' ? 'hkt' : 'utc'}`;
    tzBtn.innerText = newTz;
}

function openQuickNotifModal(eventObj, customSubTitle = '') {
    if (!eventObj) return;
    const modal = document.getElementById('quickNotifModal');
    const titleEl = document.getElementById('quickNotifTitle');
    const subEl = document.getElementById('quickNotifSub');
    const bodyEl = document.getElementById('quickNotifBody');
    const saveBtn = document.getElementById('quickNotifSaveBtn');
    if (!modal || !titleEl || !subEl || !bodyEl || !saveBtn) return;

    saveBtn.disabled = false;
    saveBtn.onclick = saveQuickNotifModal;
    activeQuickNotifPayload = eventObj;
    const accId = eventObj.accId || inferAccIdFromMessage(eventObj.message);
    const accName = typeof getDisplayAccountName === 'function' ? getDisplayAccountName(accId) : accId.toUpperCase();
    const cat = eventObj.category || 'soldiers';

    // 類型 1：活動鬧鐘（點擊通知即改該活動日期／時間）
    if (cat === 'event_alarm' && eventObj.eventMeta && typeof eventsState !== 'undefined') {
        const meta = eventObj.eventMeta;
        const { scope, key, lvIdx, lvIdxs, slotIdx, icon, title, groupLabel } = meta;

        let curDate = '';
        let curTime = '';
        let curTz = 'UTC';

        if (scope === 'er' && eventsState.personal?.eternity) {
            curDate = eventsState.personal.eternity.date || '';
            curTz = eventsState.personal.eternity.tz || 'UTC';
            curTime = eventsState.personal.eternity.slots?.[slotIdx]?.time || '';
        } else if (eventsState.alliances?.[scope]) {
            if (key === 'cesares') {
                const targetIdx = (Array.isArray(lvIdxs) && lvIdxs.length > 0) ? lvIdxs[0] : lvIdx;
                const lvObj = targetIdx !== null && targetIdx !== undefined
                    ? eventsState.alliances[scope].cesares?.levels?.[targetIdx]
                    : eventsState.alliances[scope].cesares?.levels?.[0];
                if (lvObj) {
                    curDate = lvObj.date || '';
                    curTime = lvObj.time || '';
                    curTz = lvObj.tz || 'UTC';
                }
            } else if (eventsState.alliances[scope][key]) {
                const obj = eventsState.alliances[scope][key];
                curDate = obj.date || '';
                curTime = obj.time || '';
                curTz = obj.tz || 'UTC';
            }
        }

        quickEventModalTz = curTz;
        titleEl.innerHTML = `${icon ? `<img class="quick-notif-title-icon" src="${escapeAttr(icon)}" alt="">` : ''}<span class="quick-notif-title-text">[${escapeAttr(groupLabel)}] ${escapeAttr(title)}</span>`;
        subEl.innerText = customSubTitle || eventObj.message || '直打日期 (MMDD) 或時間 (HHMM)，按 Enter 儲存';

        const isDropdown = (key === 'swordland' || key === 'tac') && typeof EV_PLACEHOLDER_SLOTS !== 'undefined';
        let timeHtml = '';
        if (isDropdown) {
            const baseSlots = EV_PLACEHOLDER_SLOTS[key] || [];
            const isConfirmed = (key === 'swordland');
            timeHtml = `
                <select class="quick-event-select" id="quick_ev_time"
                    onkeydown="if(event.key==='Enter'){event.preventDefault();saveQuickNotifModal();}else if(event.key==='Escape'){closeQuickNotifModal();}">
                    ${baseSlots.map((utcT, i) => {
                        const dispT = typeof evConvertSlotTimeFromUtc === 'function' ? evConvertSlotTimeFromUtc(utcT, curTz) : utcT;
                        const label = isConfirmed ? dispT : `${dispT} (佔位${i + 1})`;
                        return `<option value="${dispT}" ${curTime === dispT ? 'selected' : ''}>${label}</option>`;
                    }).join('')}
                </select>
            `;
        } else {
            timeHtml = `
                <input type="text" inputmode="numeric" class="quick-event-time" id="quick_ev_time"
                    value="${escapeAttr(curTime)}" placeholder="HHMM" maxlength="5"
                    onfocus="this.select()"
                    onkeydown="if(event.key==='Enter'){event.preventDefault();saveQuickNotifModal();}else if(event.key==='Escape'){closeQuickNotifModal();}">
            `;
        }

        bodyEl.innerHTML = `
            <div class="quick-timer-card">
                <div class="quick-event-row">
                    <input type="text" inputmode="numeric" class="quick-event-date" id="quick_ev_date"
                        value="${escapeAttr(curDate)}" placeholder="MMDD" maxlength="10"
                        onfocus="this.select()"
                        onkeydown="if(event.key==='Enter'){event.preventDefault();saveQuickNotifModal();}else if(event.key==='Escape'){closeQuickNotifModal();}">
                    ${timeHtml}
                    <button type="button" class="quick-tz-btn ${curTz === 'HKT' ? 'hkt' : 'utc'}" id="quick_ev_tz_btn"
                        onclick="toggleQuickEventTz()">${curTz}</button>
                </div>
                <div class="quick-hint-note">💡 日期可直打 4 碼（例 1208）、時間 4 碼（例 1900）</div>
            </div>
        `;
        saveBtn.innerText = '💾 儲存更新';
        modal.classList.add('open');

        setTimeout(() => {
            const focusEl = document.getElementById('quick_ev_time');
            if (focusEl) {
                focusEl.focus();
                if (typeof focusEl.select === 'function') focusEl.select();
            }
        }, 50);
        return;
    }

    // 類型 2：T+10 冷卻結束通知（第 2 步：約下一段職位）
    if (cat === 'cooldown_soldier' || cat === 'cooldown_tech') {
        const jType = cat.includes('soldier') ? 'soldier' : 'tech';
        const timeKey = jType === 'soldier' ? 'soldierJobTime' : 'techJobTime';
        const dateKey = jType === 'soldier' ? 'soldierJobDate' : 'techJobDate';
        const jobLabel = jType === 'soldier' ? '士兵職位' : '科技職位';

        const currentJobDate = store[accId] ? store[accId][dateKey] : null;
        const hasFutureCurrentJob = !!(currentJobDate && !isNaN(currentJobDate.getTime()) && currentJobDate.getTime() > getAccurateNow().getTime());
        const currentJobTime = hasFutureCurrentJob && store[accId] ? store[accId][timeKey] : '';

        const recSlotDate = resolveRecommendedSlotDate(accId, jType, eventObj);
        const liveRecTime = recSlotDate ? formatTimeHM(recSlotDate) : (eventObj.recommendedTime || '');
        const selectedTime = currentJobTime || liveRecTime || '';

        const optionsHtml = typeof generateJobOptions === 'function'
            ? generateJobOptions(selectedTime, '選擇時段', accId, jType)
            : `<option value="">選擇時段</option>`;

        const recHighlightHtml = formatDayDateTimeHighlightHtml(recSlotDate, liveRecTime);

        titleEl.innerHTML = `<span class="quick-notif-title-text">🏛️ 預約 ${jobLabel}</span>${getQuickAccChipHtml(accId, accName)}`;
        subEl.innerText = customSubTitle
            ? String(customSubTitle).replace(/\s*推薦預約.*$/, '').trim() || `${jobLabel}冷卻已結束，推薦預約：`
            : `${jobLabel}冷卻已結束，推薦預約：`;
        bodyEl.innerHTML = `
            <div class="quick-timer-card quick-cooldown-card">
                <div class="quick-rec-banner">
                    <span class="quick-rec-label">🎯 推薦時段</span>
                    ${recHighlightHtml}
                </div>
                <div class="quick-event-row">
                    <select class="quick-event-select quick-job-select" id="quick_job_sel"
                        onkeydown="if(event.key==='Enter'){event.preventDefault();saveQuickNotifModal();}else if(event.key==='Escape'){closeQuickNotifModal();}">
                        ${optionsHtml}
                    </select>
                </div>
            </div>
        `;
        saveBtn.innerText = '✔ 確認預約';
        modal.classList.add('open');
        setTimeout(() => {
            const sel = document.getElementById('quick_job_sel');
            if (sel) sel.focus();
        }, 50);
        return;
    }

    // 類型 3：士兵／科技／大師／沐光計時器（含路線 A 職位到了直接先開新一輪、及士兵反推）
    const isJobStart = (cat === 'job_soldier' || cat === 'job_tech');
    const timerCat = cat === 'job_soldier' ? 'soldiers' : (cat === 'job_tech' ? 'tech' : cat);

    const catLabels = {
        soldiers: '⚔️ 士兵訓練',
        tech: '🔬 科技研究',
        master: '📖 大師技能',
        sunlight: '☀️ 沐光之旅'
    };
    const defDur = getDefaultDurationForCategory(accId, timerCat, eventObj.itemId);
    const hasIdleSlot = hasAnyIdleSlotInCategory(accId, timerCat);

    // 士兵反推提示（只限 soldiers 完結；職位已到開練或科技均不做反推）
    let soldierReverseHtml = '';
    if (timerCat === 'soldiers' && !isJobStart) {
        const now = getAccurateNow();
        const waitJob = typeof getWaitJobForTimerEnd === 'function' ? getWaitJobForTimerEnd(accId, 'soldiers', now) : null;
        const revPlan = typeof getSoldierReversePlan === 'function' ? getSoldierReversePlan(accId, null, now) : null;

        if (waitJob) {
            soldierReverseHtml = `
                <div class="reverse-hint-bar wait">⏳ 已確認 ${waitJob.timeStr} 職位（${Math.ceil(waitJob.diffMs / 60000)} 分後），建議等上 Buff 先開練</div>
            `;
        } else if (revPlan) {
            soldierReverseHtml = `
                <div class="reverse-hint-bar stacked">
                    <div class="reverse-hint-top">🎯 趕 ${revPlan.jobTimeHM} 職位（${revPlan.confirmed ? '已確認' : '待確認'}）：</div>
                    <div class="reverse-hint-bottom">
                        <span>建議練 <strong class="reverse-range-strong">${revPlan.rangeText}</strong></span>
                        <button type="button" class="btn-fill-reverse" onclick="applyQuickReverseFill(${revPlan.fillD}, ${revPlan.fillH}, ${revPlan.fillM})">填入（前5分）</button>
                    </div>
                </div>
            `;
        } else if (typeof generateFutureJobOptions === 'function') {
            soldierReverseHtml = `
                <div class="quick-reverse-box">
                    <div class="quick-reverse-row">
                        <span class="quick-reverse-label">⚠️ 未約職位 · 試揀時段反推：</span>
                        <select class="quick-reverse-select" id="quick_reverse_job_sel" onchange="onQuickReverseJobChange('${accId}')">
                            ${generateFutureJobOptions('', '選擇時段反推')}
                        </select>
                    </div>
                    <div id="quick_reverse_hint_wrap"></div>
                    <label class="quick-reverse-confirm-chk" id="quick_reverse_confirm_wrap" style="display:none;">
                        <input type="checkbox" id="quick_reverse_confirm_chk" checked>
                        <span>開練時同時確認預約此職位</span>
                    </label>
                </div>
            `;
        }
    }

    let presetHtml = '';
    if (timerCat === 'master') {
        presetHtml = `
            <div class="quick-presets-row">
                <button type="button" class="quick-preset-btn" onclick="startQuickPreset(0,0,10)">10分</button>
                <button type="button" class="quick-preset-btn" onclick="startQuickPreset(0,2,0)">2時</button>
                <button type="button" class="quick-preset-btn" onclick="startQuickPreset(0,10,0)">10時</button>
                <button type="button" class="quick-preset-btn" onclick="startQuickPreset(0,23,0)">23時</button>
                <button type="button" class="quick-preset-btn" onclick="startQuickPreset(3,0,0)">3天</button>
                <button type="button" class="quick-preset-btn" onclick="startQuickPreset(5,0,0)">5天</button>
            </div>
        `;
    } else if (timerCat === 'sunlight') {
        presetHtml = `
            <div class="quick-presets-row">
                <button type="button" class="quick-preset-btn" onclick="startQuickPreset(0,8,0)">▶ 8小時整</button>
            </div>
        `;
    }

    if (isJobStart) {
        titleEl.innerHTML = `<span class="quick-notif-title-text">🏛️ ${cat === 'job_soldier' ? '士兵職位已到' : '科技職位已到'}</span>${getQuickAccChipHtml(accId, accName)}`;
        subEl.innerText = customSubTitle || (hasIdleSlot ? 'Buff 生效中！輸入倒數時間，按 Enter 即開新一輪' : '目前仍有隊列倒數中，系統已為你保留原計時');
    } else {
        titleEl.innerHTML = `<span class="quick-notif-title-text">${catLabels[timerCat] || '⏱️ 計時器'}</span>${getQuickAccChipHtml(accId, accName)}`;
        subEl.innerText = customSubTitle || '輸入倒數時間，按 Enter 即開始並完成待辦';
    }

    const busyGuardHtml = !hasIdleSlot
        ? `<div class="quick-running-warn">🛡️ 目前所有隊列都在進行中，為免中斷原計時已暫停直接覆蓋；如需調整請回主畫面操作。</div>`
        : '';

    bodyEl.innerHTML = `
        ${busyGuardHtml}
        ${soldierReverseHtml}
        <div class="quick-timer-card">
            <div class="quick-timer-inputs">
                <div class="quick-unit-box">
                    <input type="text" inputmode="numeric" class="quick-num-input" id="quick_d" value="${defDur.d}" maxlength="2"
                        ${!hasIdleSlot ? 'disabled' : ''}
                        onfocus="onQuickInputFocus(this)"
                        onmouseup="onQuickInputMouseUp(event, this)"
                        onkeydown="handleQuickTimerArrowNav(event, null, 'quick_h')"
                        oninput="handleTodoNumberInput(event, this, 'd', 'quick_h')">
                    <span class="quick-unit-label">天</span>
                </div>
                <div class="quick-unit-box">
                    <input type="text" inputmode="numeric" class="quick-num-input" id="quick_h" value="${formatPad(defDur.h)}" maxlength="2"
                        ${!hasIdleSlot ? 'disabled' : ''}
                        onfocus="onQuickInputFocus(this)"
                        onmouseup="onQuickInputMouseUp(event, this)"
                        onkeydown="handleQuickTimerArrowNav(event, 'quick_d', 'quick_m')"
                        oninput="handleTodoNumberInput(event, this, 'h', 'quick_m')">
                    <span class="quick-unit-label">時</span>
                </div>
                <div class="quick-unit-box">
                    <input type="text" inputmode="numeric" class="quick-num-input" id="quick_m" value="${formatPad(defDur.m)}" maxlength="2"
                        ${!hasIdleSlot ? 'disabled' : ''}
                        onfocus="onQuickInputFocus(this)"
                        onmouseup="onQuickInputMouseUp(event, this)"
                        onkeydown="handleQuickTimerArrowNav(event, 'quick_h', null)"
                        oninput="handleTodoNumberInput(event, this, 'm', null)">
                    <span class="quick-unit-label">分</span>
                </div>
            </div>
            ${presetHtml}
        </div>
    `;

    saveBtn.innerText = '▶ 開始新一輪';
    saveBtn.disabled = !hasIdleSlot;
    modal.classList.add('open');

    if (hasIdleSlot) {
        setTimeout(() => {
            const dEl = document.getElementById('quick_d');
            if (dEl) {
                dEl.focus();
                dEl.select();
            }
        }, 50);
    }
}

function saveQuickNotifModal() {
    if (!activeQuickNotifPayload) {
        console.warn('saveQuickNotifModal: payload 為 null');
        closeQuickNotifModal();
        return;
    }
    const payload = activeQuickNotifPayload;
    const cat = payload.category || 'soldiers';

    if (cat === 'event_alarm' && payload.eventMeta && typeof eventsState !== 'undefined') {
        const { scope, key, lvIdx, lvIdxs, slotIdx } = payload.eventMeta;
        const dateEl = document.getElementById('quick_ev_date');
        const timeEl = document.getElementById('quick_ev_time');
        const newDate = dateEl && typeof evNormalizeManualDateInput === 'function'
            ? evNormalizeManualDateInput(dateEl.value)
            : (dateEl ? dateEl.value.trim() : '');
        const newTime = timeEl
            ? (timeEl.tagName === 'SELECT'
                ? timeEl.value
                : (typeof evNormalizeManualTimeInput === 'function'
                    ? evNormalizeManualTimeInput(timeEl.value, key === 'cesares')
                    : timeEl.value.trim()))
            : '';

        if (!newDate) {
            alert('請輸入有效日期（例：1208 或 2026-12-08）');
            if (dateEl) dateEl.focus();
            return;
        }
        if (key !== 'cesares' && !newTime) {
            alert('請輸入有效時間（例：1900 或 19:00）');
            if (timeEl) timeEl.focus();
            return;
        }

        if (scope === 'er' && eventsState.personal?.eternity) {
            eventsState.personal.eternity.date = newDate;
            eventsState.personal.eternity.tz = quickEventModalTz;
            if (slotIdx !== null && eventsState.personal.eternity.slots?.[slotIdx]) {
                eventsState.personal.eternity.slots[slotIdx].time = newTime;
            }
        } else if (eventsState.alliances?.[scope]) {
            if (key === 'cesares' && eventsState.alliances[scope].cesares?.levels) {
                const targets = (Array.isArray(lvIdxs) && lvIdxs.length > 0)
                    ? lvIdxs
                    : (lvIdx !== null && lvIdx !== undefined ? [lvIdx] : []);
                targets.forEach(idx => {
                    const lvObj = eventsState.alliances[scope].cesares.levels[idx];
                    if (lvObj) {
                        lvObj.date = newDate;
                        lvObj.time = newTime;
                        lvObj.tz = quickEventModalTz;
                    }
                });
            } else if (eventsState.alliances[scope][key]) {
                const obj = eventsState.alliances[scope][key];
                obj.date = newDate;
                obj.time = newTime;
                obj.tz = quickEventModalTz;
            }
        }

        if (typeof evSaveState === 'function') evSaveState();
        if (document.getElementById('eventsView')?.style.display === 'flex' && typeof renderEventsView === 'function') {
            renderEventsView();
        }
        closeQuickNotifModal();
        return;
    }

    if (cat === 'cooldown_soldier' || cat === 'cooldown_tech') {
        const jType = cat.includes('soldier') ? 'soldier' : 'tech';
        const accId = payload.accId || inferAccIdFromMessage(payload.message);
        const sel = document.getElementById('quick_job_sel');
        const val = sel ? sel.value : '';
        closeQuickNotifModal();
        confirmJobFromTodo(payload.id, accId, jType, val);
        return;
    }

    const timerCat = cat === 'job_soldier' ? 'soldiers' : (cat === 'job_tech' ? 'tech' : cat);
    const d = parseTodoNumber(document.getElementById('quick_d')?.value);
    const h = parseTodoNumber(document.getElementById('quick_h')?.value);
    const m = parseTodoNumber(document.getElementById('quick_m')?.value);
    const accId = payload.accId || inferAccIdFromMessage(payload.message);

    const revSel = document.getElementById('quick_reverse_job_sel');
    const revChk = document.getElementById('quick_reverse_confirm_chk');
    const chosenRevSlot = (timerCat === 'soldiers' && revSel) ? revSel.value : '';
    const alsoConfirmRev = !!(chosenRevSlot && revChk && revChk.checked);

    const res = startNewRoundFromTodo(payload.id, accId, timerCat, payload.itemId, d, h, m, {
        skipCooldownResolve: alsoConfirmRev
    });

    if (res && res.started) {
        closeQuickNotifModal();
    } else {
        return;
    }

    if (alsoConfirmRev && typeof setJobTime === 'function') {
        setJobTime(accId, 'soldier', chosenRevSlot, true);
        return;
    }

    if (res.resolvedCooldownEvent) {
        setTimeout(() => {
            openQuickNotifModal(
                res.resolvedCooldownEvent,
                `✅ 已開新一輪！推薦預約`
            );
        }, 80);
    }
}

function renderBellUI(forceRebuild = false) {
    const unreadCount = notifHistory.filter(n => n.unread).length;
    const badge = document.getElementById('bellCountBadge');
    const bellBtn = document.getElementById('bellBtn');
    const listEl = document.getElementById('notifDropdownList');

    document.title = unreadCount > 0 ? `(${unreadCount}) 🔔 ${ORIGINAL_TITLE}` : ORIGINAL_TITLE;

    if (badge) {
        if (unreadCount > 0) {
            badge.style.display = 'inline-flex';
            badge.innerText = unreadCount > 99 ? '99+' : unreadCount;
        } else {
            badge.style.display = 'none';
        }
    }

    if (bellBtn) {
        if (unreadCount > 0) bellBtn.classList.add('ringing');
        else bellBtn.classList.remove('ringing');
    }

    if (!listEl) return;

    const activeEl = document.activeElement;
    if (!forceRebuild && activeEl && listEl.contains(activeEl)) {
        return;
    }

    if (notifHistory.length === 0) {
        listEl.innerHTML = `<div style="text-align:center; color:#A38E7D; padding:24px 10px; font-size:14px;">待辦清單已全部完成 🎉</div>`;
        return;
    }

    const now = getAccurateNow();

    listEl.innerHTML = notifHistory.map((item, idx) => {
        const safeId = escapeAttr(item.id);
        const accId = item.accId || inferAccIdFromMessage(item.message);
        const itemIdArg = (item.itemId !== null && item.itemId !== undefined && item.itemId !== '')
            ? `'${escapeAttr(String(item.itemId))}'`
            : 'null';
        const bigEmoji = getCategoryEmoji(item.category, item.message);
        const leadingIconHtml = item.icon
            ? `<img class="todo-event-icon" src="${escapeAttr(item.icon)}" alt="">`
            : `<span class="todo-big-emoji">${bigEmoji}</span>`;
        let cleanMessage = String(item.message).replace(/\s*(⚔️|🔬|📖|☀️|🏛️|🏆)\s*/g, ' ').replace(/\s+/g, ' ').trim();
        let renewControlHtml = '';

        const isTimerOrJobStartTodo = ['soldiers', 'tech', 'master', 'sunlight', 'job_soldier', 'job_tech'].includes(item.category);
        const todoTimerCat = item.category === 'job_soldier'
            ? 'soldiers'
            : (item.category === 'job_tech' ? 'tech' : item.category);

        if (item.unread && accId && isTimerOrJobStartTodo) {
            const defDur = getDefaultDurationForCategory(accId, todoTimerCat, item.itemId);
            const defD = defDur.d;
            const defH = defDur.h;
            const defM = defDur.m;

            let soldierHintHtml = '';
            if (item.category === 'soldiers') {
                const waitJob = typeof getWaitJobForTimerEnd === 'function' ? getWaitJobForTimerEnd(accId, 'soldiers', now) : null;
                const revPlan = typeof getSoldierReversePlan === 'function' ? getSoldierReversePlan(accId, null, now) : null;
                if (waitJob) {
                    soldierHintHtml = `<div class="reverse-hint-bar wait">⏳ 等緊 ${waitJob.timeStr} 職位開練</div>`;
                } else if (revPlan) {
                    soldierHintHtml = `
                        <div class="reverse-hint-bar stacked">
                            <div class="reverse-hint-top">🎯 趕 ${revPlan.jobTimeHM} 職位（${revPlan.confirmed ? '已確認' : '待確認'}）：</div>
                            <div class="reverse-hint-bottom">
                                <span>建議練 <strong class="reverse-range-strong">${revPlan.rangeText}</strong></span>
                                <button type="button" class="btn-fill-reverse" onclick="fillTodoReverseInputs(${idx}, ${revPlan.fillD}, ${revPlan.fillH}, ${revPlan.fillM})">填入（前5分）</button>
                            </div>
                        </div>
                    `;
                } else if (typeof generateFutureJobOptions === 'function') {
                    soldierHintHtml = `
                        <div class="todo-reverse-row">
                            <span>試揀搶到時段：</span>
                            <select class="todo-time-select" id="todo_rev_sel_${idx}" onchange="onTodoReverseJobChange(${idx}, '${accId}', this.value)">
                                ${generateFutureJobOptions('', '選擇時段反推')}
                            </select>
                        </div>
                        <div id="todo_rev_hint_${idx}"></div>
                    `;
                }
            }

            let presetBtns = '';
            if (todoTimerCat === 'master') {
                presetBtns = `
                    <div class="todo-presets">
                        <button class="btn-todo-preset" onclick="startNewRoundFromTodo('${safeId}', '${accId}', 'master', ${itemIdArg}, 0, 0, 10)">10分</button>
                        <button class="btn-todo-preset" onclick="startNewRoundFromTodo('${safeId}', '${accId}', 'master', ${itemIdArg}, 0, 2, 0)">2時</button>
                        <button class="btn-todo-preset" onclick="startNewRoundFromTodo('${safeId}', '${accId}', 'master', ${itemIdArg}, 0, 10, 0)">10時</button>
                        <button class="btn-todo-preset" onclick="startNewRoundFromTodo('${safeId}', '${accId}', 'master', ${itemIdArg}, 0, 23, 0)">23時</button>
                        <button class="btn-todo-preset" onclick="startNewRoundFromTodo('${safeId}', '${accId}', 'master', ${itemIdArg}, 3, 0, 0)">3天</button>
                        <button class="btn-todo-preset" onclick="startNewRoundFromTodo('${safeId}', '${accId}', 'master', ${itemIdArg}, 5, 0, 0)">5天</button>
                    </div>
                `;
            } else if (todoTimerCat === 'sunlight') {
                presetBtns = `
                    <div class="todo-presets">
                        <button class="btn-todo-preset" onclick="startNewRoundFromTodo('${safeId}', '${accId}', 'sunlight', ${itemIdArg}, 0, 8, 0)">▶ 8小時整</button>
                    </div>
                `;
            }

            renewControlHtml = `
                <div class="todo-renew-box" id="todo_box_${idx}">
                    ${soldierHintHtml}
                    <div class="todo-renew-row">
                        <span style="font-weight:700;">🔄 下一輪：</span>
                        <input type="text" inputmode="numeric" pattern="[0-9]*" class="todo-mini-input" id="todo_d_${idx}" value="${defD}" maxlength="2"
                            onfocus="onQuickInputFocus(this)"
                            onmouseup="onQuickInputMouseUp(event, this)"
                            onkeydown="handleTodoArrowNav(event, null, 'todo_h_${idx}', ${idx}, '${safeId}', '${accId}', '${item.category}', ${itemIdArg})"
                            oninput="handleTodoNumberInput(event, this, 'd', 'todo_h_${idx}')">天
                        <input type="text" inputmode="numeric" pattern="[0-9]*" class="todo-mini-input" id="todo_h_${idx}" value="${formatPad(defH)}" maxlength="2"
                            onfocus="onQuickInputFocus(this)"
                            onmouseup="onQuickInputMouseUp(event, this)"
                            onkeydown="handleTodoArrowNav(event, 'todo_d_${idx}', 'todo_m_${idx}', ${idx}, '${safeId}', '${accId}', '${item.category}', ${itemIdArg})"
                            oninput="handleTodoNumberInput(event, this, 'h', 'todo_m_${idx}')">時
                        <input type="text" inputmode="numeric" pattern="[0-9]*" class="todo-mini-input" id="todo_m_${idx}" value="${formatPad(defM)}" maxlength="2"
                            onfocus="onQuickInputFocus(this)"
                            onmouseup="onQuickInputMouseUp(event, this)"
                            onkeydown="handleTodoArrowNav(event, 'todo_h_${idx}', null, ${idx}, '${safeId}', '${accId}', '${item.category}', ${itemIdArg})"
                            oninput="handleTodoNumberInput(event, this, 'm', null)">分
                        <button class="btn-todo-start" onclick="submitTodoCustomRound(${idx}, '${safeId}', '${accId}', '${item.category}', ${itemIdArg})">▶ 開始</button>
                    </div>
                    ${presetBtns}
                </div>
            `;
        } else if (item.unread && accId && (item.category === 'cooldown_soldier' || item.category === 'cooldown_tech')) {
            const jType = item.category === 'cooldown_soldier' ? 'soldier' : 'tech';
            const timeKey = jType === 'soldier' ? 'soldierJobTime' : 'techJobTime';
            const dateKey = jType === 'soldier' ? 'soldierJobDate' : 'techJobDate';
            const jobLabel = jType === 'soldier' ? '士兵職位' : '科技職位';

            const currentJobDate = store[accId] ? store[accId][dateKey] : null;
            const hasFutureCurrentJob = !!(currentJobDate && !isNaN(currentJobDate.getTime()) && currentJobDate.getTime() > now.getTime());
            const currentJobTime = hasFutureCurrentJob && store[accId] ? store[accId][timeKey] : '';

            const recSlotDate = resolveRecommendedSlotDate(accId, jType, item);
            const liveRecTime = recSlotDate ? formatTimeHM(recSlotDate) : (item.recommendedTime || '');
            const selectedTime = currentJobTime || liveRecTime || '';

            const optionsHtml = typeof generateJobOptions === 'function'
                ? generateJobOptions(selectedTime, '選擇時段', accId, jType)
                : `<option value="">選擇時段</option>`;

            const recBadgeHtml = formatDayDateTimeHighlightHtml(recSlotDate, liveRecTime);
            cleanMessage = `[${getDisplayAccountName(accId)}] ${jobLabel}冷卻已結束`;

            renewControlHtml = `
                <div class="todo-renew-box" id="todo_box_${idx}">
                    <div class="todo-rec-row">
                        <span style="font-weight:700;">🎯 推薦：</span>${recBadgeHtml}
                    </div>
                    <div class="todo-renew-row">
                        <span style="font-weight:700;">預約時段：</span>
                        <select class="todo-time-select" id="todo_job_sel_${idx}"
                            onchange="onTodoJobSelectChange('${accId}', '${jType}', this.value)">
                            ${optionsHtml}
                        </select>
                        <button class="btn-todo-confirm" onclick="submitTodoJobConfirm(${idx}, '${safeId}', '${accId}', '${jType}')">✔ 確認</button>
                    </div>
                </div>
            `;
        }

        return `
            <div class="todo-item ${item.unread ? 'pending' : 'done'} acc-${accId}">
                <div class="todo-top-row">
                    ${leadingIconHtml}
                    <div class="todo-msg-wrap">
                        <div class="todo-item-msg">${cleanMessage}</div>
                        <div class="todo-item-meta">
                            <span>🕒 ${formatRelativeAgo(item.timestamp)}</span>
                            <span>${item.unread ? '待處理' : '已完成'}</span>
                        </div>
                    </div>
                    <button type="button" class="todo-checkbox" title="${item.unread ? '標記為已完成' : '恢復待處理'}" onclick="toggleTodoDone('${safeId}')">
                        ${item.unread ? '' : '✔'}
                    </button>
                </div>
                ${renewControlHtml}
            </div>
        `;
    }).join('');
}
