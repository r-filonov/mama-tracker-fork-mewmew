// ═══════════════════════════════════════════
// PROMPTS — инъекция промптов для Main API
// ═══════════════════════════════════════════

import { setExtensionPrompt, extension_prompt_types, saveSettingsDebounced } from '../../../../script.js';
import { extensionName } from './config.js';
import { getSettings, getPregnancyData, getChildData } from './state.js';
import { getPhaseInfo, calculateWeeksFromDates, formatSexIcons, formatFetusCount, getHealthInfo } from './helpers.js';
import { calculateDueDate } from './date-parser.js';
import { updateCycleDay } from './pregnancy.js';
import { formatChildAge } from './child-tracker.js';

// ───────────────────────────────────────────
// Базовый промпт — статус цикла
// ───────────────────────────────────────────
function getCyclePrompt() {
    const s = getSettings();
    const day = s.cycleDay;

    let phase = 'Luteal';
    if (day <= 5) phase = 'Menstruation';
    else if (day <= 11) phase = 'Follicular';
    else if (day <= 16) phase = 'Ovulation';

    const contraMap = { condom: 'Condom', pill: 'Pill', iud: 'IUD', none: 'None' };
    const contra = contraMap[s.contraception] || 'None';

    let prompt = `[Reproductive System Active]\n`;
    prompt += `Cycle: Day ${day}/28 | ${phase} | Contraception: ${contra}\n`;

    if (s.contraception === 'condom') {
        prompt += `Condom: used during sex. May break (~15%).\n`;
    }

    prompt += `\nTag [CONCEPTION_CHECK]: add ONLY when vaginal ejaculation inside has ALREADY HAPPENED (past tense).\n`;
    prompt += `DO NOT add for: future tense, anal, oral, external ejaculation, pull-out, intact condom.\n`;
    prompt += `Format (hidden at end): <!-- [CYCLE_DAY:${day}][CONCEPTION_CHECK] -->`;

    return prompt;
}

// ───────────────────────────────────────────
// Промпт беременности
// ───────────────────────────────────────────
function getPregnancyPrompt() {
    const s = getSettings();
    const p = getPregnancyData();

    if (!p.isPregnant) return '';

    const duration = s.pregnancyDuration || 40;
    const { weeks } = calculateWeeksFromDates(p.conceptionDate, p.rpDate, p.pregnancyWeeks);
    const health = getHealthInfo(p.healthStatus);

    let sexText = '';
    if (p.genderRevealed && p.fetusSex?.length > 0) {
        sexText = ` | Sex: ${formatSexIcons(p.fetusSex, true)}`;
    } else if (s.hideGenderUntilReveal) {
        sexText = ` | Sex: unknown`;
    }

    let prompt = `[Pregnancy Active]\n`;
    prompt += `Term: ${weeks}/${duration} weeks\n`;
    prompt += `Fetus: ${formatFetusCount(p.fetusCount)}${sexText}\n`;
    prompt += `Health: ${health.text}\n`;
    prompt += `Risk: ${p.miscarriageRisk || 'low'}\n`;

    const unresolvedComps = p.complications?.filter(c => !c.resolved) || [];
    if (unresolvedComps.length > 0) {
        prompt += `Complications: ${unresolvedComps.map(c => c.type).join(', ')}\n`;
    }

    // Инструкция осложнения
    prompt += `\nIf you notice signs of pregnancy complications or distress — add at end: <!-- [COMPLICATION_POSSIBLE] -->\n`;

    // Инструкция раскрытия пола
    if (s.hideGenderUntilReveal && !p.genderRevealed) {
        prompt += `If baby's sex is revealed in the scene — add at end: <!-- [BABYGENDER] -->\n`;
    }

    // Роды
    const birthThreshold = Math.floor(duration * 0.9);
    if (weeks >= birthThreshold) {
        prompt += `\nBirth possible now (${weeks}/${duration}wk). If {{user}} gives birth, add at end: <!-- [BIRTH] -->\n`;
        prompt += `Do NOT add if: just preparing, not yet born.`;
    }

    return prompt;
}

// ───────────────────────────────────────────
// Промпт ребёнка
// ───────────────────────────────────────────
function getChildPrompt() {
    const child = getChildData();
    if (!child.hasChild) return '';

    const sexText = child.sex === 'M' ? 'Boy' : child.sex === 'F' ? 'Girl' : 'unknown';
    const ageText = formatChildAge(child.ageMonths);
    const nameText = child.name ? ` | Name: ${child.name}` : '';
    const isBaby = child.ageMonths <= 12;

    let prompt = `[Child Tracking Active]\n`;
    prompt += `Child: ${ageText} | ${sexText}${nameText}\n`;
    prompt += `Health: ${child.healthStatus || 'normal'}\n`;
    if (child.lastIssue) prompt += `Recent issue: ${child.lastIssue}\n`;

    // Черты характера (если заполнены)
    if (child.traits?.length > 0) {
        prompt += `Character traits: ${child.traits.join(', ')}\n`;
    }

    // Особые состояния/заболевания
    if (child.conditions?.length > 0) {
        prompt += `Special conditions: ${child.conditions.join(', ')}\n`;
    }

    // Состояние младенца (только до 12 мес)
    if (isBaby) {
        const moodMap = { happy: 'content', fussy: 'fussy/whining', crying: 'crying', sleepy: 'sleepy' };
        const hungerMap = { full: 'fed', hungry: 'hungry', starving: 'very hungry' };
        const diaperMap = { clean: 'clean', wet: 'wet diaper', dirty: 'dirty diaper' };
        prompt += `Current state: mood=${moodMap[child.mood] || child.mood}, hunger=${hungerMap[child.hunger] || child.hunger}, diaper=${diaperMap[child.diaper] || child.diaper}\n`;
    }

    prompt += `\nIf there are signs of health problems with the child — add at end: <!-- [COMPLICATION_POSSIBLE] -->`;

    return prompt;
}


// ───────────────────────────────────────────
// Основная инъекция промпта
// ───────────────────────────────────────────
export function updatePromptInjection() {
    try {
        const s = getSettings();

        setExtensionPrompt(extensionName, '', extension_prompt_types.IN_CHAT, 0);
        if (!s.isEnabled) return;

        updateCycleDay();

        const p = getPregnancyData();
        const child = getChildData();

        let fullPrompt = '';

        if (p.isPregnant) {
            fullPrompt = getPregnancyPrompt();
        } else if (child.hasChild) {
            fullPrompt = getChildPrompt();
        } else {
            fullPrompt = getCyclePrompt();
        }

        setTimeout(() => {
            setExtensionPrompt(extensionName, fullPrompt, extension_prompt_types.IN_CHAT, 0);
            console.log('[Reproductive] Prompt injected');
        }, 50);

    } catch (error) {
        console.error('[Reproductive] updatePromptInjection error:', error);
    }
}

// ───────────────────────────────────────────
// Инъекция результата зачатия (разовая)
// ───────────────────────────────────────────
export function injectConceptionResult(result) {
    const s = getSettings();
    const p = getPregnancyData();
    const phaseInfo = getPhaseInfo(result.cycleDay);

    let codeBlock = '```\n';
    codeBlock += `CONCEPTION CHECK\n`;
    codeBlock += `Cycle day: ${result.cycleDay} (${phaseInfo.name})\n`;
    codeBlock += `Roll: ${result.roll} | Threshold: ${result.chance}\n`;
    if (result.contraceptionFailed) codeBlock += `Contraception FAILED!\n`;

    if (result.success) {
        const genderStr = p.genderRevealed
            ? formatSexIcons(p.fetusSex, true)
            : 'hidden until ultrasound';
        codeBlock += `RESULT: PREGNANT! ${formatFetusCount(p.fetusCount)} | Sex: ${genderStr}\n`;
    } else {
        codeBlock += `RESULT: No conception\n`;
    }
    codeBlock += '```';

    const oocPrompt = `[OOC: Display this block at the START of your response:\n${codeBlock}]`;

    setExtensionPrompt(extensionName + '-result', oocPrompt, extension_prompt_types.IN_CHAT, 0);
    updatePromptInjection();

    setTimeout(() => {
        setExtensionPrompt(extensionName + '-result', '', extension_prompt_types.IN_CHAT, 0);
    }, 2000);
}
