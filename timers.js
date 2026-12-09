// ==========================================
// TIMERS.JS：計時器輸入、主畫面渲染、時間線、路線 A/B/C 通知分流、分頁切換與啟動
// ==========================================

function formatTimerNum(n) {
    return formatPad(n);
}

function toHalfWidthDigits(str) {
    return String(str || '').replace(/[０-９]/g, ch => String.fromCharCode(ch.charCodeAt(0) - 0xFEE0));
}

function onTimerInputFocus(accId, cat, id, field, inputEl) {
    isTimerInputEditing = true;
    lastEditingTimerKey = { accId, cat, id };
    if (timerBlurUnlockHandle) {
        clearTimeout(timerBlurUnlockHandle);
        timerBlurUnlockHandle = null;
    }
    if (inputEl) {
        const initVal = inputEl.value;
        inputEl.dataset.focusInitVal = initVal;
        inputEl.dataset.justFocused = '1';
        inputEl.select();
        requestAnimationFrame(() => {
            if (document.activeElement === inputEl && inputEl.value === initVal) {
                inputEl.select();
            }
        });
    }
}

function onTimerInputMouseUp(event, inputEl) {
    if (inputEl && inputEl.dataset.justFocused === '1') {
        delete inputEl.dataset.justFocused;
        event.preventDefault();
    }
}

function onTimerInputBlur() {
    if (timerBlurUnlockHandle) clearTimeout(timerBlurUnlockHandle);
    timerBlurUnlockHandle = setTimeout(() => {
        const activeEl = document.activeElement;
        if (!activeEl || !activeEl.classList || !activeEl.classList.contains('time-input')) {
            isTimerInputEditing = false;
            lastEditingTimerKey = null;
        }
    }, 150);
}

function handleTimerNumInput(event, accId, cat, id, field, inputEl, nextField) {
    isTimerInputEditing = true;
    lastEditingTimerKey = { accId, cat, id };
    if (inputEl) delete inputEl.dataset.justFocused;

    const hw = toHalfWidthDigits(inputEl.value);
    let clean = hw.replace(/\D/g, '').slice(0, 2);
    if (field === 'h' && Number(clean) > 23) clean = '23';
    if (field === 'm' && Number(clean) > 59) clean = '59';
    if (inputEl.value !== clean) inputEl.value = clean;

    const list = store[accId]?.[cat];
    const item = Array.isArray(list) ? list.find(it => it.id === id) : null;
    if (item) {
        item[field] = Math.max(0, parseInt(clean, 10) || 0);
    }

    if (nextField && clean.length >= 2 && (!event || !['Tab', 'Shift', 'ArrowLeft', 'ArrowRight', 'Backspace', 'Delete', 'Enter'].includes(event.key))) {
        const nextEl = document.getElementById(`in_${nextField}_${accId}_${cat}_${id}`);
        if (nextEl) {
            nextEl.focus();
            nextEl.select();
        }
    }
}

function handleTimerKeyDown(event, accId, cat, id, field) {
    const prevMap = { h: 'd', m: 'h' };
    const nextMap = { d: 'h', h: 'm' };

    if (event.key === 'ArrowLeft' && prevMap[field]) {
        event.preventDefault();
        isTimerInputEditing = true;
        lastEditingTimerKey = { accId, cat, id };
        const prevEl = document.getElementById(`in_${prevMap[field]}_${accId}_${cat}_${id}`);
        if (prevEl) { prevEl.focus(); prevEl.select(); }
    } else if (event.key === 'ArrowRight' && nextMap[field]) {
        event.preventDefault();
        isTimerInputEditing = true;
        lastEditingTimerKey = { accId, cat, id };
        const nextEl = document.getElementById(`in_${nextMap[field]}_${accId}_${cat}_${id}`);
        if (nextEl) { nextEl.focus(); nextEl.select(); }
    } else if (event.key === 'Enter') {
        event.preventDefault();
        isTimerInputEditing = false;
        lastEditingTimerKey = null;
        startTimer(accId, cat, id);
    }
}

function applyPresetTimer(accId, cat, id, d, h, m) {
    const list = store[accId]?.[cat];
    const item = Array.isArray(list) ? list.find(it => it.id === id) : null;
    if (!item) return;
    item.d = d;
    item.h = h;
    item.m = m;
    startTimer(accId, cat, id, { fromPreset: true });
}

function startTimer(accId, cat, id, options = {}) {
    if (typeof holdCloudSyncBriefly === 'function') {
        holdCloudSyncBriefly(2000);
    }
    if (typeof ensureAudioContextUnlocked === 'function') {
        ensureAudioContextUnlocked();
    }
    const list = store[accId]?.[cat];
    if (!Array.isArray(list)) return { started: false, resolvedCooldownEvent: null };
    const item = list.find(it => it.id === id);
    if (!item) return { started: false, resolvedCooldownEvent: null };

    const dEl = document.getElementById(`in_d_${accId}_${cat}_${id}`);
    const hEl = document.getElementById(`in_h_${accId}_${cat}_${id}`);
    const mEl = document.getElementById(`in_m_${accId}_${cat}_${id}`);

    if (!options.fromPreset && !options.fromTodo && (dEl || hEl || mEl)) {
        const parseDomNum = (el, maxVal) => {
            if (!el) return 0;
            const hw = toHalfWidthDigits(el.value);
            let n = Math.max(0, parseInt(hw.replace(/\D/g, ''), 10) || 0);
            if (maxVal !== null && n > maxVal) n = maxVal;
            return n;
        };
        item.d = parseDomNum(dEl, 99);
        item.h = parseDomNum(hEl, 23);
        item.m = parseDomNum(mEl, 59);
    }

    const totalMs = (((Number(item.d) || 0) * 24 + (Number(item.h) || 0)) * 60 + (Number(item.m) || 0)) * 60 * 1000;
    if (totalMs <= 0) {
        alert('請先輸入大於 0 的倒數時間！');
        return { started: false, resolvedCooldownEvent: null };
    }

    const now = getAccurateNow();
    const nowMs = now.getTime();
    const endDate = new Date(nowMs + totalMs);
    item.endTime = endDate;
    item.startedAt = nowMs;

    if (cat === 'soldiers' && typeof autoSyncJobFromTimer === 'function') {
        autoSyncJobFromTimer(accId, 'soldier', endDate);
    } else if (cat === 'tech' && typeof autoSyncJobFromTimer === 'function') {
        autoSyncJobFromTimer(accId, 'tech', endDate);
    }

    if (typeof autoResolveTodosForAction === 'function') {
        const resolveCats = cat === 'soldiers'
            ? ['soldiers', 'job_soldier']
            : (cat === 'tech' ? ['tech', 'job_tech'] : [cat]);
        autoResolveTodosForAction(accId, resolveCats, item.id);
    }

    let resolvedCooldownEvent = null;
    if (!options.skipCooldownResolve) {
        if (typeof resolveCooldownPendingAfterTimerStart === 'function') {
            resolvedCooldownEvent = resolveCooldownPendingAfterTimerStart(accId, cat);
        }
        // 路線 B 延遲處理／路線 C：冷卻早於訓練結束，打完新一輪時間後即時接去第 2 步約職位
        if (!resolvedCooldownEvent && (cat === 'soldiers' || cat === 'tech')) {
            const type = cat === 'soldiers' ? 'soldier' : 'tech';
            const lastConfKey = type === 'soldier' ? 'soldierLastConfirmedJobMs' : 'techLastConfirmedJobMs';
            const lastConfMs = store[accId] ? store[accId][lastConfKey] : null;
            if (lastConfMs && nowMs >= lastConfMs + 10 * 60 * 1000 && nowMs - lastConfMs < 24 * 3600 * 1000) {
                if (typeof evaluateCooldownEndAction === 'function') {
                    const evalRes = evaluateCooldownEndAction(accId, type, now, null);
                    if (evalRes.mode === 'alert') {
                        store[accId][lastConfKey] = null;
                        const cdKey = `cooldown_${accId}_${type}_${lastConfMs}`;
                        resolvedCooldownEvent = typeof buildCooldownEventPayload === 'function'
                            ? buildCooldownEventPayload(accId, type, cdKey, nowMs)
                            : null;
                        if (resolvedCooldownEvent && typeof pushNotificationEvent === 'function') {
                            pushNotificationEvent(resolvedCooldownEvent, false);
                        }
                    } else if (evalRes.mode === 'defer' && typeof setCooldownPending === 'function') {
                        store[accId][lastConfKey] = null;
                        setCooldownPending(accId, type, {
                            cdKey: `cooldown_${accId}_${type}_${lastConfMs}`,
                            jobMs: lastConfMs,
                            deferUntilMs: evalRes.deferUntilMs
                        });
                    } else if (evalRes.mode === 'skip') {
                        store[accId][lastConfKey] = null;
                    }
                }
            }
        }
    }

    isTimerInputEditing = false;
    lastEditingTimerKey = null;

    if (typeof renderGrid === 'function') renderGrid();
    if (typeof updateTimeline === 'function') updateTimeline(true);
    if (typeof renderBellUI === 'function') renderBellUI(false);
    saveState();

    if (!options.fromTodo && resolvedCooldownEvent && typeof openQuickNotifModal === 'function') {
        setTimeout(() => {
            openQuickNotifModal(resolvedCooldownEvent, '✅ 已開新一輪！推薦預約');
        }, 80);
    }

    return { started: true, item, resolvedCooldownEvent };
}

function stopTimer(accId, cat, id) {
    isTimerInputEditing = false;
    lastEditingTimerKey = null;
    const list = store[accId]?.[cat];
    if (!Array.isArray(list)) return;
    const item = list.find(it => it.id === id);
    if (!item) return;

    item.endTime = null;
    item.startedAt = null;

    if ((cat === 'soldiers' || cat === 'tech') && typeof syncUnconfirmedJobAfterQueueChange === 'function') {
        syncUnconfirmedJobAfterQueueChange(accId, cat === 'soldiers' ? 'soldier' : 'tech');
    }

    if (typeof renderGrid === 'function') renderGrid();
    if (typeof updateTimeline === 'function') updateTimeline(true);
    if (typeof renderBellUI === 'function') renderBellUI(false);
    saveState();
}

function addQueueSlot(accId, cat) {
    isTimerInputEditing = false;
    lastEditingTimerKey = null;
    if (!store[accId]) return;
    if (!Array.isArray(store[accId][cat])) store[accId][cat] = [];
    if (store[accId][cat].length >= 4) {
        alert('每個分類最多支援 4 個同時進行的隊列！');
        return;
    }
    store[accId][cat].push({
        id: nextId++,
        d: 0,
        h: cat === 'sunlight' ? 8 : 0,
        m: cat === 'master' ? 10 : 0,
        endTime: null,
        startedAt: null
    });
    if (typeof renderGrid === 'function') renderGrid();
    if (typeof updateTimeline === 'function') updateTimeline(true);
    saveState();
}

function removeQueueSlot(accId, cat, id) {
    isTimerInputEditing = false;
    lastEditingTimerKey = null;
    const list = store[accId]?.[cat];
    if (!Array.isArray(list)) return;
    if (list.length <= 1) {
        list[0].endTime = null;
        list[0].startedAt = null;
        list[0].d = 0;
        list[0].h = 0;
        list[0].m = 0;
    } else {
        store[accId][cat] = list.filter(it => it.id !== id);
    }

    if ((cat === 'soldiers' || cat === 'tech') && typeof syncUnconfirmedJobAfterQueueChange === 'function') {
        syncUnconfirmedJobAfterQueueChange(accId, cat === 'soldiers' ? 'soldier' : 'tech');
    }

    if (typeof renderGrid === 'function') renderGrid();
    if (typeof updateTimeline === 'function') updateTimeline(true);
    saveState();
}

function updateSunlightToggleBtnUI() {
    const btn = document.getElementById('sunlightToggleBtn');
    if (!btn) return;
    if (showSunlightEvent) {
        btn.classList.add('active');
        btn.innerText = '☀️ 沐光：顯示';
    } else {
        btn.classList.remove('active');
        btn.innerText = '☀️ 沐光：隱藏';
    }
}

function toggleSunlightEvent() {
    showSunlightEvent = !showSunlightEvent;
    updateSunlightToggleBtnUI();
    renderGrid();
    updateTimeline(true);
    saveState();
}

function renderProfileHeader(acc) {
    const p = profiles[acc.id] || {};
    const fallbackFace = typeof getBearFaceFile === 'function' ? getBearFaceFile(acc.id) : './assets/chara_face_1-1.png';
    const avatarSrc = p.avatar || fallbackFace;
    const charaBadge = fallbackFace;
    const crownHtml = acc.isMain ? `<span class="main-crown-badge">👑 主號</span>` : '';
    const allianceHtml = p.alliance ? `<span class="profile-alliance">[${escapeAttr(p.alliance)}]</span>` : '';

    return `
        <div class="profile-card">
            <button type="button" class="btn-edit-profile" title="編輯角色名稱與聯盟" onclick="editAccountQuery('${acc.id}')">✏️</button>
            <div class="profile-avatar-wrap">
                <img class="profile-avatar" src="${escapeAttr(avatarSrc)}" alt="${escapeAttr(p.name || acc.id)}" onerror="this.src='${escapeAttr(charaBadge)}'">
                <img class="avatar-chara-badge" src="${escapeAttr(charaBadge)}" alt="">
            </div>
            <div class="profile-details">
                <div class="profile-name-row">
                    <span class="profile-name">${escapeAttr(p.name || acc.id)}</span>
                    ${crownHtml}
                    ${allianceHtml}
                </div>
                <div class="profile-stats-row">
                    <span class="stat-pill tg">${escapeAttr(p.levelLabel || 'TG')}</span>
                    <span class="stat-pill power">⚔️ ${formatPower(p.power)}</span>
                </div>
            </div>
        </div>
    `;
}

function renderCategorySection(accId, cat, titleLabel) {
    const list = (store[accId] && Array.isArray(store[accId][cat])) ? store[accId][cat] : [];
    const nowMs = getAccurateNow().getTime();
    const canAdd = (cat === 'soldiers' || cat === 'tech') && list.length < 4;

    const rowsHtml = list.map((item, idx) => {
        const isRunning = !!(item.endTime && !isNaN(item.endTime.getTime()) && item.endTime.getTime() > nowMs);
        const seqBadge = list.length > 1 ? `<span class="flower-seq-badge">${idx + 1}</span>` : '';

        if (isRunning) {
            const remainMs = item.endTime.getTime() - nowMs;
            const dueClass = typeof getDueBorderClass === 'function' ? getDueBorderClass(item.endTime) : '';
            const dayTag = typeof getDayTagHtml === 'function' ? getDayTagHtml(item.endTime) : '';
            const endHM = formatTimeHM(item.endTime);

            return `
                <div class="timer-row running ${dueClass}">
                    <div class="timer-running-left">
                        ${seqBadge}
                        <span class="timer-countdown" id="cd_${accId}_${cat}_${item.id}">${formatCountdown(remainMs)}</span>
                        <span class="timer-endtime">${dayTag}${endHM}</span>
                    </div>
                    <button type="button" class="btn-timer-stop" title="停止計時" onclick="stopTimer('${accId}','${cat}',${item.id})">■</button>
                </div>
            `;
        }

        let presetRowHtml = '';
        if (cat === 'master') {
            presetRowHtml = `
                <div class="timer-presets">
                    <button type="button" onclick="applyPresetTimer('${accId}','${cat}',${item.id},0,0,10)">10m</button>
                    <button type="button" onclick="applyPresetTimer('${accId}','${cat}',${item.id},0,2,0)">2h</button>
                    <button type="button" onclick="applyPresetTimer('${accId}','${cat}',${item.id},0,10,0)">10h</button>
                    <button type="button" onclick="applyPresetTimer('${accId}','${cat}',${item.id},0,23,0)">23h</button>
                    <button type="button" onclick="applyPresetTimer('${accId}','${cat}',${item.id},3,0,0)">3d</button>
                    <button type="button" onclick="applyPresetTimer('${accId}','${cat}',${item.id},5,0,0)">5d</button>
                </div>
            `;
        } else if (cat === 'sunlight') {
            presetRowHtml = `
                <div class="timer-presets">
                    <button type="button" onclick="applyPresetTimer('${accId}','${cat}',${item.id},0,8,0)">8h</button>
                </div>
            `;
        }

        const removeBtnHtml = list.length > 1
            ? `<button type="button" class="btn-timer-del" title="移除此隊列" onclick="removeQueueSlot('${accId}','${cat}',${item.id})">✕</button>`
            : '';

        return `
            <div class="timer-row idle">
                <div class="timer-inputs-wrap">
                    ${seqBadge}
                    <input type="text" inputmode="numeric" class="time-input" id="in_d_${accId}_${cat}_${item.id}" value="${Number(item.d) || 0}" maxlength="2"
                        onfocus="onTimerInputFocus('${accId}','${cat}',${item.id},'d',this)"
                        onmouseup="onTimerInputMouseUp(event,this)"
                        onblur="onTimerInputBlur()"
                        onkeydown="handleTimerKeyDown(event,'${accId}','${cat}',${item.id},'d')"
                        oninput="handleTimerNumInput(event,'${accId}','${cat}',${item.id},'d',this,'h')">
                    <span class="unit">天</span>
                    <input type="text" inputmode="numeric" class="time-input" id="in_h_${accId}_${cat}_${item.id}" value="${formatTimerNum(item.h)}" maxlength="2"
                        onfocus="onTimerInputFocus('${accId}','${cat}',${item.id},'h',this)"
                        onmouseup="onTimerInputMouseUp(event,this)"
                        onblur="onTimerInputBlur()"
                        onkeydown="handleTimerKeyDown(event,'${accId}','${cat}',${item.id},'h')"
                        oninput="handleTimerNumInput(event,'${accId}','${cat}',${item.id},'h',this,'m')">
                    <span class="unit">時</span>
                    <input type="text" inputmode="numeric" class="time-input" id="in_m_${accId}_${cat}_${item.id}" value="${formatTimerNum(item.m)}" maxlength="2"
                        onfocus="onTimerInputFocus('${accId}','${cat}',${item.id},'m',this)"
                        onmouseup="onTimerInputMouseUp(event,this)"
                        onblur="onTimerInputBlur()"
                        onkeydown="handleTimerKeyDown(event,'${accId}','${cat}',${item.id},'m')"
                        oninput="handleTimerNumInput(event,'${accId}','${cat}',${item.id},'m',this,null)">
                    <span class="unit">分</span>
                </div>
                <div class="timer-actions-wrap">
                    <button type="button" class="btn-timer-start" onclick="startTimer('${accId}','${cat}',${item.id})">▶ 開始</button>
                    ${removeBtnHtml}
                </div>
                ${presetRowHtml}
            </div>
        `;
    }).join('');

    return `
        <div class="cat-block">
            <div class="cat-header">
                <span class="cat-title">${titleLabel}</span>
                ${canAdd ? `<button type="button" class="btn-add-queue" title="新增隊列" onclick="addQueueSlot('${accId}','${cat}')">＋</button>` : ''}
            </div>
            ${rowsHtml}
        </div>
    `;
}

function renderGrid() {
    const grid = document.getElementById('gridView') || document.getElementById('accountsGrid');
    if (!grid) return;

    grid.innerHTML = accounts.map(acc => {
        const s = store[acc.id] || {};
        return `
            <div class="account-column ${acc.id}">
                ${renderProfileHeader(acc)}
                ${renderCategorySection(acc.id, 'soldiers', '⚔️ 士兵訓練')}
                ${renderCategorySection(acc.id, 'tech', '🔬 科技研究')}
                ${renderCategorySection(acc.id, 'master', '📖 大師技能')}
                ${showSunlightEvent ? renderCategorySection(acc.id, 'sunlight', '☀️ 沐光之旅') : ''}
                ${typeof renderJobSummaryBox === 'function' ? renderJobSummaryBox(acc.id) : ''}
            </div>
        `;
    }).join('');
}

function toggleShowAllTimelineDays() {
    showAllTimelineDays = !showAllTimelineDays;
    updateTimeline(true);
}

function updateTimeline(force = false) {
    const tlView = document.getElementById('timelineView');
    if (!force && (!tlView || tlView.style.display !== 'block')) return;

    const tasksEl = document.getElementById('timeline_tasks');
    const soldierJobsEl = document.getElementById('timeline_soldier_jobs');
    const techJobsEl = document.getElementById('timeline_tech_jobs');
    if (!tasksEl || !soldierJobsEl || !techJobsEl) return;

    const now = getAccurateNow();
    const allTasks = [];

    accounts.forEach(acc => {
        const s = store[acc.id] || {};
        const cats = [
            { key: 'soldiers', label: '士兵', tagClass: 'tag-soldier' },
            { key: 'tech', label: '科技', tagClass: 'tag-tech' },
            { key: 'master', label: '大師', tagClass: 'tag-master' },
            ...(showSunlightEvent ? [{ key: 'sunlight', label: '沐光', tagClass: 'tag-sunlight' }] : [])
        ];
        cats.forEach(c => {
            (s[c.key] || []).forEach(it => {
                if (it.endTime && it.endTime.getTime() > now.getTime()) {
                    allTasks.push({
                        accId: acc.id,
                        accName: getDisplayAccountName(acc.id),
                        label: c.label,
                        tagClass: c.tagClass,
                        endTime: it.endTime
                    });
                }
            });
        });
    });

    allTasks.sort((a, b) => a.endTime - b.endTime);

    const startToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const limitDate = new Date(startToday.getTime() + 2 * 86400000);
    const visibleTasks = showAllTimelineDays ? allTasks : allTasks.filter(t => t.endTime < limitDate);

    if (visibleTasks.length === 0) {
        tasksEl.innerHTML = `<div style="text-align:center; color:#A38E7D; padding:24px 8px; font-size:14px;">目前沒有進行中的倒數項目</div>`;
    } else {
        let lastDateStr = '';
        tasksEl.innerHTML = visibleTasks.map(t => {
            const dStr = `${t.endTime.getFullYear()}-${t.endTime.getMonth()}-${t.endTime.getDate()}`;
            const divider = (lastDateStr && lastDateStr !== dStr)
                ? `<div class="date-dot-divider"><div class="date-dot-line"></div></div>`
                : '';
            lastDateStr = dStr;

            return `
                ${divider}
                <div class="timeline-item ${t.accId}">
                    <img class="tl-bear-sticker" src="${getBearFaceFile(t.accId)}" alt="">
                    <div class="tl-left-group">
                        <span class="tl-acc-name">${t.accName}</span>
                        <span class="tag ${t.tagClass}">${t.label}</span>
                    </div>
                    <div style="text-align:right; font-size:13px;">
                        <div>${getDayTagHtml(t.endTime)}${formatFullDateTime(t.endTime)}</div>
                        <div style="font-size:12px; opacity:0.85;">${formatCountdown(t.endTime - now)}</div>
                    </div>
                </div>
            `;
        }).join('');
    }

    if (allTasks.length > visibleTasks.length || showAllTimelineDays) {
        tasksEl.innerHTML += `
            <button class="btn-more-tasks" onclick="toggleShowAllTimelineDays()">
                ${showAllTimelineDays ? '收起後天以後項目 ▲' : `顯示全部 (${allTasks.length} 項) ▼`}
            </button>
        `;
    }

    const activeEl = document.activeElement;
    const isSelectFocused = activeEl && activeEl.classList && activeEl.classList.contains('job-time-select');
    if (!force && (isJobSelectActive || isSelectFocused)) {
        accounts.forEach(acc => {
            ['soldier', 'tech'].forEach(type => {
                const dateKey = type === 'soldier' ? 'soldierJobDate' : 'techJobDate';
                const jDate = store[acc.id]?.[dateKey];
                const metaEl = document.getElementById(`tl_job_meta_${acc.id}_${type}`);
                if (metaEl && jDate && !isNaN(jDate.getTime())) {
                    const diff = jDate.getTime() - now.getTime();
                    metaEl.innerHTML = diff > 0
                        ? `${getDayTagHtml(jDate)}${formatFullDateTime(jDate)}（還有 ${formatCountdown(diff)}）`
                        : `${formatFullDateTime(jDate)}（已解鎖）`;
                }
            });
        });
        return;
    }

    const renderJobColumn = (type) => {
        const timeKey = type === 'soldier' ? 'soldierJobTime' : 'techJobTime';
        const dateKey = type === 'soldier' ? 'soldierJobDate' : 'techJobDate';
        const confKey = type === 'soldier' ? 'soldierJobConfirmed' : 'techJobConfirmed';

        return accounts.map(acc => {
            const s = store[acc.id] || {};
            const jTime = s[timeKey] || '';
            const jDate = s[dateKey];
            const jConf = !!s[confKey];
            const accName = getDisplayAccountName(acc.id);
            const inCooldown = typeof isJobInCooldown === 'function' ? isJobInCooldown(acc.id, type, now) : false;
            const isLocked = !!jConf || inCooldown;
            const conflicts = (jDate && typeof findSameJobCrossAccountConflicts === 'function')
                ? findSameJobCrossAccountConflicts(acc.id, type, jDate)
                : [];
            const hasConflict = conflicts.length > 0;
            const isFutureOrCooldown = !!(jDate && !isNaN(jDate.getTime()) && (jDate.getTime() > now.getTime() || inCooldown));
            const dueBorderClass = (isFutureOrCooldown && typeof getDueBorderClass === 'function') ? getDueBorderClass(jDate) : '';

            let metaText = '尚未預約';
            if (jDate && !isNaN(jDate.getTime())) {
                const diff = jDate.getTime() - now.getTime();
                metaText = diff > 0
                    ? `${getDayTagHtml(jDate)}${formatFullDateTime(jDate)}（還有 ${formatCountdown(diff)}）`
                    : `${formatFullDateTime(jDate)}（已解鎖）`;
            }

            let warningHtml = '';
            if (inCooldown) {
                warningHtml = `<div class="job-warning-box">⏳ 同一職位拿到後 10 分鐘冷卻中，暫不可重新申請</div>`;
            } else if (hasConflict && jDate && typeof formatConflictNamesChinese === 'function') {
                const whoText = formatConflictNamesChinese(conflicts);
                warningHtml = `<div class="job-warning-box">⚠️ 與 ${whoText} 同時段相撞</div>`;
            }

            const lockTip = isLocked ? '已確認鎖定中，請先點擊上方「✔ 已確認預約」解除鎖定後再修改' : '';

            return `
                <div class="job-manage-card ${acc.id} ${dueBorderClass} ${hasConflict ? 'job-conflict-border' : ''}">
                    <img class="job-bear-sticker" src="${getBearFaceFile(acc.id)}" alt="">
                    <div class="job-manage-top">
                        <span>${accName}</span>
                        <button class="btn-confirm-job ${jConf ? 'confirmed' : ''}" onclick="toggleJobConfirm('${acc.id}','${type}')">
                            ${jConf ? '✔ 已確認預約' : '⏳ 標記已確認'}
                        </button>
                    </div>
                    <div class="job-manage-controls">
                        <select class="job-time-select"
                            ${isLocked ? `disabled title="${lockTip}"` : ''}
                            onfocus="isJobSelectActive=true"
                            onmousedown="isJobSelectActive=true"
                            onblur="isJobSelectActive=false"
                            onchange="setJobTime('${acc.id}','${type}',this.value,false)">
                            ${typeof generateJobOptions === 'function' ? generateJobOptions(jTime, '無預約', acc.id, type) : ''}
                        </select>
                        <button class="btn-shift" ${isLocked ? `disabled title="${lockTip}"` : ''} onclick="shiftJobTime('${acc.id}','${type}',-30)">-30分</button>
                        <button class="btn-shift" ${isLocked ? `disabled title="${lockTip}"` : ''} onclick="shiftJobTime('${acc.id}','${type}',30)">+30分</button>
                    </div>
                    <div class="job-manage-meta">
                        <span id="tl_job_meta_${acc.id}_${type}">${metaText}</span>
                    </div>
                    ${warningHtml}
                </div>
            `;
        }).join('');
    };

    soldierJobsEl.innerHTML = renderJobColumn('soldier');
    techJobsEl.innerHTML = renderJobColumn('tech');
}

function tickTimers() {
    if (typeof isCloudSyncProtected === 'function' && isCloudSyncProtected()) {
        return;
    }

    const now = getAccurateNow();
    const nowMs = now.getTime();
    let needGridRerender = false;
    let needSave = false;

    const catLabels = {
        soldiers: '⚔️ 士兵訓練',
        tech: '🔬 科技研究',
        master: '📖 大師技能',
        sunlight: '☀️ 沐光之旅'
    };

    const recordKey = (k) => {
        if (typeof markTriggeredKey === 'function') markTriggeredKey(k);
        else triggeredEventKeys.add(k);
    };

    // 1. 檢查各帳號計時器倒數與到點
    accounts.forEach(acc => {
        const s = store[acc.id];
        if (!s) return;
        const accName = getDisplayAccountName(acc.id);

        ['soldiers', 'tech', 'master', 'sunlight'].forEach(cat => {
            const list = s[cat];
            if (!Array.isArray(list)) return;

            list.forEach(item => {
                if (!item.endTime || isNaN(item.endTime.getTime())) return;
                const endMs = item.endTime.getTime();
                const remainMs = endMs - nowMs;

                if (remainMs <= 0) {
                    const evKey = `timer_${acc.id}_${cat}_${item.id}_${endMs}`;
                    item.endTime = null;
                    item.startedAt = null;
                    needGridRerender = true;
                    needSave = true;

                    const isRecentCompletion = (nowMs - endMs) < 4 * 3600 * 1000;
                    if (isRecentCompletion && !triggeredEventKeys.has(evKey)) {
                        recordKey(evKey);

                        // 檢查是否剛好撞正「已確認」職位到點（前後 60 秒內）-> 合併由職位到點通知處理，免雙重響鬧
                        let mergedWithConfirmedJob = false;
                        if (cat === 'soldiers' || cat === 'tech') {
                            const jType = cat === 'soldiers' ? 'soldier' : 'tech';
                            const jConf = s[jType === 'soldier' ? 'soldierJobConfirmed' : 'techJobConfirmed'];
                            const jDate = s[jType === 'soldier' ? 'soldierJobDate' : 'techJobDate'];
                            if (jConf && jDate && Math.abs(jDate.getTime() - endMs) <= 60 * 1000) {
                                mergedWithConfirmedJob = true;
                            }
                        }

                        if (!mergedWithConfirmedJob) {
                            const waitJob = (cat === 'soldiers' || cat === 'tech') && typeof getWaitJobForTimerEnd === 'function'
                                ? getWaitJobForTimerEnd(acc.id, cat, now)
                                : null;

                            if (waitJob) {
                                // 30 分鐘內有已確認職位 -> 響 1 聲輕提示（唔入待辦），等上 Buff 先開練
                                pushNotificationEvent({
                                    id: evKey,
                                    accId: acc.id,
                                    category: 'wait_job',
                                    gentle: true,
                                    title: `⏳ 等緊 ${waitJob.timeStr} 職位｜${accName}`,
                                    message: `[${accName}] ${catLabels[cat]} 已完成！${waitJob.timeStr} 有已確認職位，等上 Buff 先開新一輪`,
                                    timestamp: nowMs,
                                    unread: false
                                }, true);
                            } else {
                                pushNotificationEvent({
                                    id: evKey,
                                    accId: acc.id,
                                    category: cat,
                                    itemId: item.id,
                                    title: '⏰ 遊戲鬧鐘提醒',
                                    message: `[${accName}] ${catLabels[cat]} 已完成！`,
                                    timestamp: nowMs,
                                    unread: true
                                }, true);
                            }
                        }
                    }
                } else {
                    const cdEl = document.getElementById(`cd_${acc.id}_${cat}_${item.id}`);
                    if (cdEl) cdEl.innerText = formatCountdown(remainMs);
                }
            });
        });

        // 2. 檢查已確認職位到點（T+0）與 T+10 冷卻結束
        ['soldier', 'tech'].forEach(jType => {
            const dateKey = jType === 'soldier' ? 'soldierJobDate' : 'techJobDate';
            const confKey = jType === 'soldier' ? 'soldierJobConfirmed' : 'techJobConfirmed';
            const lastConfKey = jType === 'soldier' ? 'soldierLastConfirmedJobMs' : 'techLastConfirmedJobMs';
            const jCat = jType === 'soldier' ? 'soldiers' : 'tech';
            const jLabel = jType === 'soldier' ? '⚔️ 士兵職位' : '🔬 科技職位';

            const jDate = s[dateKey];
            const jConf = !!s[confKey];
            const jMs = (jDate && !isNaN(jDate.getTime())) ? jDate.getTime() : null;

            if (jConf && jMs) {
                const diffMs = jMs - nowMs;
                const frontCdEl = document.getElementById(`front_job_cd_${acc.id}_${jType}`);
                if (frontCdEl && diffMs > 0 && typeof formatJobCountdownShort === 'function') {
                    frontCdEl.innerText = formatJobCountdownShort(diffMs);
                }

                // T+0：職位到點（容許休眠醒來 10 分鐘內補觸發）
                if (diffMs <= 0 && diffMs > -10 * 60 * 1000) {
                    const jobEvKey = `job_${acc.id}_${jType}_${jMs}`;
                    if (!triggeredEventKeys.has(jobEvKey)) {
                        recordKey(jobEvKey);
                        const hasIdle = typeof hasAnyIdleSlotInCategory === 'function'
                            ? hasAnyIdleSlotInCategory(acc.id, jCat)
                            : true;

                        if (hasIdle) {
                            pushNotificationEvent({
                                id: jobEvKey,
                                accId: acc.id,
                                category: `job_${jType}`,
                                gentle: false,
                                title: `🏛️ ${jLabel}已到｜${accName}`,
                                message: `[${accName}] ${jLabel}已到（${formatTimeHM(jDate)}）！請開新一輪`,
                                timestamp: nowMs,
                                unread: true
                            }, true);
                        } else {
                            // 所有隊列都仲倒數緊 -> 響 1 聲輕提示（唔入待辦）
                            pushNotificationEvent({
                                id: jobEvKey,
                                accId: acc.id,
                                category: `job_gentle_${jType}`,
                                gentle: true,
                                title: `🏛️ ${jLabel}已到｜${accName}`,
                                message: `[${accName}] ${jLabel}已到（${formatTimeHM(jDate)}），目前隊列仍在倒數中`,
                                timestamp: nowMs,
                                unread: false
                            }, true);
                        }
                    }
                }
            }

            // T+10：檢查上一個已確認職位是否剛過 10 分鐘冷卻
            const lastConfMs = s[lastConfKey];
            if (lastConfMs) {
                const cdElapsed = nowMs - lastConfMs;
                if (cdElapsed >= 10 * 60 * 1000 && cdElapsed < 35 * 60 * 1000) {
                    const cdKey = `cooldown_${acc.id}_${jType}_${lastConfMs}`;
                    if (!triggeredEventKeys.has(cdKey)) {
                        recordKey(cdKey);
                        if (typeof evaluateCooldownEndAction === 'function') {
                            const evalRes = evaluateCooldownEndAction(acc.id, jType, now, lastConfMs);
                            if (evalRes.mode === 'alert') {
                                s[lastConfKey] = null;
                                needSave = true;
                                if (typeof buildCooldownEventPayload === 'function') {
                                    pushNotificationEvent(buildCooldownEventPayload(acc.id, jType, cdKey, nowMs), true);
                                }
                            } else if (evalRes.mode === 'defer' && typeof setCooldownPending === 'function') {
                                s[lastConfKey] = null;
                                needSave = true;
                                setCooldownPending(acc.id, jType, {
                                    cdKey,
                                    jobMs: lastConfMs,
                                    deferUntilMs: evalRes.deferUntilMs
                                });
                            } else if (evalRes.mode === 'gentle_old_queue') {
                                // 路線 C：冷卻完但舊訓練仲未完 -> 響 1 聲＋唔入待辦，同時記低 pending 等舊訓練完咗開新一輪時自動接去第 2 步
                                if (typeof setCooldownPending === 'function') {
                                    setCooldownPending(acc.id, jType, {
                                        cdKey,
                                        jobMs: lastConfMs,
                                        deferUntilMs: null
                                    });
                                }
                                pushNotificationEvent({
                                    id: `${cdKey}_gentle`,
                                    accId: acc.id,
                                    category: `cooldown_gentle_${jType}`,
                                    gentle: true,
                                    title: `⏳ ${jLabel}冷卻已結束｜${accName}`,
                                    message: `[${accName}] ${jLabel}冷卻已好（舊隊列進行中，完咗再約職位；點擊只關閉）`,
                                    timestamp: nowMs,
                                    unread: false
                                }, true);
                            } else if (evalRes.mode === 'skip' && s[confKey]) {
                                s[lastConfKey] = null;
                                needSave = true;
                            }
                        }
                    }
                }
            }
        });
    });

    // 3. 檢查過期職位解鎖（14:10 解鎖、14:30 結算）
    if (typeof unlockExpiredJobsIfNeeded === 'function' && unlockExpiredJobsIfNeeded(now)) {
        needGridRerender = true;
        needSave = true;
    }

    // 4. 檢查暫緩中的 T+10 預約（踏入 24 小時補彈）
    if (typeof tickCooldownPendingNotifications === 'function') {
        tickCooldownPendingNotifications(now);
    }

    const activeEl = document.activeElement;
    const isFrontSelectFocused = activeEl && activeEl.classList && activeEl.classList.contains('job-front-select');

    if (needGridRerender && !isTimerInputEditing && !isJobSelectActive && !isFrontSelectFocused && typeof renderGrid === 'function') {
        renderGrid();
    }
    if (needSave) {
        if (typeof updateTimeline === 'function') updateTimeline(true);
        saveState(false);
    } else {
        updateTimeline(false);
    }

    if (typeof tickEventAlarms === 'function') {
        tickEventAlarms();
    }
}

document.addEventListener('visibilitychange', () => {
    if (!document.hidden) {
        if (typeof holdCloudSyncBriefly === 'function') {
            holdCloudSyncBriefly(2000);
        }
        setTimeout(() => {
            tickTimers();
        }, 2050);
    }
});

function hideAllMainViews() {
    const grid = document.getElementById('gridView');
    const timeline = document.getElementById('timelineView');
    const eventsView = document.getElementById('eventsView');
    const resView = document.getElementById('resourcesView');
    const gcView = document.getElementById('giftcodeView');
    if (grid) grid.style.display = 'none';
    if (timeline) timeline.style.display = 'none';
    if (eventsView) eventsView.style.display = 'none';
    if (resView) resView.style.display = 'none';
    if (gcView) gcView.style.display = 'none';
}

function toggleNavDropdown(event) {
    if (event) event.stopPropagation();
    if (typeof ensureAudioContextUnlocked === 'function') ensureAudioContextUnlocked();
    const bellDrop = document.getElementById('notifDropdown');
    if (bellDrop) bellDrop.classList.remove('open');

    const navDrop = document.getElementById('navDropdown');
    if (navDrop) navDrop.classList.toggle('open');
}

function selectNavPage(tabName) {
    const navDrop = document.getElementById('navDropdown');
    if (navDrop) navDrop.classList.remove('open');
    switchMainTab(tabName, true);
}

function switchMainTab(tabName, updateUrlHash = true) {
    const grid = document.getElementById('gridView');
    const timeline = document.getElementById('timelineView');
    const eventsView = document.getElementById('eventsView');
    const resView = document.getElementById('resourcesView');
    const gcView = document.getElementById('giftcodeView');
    const timerOnlyBtns = document.getElementById('timerOnlyBtns');
    const resOnlyBtns = document.getElementById('resOnlyBtns');
    const gcOnlyBtns = document.getElementById('giftcodeOnlyBtns');
    const btn = document.getElementById('toggleBtn');
    const pageTitle = document.getElementById('pageMainTitle');
    const navItemAlarm = document.getElementById('navItemAlarm');
    const navItemResources = document.getElementById('navItemResources');
    const navItemGiftcode = document.getElementById('navItemGiftcode');

    hideAllMainViews();

    const isAlarmSection = (tabName === 'grid' || tabName === 'timeline' || tabName === 'events');
    if (timerOnlyBtns) {
        timerOnlyBtns.style.display = isAlarmSection ? 'inline-flex' : 'none';
    }
    if (resOnlyBtns) {
        resOnlyBtns.style.display = (tabName === 'resources') ? 'inline-flex' : 'none';
    }
    if (gcOnlyBtns) {
        gcOnlyBtns.style.display = (tabName === 'giftcode') ? 'inline-flex' : 'none';
    }
    if (navItemAlarm) navItemAlarm.classList.toggle('active', isAlarmSection);
    if (navItemResources) navItemResources.classList.toggle('active', tabName === 'resources');
    if (navItemGiftcode) navItemGiftcode.classList.toggle('active', tabName === 'giftcode');

    if (tabName === 'events') {
        if (eventsView) eventsView.style.display = 'flex';
        if (btn) btn.innerHTML = '<img class="btn-icon-svg" src="./assets/btn_change.svg" alt=""> 切換 3 欄視圖';
        if (pageTitle) pageTitle.innerText = '活動鬧鐘';
        if (typeof renderEventsView === 'function') renderEventsView();
    } else if (tabName === 'timeline') {
        if (timeline) timeline.style.display = 'block';
        if (btn) btn.innerHTML = '<img class="btn-icon-svg" src="./assets/btn_change.svg" alt=""> 切換 3 欄視圖';
        if (pageTitle) pageTitle.innerText = '多帳戶鬧鐘助手';
        updateTimeline(true);
    } else if (tabName === 'resources') {
        if (resView) resView.style.display = 'block';
        if (pageTitle) pageTitle.innerText = '多帳戶資源採集';
        if (typeof renderResourcesGrid === 'function') renderResourcesGrid();
        if (typeof renderMobilizationSection === 'function') renderMobilizationSection();
    } else if (tabName === 'giftcode') {
        if (gcView) gcView.style.display = 'flex';
        if (pageTitle) pageTitle.innerText = '禮包碼 & 聯盟名單';
        if (typeof renderGiftcodeView === 'function') renderGiftcodeView();
    } else {
        tabName = 'grid';
        if (grid) grid.style.display = 'grid';
        if (btn) btn.innerHTML = '<img class="btn-icon-svg" src="./assets/btn_change.svg" alt=""> ⚔️ 活動鬧鐘';
        if (pageTitle) pageTitle.innerText = '多帳戶鬧鐘助手';
    }

    if (updateUrlHash) {
        const nextHash = tabName === 'grid' ? '' : `#${tabName}`;
        if (window.location.hash !== nextHash) {
            history.replaceState(null, '', nextHash || window.location.pathname + window.location.search);
        }
    }
}

function toggleResourcesView() {
    const resView = document.getElementById('resourcesView');
    const isCurrentlyOpen = resView && resView.style.display === 'block';
    switchMainTab(isCurrentlyOpen ? 'grid' : 'resources');
}

function openTimelineView() {
    switchMainTab('timeline');
}

function toggleView() {
    const eventsView = document.getElementById('eventsView');
    const timeline = document.getElementById('timelineView');
    const isSubOpen = (eventsView && eventsView.style.display === 'flex') ||
                      (timeline && timeline.style.display === 'block');
    switchMainTab(isSubOpen ? 'grid' : 'events');
}

function restoreTabFromHash() {
    const hash = (window.location.hash || '').replace('#', '').trim();
    if (hash === 'resources' || hash === 'timeline' || hash === 'giftcode' || hash === 'events') {
        switchMainTab(hash, false);
    } else {
        switchMainTab('grid', false);
    }
}

window.addEventListener('hashchange', restoreTabFromHash);

document.addEventListener('click', (e) => {
    const bellWrapper = document.getElementById('bellWrapper');
    const bellDrop = document.getElementById('notifDropdown');
    if (bellDrop && bellDrop.classList.contains('open') && bellWrapper && !bellWrapper.contains(e.target)) {
        bellDrop.classList.remove('open');
    }

    const navWrapper = document.getElementById('navMenuWrapper');
    const navDrop = document.getElementById('navDropdown');
    if (navDrop && navDrop.classList.contains('open') && navWrapper && !navWrapper.contains(e.target)) {
        navDrop.classList.remove('open');
    }
});

function init() {
    if (typeof setupGlobalAudioUnlock === 'function') setupGlobalAudioUnlock();
    if (typeof startSplashLoader === 'function') startSplashLoader();
    if (typeof updateNotifBadgeUI === 'function') updateNotifBadgeUI();
    if (typeof loadNotifHistory === 'function') loadNotifHistory();
    if (typeof loadCooldownPendingState === 'function') loadCooldownPendingState();
    if (typeof loadLocalBackups === 'function') loadLocalBackups();
    if (typeof initGiftcodeSync === 'function') initGiftcodeSync();
    if (typeof initEventsAlarm === 'function') initEventsAlarm();
    updateSunlightToggleBtnUI();
    renderGrid();
    restoreTabFromHash();

    if (typeof setupFirebaseListeners === 'function') setupFirebaseListeners();
    if (typeof initNotifCloudSync === 'function') initNotifCloudSync();
    if (typeof initCooldownPendingSync === 'function') initCooldownPendingSync();
    if (typeof setupAutoTimeSync === 'function') setupAutoTimeSync();
    if (typeof fetchAllProfiles === 'function') fetchAllProfiles();

    if (typeof hasFirebase === 'undefined' || !hasFirebase || typeof dbRef === 'undefined' || !dbRef) {
        tickTimers();
    }
    setInterval(tickTimers, 1000);
    if (typeof renderBellUI === 'function') setInterval(() => renderBellUI(false), 30000);
}

init();
