// ═══════════════════════════════════════════
// PREGNANCY — зачатие, применение данных Extra API, роды
// ═══════════════════════════════════════════

import { saveSettingsDebounced } from '../../../../script.js';
import { CHANCES, defaultPregnancyData, defaultChildData } from './config.js';
import { getSettings, getPregnancyData, getChildData, L } from './state.js';
import { roll, getCycleModifier, calculateWeeksFromDates, formatSexIcons, formatFetusCount } from './helpers.js';
import { parseRpDate, calculateConceptionDate } from './date-parser.js';
import { showNotification } from './notifications.js';
import { applyChildUpdate, resetChild } from './child-tracker.js';

// Forward declarations — будут установлены из index.js
let _syncUI = () => {};
let _updatePromptInjection = () => {};
export function setSyncUI(fn) { _syncUI = fn; }
export function setUpdatePromptInjection(fn) { _updatePromptInjection = fn; }

// ───────────────────────────────────────────
// Применение результата Extra API к state
// ───────────────────────────────────────────
export function applyExtraApiResult(json) {
    const s = getSettings();
    const p = getPregnancyData();
    const child = getChildData();

    if (!json) return;

    // ── Определение статуса (первый скан) ──
    if (json.status === 'not_pregnant') {
        // Сбрасываем беременность и ребёнка
        if (p.isPregnant) Object.assign(p, structuredClone(defaultPregnancyData));
        if (child.hasChild) Object.assign(child, structuredClone(defaultChildData));

        // Обновляем день цикла
        if (json.cycleDay && json.cycleDay >= 1 && json.cycleDay <= 28) {
            s.cycleDay = json.cycleDay;
            s.lastCycleUpdate = Date.now();
        }
        console.log('[Reproductive] Extra API: not pregnant, cycle day', json.cycleDay);
        return;
    }

    if (json.status === 'pregnant') {
        if (child.hasChild) Object.assign(child, structuredClone(defaultChildData));

        p.isPregnant = true;
        if (json.weeks !== undefined) p.pregnancyWeeks = json.weeks;
        if (json.fetusCount !== undefined) p.fetusCount = Math.max(1, json.fetusCount);
        if (json.fetusSex && Array.isArray(json.fetusSex)) {
            if (!p.genderRevealed) {
                p.fetusSex = json.fetusSex.slice(0, p.fetusCount);
                p.genderRevealed = p.fetusSex.some(s => s === 'M' || s === 'F');
            }
        }
        if (json.healthStatus) p.healthStatus = json.healthStatus;
        if (json.miscarriageRisk) p.miscarriageRisk = json.miscarriageRisk;

        // RP-дата родов от Extra API (не реальная дата!)
        if (json.rpDueDate) p.rpDueDate = json.rpDueDate;

        // Следующий визит
        if (json.nextVisit) p.nextVisit = json.nextVisit;

        // Персональные рекомендации от Extra API
        if (json.personalRecommendations?.length) {
            p.personalRecommendations = json.personalRecommendations;
        }

        // Кто знает о беременности — мержим, не перезаписываем
        if (json.awarenessWho?.length) {
            const existing = new Set(p.awarenessWho || []);
            for (const who of json.awarenessWho) existing.add(who);
            p.awarenessWho = [...existing];
        }

        // Осложнения от Extra API (добавляем новые, не дублируем)
        if (json.possibleComplications?.length > 0) {
            const existingTypes = p.complications.map(c => c.type);
            for (const comp of json.possibleComplications) {
                if (!existingTypes.includes(comp)) {
                    p.complications.push({
                        week: p.pregnancyWeeks,
                        type: comp,
                        severity: 'warning',
                        description: 'Определено Extra API на основе контекста',
                        date: new Date().toISOString(),
                        resolved: false,
                    });
                }
            }
        }

        if (!p.conceptionDate && p.pregnancyWeeks > 0) {
            const daysAgo = p.pregnancyWeeks * 7;
            const conception = new Date();
            conception.setDate(conception.getDate() - daysAgo);
            p.conceptionDate = conception.toISOString();
        }

        console.log('[Reproductive] Extra API: pregnant', p.pregnancyWeeks, 'weeks, rpDueDate:', p.rpDueDate);
        return;
    }

    if (json.status === 'has_child') {
        if (p.isPregnant) Object.assign(p, structuredClone(defaultPregnancyData));
        applyChildUpdate(json);
        console.log('[Reproductive] Extra API: has child', json.ageMonths, 'months');
        return;
    }

    // ── Обновление осложнений беременности ──
    if (json.type === 'pregnancy_update') {
        if (json.weeks !== undefined) p.pregnancyWeeks = json.weeks;
        if (json.healthStatus) p.healthStatus = json.healthStatus;
        if (json.miscarriageRisk) p.miscarriageRisk = json.miscarriageRisk;

        if (json.personalRecommendations?.length) {
            p.personalRecommendations = json.personalRecommendations;
        }
        if (json.awarenessWho?.length) {
            const existing = new Set(p.awarenessWho || []);
            for (const who of json.awarenessWho) existing.add(who);
            p.awarenessWho = [...existing];
        }

        if (json.complications && Array.isArray(json.complications)) {
            const existingTypes = p.complications.map(c => c.type);
            for (const comp of json.complications) {
                if (!existingTypes.includes(comp.type)) {
                    p.complications.push({
                        week: p.pregnancyWeeks,
                        type: comp.type,
                        severity: comp.severity || 'warning',
                        description: comp.description || '',
                        date: new Date().toISOString(),
                        resolved: false,
                    });
                }
            }
        }

        // Проверяем выкидыш по miscarriageRisk=high + healthStatus=critical
        if (json.miscarriageRisk === 'high' && json.healthStatus === 'critical') {
            const { weeks } = calculateWeeksFromDates(p.conceptionDate, p.rpDate, p.pregnancyWeeks);
            const lossRoll = roll(100);
            if (lossRoll <= 30) {
                showNotification(`💔 ВЫКИДЫШ\nОсложнения привели к потере на ${weeks} неделе...`, 'warning');
                setTimeout(() => {
                    Object.assign(p, structuredClone(defaultPregnancyData));
                    saveSettingsDebounced();
                    _syncUI();
                    _updatePromptInjection();
                }, 1500);
                return;
            }
        }
        console.log('[Reproductive] Extra API: pregnancy update applied');
        return;
    }

    // ── Обновление данных ребёнка ──
    if (json.type === 'child_update') {
        applyChildUpdate(json);
        console.log('[Reproductive] Extra API: child update applied');
        return;
    }

    // ── Раскрытие пола ──
    if (json.type === 'gender_reveal') {
        if (json.fetusSex && Array.isArray(json.fetusSex)) {
            p.fetusSex = json.fetusSex.slice(0, p.fetusCount);
            p.genderRevealed = true;
        }
        console.log('[Reproductive] Extra API: gender revealed', p.fetusSex);
        return;
    }
}

// ───────────────────────────────────────────
// Парсинг AI-статуса из текста (fallback)
// ───────────────────────────────────────────
export function parseAIStatus(text) {
    const s = getSettings();
    const p = getPregnancyData();
    let updated = false;

    console.log('[Reproductive] Parsing AI status block (fallback)...');

    const rpDate = parseRpDate(text);
    if (rpDate) {
        const oldRpDate = p.rpDate;
        p.rpDate = rpDate.toISOString();
        if (oldRpDate !== p.rpDate) {
            updated = true;
            if (p.isPregnant && p.pregnancyWeeks > 0) {
                const newConceptionDate = calculateConceptionDate(new Date(p.rpDate), p.pregnancyWeeks);
                if (newConceptionDate) p.conceptionDate = newConceptionDate.toISOString();
            }
        }
    }

    const cycleDayPatterns = [
        /[Дд]ень\s+(?:цикла[:\s]+)?(\d+)/i,
        /[Цц]икл[:\s]+(?:[Дд]ень\s+)?(\d+)/i,
        /[Dd]ay\s+(?:of\s+cycle[:\s]+)?(\d+)/i,
        /[Cc]ycle[:\s]+(?:[Dd]ay\s+)?(\d+)/i,
    ];
    for (const pattern of cycleDayPatterns) {
        const match = text.match(pattern);
        if (match) {
            const day = parseInt(match[1]);
            if (day >= 1 && day <= 28 && day !== s.cycleDay) {
                s.cycleDay = day;
                s.lastCycleUpdate = Date.now();
                updated = true;
                break;
            }
        }
    }

    const pregnancyPatterns = [
        /[Бб]еременност[ьи][^\n]{0,30}[\(:\s]+(\d+)\s*недел/i,
        /[Сс][Рр][Оо][Кк][:\s]+(\d+)\s*недел/i,
        /(\d+)\s*недел[ьяи][^\n]{0,30}беременност/i,
        /[Pp]regnant[^\n]{0,50}(\d+)\s*week/i,
        /(\d+)\s*weeks?\s*(?:of\s+)?pregnan/i,
    ];

    for (const pattern of pregnancyPatterns) {
        const match = text.match(pattern);
        if (match && p.isPregnant) {
            const weeks = parseInt(match[1]);
            if (weeks !== p.pregnancyWeeks) {
                p.pregnancyWeeks = weeks;
                if (p.rpDate) {
                    const cd = calculateConceptionDate(new Date(p.rpDate), weeks);
                    if (cd) p.conceptionDate = cd.toISOString();
                }
                updated = true;
            }
            break;
        }
    }

    if (updated) {
        saveSettingsDebounced();
        _syncUI();
        _updatePromptInjection();
    }
    return updated;
}

// ───────────────────────────────────────────
// Обновление дня цикла по времени
// ───────────────────────────────────────────
export function updateCycleDay() {
    const s = getSettings();
    if (!s.isEnabled) return;

    const now = Date.now();
    if (!s.lastCycleUpdate) {
        s.lastCycleUpdate = now;
        saveSettingsDebounced();
        return;
    }

    const daysPassed = Math.floor((now - s.lastCycleUpdate) / 86400000);
    if (daysPassed > 0) {
        const oldDay = s.cycleDay;
        s.cycleDay += daysPassed;
        while (s.cycleDay > 28) s.cycleDay -= 28;
        s.lastCycleUpdate = now;
        saveSettingsDebounced();
        _syncUI();
        _updatePromptInjection();
        if (s.showNotifications) {
            showNotification(`📅 День цикла: ${oldDay} → ${s.cycleDay}`, 'info');
        }
    }
}

// ───────────────────────────────────────────
// Зачатие (математика — остаётся)
// ───────────────────────────────────────────
export function checkConception() {
    const s = getSettings();
    const p = getPregnancyData();

    if (!s.isEnabled) return null;
    if (p.isPregnant) return null;

    s.totalChecks++;

    const cycleModifier = getCycleModifier(s.cycleDay);
    let chance = Math.round(CHANCES.base * cycleModifier);

    const contraceptionEff = CHANCES.contraception[s.contraception];
    let contraceptionFailed = false;

    if (s.contraception !== 'none') {
        const failRoll = roll(100);
        if (failRoll > contraceptionEff) {
            contraceptionFailed = true;
            if (s.showNotifications) showNotification(L('contraceptionFailed'), 'warning');
        } else {
            chance = Math.round(chance * (1 - contraceptionEff / 100));
        }
    }

    const conceptionRoll = roll(100);
    const success = conceptionRoll <= chance;

    const result = { roll: conceptionRoll, chance, contraception: s.contraception, contraceptionFailed, cycleDay: s.cycleDay, success };

    if (success) {
        p.isPregnant = true;
        p.conceptionDate = p.rpDate || new Date().toISOString();
        p.pregnancyWeeks = 0;
        p.genderRevealed = false;
        s.totalConceptions++;

        const twinsChance = s.twinsChance || 3;
        const tripletsChance = s.tripletsChance || 0.1;
        const multiplesRoll = roll(1000) / 10;
        p.fetusCount = multiplesRoll <= tripletsChance ? 3 : multiplesRoll <= twinsChance ? 2 : 1;
        p.fetusSex = [];

        // Пол скрываем если включена опция
        if (!s.hideGenderUntilReveal) {
            for (let i = 0; i < p.fetusCount; i++) {
                p.fetusSex.push(roll(2) === 1 ? 'M' : 'F');
            }
            p.genderRevealed = true;
        }

        if (s.showNotifications) {
            const sexStr = p.genderRevealed ? ` | Пол: ${formatSexIcons(p.fetusSex)}` : ' | Пол: скрыт';
            showNotification(`✅ Беременность! День ${s.cycleDay}, ${conceptionRoll}/${chance}\n${formatFetusCount(p.fetusCount)}${sexStr}`, 'success');
        }
    } else {
        if (s.showNotifications) {
            showNotification(`❌ Не беременна. День ${s.cycleDay}, ${conceptionRoll}/${chance}`, 'info');
        }
    }

    saveSettingsDebounced();
    _syncUI();
    return result;
}

// ───────────────────────────────────────────
// Сброс беременности
// ───────────────────────────────────────────
export function resetPregnancy() {
    const p = getPregnancyData();
    Object.assign(p, structuredClone(defaultPregnancyData));
    saveSettingsDebounced();
    _syncUI();
    _updatePromptInjection();
}

// ───────────────────────────────────────────
// Визит к врачу (лечение осложнений)
// ───────────────────────────────────────────
export function visitDoctor() {
    const s = getSettings();
    const p = getPregnancyData();

    if (!p.isPregnant) return;

    if (p.lastDoctorVisitRpDate && p.rpDate) {
        const daysSinceVisit = Math.floor((new Date(p.rpDate) - new Date(p.lastDoctorVisitRpDate)) / 86400000);
        if (daysSinceVisit < 3) {
            if (s.showNotifications) showNotification(`🏥 Следующий визит через ${3 - daysSinceVisit} RP-дн.`, 'info');
            return;
        }
    }

    p.lastDoctorVisitRpDate = p.rpDate || new Date().toISOString();

    const unresolvedComplications = p.complications.filter(c => !c.resolved);
    if (unresolvedComplications.length === 0) {
        if (s.showNotifications) showNotification('🏥 Врач: Всё в порядке!', 'success');
        saveSettingsDebounced();
        return;
    }

    let healed = 0, failed = 0;
    for (const complication of unresolvedComplications) {
        const healChance = complication.severity === 'critical' ? 50 : 75;
        if (roll(100) <= healChance) {
            complication.resolved = true;
            healed++;
        } else {
            failed++;
        }
    }

    const hasUnresolvedCritical = p.complications.some(c => c.severity === 'critical' && !c.resolved);
    const hasUnresolvedWarning = p.complications.some(c => c.severity === 'warning' && !c.resolved);
    p.healthStatus = hasUnresolvedCritical ? 'critical' : hasUnresolvedWarning ? 'warning' : 'normal';

    saveSettingsDebounced();
    _syncUI();

    if (s.showNotifications) {
        if (healed > 0 && failed === 0) showNotification(`🏥 Вылечено: ${healed}`, 'success');
        else if (healed > 0) showNotification(`🏥 Вылечено: ${healed}, под наблюдением: ${failed}`, 'info');
        else showNotification('🏥 Лечение не помогло, нужен повторный визит', 'warning');
    }
}
