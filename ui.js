// ═══════════════════════════════════════════
// UI — панель настроек с табами (Трекер | Настройки)
// ═══════════════════════════════════════════

import { saveSettingsDebounced } from '../../../../script.js';
import { getSettings, getPregnancyData, getChildData, L } from './state.js';
import { getPhaseInfo, calculateWeeksFromDates, getSymptomsForProgress, getRecommendationsForProgress, getFetusSizeForProgress, formatSexIcons, formatFetusCount, getHealthInfo, roll } from './helpers.js';
import { calculateDueDate, calculateConceptionDate } from './date-parser.js';
import { resetPregnancy, visitDoctor, applyExtraApiResult } from './pregnancy.js';
import { updatePromptInjection } from './prompts.js';
import { showNotification } from './notifications.js';
import { resetChild, setChildManually, getChildMilestones, formatChildAge, updateBabyState, toggleBabyTrait, getBabyTraitsList, addCondition, removeCondition } from './child-tracker.js';
import { scanContextAndDetect, testConnection, refreshModels } from './extra-api.js';
import { injectChatBadge, removeChatBadge, checkTemplateParsing, DEFAULT_TEMPLATES } from './chat-badge.js';

// ───────────────────────────────────────────
// syncUI — обновляет все UI-элементы
// ───────────────────────────────────────────
export function syncUI() {
    const s = getSettings();
    const p = getPregnancyData();
    const child = getChildData();

    // Глобальные чекбоксы
    const enabledEl = document.getElementById('repro-enabled');
    const notifyEl = document.getElementById('repro-notify');
    if (enabledEl) enabledEl.checked = s.isEnabled;
    if (notifyEl) notifyEl.checked = s.showNotifications;

    // ─ Трекер ─
    _updateTrackerPanel(s, p, child);

    // ─ Настройки ─
    _updateSettingsPanel(s);
}

function _updateTrackerPanel(s, p, child) {
    const trackerContent = document.getElementById('repro-tracker-content');
    if (!trackerContent) return;

    // Определяем текущий режим
    if (p.isPregnant) {
        _renderPregnancyTracker(trackerContent, s, p);
    } else if (child.hasChild) {
        _renderChildTracker(trackerContent, child);
    } else {
        _renderCycleTracker(trackerContent, s);
    }
}

function _renderPregnancyTracker(container, s, p) {
    const duration = s.pregnancyDuration || 40;
    const { weeks, days } = calculateWeeksFromDates(p.conceptionDate, p.rpDate, p.pregnancyWeeks);
    const progressPercent = Math.min(100, Math.round((weeks / duration) * 100));

    // Due date: priority — RP date from Extra API; fallback — calculated from conception date
    let dueDateStr = '—';
    const lang = document.documentElement.lang?.startsWith('en') ? 'en-US' : 'ru-RU';
    if (p.rpDueDate) {
        try {
            const rpDue = new Date(p.rpDueDate + 'T00:00:00');
            dueDateStr = rpDue.toLocaleDateString(lang, { day: 'numeric', month: 'long', year: 'numeric' })
                + ` <span style="opacity:0.45;font-size:10px">${L('rpLabel')}</span>`;
        } catch { dueDateStr = p.rpDueDate; }
    } else if (p.conceptionDate) {
        const d = calculateDueDate(p.conceptionDate);
        if (d) dueDateStr = d.toLocaleDateString(lang, { day: 'numeric', month: 'long', year: 'numeric' })
            + ` <span style="opacity:0.45;font-size:10px">${L('calcLabel')}</span>`;
    }

    const fetusText = formatFetusCount(p.fetusCount);
    const health = getHealthInfo(p.healthStatus);
    const fetusSize = getFetusSizeForProgress(progressPercent);
    const genericSymptoms = getSymptomsForProgress(progressPercent, weeks);
    const genericRec = getRecommendationsForProgress(progressPercent);

    // Sex display
    let sexDisplay = '';
    if (p.genderRevealed && p.fetusSex?.length > 0) {
        sexDisplay = formatSexIcons(p.fetusSex);
    } else if (s.hideGenderUntilReveal) {
        sexDisplay = `<span style="opacity:0.5"><i class="fa-solid fa-lock"></i> ${L('labelUntilScan')}</span>`;
    } else {
        sexDisplay = formatSexIcons(p.fetusSex);
    }

    // Miscarriage risk
    const riskColors = { low: '#00ff88', medium: '#ffaa00', high: '#ff4444' };
    const riskLabels = { low: L('riskLow'), medium: L('riskMedium'), high: L('riskHigh') };
    const riskColor = riskColors[p.miscarriageRisk || 'low'];
    const riskLabel = riskLabels[p.miscarriageRisk || 'low'];

    // Следующий визит
    const nextVisitRow = p.nextVisit
        ? `<div class="repro-info-row"><span class="repro-info-label"><i class="fa-solid fa-calendar-plus"></i> Визит</span><span class="repro-info-value" style="font-size:11px">${p.nextVisit}</span></div>`
        : '';

    // Complications
    const unresolvedCount = (p.complications || []).filter(c => !c.resolved).length;
    let complicationsHTML = '';
    if (p.complications?.length > 0) {
        const recent = p.complications.slice(-3).reverse();
        complicationsHTML = `<div class="repro-complications">
            <div class="repro-section-title"><i class="fa-solid fa-clipboard-list"></i> ${L('labelComplications')}:</div>
            ${recent.map(c => {
                const col = c.resolved ? '#888' : (c.severity === 'critical' ? '#ff4444' : '#ffaa00');
                const ico = c.resolved
                    ? '<i class="fa-solid fa-circle-check"></i>'
                    : (c.severity === 'critical'
                        ? '<i class="fa-solid fa-circle-exclamation"></i>'
                        : '<i class="fa-solid fa-triangle-exclamation"></i>');
                const strike = c.resolved ? 'text-decoration:line-through;opacity:0.5;' : '';
                return `<div class="repro-comp-item" style="${strike}"><span style="color:${col}">${ico}</span> <strong>${c.type}</strong> <span style="opacity:0.5;font-size:10px">(${c.week} ${L('weeksLabel')})${c.resolved ? ` — ${L('curedLabel')}` : ''}</span></div>`;
            }).join('')}
            ${unresolvedCount > 0 ? `<button id="repro-doctor-btn" class="menu_button repro-doctor-btn"><i class="fa-solid fa-hospital"></i> ${L('btnDoctor')} (${unresolvedCount})</button>` : ''}
        </div>`;
    }

    // Персональные рекомендации от Extra API
    let personalRecHTML = '';
    if (s.showPersonalRec !== false && p.personalRecommendations?.length > 0) {
        personalRecHTML = `<div class="repro-detail-block repro-personal-detail">
            <div class="repro-detail-heading"><i class="fa-solid fa-user-nurse"></i> ${L('personalRecTitle')}</div>
            <div style="margin-top:6px">
                ${p.personalRecommendations.map(r => `<div class="repro-personal-rec-item">• ${r}</div>`).join('')}
            </div>
        </div>`;
    }

    // Who knows
    let awarenessHTML = '';
    if (p.awarenessWho?.length > 0) {
        awarenessHTML = `<div class="repro-awareness">
            <span class="repro-awareness-title"><i class="fa-solid fa-eye"></i> ${L('labelAwareness')}</span>
            ${p.awarenessWho.map(w => `<span class="repro-awareness-tag">${w}</span>`).join('')}
        </div>`;
    } else {
        awarenessHTML = `<div class="repro-awareness repro-awareness-secret">
            <i class="fa-solid fa-eye-slash"></i> ${L('labelNobodyKnows')}
        </div>`;
    }

    container.innerHTML = `
        <div class="repro-status-badge repro-pregnant-badge">
            <i class="fa-solid fa-person-pregnant"></i> ${L('statusPregnant')}
        </div>
        ${awarenessHTML}
        <div class="repro-info-grid">
            <div class="repro-info-row"><span class="repro-info-label"><i class="fa-solid fa-hourglass-half"></i> ${L('labelTerm')}</span><span class="repro-info-value">${weeks}/${duration} ${L('weeksLabel')} (${days} ${L('daysLabel')})</span></div>
            <div class="repro-info-row"><span class="repro-info-label"><i class="fa-regular fa-calendar-check"></i> ${L('labelDueDate')}</span><span class="repro-info-value">${dueDateStr}</span></div>
            <div class="repro-info-row"><span class="repro-info-label"><i class="fa-solid fa-baby"></i> ${L('labelFetus')}</span><span class="repro-info-value">${fetusText} ${sexDisplay}</span></div>
            <div class="repro-info-row"><span class="repro-info-label"><i class="fa-solid fa-ruler"></i> ${L('labelSize')}</span><span class="repro-info-value" style="font-size:11px">${fetusSize}</span></div>
            <div class="repro-info-row"><span class="repro-info-label"><i class="fa-solid fa-heart-pulse"></i> ${L('labelHealth')}</span><span class="repro-info-value" style="color:${health.color}"><i class="fa-solid ${health.icon}"></i> ${health.text}</span></div>
            <div class="repro-info-row"><span class="repro-info-label"><i class="fa-solid fa-triangle-exclamation"></i> ${L('labelRisk')}</span><span class="repro-info-value" style="color:${riskColor}">${riskLabel}</span></div>
        </div>
        ${p.nextVisit ? `<div class="repro-next-visit"><i class="fa-solid fa-circle-info"></i> ${L('labelNextVisit')}: <span>${p.nextVisit}</span></div>` : ''}
        <div class="repro-progress-bar"><div class="repro-progress-fill" style="width:${progressPercent}%"></div></div>
        <div class="repro-progress-label">${progressPercent}% ${L('progressToBirth')}</div>
        ${s.showGenericRec !== false ? `<div class="repro-detail-block">
            <div class="repro-detail-heading"><i class="fa-solid fa-notes-medical"></i> ${L('symptomsTitle')}</div>
            <div class="repro-symptoms-text" style="margin-top:6px">${genericSymptoms}</div>
            <div class="repro-detail-sep"></div>
            <div class="repro-detail-heading"><i class="fa-solid fa-heart-circle-check"></i> ${L('genericRecTitle')}</div>
            <div class="repro-rec-text" style="margin-top:6px;color:#00ff88;font-size:11px">${genericRec}</div>
        </div>` : ''}
        ${personalRecHTML}
        ${complicationsHTML}
        <div class="repro-actions">
            <button id="repro-scan-btn" class="menu_button repro-scan-btn"><i class="fa-solid fa-satellite-dish"></i> ${L('btnScan')}</button>
            <button id="repro-reset" class="menu_button redWarningBG" style="font-size:11px"><i class="fa-solid fa-rotate-left"></i> ${L('btnReset')}</button>
        </div>
    `;

    setTimeout(() => {
        const doctorBtn = document.getElementById('repro-doctor-btn');
        if (doctorBtn) doctorBtn.onclick = () => { visitDoctor(); syncUI(); };

        const scanBtn = document.getElementById('repro-scan-btn');
        if (scanBtn) scanBtn.onclick = () => _triggerScan(scanBtn);

        const resetBtn = document.getElementById('repro-reset');
        if (resetBtn) resetBtn.onclick = () => {
            if (confirm(L('confirmResetPreg'))) { resetPregnancy(); showNotification(L('notifResetPreg'), 'info'); }
        };
    }, 10);
}


function _renderChildTracker(container, child) {
    const ageStr = formatChildAge(child.ageMonths);
    const isEn = L('_lang') === 'en';
    const sexStr = child.sex === 'M'
        ? `<i class="fa-solid fa-mars" style="color:#7ecfff"></i> ${L('sexMale')}`
        : child.sex === 'F'
            ? `<i class="fa-solid fa-venus" style="color:#ffb3de"></i> ${L('sexFemale')}`
            : `<i class="fa-solid fa-question"></i>`;
    const health = getHealthInfo(child.healthStatus || 'normal');
    const { current: milestones, next: nextMilestone } = getChildMilestones(child.ageMonths);
    const isBaby = child.ageMonths <= 12;

    const milestonesHTML = milestones.map(m =>
        `<div class="repro-milestone-item"><i class="fa-solid fa-circle-check" style="color:#00ff88"></i> <strong>${m.month} ${L('monthsLabel')}</strong> — ${m.text}</div>`
    ).join('');
    const nextHTML = nextMilestone
        ? `<div class="repro-milestone-next"><i class="fa-solid fa-arrow-right"></i> <strong>${nextMilestone.month} ${L('monthsLabel')}</strong> — ${nextMilestone.text}</div>`
        : '';

    // ─── Baby state panel (только для младенцев ≤ 12 мес) ───
    const babyMood = child.mood || 'happy';
    const babyHunger = child.hunger || 'full';
    const babyDiaper = child.diaper || 'clean';
    const lang = isEn ? 'en' : 'ru';
    const traits = getBabyTraitsList(lang);
    const activeTags = child.traits || [];

    const moodOptions = isEn
        ? [{ v: 'happy', e: '😊', l: 'Happy', c: '#00ff88' }, { v: 'fussy', e: '😤', l: 'Fussy', c: '#ffcc44' }, { v: 'crying', e: '😢', l: 'Crying', c: '#ff6b6b' }, { v: 'sleepy', e: '😴', l: 'Sleepy', c: '#74b9ff' }]
        : [{ v: 'happy', e: '😊', l: 'Доволен', c: '#00ff88' }, { v: 'fussy', e: '😤', l: 'Капризничает', c: '#ffcc44' }, { v: 'crying', e: '😢', l: 'Плачет', c: '#ff6b6b' }, { v: 'sleepy', e: '😴', l: 'Сонный', c: '#74b9ff' }];
    const hungerOptions = isEn
        ? [{ v: 'full', e: '🍼', l: 'Full', c: '#00ff88' }, { v: 'hungry', e: '😋', l: 'Hungry', c: '#ffcc44' }, { v: 'starving', e: '😭', l: 'Starving', c: '#ff6b6b' }]
        : [{ v: 'full', e: '🍼', l: 'Сытый', c: '#00ff88' }, { v: 'hungry', e: '😋', l: 'Голодный', c: '#ffcc44' }, { v: 'starving', e: '😭', l: 'Очень голодный', c: '#ff6b6b' }];
    const diaperOptions = isEn
        ? [{ v: 'clean', e: '✨', l: 'Clean', c: '#00ff88' }, { v: 'wet', e: '💧', l: 'Wet', c: '#ffcc44' }, { v: 'dirty', e: '💩', l: 'Dirty', c: '#ff6b6b' }]
        : [{ v: 'clean', e: '✨', l: 'Чистый', c: '#00ff88' }, { v: 'wet', e: '💧', l: 'Мокрый', c: '#ffcc44' }, { v: 'dirty', e: '💩', l: 'Грязный', c: '#ff6b6b' }];

    const moodCurrent = moodOptions.find(o => o.v === babyMood) || moodOptions[0];
    const hungerCurrent = hungerOptions.find(o => o.v === babyHunger) || hungerOptions[0];
    const diaperCurrent = diaperOptions.find(o => o.v === babyDiaper) || diaperOptions[0];

    const makePillButtons = (options, field, current) => options.map(o =>
        `<button class="repro-baby-pill${o.v === current.v ? ' active' : ''}" data-field="${field}" data-value="${o.v}" style="${o.v === current.v ? `background:${o.c}22;border-color:${o.c};color:${o.c}` : ''}">${o.e} ${o.l}</button>`
    ).join('');

    const babyStateHTML = isBaby ? `
        <div class="repro-baby-state">
            <div class="repro-section-title" style="margin-bottom:8px"><i class="fa-solid fa-baby"></i> ${isEn ? 'Baby Status' : 'Состояние малыша'}</div>

            <div class="repro-baby-state-row">
                <span class="repro-baby-state-label">${moodCurrent.e} ${isEn ? 'Mood' : 'Настроение'}</span>
                <div class="repro-baby-pills">${makePillButtons(moodOptions, 'mood', moodCurrent)}</div>
            </div>
            <div class="repro-baby-state-row">
                <span class="repro-baby-state-label">${hungerCurrent.e} ${isEn ? 'Hunger' : 'Голод'}</span>
                <div class="repro-baby-pills">${makePillButtons(hungerOptions, 'hunger', hungerCurrent)}</div>
            </div>
            <div class="repro-baby-state-row">
                <span class="repro-baby-state-label">${diaperCurrent.e} ${isEn ? 'Diaper' : 'Памперс'}</span>
                <div class="repro-baby-pills">${makePillButtons(diaperOptions, 'diaper', diaperCurrent)}</div>
            </div>

            <div class="repro-baby-state-summary">
                ${moodCurrent.e} <span style="color:${moodCurrent.c}">${moodCurrent.l}</span>
                &nbsp;·&nbsp; ${hungerCurrent.e} <span style="color:${hungerCurrent.c}">${hungerCurrent.l}</span>
                &nbsp;·&nbsp; ${diaperCurrent.e} <span style="color:${diaperCurrent.c}">${diaperCurrent.l}</span>
            </div>
        </div>

        <div class="repro-baby-traits">
            <div class="repro-section-title" style="margin-bottom:4px"><i class="fa-solid fa-star"></i> ${isEn ? 'Traits' : 'Характер'} <span style="opacity:0.4;font-size:10px">(${isEn ? 'max 5, auto-detected by Extra API' : 'макс. 5, Extra API определяет автоматически'})</span></div>
            <div class="repro-baby-trait-chips">
                ${traits.map(t => `<button class="repro-trait-chip${activeTags.includes(t.id) ? ' active' : ''}" data-trait="${t.id}" style="${activeTags.includes(t.id) ? `background:${t.color}22;border-color:${t.color};color:${t.color}` : ''}">${t.label}</button>`).join('')}
            </div>
        </div>
    ` : `
        <div class="repro-baby-traits" style="border-color:rgba(255,255,255,0.07)">
            <div class="repro-section-title" style="margin-bottom:4px"><i class="fa-solid fa-star"></i> ${isEn ? 'Traits' : 'Характер'} <span style="opacity:0.4;font-size:10px">(${isEn ? 'auto-detected by Extra API' : 'Extra API определяет автоматически'})</span></div>
            <div class="repro-baby-trait-chips">
                ${traits.map(t => `<button class="repro-trait-chip${activeTags.includes(t.id) ? ' active' : ''}" data-trait="${t.id}" style="${activeTags.includes(t.id) ? `background:${t.color}22;border-color:${t.color};color:${t.color}` : ''}">${t.label}</button>`).join('')}
            </div>
        </div>
    `;

    // Блок особых состояний/заболеваний (для всех возрастов)
    const activeConditions = child.conditions || [];
    const conditionsHTML = `
        <div class="repro-baby-traits" style="margin-top:8px;border-color:rgba(255,100,100,0.18)">
            <div class="repro-section-title" style="margin-bottom:6px;color:rgba(255,150,150,0.85)"><i class="fa-solid fa-dna"></i> ${isEn ? 'Special Conditions' : 'Особые состояния'} <span style="opacity:0.4;font-size:10px">(${isEn ? 'auto-detected by Extra API' : 'Extra API находит из чата'})</span></div>
            <div id="repro-conditions-tags" style="display:flex;flex-wrap:wrap;gap:5px;min-height:20px">
                ${activeConditions.length > 0
                    ? activeConditions.map(c => `<span class="repro-condition-tag" data-condition="${c}">${c} <button class="repro-condition-remove" data-condition="${c}" title="${isEn ? 'Remove' : 'Удалить'}">×</button></span>`).join('')
                    : `<span style="opacity:0.35;font-size:11px;font-style:italic">${isEn ? 'none detected yet' : 'не обнаружено'}</span>`
                }
            </div>
            <div class="flex-container" style="gap:5px;margin-top:7px;align-items:center">
                <input type="text" id="repro-condition-input" class="text_pole" placeholder="${isEn ? 'heterochromia, blindness...' : 'гетерохромия, слепота...'}" style="flex:1;font-size:11px">
                <button id="repro-condition-add" class="menu_button" style="padding:4px 10px;font-size:11px"><i class="fa-solid fa-plus"></i></button>
            </div>
        </div>
    `;


    // Progress bar: для младенцев — месяцы 0-12, для остальных — общий возраст в годах
    let progressHTML = '';
    if (isBaby) {
        const babyProgress = Math.round((child.ageMonths / 12) * 100);
        progressHTML = `
            <div class="repro-progress-bar" style="background:rgba(100,220,255,0.1);margin-bottom:3px">
                <div class="repro-progress-fill" style="width:${babyProgress}%;background:linear-gradient(90deg,#64dcff,#a3e8ff)"></div>
            </div>
            <div class="repro-progress-label">${babyProgress}% ${isEn ? 'of first year' : 'первого года'}</div>
        `;
    }

    container.innerHTML = `
        <div class="repro-status-badge repro-child-badge">
            <i class="fa-solid fa-baby"></i> ${isBaby ? (isEn ? '👶 Infant' : '👶 Младенец') : L('statusChild')}
        </div>
        <div class="repro-child-age">${ageStr}</div>
        ${progressHTML}
        <div class="repro-info-grid">
            <div class="repro-info-row"><span class="repro-info-label"><i class="fa-solid fa-venus-mars"></i> ${L('labelSex')}</span><span class="repro-info-value">${sexStr}</span></div>
            ${child.name ? `<div class="repro-info-row"><span class="repro-info-label"><i class="fa-solid fa-tag"></i> ${L('labelName')}</span><span class="repro-info-value">${child.name}</span></div>` : ''}
            <div class="repro-info-row"><span class="repro-info-label"><i class="fa-solid fa-heart-pulse"></i> ${L('labelHealth')}</span><span class="repro-info-value" style="color:${health.color}"><i class="fa-solid ${health.icon}"></i> ${health.text}</span></div>
        </div>
        ${child.lastIssue ? `<div class="repro-child-issue"><i class="fa-solid fa-triangle-exclamation"></i> ${child.lastIssue}</div>` : ''}
        ${child.notes ? `<div class="repro-child-notes" style="font-size:11px;opacity:0.7;margin:6px 0;">${child.notes}</div>` : ''}
        ${babyStateHTML}
        ${conditionsHTML}
        <div class="repro-detail-block">
            <div class="repro-detail-heading"><i class="fa-solid fa-seedling"></i> ${L('labelMilestones')}</div>
            ${milestonesHTML}
            ${nextHTML}
        </div>
        <div class="repro-actions">
            <button id="repro-scan-btn" class="menu_button repro-scan-btn"><i class="fa-solid fa-satellite-dish"></i> ${L('btnScan')}</button>
            <button id="repro-child-reset" class="menu_button redWarningBG" style="font-size:11px"><i class="fa-solid fa-rotate-left"></i> ${L('btnReset')}</button>
        </div>
    `;

    setTimeout(() => {
        const scanBtn = document.getElementById('repro-scan-btn');
        if (scanBtn) scanBtn.onclick = () => _triggerScan(scanBtn);

        const resetBtn = document.getElementById('repro-child-reset');
        if (resetBtn) resetBtn.onclick = () => {
            if (confirm(L('confirmResetChild'))) { resetChild(); syncUI(); };
        };

        // Baby state pills
        container.querySelectorAll('.repro-baby-pill').forEach(btn => {
            btn.addEventListener('click', () => {
                const field = btn.dataset.field;
                const value = btn.dataset.value;
                updateBabyState(field, value);
                syncUI();
            });
        });

        // Trait chips
        container.querySelectorAll('.repro-trait-chip').forEach(btn => {
            btn.addEventListener('click', () => {
                toggleBabyTrait(btn.dataset.trait);
                syncUI();
            });
        });

        // Conditions: remove
        container.querySelectorAll('.repro-condition-remove').forEach(btn => {
            btn.addEventListener('click', () => {
                removeCondition(btn.dataset.condition);
                syncUI();
            });
        });

        // Conditions: add
        const condInput = document.getElementById('repro-condition-input');
        const condAddBtn = document.getElementById('repro-condition-add');
        if (condAddBtn && condInput) {
            const doAdd = () => {
                if (addCondition(condInput.value)) {
                    condInput.value = '';
                    syncUI();
                }
            };
            condAddBtn.addEventListener('click', doAdd);
            condInput.addEventListener('keydown', e => { if (e.key === 'Enter') doAdd(); });
        }
    }, 10);
}

function _getCyclePhaseDetail(day) {
    const isEn = L('_lang') === 'en';
    const phases = isEn ? [
        { maxDay: 5,  title: 'Menstruation',     symptoms: ['uterine cramps', 'lower back pain', 'fatigue', 'headache', 'mood swings', 'bloating', 'heavy discharge'], rec: 'Rest, warmth, avoid strenuous exercise. Pain relievers if needed.' },
        { maxDay: 11, title: 'Follicular phase', symptoms: ['energy returning', 'improved mood', 'light discharge', 'slight breast tenderness'], rec: 'Good time for active exercise and new projects.' },
        { maxDay: 16, title: 'Ovulation',        symptoms: ['lower abdomen pain (Mittelschmerz)', 'transparent discharge', 'libido peak', 'elevated basal temp'], rec: 'Peak fertility window. Chance of conception is highest.' },
        { maxDay: 28, title: 'Luteal phase',     symptoms: ['PMS symptoms', 'breast swelling', 'irritability', 'fatigue', 'appetite increase', 'bloating'], rec: 'Reduce caffeine and salt. Light exercise helps.' },
    ] : [
        { maxDay: 5,  title: 'Менструация',        symptoms: ['спазмы матки', 'боли в пояснице', 'усталость', 'головная боль', 'перепады настроения', 'вздутие живота', 'обильные выделения'], rec: 'Отдых, тепло, избегать интенсивных нагрузок. При болях — обезболивающее.' },
        { maxDay: 11, title: 'Фолликулярная фаза', symptoms: ['прилив энергии', 'улучшение настроения', 'лёгкие выделения', 'небольшая чувствительность груди'], rec: 'Хорошее время для активных тренировок. Выработка эстрогена растёт.' },
        { maxDay: 16, title: 'Овуляция',            symptoms: ['тянущая боль внизу живота', 'прозрачные выделения', 'пик либидо', 'повышение базальной температуры'], rec: 'Пик фертильности. Вероятность зачатия максимальна.' },
        { maxDay: 28, title: 'Лютеиновая фаза',     symptoms: ['симптомы ПМС', 'нагрубание груди', 'раздражительность', 'усталость', 'повышение аппетита', 'вздутие'], rec: 'Снизить кофеин и соль. Релаксация и лёгкие упражнения.' },
    ];
    const phase = phases.find(p => day <= p.maxDay) || phases[phases.length - 1];
    return `
        <div class="repro-detail-block" style="margin-top:10px">
            <div class="repro-detail-heading"><i class="fa-solid fa-circle-info" style="color:#88dd88"></i> ${phase.title}</div>
            <div class="repro-symptoms-text" style="margin-top:6px">${phase.symptoms.join(', ')}</div>
            <div class="repro-detail-sep"></div>
            <div class="repro-rec-text" style="color:#00ff88;font-size:11px">${phase.rec}</div>
        </div>
    `;
}

function _renderCycleTracker(container, s) {
    const day = s.cycleDay;
    const cycleLength = 28;
    const phaseInfo = getPhaseInfo(day);
    const progressPercent = Math.round((day / cycleLength) * 100);

    // Days until ovulation (peak fertility around day 14)
    const ovulationDay = 14;
    const daysToOvulation = day < ovulationDay ? ovulationDay - day : (day === ovulationDay ? 0 : cycleLength - day + ovulationDay);

    // Fertility window: days 11-16
    const isFertile = day >= 11 && day <= 16;
    const isOvulation = day >= 13 && day <= 15;
    const fertileColor = isOvulation ? '#ff9ff3' : (isFertile ? '#ffcc44' : '#88dd88');
    const fertileLabel = isOvulation
        ? (L('_lang') === 'en' ? '🌟 peak fertility' : '🌟 пик фертильности')
        : (isFertile
            ? (L('_lang') === 'en' ? '⚡ fertile window' : '⚡ окно фертильности')
            : (L('_lang') === 'en' ? 'not fertile' : 'не фертильный'));

    // Progress bar gradient by phase
    const barGradient = day <= 5
        ? 'linear-gradient(90deg, #ff6b6b, #ff8e8e)'    // menstruation — red
        : day <= 11
        ? 'linear-gradient(90deg, #ffcc44, #ffe08a)'    // follicular — yellow
        : day <= 16
        ? 'linear-gradient(90deg, #ff9ff3, #ffc2d1)'    // ovulation — pink
        : 'linear-gradient(90deg, #4a9eff, #74b9ff)';   // luteal — blue

    container.innerHTML = `
        <div class="repro-status-badge repro-cycle-badge">
            <i class="fa-solid ${phaseInfo.icon}" style="color:${phaseInfo.color}"></i> ${phaseInfo.name}
        </div>

        <div class="repro-cycle-display">
            <span class="repro-cycle-day" style="color:${phaseInfo.color};text-shadow:0 0 20px ${phaseInfo.color}66">${day}</span><span class="repro-cycle-total">/${cycleLength}</span>
        </div>

        <div class="repro-progress-bar" style="background:rgba(255,255,255,0.08);margin-bottom:3px">
            <div class="repro-progress-fill" style="width:${progressPercent}%;background:${barGradient}"></div>
        </div>
        <div class="repro-progress-label">${progressPercent}% — ${phaseInfo.name}</div>

        <div class="repro-info-grid">
            <div class="repro-info-row">
                <span class="repro-info-label"><i class="fa-solid fa-calendar-day"></i> ${L('_lang') === 'en' ? 'Cycle day' : 'День цикла'}</span>
                <span class="repro-info-value" style="color:${phaseInfo.color}">${day} / ${cycleLength}</span>
            </div>
            <div class="repro-info-row">
                <span class="repro-info-label"><i class="fa-solid fa-droplet"></i> ${L('_lang') === 'en' ? 'Phase' : 'Фаза'}</span>
                <span class="repro-info-value" style="color:${phaseInfo.color}">${phaseInfo.name}</span>
            </div>
            <div class="repro-info-row">
                <span class="repro-info-label"><i class="fa-solid fa-seedling"></i> ${L('_lang') === 'en' ? 'Fertility' : 'Фертильность'}</span>
                <span class="repro-info-value" style="color:${fertileColor};font-size:11px">${fertileLabel}</span>
            </div>
            <div class="repro-info-row">
                <span class="repro-info-label"><i class="fa-solid fa-egg"></i> ${L('_lang') === 'en' ? 'Until ovulation' : 'До овуляции'}</span>
                <span class="repro-info-value" style="color:#88dd88">${daysToOvulation === 0 ? (L('_lang') === 'en' ? 'today' : 'сегодня') : `${daysToOvulation} ${L('daysLabel')}`}</span>
            </div>
        </div>

        ${_getCyclePhaseDetail(day)}

        <hr style="margin:12px 0;opacity:0.2">
        <div class="repro-cycle-manual">
            <label style="font-size:12px;opacity:0.8">${L('manualCycleLabel')}</label>
            <div class="flex-container" style="gap:6px;margin-top:5px;align-items:center">
                <input type="number" id="repro-cycleday" min="1" max="28" value="${day}" class="text_pole" style="width:60px">
                <button id="repro-setcycle" class="menu_button" style="padding:5px 10px"><i class="fa-solid fa-check"></i></button>
            </div>
        </div>

        <hr style="margin:12px 0;opacity:0.2">
        <div style="font-size:12px;opacity:0.7;margin-bottom:8px">${L('manualSetStatus')}</div>
        <div class="repro-manual-btns">
            <button id="repro-manual-pregnant" class="menu_button" style="background:rgba(255,159,243,0.15)"><i class="fa-solid fa-person-pregnant"></i> ${L('statusPregnant')}</button>
            <button id="repro-manual-child" class="menu_button" style="background:rgba(100,220,255,0.15)"><i class="fa-solid fa-baby"></i> ${L('statusChild')}</button>
        </div>
        <div id="repro-manual-preg-form" style="display:none;margin-top:10px;padding:10px;background:rgba(255,159,243,0.08);border-radius:8px">
            <div class="flex-container" style="gap:5px;flex-wrap:wrap;align-items:center">
                <select id="repro-manual-count" class="text_pole" style="width:80px">
                    <option value="1">${L('fetusOne')}</option><option value="2">${L('fetusTwo')}</option><option value="3">${L('fetusThree')}</option>
                </select>
                <input id="repro-manual-weeks" type="number" class="text_pole" value="1" min="0" max="100" style="width:55px">
                <span style="font-size:11px;opacity:0.7">${L('manualWeeksOf')}</span>
                <input id="repro-manual-duration" type="number" class="text_pole" value="40" min="4" max="100" style="width:50px">
            </div>
            <div class="flex-container" style="gap:5px;margin-top:6px;align-items:center">
                <label style="font-size:11px;opacity:0.7">${L('manualRpDate')}</label>
                <input id="repro-manual-rpdate" type="date" class="text_pole" style="width:140px">
                <button id="repro-setpregnant" class="menu_button" style="background:#ff9ff3;color:#1a1a2e"><i class="fa-solid fa-person-pregnant"></i> ${L('btnSetPregnant')}</button>
            </div>
        </div>
        <div id="repro-manual-child-form" style="display:none;margin-top:10px;padding:10px;background:rgba(100,220,255,0.08);border-radius:8px">
            <div class="flex-container" style="gap:5px;flex-wrap:wrap;align-items:center">
                <input id="repro-child-months" type="number" class="text_pole" value="0" min="0" max="216" style="width:60px">
                <span style="font-size:11px;opacity:0.7">${L('manualMonths')}</span>
                <select id="repro-child-sex" class="text_pole" style="width:90px">
                    <option value="">${L('labelSex')}?</option><option value="M">${L('sexMale')}</option><option value="F">${L('sexFemale')}</option>
                </select>
                <input id="repro-child-name" type="text" class="text_pole" placeholder="${L('labelName')}" style="width:90px">
                <button id="repro-setchild" class="menu_button" style="background:#64dcff;color:#1a1a2e"><i class="fa-solid fa-baby"></i> ${L('btnSetChild')}</button>
            </div>
        </div>

        <hr style="margin:12px 0;opacity:0.2">
        <button id="repro-scan-btn" class="menu_button repro-scan-btn repro-scan-big"><i class="fa-solid fa-satellite-dish"></i> ${L('btnScanCtx')}</button>
        <div style="text-align:center;font-size:10px;opacity:0.4;margin-top:4px">${L('btnScanHint')}</div>
    `;

    setTimeout(() => {
        document.getElementById('repro-setcycle')?.addEventListener('click', () => {
            const input = document.getElementById('repro-cycleday');
            const value = Math.max(1, Math.min(28, parseInt(input.value) || 14));
            input.value = value;
            s.cycleDay = value;
            s.lastCycleUpdate = Date.now();
            saveSettingsDebounced();
            updatePromptInjection();
            syncUI();
            showNotification(`День цикла: ${value}`, 'info');
        });

        document.getElementById('repro-manual-pregnant')?.addEventListener('click', () => {
            const form = document.getElementById('repro-manual-preg-form');
            const childForm = document.getElementById('repro-manual-child-form');
            form.style.display = form.style.display === 'none' ? 'block' : 'none';
            if (childForm) childForm.style.display = 'none';
        });

        document.getElementById('repro-manual-child')?.addEventListener('click', () => {
            const form = document.getElementById('repro-manual-child-form');
            const pregForm = document.getElementById('repro-manual-preg-form');
            form.style.display = form.style.display === 'none' ? 'block' : 'none';
            if (pregForm) pregForm.style.display = 'none';
        });

        document.getElementById('repro-setpregnant')?.addEventListener('click', () => {
            const count = parseInt(document.getElementById('repro-manual-count').value);
            const duration = Math.max(4, Math.min(100, parseInt(document.getElementById('repro-manual-duration').value) || 40));
            const weeks = Math.max(0, Math.min(duration, parseInt(document.getElementById('repro-manual-weeks').value) || 1));
            const rpDateInput = document.getElementById('repro-manual-rpdate').value;

            applyExtraApiResult({
                status: 'pregnant',
                weeks,
                fetusCount: count,
                fetusSex: s.hideGenderUntilReveal ? [] : Array.from({ length: count }, () => roll(2) === 1 ? 'M' : 'F'),
            });
            s.pregnancyDuration = duration;
            const p2 = getPregnancyData();
            if (rpDateInput) {
                p2.rpDate = new Date(rpDateInput).toISOString();
                const cd = calculateConceptionDate(new Date(p2.rpDate), weeks);
                if (cd) p2.conceptionDate = cd.toISOString();
            }
            saveSettingsDebounced();
            updatePromptInjection();
            syncUI();
            showNotification(`<i class="fa-solid fa-person-pregnant"></i> ${L('statusPregnant')}: ${weeks}/${duration} ${L('weeksLabel')}`, 'success');
        });

        document.getElementById('repro-setchild')?.addEventListener('click', () => {
            const months = Math.max(0, parseInt(document.getElementById('repro-child-months').value) || 0);
            const sex = document.getElementById('repro-child-sex').value || null;
            const name = document.getElementById('repro-child-name').value.trim();
            setChildManually(months, sex, name);
            updatePromptInjection();
            syncUI();
        });

        const scanBtn = document.getElementById('repro-scan-btn');
        if (scanBtn) scanBtn.onclick = () => _triggerScan(scanBtn);
    }, 10);
}

function _updateSettingsPanel(s) {
    const contraSelect = document.getElementById('repro-contraception');
    if (contraSelect) contraSelect.value = s.contraception;

    const durationSelect = document.getElementById('repro-duration');
    const durationCustom = document.getElementById('repro-duration-custom');
    if (durationSelect) {
        const dur = s.pregnancyDuration || 40;
        const standardValues = ['12', '16', '20', '24', '28', '32', '36', '40'];
        if (standardValues.includes(String(dur))) {
            durationSelect.value = String(dur);
            if (durationCustom) durationCustom.style.display = 'none';
        } else {
            durationSelect.value = 'custom';
            if (durationCustom) { durationCustom.style.display = 'inline-block'; durationCustom.value = dur; }
        }
    }

    const hideGenderEl = document.getElementById('repro-hide-gender');
    if (hideGenderEl) hideGenderEl.checked = s.hideGenderUntilReveal;

    const scanIntervalEl = document.getElementById('repro-scan-interval');
    if (scanIntervalEl) scanIntervalEl.value = s.scanInterval || 10;

    const scanNotesEl = document.getElementById('repro-scan-notes');
    if (scanNotesEl) scanNotesEl.value = s.scanNotes || '';

    const showPersonalEl = document.getElementById('repro-show-personal-rec');
    if (showPersonalEl) showPersonalEl.checked = s.showPersonalRec !== false;

    const showGenericEl = document.getElementById('repro-show-generic-rec');
    if (showGenericEl) showGenericEl.checked = s.showGenericRec !== false;

    const apiEndpoint = document.getElementById('repro-api-endpoint');
    const apiKey = document.getElementById('repro-api-key');
    const apiModel = document.getElementById('repro-api-model');
    const apiEnabled = document.getElementById('repro-api-enabled');
    if (apiEndpoint) apiEndpoint.value = s.extraApi?.endpoint || '';
    if (apiKey) apiKey.value = s.extraApi?.key || '';
    if (apiModel) apiModel.value = s.extraApi?.model || '';
    if (apiEnabled) apiEnabled.checked = s.extraApi?.enabled || false;

    // Badge settings
    const badge = s.chatBadge || {};
    const badgeEnabled = document.getElementById('repro-badge-enabled');
    const badgePosition = document.getElementById('repro-badge-position');
    const badgeDefaultRad = document.getElementById('repro-badge-default');
    const badgeCustomRad = document.getElementById('repro-badge-custom');
    const badgeCustomArea = document.getElementById('repro-badge-custom-area');
    if (badgeEnabled) badgeEnabled.checked = badge.enabled || false;
    if (badgePosition) badgePosition.value = badge.position || 'after';
    if (badgeDefaultRad) badgeDefaultRad.checked = !badge.useCustom;
    if (badgeCustomRad) badgeCustomRad.checked = !!badge.useCustom;
    if (badgeCustomArea) badgeCustomArea.style.display = badge.useCustom ? 'block' : 'none';
    // Populate textareas with saved or default templates
    const bPreg = document.getElementById('repro-bhtml-pregnancy');
    const bCycl = document.getElementById('repro-bhtml-cycle');
    const bChld = document.getElementById('repro-bhtml-child');
    if (bPreg) bPreg.value = badge.custom?.pregnancy || DEFAULT_TEMPLATES.pregnancy;
    if (bCycl) bCycl.value = badge.custom?.cycle    || DEFAULT_TEMPLATES.cycle;
    if (bChld) bChld.value = badge.custom?.child     || DEFAULT_TEMPLATES.child;
}

// ───────────────────────────────────────────
// Диалог пожеланий перед сканом
// ───────────────────────────────────────────
function _showPrefsDialog(onConfirm) {
    // Удаляем старый диалог если есть
    document.getElementById('repro-prefs-dialog')?.remove();

    const overlay = document.createElement('div');
    overlay.id = 'repro-prefs-dialog';
    overlay.className = 'repro-prefs-overlay';
    overlay.innerHTML = `
        <div class="repro-prefs-box" style="position:relative">
            <button id="repro-prefs-close" style="position:absolute;top:10px;right:12px;background:none;border:none;color:inherit;font-size:18px;line-height:1;cursor:pointer;opacity:0.5;padding:0" title="Закрыть">&times;</button>
            <div class="repro-prefs-title">${L('prefsDialogTitle')}</div>
            <div class="repro-prefs-hint">${L('prefsDialogHint')}</div>
            <textarea id="repro-prefs-input" class="text_pole repro-prefs-textarea"
                rows="3" placeholder="${L('prefsDialogPlaceholder')}"></textarea>
            <div class="repro-prefs-btns">
                <button id="repro-prefs-scan" class="menu_button repro-prefs-scan-btn">
                    <i class="fa-solid fa-satellite-dish"></i> ${L('prefsScanBtn')}
                </button>
                <button id="repro-prefs-skip" class="menu_button">
                    ${L('prefsSkipBtn')}
                </button>
            </div>
        </div>
    `;

    document.body.appendChild(overlay);

    const close = () => overlay.remove();

    overlay.addEventListener('click', (e) => {
        if (e.target === overlay) close();
    });

    document.getElementById('repro-prefs-close').addEventListener('click', () => close());

    document.getElementById('repro-prefs-scan').addEventListener('click', () => {
        const notes = document.getElementById('repro-prefs-input').value.trim();
        close();
        onConfirm(notes || null);
    });

    document.getElementById('repro-prefs-skip').addEventListener('click', () => {
        close();
        onConfirm(null);
    });

    // Фокус на textarea
    setTimeout(() => document.getElementById('repro-prefs-input')?.focus(), 50);
}

// ───────────────────────────────────────────
// Триггер сканирования контекста
// ───────────────────────────────────────────
function _triggerScan(btn) {
    _showPrefsDialog((tempNotes) => {
        if (btn) {
            btn.disabled = true;
            btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Сканирую...';
        }

        const s = getSettings();
        const origNotes = s.scanNotes;
        // Временно подставляем пожелания (одноразово для этого скана)
        if (tempNotes) {
            s.scanNotes = (origNotes ? origNotes + '\n' : '') + tempNotes;
        }

        scanContextAndDetect(true).finally(() => {
            // Восстанавливаем оригинальные пожелания
            s.scanNotes = origNotes;

            if (btn) {
                btn.disabled = false;
                btn.innerHTML = '<i class="fa-solid fa-satellite-dish"></i> Пересканировать';
            }
        });
    });
}

// ───────────────────────────────────────────
// Переключение табов
// ───────────────────────────────────────────
function _switchTab(tabId) {
    document.querySelectorAll('.repro-tab-content').forEach(el => el.classList.remove('active'));
    document.querySelectorAll('.repro-tab-btn').forEach(el => el.classList.remove('active'));
    const content = document.getElementById(`repro-tab-${tabId}`);
    const btn = document.querySelector(`.repro-tab-btn[data-tab="${tabId}"]`);
    if (content) content.classList.add('active');
    if (btn) btn.classList.add('active');
}

// ───────────────────────────────────────────
// setupUI — создаёт HTML и привязывает события
// ───────────────────────────────────────────
export function setupUI() {
    try {
        const s = getSettings();

        const settingsHtml = `
<div class="reproductive-system-settings">
    <div class="inline-drawer">
        <div class="inline-drawer-toggle inline-drawer-header">
            <b>${L('title')}</b>
            <div class="inline-drawer-icon fa-solid fa-circle-chevron-down down"></div>
        </div>
        <div class="inline-drawer-content">

            <!-- Checkboxes row -->
            <div class="flex-container repro-top-checks">
                <label class="checkbox_label"><input type="checkbox" id="repro-enabled"><span>${L('enabled')}</span></label>
                <label class="checkbox_label"><input type="checkbox" id="repro-notify"><span>${L('notifications')}</span></label>
            </div>

            <hr class="repro-divider">

            <!-- Tabs -->
            <div class="repro-tabs">
                <button class="repro-tab-btn active" data-tab="tracker">${L('tabTracker')}</button>
                <button class="repro-tab-btn" data-tab="settings">${L('tabSettings')}</button>
                <button class="repro-tab-btn" data-tab="badge"><i class="fa-solid fa-code"></i> HTML</button>
            </div>

            <!-- TAB: TRACKER -->
            <div class="repro-tab-content active" id="repro-tab-tracker">
                <div id="repro-tracker-content">
                    <!-- Заполняется через syncUI() -->
                </div>
            </div>

            <!-- TAB: HTML BADGE -->
            <div class="repro-tab-content" id="repro-tab-badge">

                <!-- Включить / позиция -->
                <div class="repro-section">
                    <div class="flex-container" style="gap:10px;align-items:center;flex-wrap:wrap">
                        <label class="checkbox_label">
                            <input type="checkbox" id="repro-badge-enabled">
                            <span>${L('badgeShowInChat')}</span>
                        </label>
                        <select id="repro-badge-position" class="text_pole" style="width:auto;flex:1">
                            <option value="after">${L('badgePosAfter')}</option>
                            <option value="before">${L('badgePosBefore')}</option>
                            <option value="floating">${L('badgePosFloat')}</option>
                        </select>
                    </div>
                </div>

                <hr class="repro-divider">

                <!-- Дефолт / Свой -->
                <div class="repro-section">
                    <div class="repro-section-title"><i class="fa-solid fa-palette"></i> ${L('badgeTemplateSection')}</div>
                    <div class="flex-container" style="gap:10px">
                        <label class="checkbox_label">
                            <input type="radio" name="repro-badge-mode" id="repro-badge-default" value="default">
                            <span>${L('badgeTemplateDefault')}</span>
                        </label>
                        <label class="checkbox_label">
                            <input type="radio" name="repro-badge-mode" id="repro-badge-custom" value="custom">
                            <span>${L('badgeTemplateCustom')}</span>
                        </label>
                    </div>
                    <div style="font-size:10px;opacity:0.4;margin-top:2px">${L('badgeTemplateHint')}</div>
                </div>

                <!-- HTML редакторы (только при custom) -->
                <div id="repro-badge-custom-area" style="display:none">
                    <!-- Переключатель статусов -->
                    <div class="repro-badge-sub-tabs">
                        <button class="repro-badge-sub-tab active" data-btab="pregnancy"><i class="fa-solid fa-person-pregnant"></i> ${L('badgeTabPregnancy')}</button>
                        <button class="repro-badge-sub-tab" data-btab="cycle"><i class="fa-solid fa-droplet"></i> ${L('badgeTabCycle')}</button>
                        <button class="repro-badge-sub-tab" data-btab="child"><i class="fa-solid fa-baby"></i> ${L('badgeTabChild')}</button>
                    </div>

                    <!-- Беременность -->
                    <div class="repro-badge-editor-panel active" id="repro-beditor-pregnancy">
                        <textarea id="repro-bhtml-pregnancy" class="text_pole repro-html-editor" rows="7"
                            placeholder="${L('badgePlaceholderPregnancy')}"></textarea>
                        <details class="repro-detail-block" style="margin-top:6px">
                            <summary><i class="fa-solid fa-list"></i> ${L('badgePhPregnancy')}</summary>
                            <table class="repro-placeholder-table">
                                <tr><td>{{weeks}}</td><td>${L('badgePhWeeks')}</td></tr>
                                <tr><td>{{trimester}}</td><td>${L('badgePhTrimester')}</td></tr>
                                <tr><td>{{dueDate}}</td><td>${L('badgePhDueDate')}</td></tr>
                                <tr><td>{{fetusCount}}</td><td>${L('badgePhFetusCount')}</td></tr>
                                <tr><td>{{sex}}</td><td>${L('badgePhSex')}</td></tr>
                                <tr><td>{{health}}</td><td>${L('badgePhHealth')}</td></tr>
                                <tr><td>{{risk}}</td><td>${L('badgePhRisk')}</td></tr>
                                <tr><td>{{progress}}</td><td>${L('badgePhProgress')}</td></tr>
                                <tr><td>{{awareness}}</td><td>${L('badgePhAwareness')}</td></tr>
                                <tr><td>{{nextVisit}}</td><td>${L('badgePhNextVisit')}</td></tr>
                                <tr><td>{{#nextVisit}}...{{/nextVisit}}</td><td>${L('badgePhNextVisitCond')}</td></tr>
                            </table>
                        </details>
                    </div>

                    <!-- Цикл -->
                    <div class="repro-badge-editor-panel" id="repro-beditor-cycle">
                        <textarea id="repro-bhtml-cycle" class="text_pole repro-html-editor" rows="7"
                            placeholder="${L('badgePlaceholderCycle')}"></textarea>
                        <details class="repro-detail-block" style="margin-top:6px">
                            <summary><i class="fa-solid fa-list"></i> ${L('badgePhCycle')}</summary>
                            <table class="repro-placeholder-table">
                                <tr><td>{{cycleDay}}</td><td>${L('badgePhCycleDay')}</td></tr>
                                <tr><td>{{phase}}</td><td>${L('badgePhPhase')}</td></tr>
                                <tr><td>{{phaseRu}}</td><td>${L('badgePhPhaseRu')}</td></tr>
                                <tr><td>{{daysToOvulation}}</td><td>${L('badgePhDaysToOv')}</td></tr>
                                <tr><td>{{conception}}</td><td>${L('badgePhConception')}</td></tr>
                            </table>
                        </details>
                    </div>

                    <!-- Ребёнок -->
                    <div class="repro-badge-editor-panel" id="repro-beditor-child">
                        <textarea id="repro-bhtml-child" class="text_pole repro-html-editor" rows="7"
                            placeholder="${L('badgePlaceholderChild')}"></textarea>
                        <details class="repro-detail-block" style="margin-top:6px">
                            <summary><i class="fa-solid fa-list"></i> ${L('badgePhChild')}</summary>
                            <table class="repro-placeholder-table">
                                <tr><td>{{childAge}}</td><td>${L('badgePhChildAge')}</td></tr>
                                <tr><td>{{childAgeMonths}}</td><td>${L('badgePhChildAgeMonths')}</td></tr>
                                <tr><td>{{childName}}</td><td>${L('badgePhChildName')}</td></tr>
                                <tr><td>{{childSex}}</td><td>${L('badgePhChildSex')}</td></tr>
                                <tr><td>{{childHealth}}</td><td>${L('badgePhChildHealth')}</td></tr>
                                <tr><td>{{childIssue}}</td><td>${L('badgePhChildIssue')}</td></tr>
                                <tr><td>{{#childIssue}}...{{/childIssue}}</td><td>${L('badgePhChildIssueCond')}</td></tr>
                            </table>
                        </details>
                    </div>

                    <!-- Кнопки -->
                    <div class="flex-container" style="gap:6px;margin-top:8px">
                        <button id="repro-badge-save" class="menu_button" style="flex:1;background:rgba(0,255,136,0.12)">
                            <i class="fa-solid fa-floppy-disk"></i> ${L('badgeBtnSave')}
                        </button>
                        <button id="repro-badge-check" class="menu_button" style="flex:1">
                            <i class="fa-solid fa-vial"></i> ${L('badgeBtnCheck')}
                        </button>
                        <button id="repro-badge-reset" class="menu_button" style="padding:5px 8px" title="${L('badgeBtnResetTitle')}">
                            <i class="fa-solid fa-rotate-left"></i>
                        </button>
                    </div>
                </div>

                <!-- Превью -->
                <div id="repro-badge-preview-area" style="margin-top:6px">
                    <div class="repro-badge-preview-title">${L('badgePreviewTitle')}</div>
                    <div id="repro-badge-preview-content" class="repro-badge-preview">
                        <span style="opacity:0.3;font-size:10px">${L('badgePreviewEmpty')}</span>
                    </div>
                </div>

            </div>

            <!-- TAB: SETTINGS -->
            <div class="repro-tab-content" id="repro-tab-settings">

                <!-- Extra API -->
                <div class="repro-section">
                    <div class="repro-section-title"><i class="fa-solid fa-plug"></i> Extra API</div>
                    <label class="checkbox_label" style="margin-bottom:8px">
                        <input type="checkbox" id="repro-api-enabled">
                        <span>${L('settingsApiEnable')}</span>
                    </label>
                    <div class="repro-api-fields">
                        <div class="flex-container flexFlowColumn" style="gap:4px">
                            <label style="font-size:11px;opacity:0.7">${L('settingsEndpoint')}</label>
                            <input type="text" id="repro-api-endpoint" class="text_pole" placeholder="https://api.openai.com/v1">
                        </div>
                        <div class="flex-container flexFlowColumn" style="gap:4px;margin-top:6px">
                            <label style="font-size:11px;opacity:0.7">API Key</label>
                            <input type="password" id="repro-api-key" class="text_pole" placeholder="sk-...">
                        </div>
                        <div class="flex-container flexFlowColumn" style="gap:4px;margin-top:6px">
                            <label style="font-size:11px;opacity:0.7">${L('settingsModel')}</label>
                            <div class="flex-container" style="gap:5px">
                                <select id="repro-api-model" class="text_pole" style="flex:1">
                                    <option value="">${L('settingsModelPlaceholder')}</option>
                                </select>
                                <button id="repro-models-refresh" class="menu_button" style="padding:4px 8px" title="${L('settingsRefreshTitle')}"><i class="fa-solid fa-rotate"></i></button>
                            </div>
                        </div>
                        <div class="flex-container" style="gap:6px;margin-top:8px">
                            <button id="repro-api-test" class="menu_button" style="flex:1"><i class="fa-solid fa-vial"></i> ${L('settingsBtnTest')}</button>
                            <button id="repro-api-save" class="menu_button" style="flex:1;background:rgba(0,255,136,0.15)"><i class="fa-solid fa-floppy-disk"></i> ${L('settingsBtnSave')}</button>
                        </div>
                    </div>
                </div>

                <hr class="repro-divider">

                <!-- Скан интервал -->
                <div class="repro-section">
                    <div class="repro-section-title"><i class="fa-solid fa-clock"></i> ${L('settingsScanSection')}</div>
                    <div class="flex-container" style="gap:8px;align-items:center">
                        <label style="font-size:12px">${L('settingsScanEvery')}</label>
                        <input type="number" id="repro-scan-interval" class="text_pole" value="${s.scanInterval || 10}" min="3" max="100" style="width:60px">
                        <label style="font-size:12px">${L('settingsScanMessages')}</label>
                    </div>
                    <div style="font-size:10px;opacity:0.4;margin-top:3px">${L('settingsScanHint')}</div>

                    <!-- Пожелания пользователя для scan -->
                    <div style="margin-top:8px">
                        <label style="font-size:11px;opacity:0.7">${L('settingsSavedNotes')}</label>
                        <textarea id="repro-scan-notes" class="text_pole" rows="3" style="width:100%;margin-top:4px;font-size:11px;resize:vertical" placeholder="${L('settingsSavedNotesPlaceholder')}">${s.scanNotes || ''}</textarea>
                    </div>
                </div>

                <hr class="repro-divider">

                <!-- Отображение рекомендаций -->
                <div class="repro-section">
                    <div class="repro-section-title"><i class="fa-solid fa-eye"></i> ${L('settingsDisplaySection')}</div>
                    <label class="checkbox_label" style="margin-bottom:5px">
                        <input type="checkbox" id="repro-show-generic-rec">
                        <span>${L('settingsShowGenericRec')}</span>
                    </label>
                    <label class="checkbox_label">
                        <input type="checkbox" id="repro-show-personal-rec">
                        <span>${L('settingsShowPersonalRec')}</span>
                    </label>
                    <div style="font-size:10px;opacity:0.4;margin-top:3px">${L('settingsDisplayHint')}</div>
                </div>

                <hr class="repro-divider">

                <!-- Контрацепция -->
                <div class="repro-section">
                    <div class="repro-section-title"><i class="fa-solid fa-shield-halved"></i> ${L('settingsContraSection')}</div>
                    <select id="repro-contraception" class="text_pole">
                        <option value="none">${L('contraceptionTypes.none')}</option>
                        <option value="condom">${L('contraceptionTypes.condom')}</option>
                        <option value="pill">${L('contraceptionTypes.pill')}</option>
                        <option value="iud">${L('contraceptionTypes.iud')}</option>
                    </select>
                </div>

                <hr class="repro-divider">

                <!-- Беременность -->
                <div class="repro-section">
                    <div class="repro-section-title"><i class="fa-solid fa-person-pregnant"></i> ${L('settingsPregnancySection')}</div>
                    <div class="flex-container flexFlowColumn" style="gap:4px">
                        <label style="font-size:12px">${L('settingsDurationLabel')}</label>
                        <div class="flex-container" style="gap:5px;align-items:center">
                            <select id="repro-duration" class="text_pole" style="width:140px">
                                <option value="12">12 ${L('weeksLabel')} (~3 ${L('monthsLabel')})</option>
                                <option value="16">16 ${L('weeksLabel')} (~4 ${L('monthsLabel')})</option>
                                <option value="20">20 ${L('weeksLabel')} (~5 ${L('monthsLabel')})</option>
                                <option value="24">24 ${L('weeksLabel')} (~6 ${L('monthsLabel')})</option>
                                <option value="28">28 ${L('weeksLabel')} (~7 ${L('monthsLabel')})</option>
                                <option value="32">32 ${L('weeksLabel')} (~8 ${L('monthsLabel')})</option>
                                <option value="36">36 ${L('weeksLabel')} (~9 ${L('monthsLabel')})</option>
                                <option value="40">40 ${L('weeksLabel')} (std.)</option>
                                <option value="custom">${L('settingsDurationCustom')}</option>
                            </select>
                            <input type="number" id="repro-duration-custom" class="text_pole" style="width:60px;display:none" min="4" max="100" placeholder="${L('settingsDurationWeeksPlaceholder')}">
                        </div>
                    </div>
                    <label class="checkbox_label" style="margin-top:10px">
                        <input type="checkbox" id="repro-hide-gender">
                        <span>${L('settingsHideGender')}</span>
                    </label>
                    <div style="font-size:10px;opacity:0.4;margin-top:2px">${L('settingsHideGenderHint')}</div>
                </div>

                <hr class="repro-divider">
                <small style="opacity:0.4">${L('stats').replace('{checks}', s.totalChecks).replace('{conceptions}', s.totalConceptions)}</small>
            </div>

        </div>
    </div>
</div>`;

        $('#extensions_settings2').append(settingsHtml);

        // ── Глобальные чекбоксы ──
        $('#repro-enabled').on('change', function() {
            getSettings().isEnabled = this.checked;
            saveSettingsDebounced();
            updatePromptInjection();
        });

        $('#repro-notify').on('change', function() {
            getSettings().showNotifications = this.checked;
            saveSettingsDebounced();
        });

        // ── Таб-переключатель ──
        document.querySelectorAll('.repro-tab-btn').forEach(btn => {
            btn.addEventListener('click', () => _switchTab(btn.dataset.tab));
        });

        // ── Настройки: Extra API ──
        $('#repro-api-enabled').on('change', function() {
            if (!getSettings().extraApi) getSettings().extraApi = {};
            getSettings().extraApi.enabled = this.checked;
            saveSettingsDebounced();
        });

        $('#repro-api-save').on('click', function() {
            const s = getSettings();
            if (!s.extraApi) s.extraApi = {};
            s.extraApi.endpoint = $('#repro-api-endpoint').val().trim();
            s.extraApi.key = $('#repro-api-key').val().trim();
            s.extraApi.model = $('#repro-api-model').val();
            saveSettingsDebounced();
            showNotification('✅ Extra API сохранён', 'success');
        });

        $('#repro-api-test').on('click', function() {
            const s = getSettings();
            if (!s.extraApi) s.extraApi = {};
            s.extraApi.endpoint = $('#repro-api-endpoint').val().trim();
            s.extraApi.key = $('#repro-api-key').val().trim();
            s.extraApi.model = $('#repro-api-model').val();
            testConnection();
        });

        $('#repro-models-refresh').on('click', async function() {
            const s = getSettings();
            if (!s.extraApi) s.extraApi = {};
            s.extraApi.endpoint = $('#repro-api-endpoint').val().trim();
            s.extraApi.key = $('#repro-api-key').val().trim();

            const btn = this;
            btn.disabled = true;
            const models = await refreshModels();
            btn.disabled = false;

            const select = document.getElementById('repro-api-model');
            if (select && models.length > 0) {
                const current = s.extraApi.model || '';
                select.innerHTML = '<option value="">— выбери модель —</option>' +
                    models.map(m => `<option value="${m}" ${m === current ? 'selected' : ''}>${m}</option>`).join('');
            }
        });

        // ── Настройки: Интервал скана ──
        $('#repro-scan-interval').on('change', function() {
            getSettings().scanInterval = Math.max(3, parseInt(this.value) || 10);
            saveSettingsDebounced();
        });

        // ── Настройки: Контрацепция ──
        $('#repro-contraception').on('change', function() {
            getSettings().contraception = this.value;
            saveSettingsDebounced();
            updatePromptInjection();
        });

        // ── Настройки: Срок беременности ──
        $('#repro-duration').on('change', function() {
            const val = $(this).val();
            if (val === 'custom') {
                $('#repro-duration-custom').show().focus();
            } else {
                $('#repro-duration-custom').hide();
                getSettings().pregnancyDuration = parseInt(val);
                saveSettingsDebounced();
                updatePromptInjection();
                syncUI();
            }
        });

        $('#repro-duration-custom').on('change', function() {
            const val = Math.max(4, Math.min(100, parseInt($(this).val()) || 40));
            $(this).val(val);
            getSettings().pregnancyDuration = val;
            saveSettingsDebounced();
            updatePromptInjection();
            syncUI();
        });

        // ── Настройки: Скрыть пол ──
        $('#repro-hide-gender').on('change', function() {
            getSettings().hideGenderUntilReveal = this.checked;
            saveSettingsDebounced();
            updatePromptInjection();
        });

        // ── Настройки: Пожелания для Extra API ──
        let _notesTimer;
        $('#repro-scan-notes').on('input', function() {
            clearTimeout(_notesTimer);
            _notesTimer = setTimeout(() => {
                getSettings().scanNotes = $(this).val();
                saveSettingsDebounced();
            }, 600);
        });

        // ── Настройки: Видимость рекомендаций ──
        $('#repro-show-personal-rec').on('change', function() {
            getSettings().showPersonalRec = this.checked;
            saveSettingsDebounced();
            updatePromptInjection();
            syncUI();
        });

        $('#repro-show-generic-rec').on('change', function() {
            getSettings().showGenericRec = this.checked;
            saveSettingsDebounced();
            syncUI();
        });

        // ── \u041d\u0430\u0441\u0442\u0440\u043e\u0439\u043a\u0438: HTML \u041f\u043b\u0430\u0448\u043a\u0430 ──
        const _ensureBadge = () => { if (!getSettings().chatBadge) getSettings().chatBadge = {}; };

        function _refreshBadgePreview() {
            const s = getSettings();
            if (!s.chatBadge?.enabled) return;
            try {
                const result = checkTemplateParsing(
                    s.chatBadge.useCustom && s.chatBadge.custom
                        ? (s.chatBadge.custom.pregnancy || DEFAULT_TEMPLATES.pregnancy)
                        : DEFAULT_TEMPLATES.pregnancy
                );
                const prev = document.getElementById('repro-badge-preview-content');
                if (prev && result.ok) prev.innerHTML = result.rendered;
            } catch (e) { /* ignore */ }
        }

        $('#repro-badge-enabled').on('change', function() {
            _ensureBadge();
            getSettings().chatBadge.enabled = this.checked;
            saveSettingsDebounced();
            if (this.checked) { injectChatBadge(); _refreshBadgePreview(); }
            else {
                removeChatBadge();
                const prev = document.getElementById('repro-badge-preview-content');
                if (prev) prev.innerHTML = '<span style="opacity:0.3;font-size:10px">\u041f\u043b\u0430\u0448\u043a\u0430 \u043e\u0442\u043a\u043b\u044e\u0447\u0435\u043d\u0430</span>';
            }
        });

        $('#repro-badge-position').on('change', function() {
            _ensureBadge();
            getSettings().chatBadge.position = this.value;
            saveSettingsDebounced();
            injectChatBadge();
        });

        $('input[name="repro-badge-mode"]').on('change', function() {
            _ensureBadge();
            const isCustom = this.value === 'custom';
            getSettings().chatBadge.useCustom = isCustom;
            saveSettingsDebounced();
            const ca = document.getElementById('repro-badge-custom-area');
            if (ca) ca.style.display = isCustom ? 'block' : 'none';
            injectChatBadge();
            _refreshBadgePreview();
        });

        // Sub-\u0442\u0430\u0431\u044b \u0440\u0435\u0434\u0430\u043a\u0442\u043e\u0440\u0430
        document.querySelectorAll('.repro-badge-sub-tab').forEach(btn => {
            btn.addEventListener('click', () => {
                document.querySelectorAll('.repro-badge-sub-tab').forEach(b => b.classList.remove('active'));
                document.querySelectorAll('.repro-badge-editor-panel').forEach(p => p.classList.remove('active'));
                btn.classList.add('active');
                const panel = document.getElementById(`repro-beditor-${btn.dataset.btab}`);
                if (panel) panel.classList.add('active');
            });
        });

        // \u0421\u043e\u0445\u0440\u0430\u043d\u0438\u0442\u044c custom HTML
        $('#repro-badge-save').on('click', () => {
            _ensureBadge();
            if (!getSettings().chatBadge.custom) getSettings().chatBadge.custom = {};
            const sc = getSettings();
            sc.chatBadge.custom.pregnancy = $('#repro-bhtml-pregnancy').val();
            sc.chatBadge.custom.cycle     = $('#repro-bhtml-cycle').val();
            sc.chatBadge.custom.child     = $('#repro-bhtml-child').val();
            saveSettingsDebounced();
            showNotification('\u2705 HTML-\u0448\u0430\u0431\u043b\u043e\u043d\u044b \u0441\u043e\u0445\u0440\u0430\u043d\u0435\u043d\u044b', 'success');
            injectChatBadge();
            _refreshBadgePreview();
        });

        // \u041f\u0440\u043e\u0432\u0435\u0440\u0438\u0442\u044c \u043f\u0430\u0440\u0441\u0438\u043d\u0433
        $('#repro-badge-check').on('click', () => {
            const activePanel = document.querySelector('.repro-badge-editor-panel.active');
            const textarea = activePanel?.querySelector('textarea');
            if (!textarea) { showNotification('\u041e\u0442\u043a\u0440\u043e\u0439 \u043d\u0443\u0436\u043d\u044b\u0439 \u0441\u0442\u0430\u0442\u0443\u0441', 'warning'); return; }
            const result = checkTemplateParsing(textarea.value);
            const prev = document.getElementById('repro-badge-preview-content');
            if (result.ok) {
                if (prev) prev.innerHTML = result.rendered;
                if (result.unknownPlaceholders.length > 0) {
                    showNotification(`\u26a0\ufe0f \u041d\u0435\u0438\u0437\u0432\u0435\u0441\u0442\u043d\u044b\u0435 \u043f\u043b\u0435\u0439\u0441\u0445\u043e\u043b\u0434\u0435\u0440\u044b:\n${result.unknownPlaceholders.join(', ')}`, 'warning');
                } else {
                    showNotification('\u2705 \u041f\u0430\u0440\u0441\u0438\u043d\u0433 \u043e\u043a, \u043d\u0435\u0438\u0437\u0432\u0435\u0441\u0442\u043d\u044b\u0445 \u043f\u043b\u0435\u0439\u0441\u0445\u043e\u043b\u0434\u0435\u0440\u043e\u0432 \u043d\u0435\u0442', 'success');
                }
            } else {
                if (prev) prev.innerHTML = `<span style="color:#ff4444;font-size:11px">\u274c ${result.error}</span>`;
                showNotification(`\u274c \u041e\u0448\u0438\u0431\u043a\u0430:\n${result.error}`, 'warning');
            }
        });

        // \u0421\u0431\u0440\u043e\u0441 \u043a \u0434\u0435\u0444\u043e\u043b\u0442\u0443
        $('#repro-badge-reset').on('click', () => {
            if (!confirm('\u0421\u0431\u0440\u043e\u0441\u0438\u0442\u044c custom HTML \u043a \u0434\u0435\u0444\u043e\u043b\u0442\u043d\u044b\u043c?')) return;
            $('#repro-bhtml-pregnancy').val(DEFAULT_TEMPLATES.pregnancy);
            $('#repro-bhtml-cycle').val(DEFAULT_TEMPLATES.cycle);
            $('#repro-bhtml-child').val(DEFAULT_TEMPLATES.child);
            showNotification('\u21ba \u0428\u0430\u0431\u043b\u043e\u043d\u044b \u0441\u0431\u0440\u043e\u0448\u0435\u043d\u044b', 'info');
        });

        syncUI();

    } catch (error) {
        console.error('[Reproductive] setupUI error:', error);
    }
}
