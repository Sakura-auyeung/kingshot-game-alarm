// ==========================================
// TIMERS.JS：計時器輸入、主畫面渲染（含士兵反推與等職位提示）、時間線、路線 A/B/C 通知分流與啟動
// ==========================================

function toHalfWidthDigits(str) {
    return String(str || '').replace(/[０-９]/g, ch => String.fromCharCode(ch.charCodeAt(0) - 0xFEE0));
}

function onTimerInputFocus(inputEl, accId = null, category = null, id = null) {
    if (timerBlurUnlockHandle) {
        clearTimeout(timerBlurUnlockHandle);
        timerBlurUnlockHandle = null;
    }
    isTimerInputEditing = true;
    if (accId && category && id !== null && id !== undefined) {
        lastEditingTimerKey = { accId, cat: category, id };
    }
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

function onTimerInputMouseUp(event, inputEl) {
    if (inputEl.dataset.justFocused === '1') {
        delete inputEl.dataset.justFocused;
        event.preventDefault();
    }
}

function onTimerInputBlur(inputEl, accId, category, id, field) {
    delete inputEl.dataset.justFocused;
    updateInputVal(accId, category, id, field, toHalfWidthDigits(inputEl.value), false);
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
            lastEditingTimerKey = null;
            saveState();
        }
    }, 120);
}

function addTimerItem(accId, category) {
    isTimerInputEditing = false;
    lastEditingTimerKey = null;
    const newItem = {
        id: nextId++,
        d: 0,
        h: category === 'sunlight' ? 8 : 0,
        m: category === 'master' ? 10 : 0,
        endTime: null,
        startedAt: null
    };
    store[accId][category].push(newItem);
    renderGrid();
    updateTimeline(true);
    saveState();
}

function deleteTimerItem(accId, category, id) {
    isTimerInputEditing = false;
    lastEditingTimerKey = null;
    if (store[accId][category].length <= 1) {
        store[accId][category][0].endTime = null;
        store[accId][category][0].startedAt = null;
        store[accId][category][0].d = 0;
        store[accId][category][0].h = 0;
        store[accId][category][0].m = 0;
    } else {
        store[accId][category] = store[accId][category].filter(it => it.id !== id);
    }
    if ((category === 'soldiers' || category === 'tech') && typeof syncUnconfirmedJobAfterQueueChange === 'function') {
        syncUnconfirmedJobAfterQueueChange(accId, category === 'soldiers' ? 'soldier' : 'tech');
    }
    renderGrid();
    updateTimeline(true);
    saveState();
}

function updateInputVal(accId, category, id, field, val, shouldSaveNow = false) {
    const item = store[accId]?.[category]?.find(it => it.id === id);
    if (!item) return;
    const halfWidth = toHalfWidthDigits(val);
    let num = Math.max(0, parseInt(halfWidth, 10) || 0);
    if (field === 'h' && num > 23) num = 23;
    if (field === 'm' && num > 59) num = 59;
    item[field] = num;
    if (shouldSaveNow) saveState();
}

function handleTimerInput(event, inputEl, accId, category, id, field, nextIdStr) {
    isTimerInputEditing = true;
    lastEditingTimerKey = { accId, cat: category, id };
    delete inputEl.dataset.justFocused;

    const halfWidth = toHalfWidthDigits(inputEl.value);
    let clean = halfWidth.replace(/\D/g, '').slice(0, 2);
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
        lastEditingTimerKey = { accId, cat: category, id };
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
        lastEditingTimerKey = { accId, cat: category, id };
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
        lastEditingTimerKey = null;
        startTimer(accId, category, id);
    }
}

function fillGridReverseInputs(accId, id, d, h, m) {
    isTimerInputEditing = false;
    lastEditingTimerKey = null;
    const item = store[accId]?.soldiers?.find(it => it.id === id);
    if (!item) return;
    item.d = d;
    item.h = h;
    item.m = m;

    const dEl = document.getElementById(`in_d_${accId}_soldiers_${id}`);
    const hEl = document.getElementById(`in_h_${accId}_soldiers_${id}`);
    const mEl = document.getElementById(`in_m_${accId}_soldiers_${id}`);
    if (dEl) dEl.value = String(d);
    if (hEl) hEl.value = formatPad(h);
    if (mEl) {
        mEl.value = formatPad(m);
        mEl.focus();
        mEl.select();
    }
    saveState();
}

function startTimer(accId, category, id, options = {}) {
    if (typeof holdCloudSyncBriefly === 'function') {
        holdCloudSyncBriefly(2000);
    }
    isTimerInputEditing = false;
    lastEditingTimerKey = null;
    ensureAudioContextUnlocked();
    const item = store[accId]?.[category]?.find(it => it.id === id);
    if (!item) return { started: false, resolvedCooldownEvent: null };

    // 按 Enter 或開始前直接從輸入框 DOM 讀取最新值，杜絕任何背景同步覆蓋引致 1334 變 00:34
    if (!options.fromPreset && !options.fromTodo) {
        const dEl = document.getElementById(`in_d_${accId}_${category}_${id}`);
        const hEl = document.getElementById(`in_h_${accId}_${category}_${id}`);
        const mEl = document.getElementById(`in_m_${accId}_${category}_${id}`);
        const parseDomNum = (el, maxVal) => {
            const hw = toHalfWidthDigits(el.value);
            let n = Math.max(0, parseInt(hw.replace(/\D/g, ''), 10) || 0);
            if (maxVal !== null && n > maxVal) n = maxVal;
            return n;
        };
        if (dEl) item.d = parseDomNum(dEl, 99);
        if (hEl) item.h = parseDomNum(hEl, 23);
        if (mEl) item.m = parseDomNum(mEl, 59);
    }

    const totalMs = ((item.d * 24 + item.h) * 60 + item.m) * 60 * 1000;
    if (totalMs <= 0) {
        alert('請先輸入倒數時間！');
        return { started: false, resolvedCooldownEvent: null };
    }

    const now = getAccurateNow();
    const nowMs = now.getTime();
    const endDate = new Date(nowMs + totalMs);
    item.endTime = endDate;
    item.startedAt = nowMs;

    if (category === 'soldiers' && typeof autoSyncJobFromTimer === 'function') {
        autoSyncJobFromTimer(accId, 'soldier', endDate);
    }
    if (category === 'tech' && typeof autoSyncJobFromTimer === 'function') {
        autoSyncJobFromTimer(accId, 'tech', endDate);
    }

    if (typeof autoResolveTodosForAction === 'function') {
        const resolveCats = category === 'soldiers'
            ? ['soldiers', 'job_soldier']
            : (category === 'tech' ? ['tech', 'job_tech'] : [category]);
        autoResolveTodosForAction(accId, resolveCats, id);
    }

    let resolvedCooldownEvent = null;
    if (!options.skipCooldownResolve) {
        if (typeof resolveCooldownPendingAfterTimerStart === 'function') {
            resolvedCooldownEvent = resolveCooldownPendingAfterTimerStart(accId, category);
        }
        // 路線 B 延遲處理／路線 C：冷卻早於訓練結束，打完新一輪時間後即時接去第 2 步約職位
        if (!resolvedCooldownEvent && (category === 'soldiers' || category === 'tech')) {
            const type = category === 'soldiers' ? 'soldier' : 'tech';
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

    renderGrid();
    updateTimeline(true);
    saveState();

    return { started: true, resolvedCooldownEvent };
}

function startPresetTimer(accId, category, id, d, h, m) {
    isTimerInputEditing = false;
    lastEditingTimerKey = null;
    const item = store[accId]?.[category]?.find(it => it.id === id);
    if (!item) return;
    item.d = d;
    item.h = h;
    item.m = m;
    startTimer(accId, category, id, { fromPreset: true });
}

function resetTimer(accId, category, id) {
    isTimerInputEditing = false;
    lastEditingTimerKey = null;
    const item = store[accId]?.[category]?.find(it => it.id === id);
    if (!item) return;
    if (item.endTime) {
        const remainMs = Math.max(0, item.endTime.getTime() - getAccurateNow().getTime());
        const totalMin = Math.ceil(remainMs / 60000);
        if (totalMin > 0) {
            item.d = Math.floor(totalMin / 1440);
            item.h = Math.floor((totalMin % 1440) / 60);
            item.m = totalMin % 60;
        }
    }
    item.endTime = null;
    item.startedAt = null;
    if ((category === 'soldiers' || category === 'tech') && typeof syncUnconfirmedJobAfterQueueChange === 'function') {
        syncUnconfirmedJobAfterQueueChange(accId, category === 'soldiers' ? 'soldier' : 'tech');
    }
    renderGrid();
    updateTimeline(true);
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
    const avatarSrc = p.avatar || getBearFaceFile(acc.id);
    const charaBadge = getBearFaceFile(acc.id);
    const crownHtml = acc.isMain ? `<span class="main-crown-badge">👑 主號</span>` : '';
    const allianceHtml = p.alliance ? `<span class="profile-alliance">[${p.alliance}]</span>` : '';

    return `
        <div class="profile-card">
            <button type="button" class="btn-edit-profile" title="編輯角色名稱與聯盟" onclick="editAccountQuery('${acc.id}')">✏️</button>
            <div class="profile-avatar-wrap">
                <img class="profile-avatar" src="${avatarSrc}" alt="${p.name || acc.id}" onerror="this.src='${charaBadge}'">
                <img class="avatar-chara-badge" src="${charaBadge}" alt="">
            </div>
            <div class="profile-details">
                <div class="profile-name-row">
                    <span class="profile-name">${p.name || acc.id}</span>
                    ${crownHtml}
                    ${allianceHtml}
                </div>
                <div class="profile-stats-row">
                    <span class="stat-pill tg">${p.levelLabel || 'TG'}</span>
                    <span class="stat-pill power">⚔️ ${formatPower(p.power)}</span>
                </div>
            </div>
        </div>
    `;
}

function renderTimerRow(accId, category, item, index, isMulti) {
    const now = getAccurateNow();
    const isRunning = item.endTime && item.endTime.getTime() > now.getTime();
    const remainMs = isRunning ? item.endTime.getTime() - now.getTime() : 0;
    const dueClass = isRunning ? getDueBorderClass(item.endTime) : '';
    const extraCardClass = category === 'master' ? 'master-card' : (category === 'sunlight' ? 'sunlight-card' : '');

    const leftBadgeHtml = isMulti
        ? `<div class="left-slot-box"><span class="flower-seq-badge">${index + 1}</span></div>`
        : '';

    let presetHtml = '';
    if (!isRunning && category === 'master') {
        presetHtml = `
            <div class="preset-row">
                <button class="btn-preset" onclick="startPresetTimer('${accId}','master',${item.id},0,0,10)">10分</button>
                <button class="btn-preset" onclick="startPresetTimer('${accId}','master',${item.id},0,2,0)">2時</button>
                <button class="btn-preset" onclick="startPresetTimer('${accId}','master',${item.id},0,10,0)">10時</button>
                <button class="btn-preset" onclick="startPresetTimer('${accId}','master',${item.id},0,23,0)">23時</button>
                <button class="btn-preset" onclick="startPresetTimer('${accId}','master',${item.id},3,0,0)">3天</button>
                <button class="btn-preset" onclick="startPresetTimer('${accId}','master',${item.id},5,0,0)">5天</button>
            </div>
        `;
    } else if (!isRunning && category === 'sunlight') {
        presetHtml = `
            <div class="preset-row">
                <button class="btn-preset" onclick="startPresetTimer('${accId}','sunlight',${item.id},0,8,0)">▶ 8小時整</button>
            </div>
        `;
    } else if (!isRunning && (category === 'soldiers' || category === 'tech')) {
        const waitJob = typeof getWaitJobForTimerEnd === 'function' ? getWaitJobForTimerEnd(accId, category, now) : null;
        if (waitJob) {
            presetHtml = `
                <div class="timer-reverse-hint wait">⏳ 等緊 ${waitJob.timeStr} 職位（${Math.ceil(waitJob.diffMs / 60000)} 分後）開${category === 'soldiers' ? '練' : '研'}</div>
            `;
        } else if (category === 'soldiers' && typeof getSoldierReversePlan === 'function') {
            const revPlan = getSoldierReversePlan(accId, null, now);
            if (revPlan) {
                presetHtml = `
                    <div class="timer-reverse-hint">
                        <span>🎯 趕 ${revPlan.jobTimeHM}：練 <strong class="reverse-range-strong">${revPlan.rangeText}</strong></span>
                        <button type="button" class="btn-fill-reverse" onclick="fillGridReverseInputs('${accId}', ${item.id}, ${revPlan.fillD}, ${revPlan.fillH}, ${revPlan.fillM})">填入</button>
                    </div>
                `;
            }
        }
    }

    if (isRunning) {
        return `
            <div class="timer-item-row">
                ${leftBadgeHtml}
                <div class="timer-card ${extraCardClass} ${dueClass}">
                    <div class="timer-main-row">
                        <div class="timer-info">
                            <div class="timer-display" id="cd_${accId}_${category}_${item.id}">${formatCountdown(remainMs)}</div>
                            <div class="timer-sub">${getDayTagHtml(item.endTime)}完結：${formatFullDateTime(item.endTime)}</div>
                        </div>
                        <div class="timer-actions">
                            <button class="btn-action" onclick="resetTimer('${accId}','${category}',${item.id})">修改</button>
                            ${isMulti ? `<button class="btn-del" title="刪除" onclick="deleteTimerItem('${accId}','${category}',${item.id})">✕</button>` : ''}
                        </div>
                    </div>
                </div>
            </div>
        `;
    }

    const dId = `in_d_${accId}_${category}_${item.id}`;
    const hId = `in_h_${accId}_${category}_${item.id}`;
    const mId = `in_m_${accId}_${category}_${item.id}`;

    return `
        <div class="timer-item-row">
            ${leftBadgeHtml}
            <div class="timer-card ${extraCardClass}">
                <div class="timer-main-row">
                    <div class="timer-inputs">
                        <input type="text" inputmode="numeric" class="time-input" id="${dId}" value="${item.d}" maxlength="2"
                            onfocus="onTimerInputFocus(this, '${accId}', '${category}', ${item.id})"
                            onmouseup="onTimerInputMouseUp(event, this)"
                            onblur="onTimerInputBlur(this, '${accId}', '${category}', ${item.id}, 'd')"
                            oninput="handleTimerInput(event, this, '${accId}', '${category}', ${item.id}, 'd', '${hId}')"
                            onkeydown="handleTimerArrowNav(event, null, '${hId}', '${accId}', '${category}', ${item.id}, 'd')">天
                        <input type="text" inputmode="numeric" class="time-input" id="${hId}" value="${formatPad(item.h)}" maxlength="2"
                            onfocus="onTimerInputFocus(this, '${accId}', '${category}', ${item.id})"
                            onmouseup="onTimerInputMouseUp(event, this)"
                            onblur="onTimerInputBlur(this, '${accId}', '${category}', ${item.id}, 'h')"
                            oninput="handleTimerInput(event, this, '${accId}', '${category}', ${item.id}, 'h', '${mId}')"
                            onkeydown="handleTimerArrowNav(event, '${dId}', '${mId}', '${accId}', '${category}', ${item.id}, 'h')">時
                        <input type="text" inputmode="numeric" class="time-input" id="${mId}" value="${formatPad(item.m)}" maxlength="2"
                            onfocus="onTimerInputFocus(this, '${accId}', '${category}', ${item.id})"
                            onmouseup="onTimerInputMouseUp(event, this)"
                            onblur="onTimerInputBlur(this, '${accId}', '${category}', ${item.id}, 'm')"
                            oninput="handleTimerInput(event, this, '${accId}', '${category}', ${item.id}, 'm', null)"
                            onkeydown="handleTimerArrowNav(event, '${hId}', null, '${accId}', '${category}', ${item.id}, 'm')">分
                    </div>
                    <div class="timer-actions">
                        <button class="btn-action" onclick="startTimer('${accId}','${category}',${item.id})">▶ 開始</button>
                        ${isMulti ? `<button class="btn-del" title="刪除" onclick="deleteTimerItem('${accId}','${category}',${item.id})">✕</button>` : ''}
                    </div>
                </div>
                ${presetHtml}
            </div>
        </div>
    `;
}

function renderGrid() {
    const grid = document.getElementById('gridView');
    if (!grid) return;

    grid.innerHTML = accounts.map(acc => {
        const s = store[acc.id];
        const catBlocks = [
            { key: 'soldiers', title: '⚔️ 士兵訓練', allowAdd: true },
            { key: 'tech', title: '🔬 科技研究', allowAdd: true },
            { key: 'master', title: '📖 大師技能', allowAdd: false },
            ...(showSunlightEvent ? [{ key: 'sunlight', title: '☀️ 沐光之旅', allowAdd: false }] : [])
        ];

        const sectionsHtml = catBlocks.map(blk => {
            const list = s[blk.key] || [];
            const isMulti = list.length > 1;
            return `
                <div class="section-block">
                    <div class="section-header">
                        <span>${blk.title}</span>
                        ${blk.allowAdd ? `<button class="btn-add" title="新增列隊" onclick="addTimerItem('${acc.id}','${blk.key}')">+</button>` : ''}
                    </div>
                    ${list.map((it, idx) => renderTimerRow(acc.id, blk.key, it, idx, isMulti)).join('')}
                </div>
            `;
        }).join('');

        const jobBoxHtml = typeof renderJobSummaryBox === 'function' ? renderJobSummaryBox(acc.id) : '';

        return `
            <div class="account-column ${acc.id}">
                ${renderProfileHeader(acc)}
                ${sectionsHtml}
                ${jobBoxHtml}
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
        const s = store[acc.id];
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
                const jDate = store[acc.id][dateKey];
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
            const s = store[acc.id];
            const jTime = s[timeKey] || '';
            const jDate = s[dateKey];
            const jConf = !!s[confKey];
            const accName = getDisplayAccountName(acc.id);
            const inCooldown = isJobInCooldown(acc.id, type, now);
            const isLocked = !!jConf || inCooldown;
            const conflicts = jDate ? findSameJobCrossAccountConflicts(acc.id, type, jDate) : [];
            const hasConflict = conflicts.length > 0;
            const isFutureOrCooldown = !!(jDate && !isNaN(jDate.getTime()) && (jDate.getTime() > now.getTime() || inCooldown));
            const dueBorderClass = isFutureOrCooldown ? getDueBorderClass(jDate) : '';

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
            } else if (hasConflict && jDate) {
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
                            ${generateJobOptions(jTime, '無預約', acc.id, type)}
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

// 每秒倒數、路線 A/B/C 分流響鬧（響1聲 vs 一直響＋入待辦）與 T+10 冷卻智能處理
function tickTimers() {
    if (typeof isCloudSyncProtected === 'function' && isCloudSyncProtected()) {
        return;
    }

    const now = getAccurateNow();
    const nowMs = now.getTime();
    let anyStateChanged = false;

    const recordKey = (k) => {
        if (typeof markTriggeredKey === 'function') markTriggeredKey(k);
        else triggeredEventKeys.add(k);
    };

    accounts.forEach(acc => {
        const s = store[acc.id];
        const accName = getDisplayAccountName(acc.id);
        const catNames = {
            soldiers: '士兵訓練',
            tech: '科技研究',
            master: '大師技能',
            sunlight: '沐光之旅'
        };

        ['soldiers', 'tech', 'master', 'sunlight'].forEach(cat => {
            (s[cat] || []).forEach(it => {
                if (!it.endTime) return;
                const endMs = it.endTime.getTime();
                const remain = endMs - nowMs;
                const el = document.getElementById(`cd_${acc.id}_${cat}_${it.id}`);
                if (el && remain > 0) {
                    el.innerText = formatCountdown(remain);
                } else if (remain <= 0) {
                    const evKey = `timer_${acc.id}_${cat}_${it.id}_${endMs}`;
                    it.endTime = null;
                    it.startedAt = null;
                    it.d = 0;
                    it.h = 0;
                    it.m = 0;
                    anyStateChanged = true;

                    const isRecentCompletion = (nowMs - endMs) < 4 * 3600 * 1000;
                    if (isRecentCompletion && !triggeredEventKeys.has(evKey)) {
                        recordKey(evKey);

                        // 路線 A：訓練／研究先完，且已確認職位在 30 分鐘內就快到 -> 只響 1 聲、唔入待辦，撳就關通知
                        const waitJob = (cat === 'soldiers' || cat === 'tech') && typeof getWaitJobForTimerEnd === 'function'
                            ? getWaitJobForTimerEnd(acc.id, cat, now)
                            : null;

                        if (waitJob) {
                            pushNotificationEvent({
                                id: evKey,
                                accId: acc.id,
                                category: 'wait_job',
                                gentle: true,
                                title: `⏳ 等緊 ${waitJob.timeStr} 職位｜${accName}`,
                                message: `[${accName}] ${catNames[cat]} 已完成，等緊 ${waitJob.timeStr} 職位（點擊只關閉提示）`,
                                timestamp: nowMs,
                                unread: false
                            }, true);
                        } else {
                            let extraNote = '';
                            if (cat === 'soldiers') {
                                const revPlan = typeof getSoldierReversePlan === 'function'
                                    ? getSoldierReversePlan(acc.id, null, now)
                                    : null;
                                extraNote = revPlan
                                    ? `（🎯 趕 ${revPlan.jobTimeHM} 職位：建議練 ${revPlan.rangeText}）`
                                    : `（⚠️ 尚未約職位，點擊可揀時段反推）`;
                            }
                            pushNotificationEvent({
                                id: evKey,
                                accId: acc.id,
                                category: cat,
                                itemId: it.id,
                                message: `[${accName}] ${catNames[cat]} 已完成！${extraNote}`,
                                timestamp: nowMs,
                                unread: true
                            }, true);
                        }
                    }
                }
            });
        });

        [
            { type: 'soldier', label: '士兵職位', date: s.soldierJobDate, conf: s.soldierJobConfirmed, cat: 'soldiers', lastConfKey: 'soldierLastConfirmedJobMs' },
            { type: 'tech', label: '科技職位', date: s.techJobDate, conf: s.techJobConfirmed, cat: 'tech', lastConfKey: 'techLastConfirmedJobMs' }
        ].forEach(job => {
            if (job.date && !isNaN(job.date.getTime())) {
                const jobMs = job.date.getTime();
                const diff = jobMs - nowMs;

                const frontCdEl = document.getElementById(`front_job_cd_${acc.id}_${job.type}`);
                if (frontCdEl && diff > 0 && typeof formatJobCountdownShort === 'function') {
                    frontCdEl.innerText = formatJobCountdownShort(diff);
                }

                // T+0 職位時間已到
                if (job.conf && diff <= 0 && diff > -10 * 60 * 1000) {
                    const jKey = `job_${acc.id}_${job.type}_${jobMs}`;
                    if (!triggeredEventKeys.has(jKey)) {
                        recordKey(jKey);
                        const rawCat = s[job.cat];
                        const catList = Array.isArray(rawCat) ? rawCat : (rawCat ? Object.values(rawCat).filter(Boolean) : []);
                        const hasIdleSlot = catList.length === 0 || catList.some(it => !it.endTime || it.endTime.getTime() <= nowMs);

                        if (hasIdleSlot) {
                            // 路線 A：有空閒列隊待開新輪 -> 一直響＋寫入待辦＋點擊入彈窗先開新訓練
                            pushNotificationEvent({
                                id: jKey,
                                accId: acc.id,
                                category: `job_${job.type}`,
                                gentle: false,
                                title: `🏛️ ${job.label}已到｜${accName}`,
                                message: `[${accName}] ${job.label} (${formatTimeHM(job.date)}) 已到！點擊即輸入新一輪時間`,
                                timestamp: nowMs,
                                unread: true
                            }, true);
                        } else {
                            // 路線 B / C：訓練仲行緊 -> 響 1 聲＋唔入待辦，點擊僅關閉通知唔遮畫面
                            pushNotificationEvent({
                                id: jKey,
                                accId: acc.id,
                                category: `job_gentle_${job.type}`,
                                gentle: true,
                                title: `🏛️ ${job.label}已到｜${accName}`,
                                message: `[${accName}] ${job.label} (${formatTimeHM(job.date)}) 已到！（訓練進行中，點擊只關閉提示）`,
                                timestamp: nowMs,
                                unread: false
                            }, true);
                        }
                    }
                }
            }

            // T+10 冷卻結束（使用 conf 時嘅 date，或者持久保留嘅 lastConfKey，避免過咗 14:10 解鎖後被吞走）
            const cdTargetMs = (job.conf && job.date && !isNaN(job.date.getTime()))
                ? job.date.getTime()
                : s[job.lastConfKey];

            if (cdTargetMs && nowMs - cdTargetMs >= 10 * 60 * 1000 && nowMs - cdTargetMs < 24 * 3600 * 1000) {
                const cdKey = `cooldown_${acc.id}_${job.type}_${cdTargetMs}`;
                if (!triggeredEventKeys.has(cdKey)) {
                    recordKey(cdKey);
                    const evalRes = typeof evaluateCooldownEndAction === 'function'
                        ? evaluateCooldownEndAction(acc.id, job.type, now, cdTargetMs)
                        : { mode: 'alert' };

                    if (evalRes.mode === 'gentle_old_queue') {
                        // 路線 C：冷卻完但舊訓練仲未完 -> 響 1 聲＋唔入待辦，保留 lastConfKey 等訓練完再接第 2 步
                        pushNotificationEvent({
                            id: `${cdKey}_gentle`,
                            accId: acc.id,
                            category: `cooldown_gentle_${job.type}`,
                            gentle: true,
                            title: `⏳ ${job.label}冷卻已結束｜${accName}`,
                            message: `[${accName}] ${job.label}冷卻已好（舊隊列進行中，完咗再約職位；點擊只關閉）`,
                            timestamp: nowMs,
                            unread: false
                        }, true);
                    } else if (evalRes.mode === 'defer' && typeof setCooldownPending === 'function') {
                        s[job.lastConfKey] = null;
                        anyStateChanged = true;
                        setCooldownPending(acc.id, job.type, {
                            cdKey,
                            jobMs: cdTargetMs,
                            deferUntilMs: evalRes.deferUntilMs
                        });
                    } else if (evalRes.mode === 'alert') {
                        s[job.lastConfKey] = null;
                        anyStateChanged = true;
                        if (typeof buildCooldownEventPayload === 'function') {
                            pushNotificationEvent(buildCooldownEventPayload(acc.id, job.type, cdKey, nowMs), true);
                        }
                    } else if (evalRes.mode === 'skip') {
                        // 若因已經確認下一段(狀態4)而 skip 就清除記錄；若只是無隊列(狀態3)則保留 lastConfKey 等開新訓練接第2步
                        const confKey = job.type === 'soldier' ? 'soldierJobConfirmed' : 'techJobConfirmed';
                        if (s[confKey]) {
                            s[job.lastConfKey] = null;
                            anyStateChanged = true;
                        }
                    }
                }
            }
        });
    });

    if (typeof unlockExpiredJobsIfNeeded === 'function' && unlockExpiredJobsIfNeeded(now)) {
        anyStateChanged = true;
    }

    if (typeof tickCooldownPendingNotifications === 'function') {
        tickCooldownPendingNotifications(now);
    }

    const activeEl = document.activeElement;
    const isFrontSelectFocused = activeEl && activeEl.classList && activeEl.classList.contains('job-front-select');

    if (anyStateChanged) {
        if (!isTimerInputEditing && !isJobSelectActive && !isFrontSelectFocused) renderGrid();
        saveState(false);
    }

    updateTimeline(false);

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
    ensureAudioContextUnlocked();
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
    setupGlobalAudioUnlock();
    startSplashLoader();
    updateNotifBadgeUI();
    loadNotifHistory();
    if (typeof loadCooldownPendingState === 'function') loadCooldownPendingState();
    loadLocalBackups();
    if (typeof initGiftcodeSync === 'function') initGiftcodeSync();
    if (typeof initEventsAlarm === 'function') initEventsAlarm();
    updateSunlightToggleBtnUI();
    renderGrid();
    restoreTabFromHash();

    setupFirebaseListeners();
    if (typeof initNotifCloudSync === 'function') initNotifCloudSync();
    if (typeof initCooldownPendingSync === 'function') initCooldownPendingSync();
    setupAutoTimeSync();
    fetchAllProfiles();

    if (!hasFirebase || !dbRef) {
        tickTimers();
    }
    setInterval(tickTimers, 1000);
    setInterval(renderBellUI, 30000);
}

init();
