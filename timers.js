// ==========================================
// TIMERS.JS：計時器渲染、輸入操作、倒數 tick、職位到點與 T+10 冷卻觸發
// ==========================================

function formatTimerNum(n) {
    return formatPad(n);
}

function onTimerInputFocus(accId, cat, id, field, inputEl) {
    isTimerInputEditing = true;
    lastEditingTimerKey = { accId, cat, id };
    if (timerBlurUnlockHandle) {
        clearTimeout(timerBlurUnlockHandle);
        timerBlurUnlockHandle = null;
    }
    if (inputEl) {
        inputEl.dataset.justFocused = '1';
        inputEl.select();
        requestAnimationFrame(() => {
            if (document.activeElement === inputEl) inputEl.select();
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
    if (inputEl) delete inputEl.dataset.justFocused;
    const hw = String(inputEl.value || '').replace(/[０-９]/g, ch => String.fromCharCode(ch.charCodeAt(0) - 0xFEE0));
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
        const prevEl = document.getElementById(`in_${prevMap[field]}_${accId}_${cat}_${id}`);
        if (prevEl) { prevEl.focus(); prevEl.select(); }
    } else if (event.key === 'ArrowRight' && nextMap[field]) {
        event.preventDefault();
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
    startTimer(accId, cat, id);
}

function startTimer(accId, cat, id, options = {}) {
    if (typeof ensureAudioContextUnlocked === 'function') {
        ensureAudioContextUnlocked();
    }
    const list = store[accId]?.[cat];
    if (!Array.isArray(list)) return null;
    const item = list.find(it => it.id === id);
    if (!item) return null;

    const dEl = document.getElementById(`in_d_${accId}_${cat}_${id}`);
    const hEl = document.getElementById(`in_h_${accId}_${cat}_${id}`);
    const mEl = document.getElementById(`in_m_${accId}_${cat}_${id}`);

    if (!options.fromTodo && (dEl || hEl || mEl)) {
        item.d = dEl ? parseTimerInputDigitSafe(dEl.value, 99) : item.d;
        item.h = hEl ? parseTimerInputDigitSafe(hEl.value, 23) : item.h;
        item.m = mEl ? parseTimerInputDigitSafe(mEl.value, 59) : item.m;
    }

    const totalMs = (((Number(item.d) || 0) * 24 + (Number(item.h) || 0)) * 60 + (Number(item.m) || 0)) * 60 * 1000;
    if (totalMs <= 0) {
        alert('請先輸入大於 0 的倒數時間！');
        return null;
    }

    const nowMs = getAccurateNow().getTime();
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
    if (!options.skipCooldownResolve && typeof resolveCooldownPendingAfterTimerStart === 'function') {
        resolvedCooldownEvent = resolveCooldownPendingAfterTimerStart(accId, cat);
    }

    isTimerInputEditing = false;
    lastEditingTimerKey = null;

    if (typeof renderGrid === 'function') renderGrid();
    if (typeof updateTimeline === 'function') updateTimeline(true);
    if (typeof renderBellUI === 'function') renderBellUI(false);
    saveState();

    // 若從主頁直接按「▶ 開始」或「Enter」，且剛好有待預約的第 2 步，自動彈出預約 Popup
    if (!options.fromTodo && resolvedCooldownEvent && typeof openQuickNotifModal === 'function') {
        setTimeout(() => {
            openQuickNotifModal(resolvedCooldownEvent, '✅ 已開新一輪！推薦預約');
        }, 80);
    }

    return { item, resolvedCooldownEvent };
}

function stopTimer(accId, cat, id) {
    const list = store[accId]?.[cat];
    if (!Array.isArray(list)) return;
    const item = list.find(it => it.id === id);
    if (!item) return;

    item.endTime = null;
    item.startedAt = null;

    if (cat === 'soldiers' && typeof syncUnconfirmedJobAfterQueueChange === 'function') {
        syncUnconfirmedJobAfterQueueChange(accId, 'soldier');
    } else if (cat === 'tech' && typeof syncUnconfirmedJobAfterQueueChange === 'function') {
        syncUnconfirmedJobAfterQueueChange(accId, 'tech');
    }

    if (typeof renderGrid === 'function') renderGrid();
    if (typeof updateTimeline === 'function') updateTimeline(true);
    if (typeof renderBellUI === 'function') renderBellUI(false);
    saveState();
}

function addQueueSlot(accId, cat) {
    if (!store[accId]) return;
    if (!Array.isArray(store[accId][cat])) store[accId][cat] = [];
    if (store[accId][cat].length >= 4) {
        alert('每個分類最多支援 4 個同時進行的隊列！');
        return;
    }
    store[accId][cat].push({
        id: nextId++,
        d: 0,
        h: 0,
        m: 0,
        endTime: null,
        startedAt: null
    });
    if (typeof renderGrid === 'function') renderGrid();
    saveState();
}

function removeQueueSlot(accId, cat, id) {
    const list = store[accId]?.[cat];
    if (!Array.isArray(list) || list.length <= 1) return;
    store[accId][cat] = list.filter(it => it.id !== id);

    if (cat === 'soldiers' && typeof syncUnconfirmedJobAfterQueueChange === 'function') {
        syncUnconfirmedJobAfterQueueChange(accId, 'soldier');
    } else if (cat === 'tech' && typeof syncUnconfirmedJobAfterQueueChange === 'function') {
        syncUnconfirmedJobAfterQueueChange(accId, 'tech');
    }

    if (typeof renderGrid === 'function') renderGrid();
    if (typeof updateTimeline === 'function') updateTimeline(true);
    saveState();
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
    const grid = document.getElementById('accountsGrid');
    if (!grid) return;

    grid.innerHTML = accounts.map(acc => {
        const p = profiles[acc.id] || {};
        const fallbackFace = getBearFaceFile(acc.id);
        const avatarSrc = p.avatar ? p.avatar : fallbackFace;
        const allianceTag = p.alliance ? `<span class="acc-alliance">[${escapeAttr(p.alliance)}]</span>` : '';
        const levelTag = p.levelLabel ? `<span class="acc-level">${escapeAttr(p.levelLabel)}</span>` : '';
        const powerTag = p.power ? `<span class="acc-power">⚔️ ${formatPower(p.power)}</span>` : '';

        return `
            <div class="account-card acc-${acc.id}">
                <div class="acc-header">
                    <div class="acc-identity">
                        <img class="acc-avatar" src="${escapeAttr(avatarSrc)}" alt="" onerror="this.src='${escapeAttr(fallbackFace)}'">
                        <div class="acc-meta">
                            <div class="acc-name-row">
                                ${allianceTag}
                                <span class="acc-name">${escapeAttr(getDisplayAccountName(acc.id))}</span>
                                <button type="button" class="btn-edit-profile" title="修改角色查詢名稱" onclick="editAccountQuery('${acc.id}')">✏️</button>
                            </div>
                            <div class="acc-stats-row">
                                ${levelTag}
                                ${powerTag}
                            </div>
                        </div>
                    </div>
                </div>
                ${renderCategorySection(acc.id, 'soldiers', '⚔️ 士兵訓練')}
                ${renderCategorySection(acc.id, 'tech', '🔬 科技研究')}
                ${renderCategorySection(acc.id, 'master', '📖 大師技能')}
                ${showSunlightEvent ? renderCategorySection(acc.id, 'sunlight', '☀️ 沐光之旅') : ''}
                ${typeof renderJobSummaryBox === 'function' ? renderJobSummaryBox(acc.id) : ''}
            </div>
        `;
    }).join('');
}

function tickTimers() {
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

    // 1. 檢查各帳號計時器倒數與到點
    accounts.forEach(acc => {
        const accName = getDisplayAccountName(acc.id);
        ['soldiers', 'tech', 'master', 'sunlight'].forEach(cat => {
            const list = store[acc.id]?.[cat];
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

                    if (!triggeredEventKeys.has(evKey)) {
                        markTriggeredKey(evKey);

                        // 檢查是否剛好撞正「已確認」職位到點（前後 60 秒內）-> 合併由職位到點通知處理，免雙重響鬧
                        let mergedWithConfirmedJob = false;
                        if (cat === 'soldiers' || cat === 'tech') {
                            const jType = cat === 'soldiers' ? 'soldier' : 'tech';
                            const jConf = store[acc.id][jType === 'soldier' ? 'soldierJobConfirmed' : 'techJobConfirmed'];
                            const jDate = store[acc.id][jType === 'soldier' ? 'soldierJobDate' : 'techJobDate'];
                            if (jConf && jDate && Math.abs(jDate.getTime() - endMs) <= 60 * 1000) {
                                mergedWithConfirmedJob = true;
                            }
                        }

                        if (!mergedWithConfirmedJob) {
                            const waitJob = typeof getWaitJobForTimerEnd === 'function'
                                ? getWaitJobForTimerEnd(acc.id, cat, now)
                                : null;

                            if (waitJob) {
                                // 30 分鐘內有已確認職位 -> 響 1 聲輕提示（唔入待辦），等上 Buff 先開練
                                pushNotificationEvent({
                                    id: evKey,
                                    accId: acc.id,
                                    category: 'wait_job',
                                    gentle: true,
                                    title: '⏳ 等上 Buff 再開練',
                                    message: `[${accName}] ${catLabels[cat]} 已完成！${waitJob.timeStr} 有已確認職位，等上 Buff 先開新一輪`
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

            const jDate = store[acc.id]?.[dateKey];
            const jConf = !!store[acc.id]?.[confKey];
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
                        markTriggeredKey(jobEvKey);
                        const hasIdle = typeof hasAnyIdleSlotInCategory === 'function'
                            ? hasAnyIdleSlotInCategory(acc.id, jCat)
                            : true;

                        if (hasIdle) {
                            pushNotificationEvent({
                                id: jobEvKey,
                                accId: acc.id,
                                category: `job_${jType}`,
                                title: '🏛️ 職位已到提醒',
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
                                title: '🏛️ 職位已到（隊列進行中）',
                                message: `[${accName}] ${jLabel}已到（${formatTimeHM(jDate)}），目前隊列仍在倒數中`
                            }, true);
                        }
                    }
                }
            }

            // T+10：檢查上一個已確認職位是否剛過 10 分鐘冷卻
            const lastConfMs = store[acc.id]?.[lastConfKey];
            if (lastConfMs) {
                const cdElapsed = nowMs - lastConfMs;
                if (cdElapsed >= 10 * 60 * 1000 && cdElapsed < 35 * 60 * 1000) {
                    const cdKey = `cooldown_${acc.id}_${jType}_${lastConfMs}`;
                    if (!triggeredEventKeys.has(cdKey)) {
                        markTriggeredKey(cdKey);
                        if (typeof evaluateCooldownEndAction === 'function') {
                            const evalRes = evaluateCooldownEndAction(acc.id, jType, now, lastConfMs);
                            if (evalRes.mode === 'alert') {
                                const evPayload = buildCooldownEventPayload(acc.id, jType, cdKey, nowMs);
                                pushNotificationEvent(evPayload, true);
                            } else if (evalRes.mode === 'defer') {
                                setCooldownPending(acc.id, jType, {
                                    cdKey,
                                    jobMs: lastConfMs,
                                    deferUntilMs: evalRes.deferUntilMs
                                });
                            } else if (evalRes.mode === 'gentle_old_queue') {
                                pushNotificationEvent({
                                    id: cdKey,
                                    accId: acc.id,
                                    category: `cooldown_gentle_${jType}`,
                                    gentle: true,
                                    title: '🏛️ 職位冷卻已結束',
                                    message: `[${accName}] ${jLabel}冷卻已結束（舊隊列仍在進行中）`
                                }, true);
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

    if (needGridRerender && !isTimerInputEditing && typeof renderGrid === 'function') {
        renderGrid();
    }
    if (needSave) {
        if (typeof updateTimeline === 'function') updateTimeline(true);
        saveState(false);
    }
}
