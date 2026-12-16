// ==========================================
// JOBS.JS：全帳號職位排程、過期解鎖（14:10解鎖、14:30結算）、兩層撞期防呆、冷卻暫緩補推與士兵反推計算
// ==========================================

const COOLDOWN_PENDING_KEY = 'kingshot_cooldown_pending_v1';
let cooldownPendingState = {
    h: { soldier: null, tech: null },
    z: { soldier: null, tech: null },
    p: { soldier: null, tech: null }
};
let lastCooldownPendingJson = '';

function getJobTypeThresholdMs(type) {
    return type === 'soldier' ? 30 * 60 * 1000 : 60 * 60 * 1000;
}

function getActiveJobQueueHints(accId, type) {
    const nowMs = getAccurateNow().getTime();
    const cat = type === 'soldier' ? 'soldiers' : 'tech';
    const prefix = type === 'soldier' ? '士兵' : '科技';
    const rawList = store[accId]?.[cat];
    const list = Array.isArray(rawList) ? rawList : (rawList ? Object.values(rawList).filter(Boolean) : []);
    const hints = [];

    list.forEach((it, idx) => {
        if (it && it.endTime && !isNaN(it.endTime.getTime()) && it.endTime.getTime() > nowMs) {
            const slotDate = getRecommendedJobSlotFromDate(it.endTime);
            if (slotDate) {
                hints.push({
                    queueNum: idx + 1,
                    tagLabel: `${prefix}#${idx + 1}`,
                    endTime: it.endTime,
                    endHM: formatTimeHM(it.endTime),
                    slotDate,
                    slotHM: formatTimeHM(slotDate)
                });
            }
        }
    });

    return hints;
}

function generateJobOptions(selectedVal = '', emptyLabel = '無預約', accId = null, type = null) {
    const slotTagsMap = {};
    let currentJobDate = null;
    if (accId && type) {
        const hints = getActiveJobQueueHints(accId, type);
        hints.forEach(h => {
            if (!slotTagsMap[h.slotHM]) slotTagsMap[h.slotHM] = [];
            slotTagsMap[h.slotHM].push(h.tagLabel);
        });
        const dateKey = type === 'soldier' ? 'soldierJobDate' : 'techJobDate';
        currentJobDate = store[accId]?.[dateKey] || null;
    }

    const now = getAccurateNow();
    const startSlot = new Date(now.getTime());
    const curMin = startSlot.getMinutes();
    if (curMin < 30) {
        startSlot.setMinutes(0, 0, 0);
    } else {
        startSlot.setMinutes(30, 0, 0);
    }
    if (startSlot.getTime() <= now.getTime() - 10 * 60 * 1000) {
        startSlot.setTime(startSlot.getTime() + 30 * 60 * 1000);
    }

    const todayYear = now.getFullYear();
    const todayMonth = now.getMonth();
    const todayDate = now.getDate();
    const isSameDay = (d1, y, m, d) =>
        d1.getFullYear() === y && d1.getMonth() === m && d1.getDate() === d;
    const tomorrow = new Date(todayYear, todayMonth, todayDate + 1);

    let html = `<option value="" ${!selectedVal ? 'selected' : ''}>${emptyLabel}</option>`;
    for (let i = 0; i < 48; i++) {
        const slot = new Date(startSlot.getTime() + i * 30 * 60 * 1000);
        const val = formatTimeHM(slot);
        let dayTag = '';

        if (selectedVal === val && currentJobDate && !isNaN(currentJobDate.getTime())) {
            if (isSameDay(currentJobDate, todayYear, todayMonth, todayDate)) {
                dayTag = '';
            } else if (isSameDay(currentJobDate, tomorrow.getFullYear(), tomorrow.getMonth(), tomorrow.getDate())) {
                dayTag = ' (明天)';
            } else {
                dayTag = ` (${formatMonthDayOnly(currentJobDate)})`;
            }
        } else {
            dayTag = isSameDay(slot, todayYear, todayMonth, todayDate) ? '' : ' (明天)';
        }

        const tags = slotTagsMap[val];
        const tagSuffix = tags && tags.length > 0 ? ` [${tags.join('、')}]` : '';
        html += `<option value="${val}" ${selectedVal === val ? 'selected' : ''}>${val}${dayTag}${tagSuffix}</option>`;
    }
    return html;
}

// 供士兵反推專用：由下一個 30 分鐘時段開始順排未來 24 小時，清楚標示今天/明天
function generateFutureJobOptions(selectedVal = '', emptyLabel = '選擇搶到的職位時段') {
    const now = getAccurateNow();
    const startSlot = new Date(now.getTime());
    const curMin = startSlot.getMinutes();
    if (curMin < 30) {
        startSlot.setMinutes(30, 0, 0);
    } else {
        startSlot.setHours(startSlot.getHours() + 1, 0, 0, 0);
    }

    const todayDate = now.getDate();
    let html = `<option value="" ${!selectedVal ? 'selected' : ''}>${emptyLabel}</option>`;
    for (let i = 0; i < 48; i++) {
        const slot = new Date(startSlot.getTime() + i * 30 * 60 * 1000);
        const val = formatTimeHM(slot);
        const dayTag = slot.getDate() === todayDate ? '' : ' (明天)';
        html += `<option value="${val}" ${selectedVal === val ? 'selected' : ''}>${val}${dayTag}</option>`;
    }
    return html;
}

function parseJobSlotTimeToDate(timeStr, now = getAccurateNow()) {
    if (!timeStr) return null;
    const [h, m] = String(timeStr).split(':').map(Number);
    if (isNaN(h) || isNaN(m)) return null;
    const d = new Date(now.getTime());
    d.setHours(h, m, 0, 0);
    if (d.getTime() <= now.getTime()) {
        d.setDate(d.getDate() + 1);
    }
    return d;
}

function getRecommendedJobSlotFromDate(endDate) {
    if (!endDate || isNaN(endDate.getTime())) return null;
    const d = new Date(endDate.getTime());
    const mins = d.getMinutes();

    // 每半小時時段需預留至少 10 分鐘操作時間（:20 / :50 為界）
    if (mins <= 20) {
        d.setMinutes(0, 0, 0);
    } else if (mins <= 50) {
        d.setMinutes(30, 0, 0);
    } else {
        d.setHours(d.getHours() + 1, 0, 0, 0);
    }

    const nowMs = getAccurateNow().getTime();
    while (d.getTime() <= nowMs) {
        d.setTime(d.getTime() + 30 * 60 * 1000);
    }

    return d;
}

// 只計算真係計時中（endTime > nowMs）的隊列，空住沒計時中的格不計算
function getLatestActiveCategoryEndDate(accId, category, now = getAccurateNow()) {
    const nowMs = now.getTime();
    const rawList = store[accId]?.[category];
    const list = Array.isArray(rawList) ? rawList : (rawList ? Object.values(rawList).filter(Boolean) : []);
    let latestDate = null;
    list.forEach(it => {
        if (it && it.endTime && !isNaN(it.endTime.getTime()) && it.endTime.getTime() > nowMs) {
            if (!latestDate || it.endTime.getTime() > latestDate.getTime()) {
                latestDate = it.endTime;
            }
        }
    });
    return latestDate;
}

function getActiveCategoryEndTimesSorted(accId, category, now = getAccurateNow()) {
    const nowMs = now.getTime();
    const rawList = store[accId]?.[category];
    const list = Array.isArray(rawList) ? rawList : (rawList ? Object.values(rawList).filter(Boolean) : []);
    return list
        .filter(it => it && it.endTime && !isNaN(it.endTime.getTime()) && it.endTime.getTime() > nowMs)
        .map(it => it.endTime.getTime())
        .sort((a, b) => a - b);
}

function getActiveQueueItems(accId, category, now = getAccurateNow()) {
    const nowMs = now.getTime();
    const rawList = store[accId]?.[category];
    const list = Array.isArray(rawList) ? rawList : (rawList ? Object.values(rawList).filter(Boolean) : []);
    return list.filter(it => it && it.endTime && !isNaN(it.endTime.getTime()) && it.endTime.getTime() > nowMs);
}

// 檢測隊列結束時間是否落喺職位時段內（[jobMs, jobMs + 30分鐘]）
function isEndWithinJobSlotWindow(endMs, jobMs) {
    if (!endMs || !jobMs) return false;
    return endMs >= jobMs && endMs <= jobMs + 30 * 60 * 1000;
}

// 判斷現時進行中隊列是否喺「職位到達之後」先開（區分 舊訓練 vs 新訓練）
function hasNewQueueStartedForJob(accId, category, jobMs) {
    const activeItems = getActiveQueueItems(accId, category);
    if (activeItems.length === 0) return false;
    if (!jobMs) return true;
    return activeItems.some(it => it.startedAt && Number(it.startedAt) >= (jobMs - 5000));
}

// 訓練/研究完結時檢查：該帳號是否已有「已確認」未來職位在 30 分鐘內（等食 Buff）
function getWaitJobForTimerEnd(accId, category, now = getAccurateNow()) {
    if (category !== 'soldiers' && category !== 'tech') return null;
    if (!store[accId]) return null;
    const type = category === 'soldiers' ? 'soldier' : 'tech';
    const confKey = type === 'soldier' ? 'soldierJobConfirmed' : 'techJobConfirmed';
    const dateKey = type === 'soldier' ? 'soldierJobDate' : 'techJobDate';

    const isConf = !!store[accId][confKey];
    const jDate = store[accId][dateKey];
    if (!isConf || !jDate || isNaN(jDate.getTime())) return null;

    const diffMs = jDate.getTime() - now.getTime();
    if (diffMs > 0 && diffMs <= 30 * 60 * 1000) {
        return {
            type,
            jobDate: jDate,
            timeStr: formatTimeHM(jDate),
            diffMs
        };
    }
    return null;
}

function formatReverseDurationChinese(ms) {
    const totalMin = Math.max(1, Math.floor(ms / 60000));
    const d = Math.floor(totalMin / 1440);
    const h = Math.floor((totalMin % 1440) / 60);
    const m = totalMin % 60;
    if (d > 0) return `${d}天${h}:${formatPad(m)}`;
    return `${h}:${formatPad(m)}`;
}

// 僅供士兵使用（科技不做反推）：計算職位前 5 分 ～ 職位後 20 分完結的建議訓練區間
function getSoldierReversePlan(accId, overrideJobDate = null, now = getAccurateNow()) {
    const s = store[accId];
    if (!s && !overrideJobDate) return null;

    const targetDate = overrideJobDate || (s ? s.soldierJobDate : null);
    if (!targetDate || isNaN(targetDate.getTime())) return null;

    const diffMs = targetDate.getTime() - now.getTime();
    if (diffMs <= 30 * 60 * 1000) return null;

    const minMs = Math.max(60 * 1000, diffMs - 5 * 60 * 1000);
    const maxMs = Math.max(minMs, diffMs + 20 * 60 * 1000);

    const fillTotalMin = Math.max(1, Math.floor(minMs / 60000));
    const fillD = Math.floor(fillTotalMin / 1440);
    const fillH = Math.floor((fillTotalMin % 1440) / 60);
    const fillM = fillTotalMin % 60;

    return {
        jobDate: targetDate,
        jobTimeHM: formatTimeHM(targetDate),
        confirmed: (!overrideJobDate && s) ? !!s.soldierJobConfirmed : false,
        rangeText: `${formatReverseDurationChinese(minMs)} ～ ${formatReverseDurationChinese(maxMs)}`,
        fillD,
        fillH,
        fillM
    };
}

// --- T+10 冷卻暫緩狀態（本地＋Firebase 同步） ---
function normalizeCooldownPendingShape(raw) {
    const base = {
        h: { soldier: null, tech: null },
        z: { soldier: null, tech: null },
        p: { soldier: null, tech: null }
    };
    if (!raw || typeof raw !== 'object') return base;
    ['h', 'z', 'p'].forEach(accId => {
        if (raw[accId] && typeof raw[accId] === 'object') {
            ['soldier', 'tech'].forEach(t => {
                const v = raw[accId][t];
                if (v && typeof v === 'object' && v.jobMs) {
                    base[accId][t] = {
                        cdKey: v.cdKey || `cooldown_${accId}_${t}_${v.jobMs}`,
                        jobMs: Number(v.jobMs),
                        deferUntilMs: v.deferUntilMs ? Number(v.deferUntilMs) : null
                    };
                }
            });
        }
    });
    return base;
}

function loadCooldownPendingState() {
    try {
        const raw = localStorage.getItem(COOLDOWN_PENDING_KEY);
        if (raw) cooldownPendingState = normalizeCooldownPendingShape(JSON.parse(raw));
    } catch (e) {}
}

function saveCooldownPendingState(skipCloudSync = false) {
    const json = JSON.stringify(cooldownPendingState);
    try {
        localStorage.setItem(COOLDOWN_PENDING_KEY, json);
    } catch (e) {}

    if (!skipCloudSync && typeof dbRef !== 'undefined' && dbRef) {
        if (json !== lastCooldownPendingJson) {
            lastCooldownPendingJson = json;
            dbRef.child('cooldownPending').set(cooldownPendingState).catch(() => {});
        }
    }
}

function initCooldownPendingSync() {
    if (typeof dbRef === 'undefined' || !dbRef) return;
    dbRef.child('cooldownPending').on('value', (snap) => {
        const val = snap.val();
        if (val === null || val === undefined) {
            const emptyShape = normalizeCooldownPendingShape(null);
            const emptyJson = JSON.stringify(emptyShape);
            if (lastCooldownPendingJson && lastCooldownPendingJson !== emptyJson) {
                lastCooldownPendingJson = emptyJson;
                cooldownPendingState = emptyShape;
                try {
                    localStorage.setItem(COOLDOWN_PENDING_KEY, emptyJson);
                } catch (e) {}
            }
            return;
        }
        const normalized = normalizeCooldownPendingShape(val);
        const json = JSON.stringify(normalized);
        if (json === lastCooldownPendingJson) return;
        lastCooldownPendingJson = json;
        cooldownPendingState = normalized;
        try {
            localStorage.setItem(COOLDOWN_PENDING_KEY, json);
        } catch (e) {}
    });
}

function getCooldownPending(accId, type) {
    return cooldownPendingState[accId]?.[type] || null;
}

function setCooldownPending(accId, type, payload) {
    if (!cooldownPendingState[accId]) cooldownPendingState[accId] = { soldier: null, tech: null };
    cooldownPendingState[accId][type] = payload;
    saveCooldownPendingState(false);
}

function clearCooldownPending(accId, type) {
    if (!cooldownPendingState[accId] || !cooldownPendingState[accId][type]) return;
    cooldownPendingState[accId][type] = null;
    saveCooldownPendingState(false);
}

// 評估 T+10 冷卻結束後應該：跳過(狀態4)、等待職位時段內舊隊列、暫緩(狀態2 >24h)、定即刻通知(狀態1 <=24h 或無隊列補選)
function evaluateCooldownEndAction(accId, type, now = getAccurateNow(), jobMs = null) {
    const cat = type === 'soldier' ? 'soldiers' : 'tech';
    const confKey = type === 'soldier' ? 'soldierJobConfirmed' : 'techJobConfirmed';
    const manualKey = type === 'soldier' ? 'soldierJobManual' : 'techJobManual';
    const dateKey = type === 'soldier' ? 'soldierJobDate' : 'techJobDate';
    const nowMs = now.getTime();

    const curDate = store[accId]?.[dateKey];
    const isFutureSlot = !!(curDate && !isNaN(curDate.getTime()) && curDate.getTime() > nowMs);
    const isAlreadyConfirmedNext = !!(store[accId]?.[confKey] && isFutureSlot);
    const isManuallyPickedNext = !!(store[accId]?.[manualKey] && isFutureSlot && (!jobMs || curDate.getTime() !== jobMs));

    // 情況 4：已經手動約咗下一段／已經 ✔ 已確認 -> 唔彈通知、唔響、唔入待辦
    if (isAlreadyConfirmedNext || isManuallyPickedNext) {
        return { mode: 'skip' };
    }

    const activeEnds = getActiveCategoryEndTimesSorted(accId, cat, now);
    // 情況 3：完全無進行中隊列 -> 依然提醒冷卻已好，方便手動補約下一輪
    if (activeEnds.length === 0) {
        return { mode: 'alert' };
    }

    // 檢測進行中隊列是否在當前職位時段內（[jobMs, jobMs + 30分]）
    const hasNewQueue = jobMs ? hasNewQueueStartedForJob(accId, cat, jobMs) : true;
    if (!hasNewQueue && jobMs && activeEnds.length === 1 && isEndWithinJobSlotWindow(activeEnds[0], jobMs)) {
        // 單隊列舊訓練且結束時間仍落在當前職位時段內（例如 14:00 職位、14:20 完），可食住現時 Buff 開新輪，先響 1 聲等該輪完
        return { mode: 'gentle_old_queue' };
    }

    // 情況 2：有進行中隊列，但剩餘超過 24 小時 -> 暫緩唔彈住，記住踏入 24 小時嗰刻補彈
    const enter24hMs = activeEnds[0] - 24 * 60 * 60 * 1000;
    if (nowMs < enter24hMs) {
        return { mode: 'defer', deferUntilMs: enter24hMs };
    }

    // 情況 1／舊隊列過咗當前職位時段（例如 15:00 完）或多列隊：一直響＋入待辦＋彈 Windows 通知
    return { mode: 'alert' };
}

function buildCooldownEventPayload(accId, type, cdKey, nowMs) {
    const cat = type === 'soldier' ? 'soldiers' : 'tech';
    const accName = getDisplayAccountName(accId);
    const jobLabel = type === 'soldier' ? '士兵職位' : '科技職位';
    const activeEnd = getLatestActiveCategoryEndDate(accId, cat);
    const recSlot = activeEnd ? getRecommendedJobSlotFromDate(activeEnd) : null;
    return {
        id: cdKey || `cooldown_${accId}_${type}_${nowMs}`,
        accId,
        category: `cooldown_${type}`,
        recommendedTime: recSlot ? formatTimeHM(recSlot) : '',
        recommendedAtMs: recSlot ? recSlot.getTime() : null,
        message: `[${accName}] ${jobLabel}冷卻已結束，推薦預約 ${recSlot ? formatTimeHM(recSlot) : '下一輪'}！`,
        timestamp: nowMs,
        unread: true
    };
}

function resolveCooldownPendingAfterTimerStart(accId, category) {
    if (category !== 'soldiers' && category !== 'tech') return null;
    const type = category === 'soldiers' ? 'soldier' : 'tech';
    const pending = getCooldownPending(accId, type);
    if (!pending) return null;

    const now = getAccurateNow();
    if (isJobInCooldown(accId, type, now)) {
        clearCooldownPending(accId, type);
        return null;
    }

    const evalRes = evaluateCooldownEndAction(accId, type, now, null);
    if (evalRes.mode === 'skip') {
        clearCooldownPending(accId, type);
        return null;
    }
    if (evalRes.mode === 'defer') {
        if (evalRes.deferUntilMs !== pending.deferUntilMs) {
            pending.deferUntilMs = evalRes.deferUntilMs;
            saveCooldownPendingState(false);
        }
        return null;
    }

    clearCooldownPending(accId, type);
    const evPayload = buildCooldownEventPayload(accId, type, pending.cdKey, now.getTime());
    if (typeof pushNotificationEvent === 'function') {
        pushNotificationEvent(evPayload, false);
    }
    return evPayload;
}

// 踏入 24 小時預約期時由 tickTimers 準時補彈提醒（情況 2 -> 情況 1）
function tickCooldownPendingNotifications(now = getAccurateNow()) {
    const nowMs = now.getTime();
    accounts.forEach(acc => {
        ['soldier', 'tech'].forEach(type => {
            const pending = getCooldownPending(acc.id, type);
            if (!pending) return;

            if (isJobInCooldown(acc.id, type, now)) {
                clearCooldownPending(acc.id, type);
                return;
            }

            if (pending.deferUntilMs && nowMs >= pending.deferUntilMs) {
                const evalRes = evaluateCooldownEndAction(acc.id, type, now, null);
                if (evalRes.mode === 'alert') {
                    clearCooldownPending(acc.id, type);
                    const evPayload = buildCooldownEventPayload(acc.id, type, pending.cdKey, nowMs);
                    if (typeof pushNotificationEvent === 'function') {
                        pushNotificationEvent(evPayload, true);
                    }
                } else if (evalRes.mode === 'defer' && evalRes.deferUntilMs !== pending.deferUntilMs) {
                    pending.deferUntilMs = evalRes.deferUntilMs;
                    saveCooldownPendingState(false);
                } else if (evalRes.mode === 'skip') {
                    clearCooldownPending(acc.id, type);
                }
            }
        });
    });
}

function isJobInCooldown(accId, type, now = getAccurateNow()) {
    const dateKey = type === 'soldier' ? 'soldierJobDate' : 'techJobDate';
    const confKey = type === 'soldier' ? 'soldierJobConfirmed' : 'techJobConfirmed';
    const jobDate = store[accId] ? store[accId][dateKey] : null;
    const isConf = store[accId] ? !!store[accId][confKey] : false;
    if (!jobDate || !isConf) return false;
    const diffMs = now.getTime() - jobDate.getTime();
    return diffMs >= 0 && diffMs < 10 * 60 * 1000;
}

function isInActiveHalfHourWindow(jDate, now = getAccurateNow()) {
    if (!jDate || isNaN(jDate.getTime())) return false;
    const elapsedMs = now.getTime() - jDate.getTime();
    return elapsedMs >= 0 && elapsedMs < 30 * 60 * 1000;
}

function autoResolveJobCooldownTodos(accId, type) {
    clearCooldownPending(accId, type);
    if (typeof resolveJobAlarmRing === 'function') {
        resolveJobAlarmRing(accId, type);
    }
    if (typeof autoResolveTodosForAction === 'function') {
        autoResolveTodosForAction(accId, [`job_${type}`, `cooldown_${type}`]);
        return;
    }

    if (typeof notifHistory === 'undefined' || !Array.isArray(notifHistory)) return;
    const targetCats = [`job_${type}`, `cooldown_${type}`];
    let changed = false;

    notifHistory.forEach(n => {
        if (n && n.unread && n.accId === accId && targetCats.includes(n.category)) {
            n.unread = false;
            changed = true;
        }
    });

    if (changed) {
        if (typeof saveNotifHistory === 'function') saveNotifHistory(false);
        if (typeof renderBellUI === 'function') renderBellUI(true);
        const hasOpenPopup = typeof activeSystemNotifications !== 'undefined' && activeSystemNotifications.length > 0;
        if (typeof stopRinging === 'function' && notifHistory.filter(n => n.unread).length === 0 && !hasOpenPopup) {
            stopRinging();
        }
    }
}

function findSameJobCrossAccountConflicts(accId, type, targetDate) {
    if (!targetDate || isNaN(targetDate.getTime())) return [];
    const now = getAccurateNow();
    const nowMs = now.getTime();
    const targetMs = targetDate.getTime();
    const conflicts = [];

    accounts.forEach(otherAcc => {
        if (otherAcc.id === accId) return;
        const otherStore = store[otherAcc.id];
        if (!otherStore) return;

        const otherDate = type === 'soldier' ? otherStore.soldierJobDate : otherStore.techJobDate;
        const otherConf = type === 'soldier' ? !!otherStore.soldierJobConfirmed : !!otherStore.techJobConfirmed;
        if (!otherDate || isNaN(otherDate.getTime())) return;

        if (otherDate.getTime() <= nowMs && !isJobInCooldown(otherAcc.id, type, now)) {
            return;
        }

        if (Math.abs(otherDate.getTime() - targetMs) < 20 * 60 * 1000) {
            conflicts.push({
                accId: otherAcc.id,
                accName: getDisplayAccountName(otherAcc.id),
                type,
                typeLabel: type === 'soldier' ? '⚔️ 士兵職位' : '🔬 科技職位',
                date: otherDate,
                confirmed: otherConf
            });
        }
    });

    return conflicts;
}

function formatConflictNamesChinese(conflicts) {
    const names = [...new Set(conflicts.map(c => c.accName))];
    if (names.length === 0) return '';
    if (names.length === 1) return names[0];
    return `${names[0]}（及 ${names.slice(1).join('、')}）`;
}

function closeJobConflictModal() {
    const modal = document.getElementById('jobConflictModal');
    if (modal) modal.classList.remove('open');
}

function openJobConflictModal({ accId, type, targetDate, conflicts, onProceed }) {
    const modal = document.getElementById('jobConflictModal');
    const titleEl = document.getElementById('jobConflictModalTitle');
    const bodyEl = document.getElementById('jobConflictModalBody');
    const actionsEl = document.getElementById('jobConflictModalActions');
    if (!modal || !bodyEl || !actionsEl) return;

    const myName = getDisplayAccountName(accId);
    const myTypeLabel = type === 'soldier' ? '⚔️ 士兵職位' : '🔬 科技職位';
    const timeLabel = formatFullDateTime(targetDate);
    const hasConfirmedOpponent = conflicts.some(c => c.confirmed);

    if (titleEl) {
        titleEl.innerText = hasConfirmedOpponent ? '🚫 職位時段已被確認佔用' : '⚠️ 職位時段相撞提醒';
    }

    const listHtml = conflicts.map(c =>
        `• <strong>[${c.accName}] ${c.typeLabel}</strong>（${formatFullDateTime(c.date)}）— <strong>${c.confirmed ? '✔ 已確認鎖定' : '⏳ 尚未確認'}</strong>`
    ).join('<br>');

    if (hasConfirmedOpponent) {
        bodyEl.innerHTML = `
            你為 <strong>[${myName}] ${myTypeLabel}</strong> 選擇的時段（<strong>${timeLabel}</strong>）與已確認的預約相撞：<br><br>
            ${listHtml}<br><br>
            對方已確認鎖定此時段，無法重複確認，請返回修改時間！
        `;
    } else {
        bodyEl.innerHTML = `
            你為 <strong>[${myName}] ${myTypeLabel}</strong> 選擇的時段（<strong>${timeLabel}</strong>）與其他帳號相撞：<br><br>
            ${listHtml}<br><br>
            對方尚未確認預約，請問是否依然要確認此時段？
        `;
    }

    actionsEl.innerHTML = '';

    const btnBack = document.createElement('button');
    btnBack.type = 'button';
    btnBack.className = 'btn-modal-cancel';
    btnBack.innerText = '返回修改';
    btnBack.onclick = () => {
        closeJobConflictModal();
        if (typeof renderGrid === 'function') renderGrid();
        if (typeof updateTimeline === 'function') updateTimeline(true);
    };
    actionsEl.appendChild(btnBack);

    if (!hasConfirmedOpponent && typeof onProceed === 'function') {
        const btnConfirmAnyway = document.createElement('button');
        btnConfirmAnyway.type = 'button';
        btnConfirmAnyway.className = 'btn-modal-danger';
        btnConfirmAnyway.innerText = '依然確認';
        btnConfirmAnyway.onclick = () => {
            closeJobConflictModal();
            onProceed();
        };
        actionsEl.appendChild(btnConfirmAnyway);
    }

    modal.classList.add('open');
}

// 只有「✔ 已確認」、冷卻中、或現時段保留期先受保護；「⏳ 待確認」（不論手動定自動）一律跟計時中隊列刷新
function autoSyncJobFromTimer(accId, type, endDate, forceSync = false) {
    const timeKey = type === 'soldier' ? 'soldierJobTime' : 'techJobTime';
    const dateKey = type === 'soldier' ? 'soldierJobDate' : 'techJobDate';
    const confKey = type === 'soldier' ? 'soldierJobConfirmed' : 'techJobConfirmed';
    const manualKey = type === 'soldier' ? 'soldierJobManual' : 'techJobManual';
    const now = getAccurateNow();

    if (!forceSync && (
        store[accId][confKey] ||
        isJobInCooldown(accId, type, now) ||
        isInActiveHalfHourWindow(store[accId][dateKey], now)
    )) {
        return;
    }

    const cat = type === 'soldier' ? 'soldiers' : 'tech';
    const latestEnd = getLatestActiveCategoryEndDate(accId, cat, now) || endDate;
    const slot = getRecommendedJobSlotFromDate(latestEnd);
    if (!slot) return;

    store[accId][dateKey] = slot;
    store[accId][timeKey] = formatTimeHM(slot);
    store[accId][confKey] = false;
    store[accId][manualKey] = false;

    if (typeof renderBellUI === 'function') renderBellUI(false);
}

// 新增／修改／刪除訓練或科技隊列後，同步刷新未確認（⏳ 待確認）的推薦時段（空格唔計算）
function syncUnconfirmedJobAfterQueueChange(accId, type) {
    const timeKey = type === 'soldier' ? 'soldierJobTime' : 'techJobTime';
    const dateKey = type === 'soldier' ? 'soldierJobDate' : 'techJobDate';
    const confKey = type === 'soldier' ? 'soldierJobConfirmed' : 'techJobConfirmed';
    const manualKey = type === 'soldier' ? 'soldierJobManual' : 'techJobManual';
    const cat = type === 'soldier' ? 'soldiers' : 'tech';
    const now = getAccurateNow();

    if (!store[accId]) return;
    if (store[accId][confKey] || isJobInCooldown(accId, type, now) || isInActiveHalfHourWindow(store[accId][dateKey], now)) {
        return;
    }

    const activeEnd = getLatestActiveCategoryEndDate(accId, cat, now);
    if (activeEnd) {
        autoSyncJobFromTimer(accId, type, activeEnd, true);
    } else if (!store[accId][manualKey]) {
        store[accId][timeKey] = '';
        store[accId][dateKey] = null;
        store[accId][confKey] = false;
    }
}

function applyJobTimeDirect(accId, type, targetDate, confirmed) {
    const timeKey = type === 'soldier' ? 'soldierJobTime' : 'techJobTime';
    const dateKey = type === 'soldier' ? 'soldierJobDate' : 'techJobDate';
    const confKey = type === 'soldier' ? 'soldierJobConfirmed' : 'techJobConfirmed';
    const manualKey = type === 'soldier' ? 'soldierJobManual' : 'techJobManual';
    const lastConfKey = type === 'soldier' ? 'soldierLastConfirmedJobMs' : 'techLastConfirmedJobMs';

    store[accId][timeKey] = formatTimeHM(targetDate);
    store[accId][dateKey] = targetDate;
    store[accId][confKey] = !!confirmed;
    store[accId][manualKey] = true;
    if (confirmed && targetDate) {
        store[accId][lastConfKey] = targetDate.getTime();
    }

    // 必須先儲存主狀態，避免後續清理待辦子節點時觸發 Firebase 舊快照蓋返轉頭
    saveState();

    if (confirmed) {
        autoResolveJobCooldownTodos(accId, type);
    }

    if (typeof renderGrid === 'function') renderGrid();
    if (typeof updateTimeline === 'function') updateTimeline(true);
    if (typeof renderBellUI === 'function') renderBellUI(false);
}

function setJobTime(accId, type, timeStr, confirmed = false, onSuccess = null, exactDate = null) {
    isJobSelectActive = false;
    const timeKey = type === 'soldier' ? 'soldierJobTime' : 'techJobTime';
    const dateKey = type === 'soldier' ? 'soldierJobDate' : 'techJobDate';
    const confKey = type === 'soldier' ? 'soldierJobConfirmed' : 'techJobConfirmed';
    const manualKey = type === 'soldier' ? 'soldierJobManual' : 'techJobManual';

    if (store[accId] && store[accId][confKey] && !confirmed) {
        if (typeof renderGrid === 'function') renderGrid();
        if (typeof updateTimeline === 'function') updateTimeline(true);
        return;
    }

    if (!timeStr) {
        store[accId][timeKey] = '';
        store[accId][dateKey] = null;
        store[accId][confKey] = false;
        store[accId][manualKey] = false;
        saveState();
        if (typeof renderGrid === 'function') renderGrid();
        if (typeof updateTimeline === 'function') updateTimeline(true);
        if (typeof renderBellUI === 'function') renderBellUI(false);
        if (typeof onSuccess === 'function') onSuccess();
        return;
    }

    let d = null;
    if (exactDate && !isNaN(exactDate.getTime()) && formatTimeHM(exactDate) === timeStr) {
        d = new Date(exactDate.getTime());
    } else {
        const [h, m] = timeStr.split(':').map(Number);
        d = getAccurateNow();
        d.setHours(h, m, 0, 0);
        const graceMs = confirmed ? 0 : 10 * 60 * 1000;
        if (d.getTime() <= getAccurateNow().getTime() - graceMs) {
            d.setDate(d.getDate() + 1);
        }
    }

    const conflicts = findSameJobCrossAccountConflicts(accId, type, d);
    if (conflicts.length > 0) {
        openJobConflictModal({
            accId,
            type,
            targetDate: d,
            conflicts,
            onProceed: () => {
                applyJobTimeDirect(accId, type, d, confirmed);
                if (typeof onSuccess === 'function') onSuccess();
            }
        });
        return;
    }

    applyJobTimeDirect(accId, type, d, confirmed);
    if (typeof onSuccess === 'function') onSuccess();
}

function shiftJobTime(accId, type, deltaMinutes) {
    const dateKey = type === 'soldier' ? 'soldierJobDate' : 'techJobDate';
    const confKey = type === 'soldier' ? 'soldierJobConfirmed' : 'techJobConfirmed';

    if (store[accId] && store[accId][confKey]) {
        return;
    }

    let base = store[accId][dateKey];
    if (!base || isNaN(base.getTime())) {
        base = getRecommendedJobSlotFromDate(getAccurateNow());
    }
    const shifted = new Date(base.getTime() + deltaMinutes * 60 * 1000);

    const conflicts = findSameJobCrossAccountConflicts(accId, type, shifted);
    if (conflicts.length > 0) {
        openJobConflictModal({
            accId,
            type,
            targetDate: shifted,
            conflicts,
            onProceed: () => applyJobTimeDirect(accId, type, shifted, false)
        });
        return;
    }

    applyJobTimeDirect(accId, type, shifted, false);
}

function toggleJobConfirm(accId, type) {
    const confKey = type === 'soldier' ? 'soldierJobConfirmed' : 'techJobConfirmed';
    const dateKey = type === 'soldier' ? 'soldierJobDate' : 'techJobDate';
    const manualKey = type === 'soldier' ? 'soldierJobManual' : 'techJobManual';
    const lastConfKey = type === 'soldier' ? 'soldierLastConfirmedJobMs' : 'techLastConfirmedJobMs';

    const jDate = store[accId][dateKey];
    if (!jDate) {
        alert('請先選擇職位預約時間！');
        return;
    }
    const now = getAccurateNow();
    if (isJobInCooldown(accId, type, now)) {
        alert('同一職位目前仍在 10 分鐘冷卻中，冷卻結束後才能重新申請！');
        return;
    }

    const wasConfirmed = !!store[accId][confKey];
    if (wasConfirmed) {
        store[accId][confKey] = false;
        store[accId][manualKey] = false;
        store[accId][lastConfKey] = null;
        const cat = type === 'soldier' ? 'soldiers' : 'tech';
        const activeEndDate = getLatestActiveCategoryEndDate(accId, cat, now);
        if (activeEndDate) {
            autoSyncJobFromTimer(accId, type, activeEndDate, true);
        }
        saveState();
        if (typeof renderGrid === 'function') renderGrid();
        if (typeof updateTimeline === 'function') updateTimeline(true);
        if (typeof renderBellUI === 'function') renderBellUI(false);
        return;
    }

    if (jDate.getTime() <= now.getTime()) {
        alert('此預約時段已過期解鎖，請先選擇新的未來時段！');
        return;
    }

    const conflicts = findSameJobCrossAccountConflicts(accId, type, jDate);
    if (conflicts.length > 0) {
        openJobConflictModal({
            accId,
            type,
            targetDate: jDate,
            conflicts,
            onProceed: () => {
                store[accId][confKey] = true;
                store[accId][lastConfKey] = jDate.getTime();
                saveState();
                autoResolveJobCooldownTodos(accId, type);
                if (typeof renderGrid === 'function') renderGrid();
                if (typeof updateTimeline === 'function') updateTimeline(true);
                if (typeof renderBellUI === 'function') renderBellUI(false);
            }
        });
        return;
    }

    store[accId][confKey] = true;
    store[accId][lastConfKey] = jDate.getTime();
    saveState();
    autoResolveJobCooldownTodos(accId, type);
    if (typeof renderGrid === 'function') renderGrid();
    if (typeof updateTimeline === 'function') updateTimeline(true);
    if (typeof renderBellUI === 'function') renderBellUI(false);
}

function handleConflictPillClick(accId, type) {
    const dateKey = type === 'soldier' ? 'soldierJobDate' : 'techJobDate';
    const confKey = type === 'soldier' ? 'soldierJobConfirmed' : 'techJobConfirmed';
    const lastConfKey = type === 'soldier' ? 'soldierLastConfirmedJobMs' : 'techLastConfirmedJobMs';
    const jDate = store[accId][dateKey];
    if (!jDate) return;

    const conflicts = findSameJobCrossAccountConflicts(accId, type, jDate);
    if (conflicts.length === 0) {
        toggleJobConfirm(accId, type);
        return;
    }

    openJobConflictModal({
        accId,
        type,
        targetDate: jDate,
        conflicts,
        onProceed: () => {
            store[accId][confKey] = true;
            store[accId][lastConfKey] = jDate.getTime();
            saveState();
            autoResolveJobCooldownTodos(accId, type);
            if (typeof renderGrid === 'function') renderGrid();
            if (typeof updateTimeline === 'function') updateTimeline(true);
            if (typeof renderBellUI === 'function') renderBellUI(false);
        }
    });
}

// 14:10 解鎖保留 14:00 顯示「已解鎖」；過埋 14:30 先結算刷新（無隊列則轉「無預約」）
function unlockExpiredJobsIfNeeded(now = getAccurateNow()) {
    const nowMs = now.getTime();
    let changed = false;

    accounts.forEach(acc => {
        ['soldier', 'tech'].forEach(type => {
            const timeKey = type === 'soldier' ? 'soldierJobTime' : 'techJobTime';
            const dateKey = type === 'soldier' ? 'soldierJobDate' : 'techJobDate';
            const confKey = type === 'soldier' ? 'soldierJobConfirmed' : 'techJobConfirmed';
            const manualKey = type === 'soldier' ? 'soldierJobManual' : 'techJobManual';
            const cat = type === 'soldier' ? 'soldiers' : 'tech';

            const jDate = store[acc.id][dateKey];
            const jConf = !!store[acc.id][confKey];
            if (!jDate || isNaN(jDate.getTime())) return;

            const elapsedMs = nowMs - jDate.getTime();

            // 14:10 ～ 14:30：冷卻結束即刻解除鎖定，但保留 14:00 顯示「已解鎖」唔自動刷新
            if (jConf && elapsedMs >= 10 * 60 * 1000 && elapsedMs < 30 * 60 * 1000) {
                store[acc.id][confKey] = false;
                store[acc.id][manualKey] = false;
                changed = true;
            }

            // 14:30 之後（過埋現時約嘅 30 分鐘時段才結算）
            if (elapsedMs >= 30 * 60 * 1000) {
                if (store[acc.id][confKey]) {
                    store[acc.id][confKey] = false;
                    changed = true;
                }
                if (store[acc.id][manualKey]) {
                    store[acc.id][manualKey] = false;
                    changed = true;
                }
                const activeEnd = getLatestActiveCategoryEndDate(acc.id, cat, now);
                if (activeEnd) {
                    autoSyncJobFromTimer(acc.id, type, activeEnd, true);
                    changed = true;
                } else if (store[acc.id][timeKey] || store[acc.id][dateKey]) {
                    store[acc.id][timeKey] = '';
                    store[acc.id][dateKey] = null;
                    changed = true;
                }
            }
        });
    });

    return changed;
}

function normalizeAllJobsConsistency() {
    accounts.forEach(acc => {
        ['soldier', 'tech'].forEach(type => {
            const timeKey = type === 'soldier' ? 'soldierJobTime' : 'techJobTime';
            const dateKey = type === 'soldier' ? 'soldierJobDate' : 'techJobDate';
            const confKey = type === 'soldier' ? 'soldierJobConfirmed' : 'techJobConfirmed';
            const manualKey = type === 'soldier' ? 'soldierJobManual' : 'techJobManual';

            const jDate = store[acc.id][dateKey];
            const jTime = store[acc.id][timeKey];

            if (jDate && !isNaN(jDate.getTime())) {
                store[acc.id][timeKey] = formatTimeHM(jDate);
            } else if (jTime) {
                const [h, m] = jTime.split(':').map(Number);
                if (!isNaN(h) && !isNaN(m)) {
                    const d = getAccurateNow();
                    d.setHours(h, m, 0, 0);
                    if (d < getAccurateNow()) d.setDate(d.getDate() + 1);
                    store[acc.id][dateKey] = d;
                } else {
                    store[acc.id][timeKey] = '';
                    store[acc.id][dateKey] = null;
                    store[acc.id][confKey] = false;
                    store[acc.id][manualKey] = false;
                }
            } else {
                store[acc.id][timeKey] = '';
                store[acc.id][dateKey] = null;
                store[acc.id][confKey] = false;
                store[acc.id][manualKey] = false;
            }
        });
    });

    unlockExpiredJobsIfNeeded(getAccurateNow());
}

function formatJobCountdownShort(ms) {
    if (ms <= 0) return '00:00';
    const totalSec = Math.floor(ms / 1000);
    const d = Math.floor(totalSec / 86400);
    const h = Math.floor((totalSec % 86400) / 3600);
    const m = Math.floor((totalSec % 3600) / 60);
    const s = totalSec % 60;
    if (d > 0) {
        return `${d}天 ${formatPad(h)}:${formatPad(m)}:${formatPad(s)}`;
    }
    if (h > 0) {
        return `${formatPad(h)}:${formatPad(m)}:${formatPad(s)}`;
    }
    return `${formatPad(m)}:${formatPad(s)}`;
}

function buildFrontQueueFlowerHtml(accId, type, jTime) {
    const hints = getActiveJobQueueHints(accId, type);
    if (hints.length === 0) {
        return `<span class="job-q-empty">${jTime ? '手動預約時段' : '尚未有進行中佇列'}</span>`;
    }
    return `<span class="job-q-list">${hints.map(h =>
        `<span class="job-q-item"><span class="flower-seq-badge mini">${h.queueNum}</span><span class="job-q-time">${h.endHM}</span></span>`
    ).join('')}</span>`;
}

function formatMonthDayOnly(dateObj) {
    if (!dateObj || isNaN(dateObj.getTime())) return '';
    return `${formatPad(dateObj.getMonth() + 1)}/${formatPad(dateObj.getDate())}`;
}

function renderJobSummaryBox(accId) {
    const s = store[accId];
    const now = getAccurateNow();

    const buildCard = (label, type) => {
        const jTime = (type === 'soldier' ? s.soldierJobTime : s.techJobTime) || '';
        const jDate = type === 'soldier' ? s.soldierJobDate : s.techJobDate;
        const jConf = type === 'soldier' ? s.soldierJobConfirmed : s.techJobConfirmed;
        const inCooldown = isJobInCooldown(accId, type, now);
        const isLocked = !!jConf && !inCooldown;
        const conflicts = jDate ? findSameJobCrossAccountConflicts(accId, type, jDate) : [];
        const hasConflict = conflicts.length > 0;

        let dueBorderClass = '';
        let pillHtml = `<span class="status-pill none">未預約</span>`;
        let dateBadgeText = '尚未設定';
        const queueHtml = buildFrontQueueFlowerHtml(accId, type, jTime);
        let bottomLeftHtml = queueHtml;
        let hintConflictClass = '';

        if (jDate && !isNaN(jDate.getTime())) {
            const diffMs = jDate.getTime() - now.getTime();
            dueBorderClass = (diffMs > 0 || inCooldown) ? getDueBorderClass(jDate) : '';
            dateBadgeText = `${getDayTagHtml(jDate)}${formatMonthDayOnly(jDate)}`;
            const hasQueueHints = getActiveJobQueueHints(accId, type).length > 0;

            if (inCooldown) {
                const cdRemainMin = Math.max(1, Math.ceil((10 * 60 * 1000 - (now.getTime() - jDate.getTime())) / 60000));
                pillHtml = `<span class="status-pill cooldown">⏳ 冷卻剩 ${cdRemainMin} 分</span>`;
                bottomLeftHtml = hasQueueHints
                    ? `<span class="job-hl-countdown cooldown">冷卻中</span><span class="job-pipe">｜</span>${queueHtml}`
                    : `同職位冷卻中（不可重申）`;
            } else if (diffMs > 0) {
                if (jConf) {
                    const cdSpan = `<span class="job-hl-countdown" id="front_job_cd_${accId}_${type}">${formatJobCountdownShort(diffMs)}</span>`;
                    pillHtml = `<button type="button" class="status-pill confirmed clickable" title="點擊解除鎖定後才能修改時間" onclick="toggleJobConfirm('${accId}','${type}')">✔ 已確認</button>`;
                    bottomLeftHtml = `${cdSpan}<span class="job-pipe">｜</span>${queueHtml}`;
                } else if (hasConflict) {
                    const whoText = formatConflictNamesChinese(conflicts);
                    pillHtml = `<button type="button" class="status-pill conflict clickable" title="點擊處理相撞時段" onclick="handleConflictPillClick('${accId}','${type}')">⚠️ 相撞了</button>`;
                    bottomLeftHtml = `<span class="job-conflict-inline">⚠️ 與 ${whoText} 相撞</span>`;
                    hintConflictClass = 'conflict-warn';
                } else {
                    pillHtml = `<button type="button" class="status-pill pending clickable" title="點擊直接確認並鎖定預約" onclick="toggleJobConfirm('${accId}','${type}')">⏳ 待確認</button>`;
                    bottomLeftHtml = queueHtml;
                }
            } else {
                pillHtml = `<span class="status-pill none">已解鎖</span>`;
                bottomLeftHtml = queueHtml;
            }
        }

        const rightSlotHtml = inCooldown
            ? `<span class="job-front-slot-placeholder">🔒 ${jTime || '--:--'}</span>`
            : `<select class="job-front-select"
                    ${isLocked ? 'disabled title="已確認鎖定中，請先點擊下方「✔ 已確認」解除鎖定後再修改"' : ''}
                    onfocus="isJobSelectActive=true"
                    onmousedown="isJobSelectActive=true"
                    onblur="isJobSelectActive=false"
                    onchange="setJobTime('${accId}','${type}',this.value,false)">
                    ${generateJobOptions(jTime, '無預約', accId, type)}
               </select>`;

        return `
            <div class="job-status-card ${dueBorderClass} ${hasConflict ? 'job-conflict-border' : ''}">
                <div class="job-status-top-row">
                    <div class="job-status-title-line">${label}：${dateBadgeText}</div>
                    ${rightSlotHtml}
                </div>
                <div class="job-status-bottom-row">
                    <span class="job-front-hint ${hintConflictClass}">${bottomLeftHtml}</span>
                    <div class="job-status-right">
                        ${pillHtml}
                    </div>
                </div>
            </div>
        `;
    };

    return `
        <div class="job-section">
            <div class="job-section-header">
                <span class="job-section-title">🏛️ 職位預約狀態</span>
                <button class="btn-goto-timeline" onclick="openTimelineView()">管理預約 →</button>
            </div>
            ${buildCard('⚔️ 士兵職位', 'soldier')}
            ${buildCard('🔬 科技職位', 'tech')}
        </div>
    `;
}
