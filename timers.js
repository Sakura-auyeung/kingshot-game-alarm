// ==========================================
// TIMERS.JS：計時器輸入、主畫面渲染、時間線渲染、分頁切換與啟動
// ==========================================

function onTimerInputFocus(inputEl) {
    if (timerBlurUnlockHandle) {
        clearTimeout(timerBlurUnlockHandle);
        timerBlurUnlockHandle = null;
    }
    isTimerInputEditing = true;
    requestAnimationFrame(() => {
        if (document.activeElement === inputEl) {
            inputEl.select();
        }
    });
}

function onTimerInputBlur(inputEl, accId, category, id, field) {
    updateInputVal(accId, category, id, field, inputEl.value, false);
    const item = store[accId]?.[category]?.find(it => it.id === id);
    if (item) {
        inputEl.value = (field === 'd') ? String(item.d) : formatPad(item[field]);
    }
    if (timerBlurUnlockHandle) clearTimeout(timerBlurUnlockHandle);
    timerBlurUnlockHandle = setTimeout(() => {
        const activeEl = document.activeElement;
        const stillInTimer = activeEl && activeEl.classList && activeEl.classList.contains('time-input');
        if (!stillInTimer) {
            isTimerInputEditing = false;
            saveState();
        }
    }, 120);
}

function addTimerItem(accId, category) {
    isTimerInputEditing = false;
    const newItem = {
        id: nextId++,
        d: 0,
        h: category === 'sunlight' ? 8 : 0,
        m: category === 'master' ? 10 : 0,
        endTime: null
    };
    store[accId][category].push(newItem);
    renderGrid();
    updateTimeline(true);
    saveState();
}

function deleteTimerItem(accId, category, id) {
    isTimerInputEditing = false;
    if (store[accId][category].length <= 1) {
        store[accId][category][0].endTime = null;
        store[accId][category][0].d = 0;
        store[accId][category][0].h = 0;
        store[accId][category][0].m = 0;
    } else {
        store[accId][category] = store[accId][category].filter(it => it.id !== id);
    }
    renderGrid();
    updateTimeline(true);
    saveState();
}

function updateInputVal(accId, category, id, field, val, shouldSaveNow = false) {
    const item = store[accId][category].find(it => it.id === id);
    if (!item) return;
    let num = Math.max(0, parseInt(val, 10) || 0);
    if (field === 'h' && num > 23) num = 23;
    if (field === 'm' && num > 59) num = 59;
    item[field] = num;
    if (shouldSaveNow) saveState();
}

function handleTimerInput(event, inputEl, accId, category, id, field, nextIdStr) {
    isTimerInputEditing = true;
    let clean = inputEl.value.replace(/\D/g, '').slice(0, 2);
    if (field === 'h' && Number(clean) > 23) clean = '23';
    if (field === 'm' && Number(clean) > 59) clean = '59';
    if (inputEl.value !== clean) {
        inputEl.value = clean;
    }
    updateInputVal(accId, category, id, field, clean, false);

    if (clean.length >= 2 && nextIdStr) {
        const nextEl = document.getElementById(nextIdStr);
        if (nextEl) {
            nextEl.focus();
            nextEl.select();
        }
    }
}

function handleTimerArrowNav(event, prevIdStr, nextIdStr, accId, category, id, field) {
    if (event.key === 'ArrowLeft') {
        event.preventDefault();
        isTimerInputEditing = true;
        if (prevIdStr) {
            const prevEl = document.getElementById(prevIdStr);
            if (prevEl) {
                prevEl.focus();
                prevEl.select();
            }
        }
    } else if (event.key === 'ArrowRight') {
        event.preventDefault();
        isTimerInputEditing = true;
        if (nextIdStr) {
            const nextEl = document.getElementById(nextIdStr);
            if (nextEl) {
                nextEl.focus();
                nextEl.select();
            }
        } else {
            event.target.blur();
        }
    } else if (event.key === 'Enter') {
        event.preventDefault();
        isTimerInputEditing = false;
        startTimer(accId, category, id);
    }
}

function startTimer(accId, category, id) {
    isTimerInputEditing = false;
    ensureAudioContextUnlocked();
    const item = store[accId][category].find(it => it.id === id);
    if (!item) return;

    const totalMs = ((item.d * 24 + item.h) * 60 + item.m) * 60 * 1000;
    if (totalMs <= 0) {
        alert('請先輸入倒數時間！');
        return;
    }

    const endDate = new Date(getAccurateNow().getTime() + totalMs);
    item.endTime = endDate;

    if (category === 'soldiers' && typeof autoSyncJobFromTimer === 'function') {
        autoSyncJobFromTimer(accId, 'soldier', endDate);
    }
    if (category === 'tech' && typeof autoSyncJobFromTimer === 'function') {
        autoSyncJobFromTimer(accId, 'tech', endDate);
    }

    renderGrid();
    updateTimeline(true);
    saveState();
}

function startPresetTimer(accId, category, id, d, h, m) {
    isTimerInputEditing = false;
    const item =
