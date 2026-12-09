// ==========================================
// APP.JS：主畫面初始化、分頁導覽、沐光開關、時間軸與每秒主循環
// ==========================================

let appMainLoopStarted = false;
let currentActiveNavPage = 'grid';

function updateSunlightToggleBtnUI() {
    const btn = document.getElementById('sunlightToggleBtn');
    if (!btn) return;
    btn.innerText = showSunlightEvent ? '☀️ 沐光：顯示' : '☀️ 沐光：隱藏';
    btn.classList.toggle('active', !!showSunlightEvent);
}

function toggleSunlightEvent() {
    showSunlightEvent = !showSunlightEvent;
    updateSunlightToggleBtnUI();
    if (!isTimerInputEditing && typeof renderGrid === 'function') {
        renderGrid();
    }
    if (typeof updateTimeline === 'function') {
        updateTimeline(true);
    }
    saveState(true);
}

function syncHeaderByPage(page) {
    const titleEl = document.getElementById('pageMainTitle');
    const timerBtns = document.getElementById('timerOnlyBtns');
    const resBtns = document.getElementById('resOnlyBtns');
    const gcBtns = document.getElementById('giftcodeOnlyBtns');

    if (timerBtns) timerBtns.style.display = page === 'grid' ? '' : 'none';
    if (resBtns) resBtns.style.display = page === 'resources' ? '' : 'none';
    if (gcBtns) gcBtns.style.display = page === 'giftcode' ? '' : 'none';

    if (titleEl) {
        if (page === 'resources') titleEl.innerText = '資源採集 & 總動員助手';
        else if (page === 'giftcode') titleEl.innerText = '禮包碼 & 名單助手';
        else titleEl.innerText = '多帳戶鬧鐘助手';
    }

    ['grid', 'resources', 'giftcode'].forEach(p => {
        const navId = p === 'grid' ? 'navItemAlarm' : (p === 'resources' ? 'navItemResources' : 'navItemGiftcode');
        const el = document.getElementById(navId);
        if (el) el.classList.toggle('active', p === page);
    });
}

function hideAllMainViews() {
    ['gridView', 'eventsView', 'timelineView', 'resourcesView', 'giftcodeView'].forEach(id => {
        const el = document.getElementById(id);
        if (!el) return;
        if (id === 'giftcodeView') {
            el.style.display = 'none';
        } else {
            el.style.display = 'none';
            el.classList.remove('active', 'open');
        }
    });
}

function selectNavPage(page) {
    const navDrop = document.getElementById('navDropdown');
    if (navDrop) navDrop.classList.remove('open');

    const targetPage = ['grid', 'resources', 'giftcode'].includes(page) ? page : 'grid';
    currentActiveNavPage = targetPage;
    hideAllMainViews();
    syncHeaderByPage(targetPage);

    if (targetPage === 'grid') {
        const gridEl = document.getElementById('gridView');
        if (gridEl) {
            gridEl.style.display = '';
            gridEl.classList.add('active');
        }
        if (!isTimerInputEditing && typeof renderGrid === 'function') renderGrid();
    } else if (targetPage === 'resources') {
        const resEl = document.getElementById('resourcesView');
        if (resEl) {
            resEl.style.display = 'block';
            resEl.classList.add('active');
        }
        if (typeof loadMobState === 'function' && !isInitialLoadDone) loadMobState();
        if (typeof renderResourcesGrid === 'function') renderResourcesGrid();
        if (typeof renderMobilizationSection === 'function') renderMobilizationSection();
    } else if (targetPage === 'giftcode') {
        const gcEl = document.getElementById('giftcodeView');
        if (gcEl) {
            gcEl.style.display = 'flex';
            gcEl.classList.add('active');
        }
        if (typeof renderGiftcodeView === 'function') renderGiftcodeView();
    }
}

function toggleView() {
    const eventsEl = document.getElementById('eventsView');
    const isEventsOpen = !!(eventsEl && (eventsEl.style.display === 'flex' || eventsEl.classList.contains('active')));
    const toggleBtn = document.getElementById('toggleBtn');

    if (isEventsOpen) {
        selectNavPage('grid');
        if (toggleBtn) toggleBtn.classList.remove('active');
        return;
    }

    currentActiveNavPage = 'events';
    hideAllMainViews();
    syncHeaderByPage('grid');
    if (eventsEl) {
        eventsEl.style.display = 'flex';
        eventsEl.classList.add('active');
    }
    if (toggleBtn) toggleBtn.classList.add('active');
    if (typeof initEventsAlarm === 'function') initEventsAlarm();
    if (typeof renderEventsView === 'function') renderEventsView();
}

function openTimelineView() {
    currentActiveNavPage = 'timeline';
    hideAllMainViews();
    syncHeaderByPage('grid');
    const tlEl = document.getElementById('timelineView');
    if (tlEl) {
        tlEl.style.display = 'block';
        tlEl.classList.add('active');
    }
    updateTimeline(true);
}

function toggleNavDropdown(event) {
    if (event) event.stopPropagation();
    const bellDrop = document.getElementById('notifDropdown');
    if (bellDrop) bellDrop.classList.remove('open');
    const navDrop = document.getElementById('navDropdown');
    if (navDrop) navDrop.classList.toggle('open');
}

function renderProfileHeader(acc) {
    const p = profiles[acc.id] || {};
    const fallbackFace = typeof getBearFaceFile === 'function' ? getBearFaceFile(acc.id) : './assets/chara_face_1-1.png';
    const avatarSrc = p.avatar ? p.avatar : fallbackFace;
    const allianceTag = p.alliance ? `<span class="acc-alliance">[${escapeAttr(p.alliance)}]</span>` : '';
    const levelTag = p.levelLabel ? `<span class="acc-level">${escapeAttr(p.levelLabel)}</span>` : '';
    const powerTag = p.power ? `<span class="acc-power">⚔️ ${formatPower(p.power)}</span>` : '';

    return `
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
    `;
}

function updateTimeline(forceRender = false) {
    const tasksEl = document.getElementById('timeline_tasks');
    const soldierEl = document.getElementById('timeline_soldier_jobs');
    const techEl = document.getElementById('timeline_tech_jobs');
    if (!tasksEl || !soldierEl || !techEl) return;

    const now = getAccurateNow();
    const nowMs = now.getTime();
    const catLabels = {
        soldiers: '⚔️ 士兵訓練',
        tech: '🔬 科技研究',
        master: '📖 大師技能',
        sunlight: '☀️ 沐光之旅'
    };

    const taskItems = [];
    const soldierJobs = [];
    const techJobs = [];

    accounts.forEach(acc => {
        const accName = getDisplayAccountName(acc.id);
        const s = store[acc.id];
        if (!s) return;

        ['soldiers', 'tech', 'master', 'sunlight'].forEach(cat => {
            if (cat === 'sunlight' && !showSunlightEvent) return;
            const list = Array.isArray(s[cat]) ? s[cat] : [];
            list.forEach((it, idx) => {
                if (it.endTime && !isNaN(it.endTime.getTime()) && it.endTime.getTime() > nowMs) {
                    taskItems.push({
                        accId: acc.id,
                        accName,
                        cat,
                        label: `${catLabels[cat]}${list.length > 1 ? ` #${idx + 1}` : ''}`,
                        endDate: it.endTime
                    });
                }
            });
        });

        if (s.soldierJobDate && !isNaN(s.soldierJobDate.getTime()) && s.soldierJobDate.getTime() > nowMs - 30 * 60 * 1000) {
            soldierJobs.push({
                accId: acc.id,
                accName,
                date: s.soldierJobDate,
                confirmed: !!s.soldierJobConfirmed
            });
        }

        if (s.techJobDate && !isNaN(s.techJobDate.getTime()) && s.techJobDate.getTime() > nowMs - 30 * 60 * 1000) {
            techJobs.push({
                accId: acc.id,
                accName,
                date: s.techJobDate,
                confirmed: !!s.techJobConfirmed
            });
        }
    });

    taskItems.sort((a, b) => a.endDate - b.endDate);
    soldierJobs.sort((a, b) => a.date - b.date);
    techJobs.sort((a, b) => a.date - b.date);

    tasksEl.innerHTML = taskItems.length === 0
        ? `<div class="timeline-empty">目前沒有進行中的計時項目</div>`
        : taskItems.map(t => `
            <div class="timeline-row acc-${t.accId}">
                <div class="timeline-row-main">
                    <strong>[${escapeAttr(t.accName)}]</strong> ${t.label}
                </div>
                <div class="timeline-row-sub">
                    ${getDayTagHtml(t.endDate)}${formatFullDateTime(t.endDate)}（剩 ${formatCountdown(t.endDate.getTime() - nowMs)}）
                </div>
            </div>
        `).join('');

    const renderJobList = (arr, emptyText) => arr.length === 0
        ? `<div class="timeline-empty">${emptyText}</div>`
        : arr.map(j => `
            <div class="timeline-row acc-${j.accId}">
                <div class="timeline-row-main">
                    <strong>[${escapeAttr(j.accName)}]</strong> ${formatTimeHM(j.date)}
                    <span class="status-pill ${j.confirmed ? 'confirmed' : 'pending'}">${j.confirmed ? '✔ 已確認' : '⏳ 待確認'}</span>
                </div>
                <div class="timeline-row-sub">${getDayTagHtml(j.date)}${formatMonthDayOnly(j.date)}</div>
            </div>
        `).join('');

    soldierEl.innerHTML = renderJobList(soldierJobs, '目前沒有士兵職位預約');
    techEl.innerHTML = renderJobList(techJobs, '目前沒有科技職位預約');
}

document.addEventListener('click', () => {
    const bellDrop = document.getElementById('notifDropdown');
    if (bellDrop) bellDrop.classList.remove('open');
    const navDrop = document.getElementById('navDropdown');
    if (navDrop) navDrop.classList.remove('open');
});

function initMainAlarmApp() {
    if (appMainLoopStarted) return;
    appMainLoopStarted = true;

    if (typeof startSplashLoader === 'function') startSplashLoader();
    if (typeof setupGlobalAudioUnlock === 'function') setupGlobalAudioUnlock();
    if (typeof loadLocalBackups === 'function') loadLocalBackups();
    if (typeof loadCooldownPendingState === 'function') loadCooldownPendingState();
    if (typeof loadNotifHistory === 'function') loadNotifHistory();
    if (typeof loadMobState === 'function') loadMobState();
    if (typeof initEventsAlarm === 'function') initEventsAlarm();
    if (typeof initGiftcodeSync === 'function') initGiftcodeSync();

    updateSunlightToggleBtnUI();
    if (typeof updateNotifBadgeUI === 'function') updateNotifBadgeUI();

    if (!isTimerInputEditing && typeof renderGrid === 'function') renderGrid();
    if (typeof renderResourcesGrid === 'function') renderResourcesGrid();
    if (typeof renderMobilizationSection === 'function') renderMobilizationSection();
    updateTimeline(true);

    if (typeof setupAutoTimeSync === 'function') setupAutoTimeSync();
    if (typeof setupFirebaseListeners === 'function') setupFirebaseListeners();

    setTimeout(() => {
        if (typeof initNotifCloudSync === 'function') initNotifCloudSync();
        if (typeof initCooldownPendingSync === 'function') initCooldownPendingSync();
    }, 300);

    setInterval(() => {
        if (typeof tickTimers === 'function') tickTimers();
        if (typeof tickEventAlarms === 'function') tickEventAlarms();
        if (currentActiveNavPage === 'timeline') {
            updateTimeline(false);
        }
    }, 1000);
}

if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initMainAlarmApp);
} else {
    initMainAlarmApp();
}
