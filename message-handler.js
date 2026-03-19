// ═══════════════════════════════════════════
// MESSAGE-HANDLER — обработка входящих сообщений
// ═══════════════════════════════════════════

import { saveSettingsDebounced } from '../../../../script.js';
import { defaultPregnancyData } from './config.js';
import { getSettings, getPregnancyData, getChildData } from './state.js';
import { roll, formatFetusCount, formatSexIcons } from './helpers.js';
import { parseAIStatus, checkConception } from './pregnancy.js';
import { updatePromptInjection, injectConceptionResult } from './prompts.js';
import { showNotification } from './notifications.js';
import { syncUI } from './ui.js';
import { scanContextForComplication, scanContextForGenderReveal, periodicScan } from './extra-api.js';
import { injectChatBadge } from './chat-badge.js';

export async function onMessageReceived() {
    const s = getSettings();
    if (!s.isEnabled) return;

    const chat = typeof SillyTavern?.getContext === 'function'
        ? SillyTavern.getContext().chat
        : window.chat;

    if (!chat || chat.length === 0) return;

    const lastMessage = chat[chat.length - 1];
    if (!lastMessage || lastMessage.is_user) return;

    const text = lastMessage.mes;
    const messageId = lastMessage.mes_id || lastMessage.send_date || chat.length;

    console.log('[Reproductive] Processing message...');

    // ═══ СЧЁТЧИК СООБЩЕНИЙ — периодический скан ═══
    s.messageCount = (s.messageCount || 0) + 1;
    const interval = s.scanInterval || 10;
    if (s.messageCount % interval === 0) {
        console.log(`[Reproductive] Periodic scan triggered (message ${s.messageCount})`);
        // Не ждём — запускаем фоново
        periodicScan().catch(e => console.warn('[Reproductive] Periodic scan error:', e));
    }

    // ═══ ТEGI ПРИОРИТЕТНЫХ СОБЫТИЙ ═══

    // Тег осложнения — запускаем Extra API scan
    const hasComplicationTag = text.includes('[COMPLICATION_POSSIBLE]') ||
        (text.includes('<!--') && text.includes('COMPLICATION_POSSIBLE'));

    if (hasComplicationTag) {
        console.log('[Reproductive] COMPLICATION_POSSIBLE tag detected!');
        scanContextForComplication().catch(e => console.warn('[Reproductive] Complication scan error:', e));
    }

    // Тег раскрытия пола
    const hasGenderTag = text.includes('[BABYGENDER]') ||
        (text.includes('<!--') && text.includes('BABYGENDER'));

    if (hasGenderTag) {
        const p = getPregnancyData();
        if (p.isPregnant && !p.genderRevealed) {
            console.log('[Reproductive] BABYGENDER tag detected!');
            scanContextForGenderReveal().catch(e => console.warn('[Reproductive] Gender reveal scan error:', e));
        }
    }

    // Тег родов
    const hasBirthTag = text.includes('[BIRTH]') ||
        (text.includes('<!--') && text.includes('BIRTH'));

    const p = getPregnancyData();
    const duration = s.pregnancyDuration || 40;
    const birthThreshold = Math.floor(duration * 0.9);

    if (hasBirthTag && p.isPregnant && p.pregnancyWeeks >= birthThreshold) {
        console.log('[Reproductive] BIRTH tag detected!');
        if (s.showNotifications) {
            showNotification(`🎉 РОДЫ! ${formatFetusCount(p.fetusCount)}: ${formatSexIcons(p.fetusSex)}\nПоздравляем!`, 'success');
        }
        // Запускаем трансфер данных ребёнку
        const child = getChildData();
        child.hasChild = true;
        child.sex = p.fetusSex?.[0] || null;
        child.ageMonths = 0;
        child.birthDate = new Date().toISOString();

        Object.assign(p, structuredClone(defaultPregnancyData));
        saveSettingsDebounced();
        syncUI();
        updatePromptInjection();
        return;
    }

    // ═══ ТЕГ ЗАЧАТИЯ (fallback от мейн AI) ═══
    const wasPregnant = p.isPregnant;
    parseAIStatus(text);

    const hasConceptionTag = text.includes('[CONCEPTION_CHECK]') ||
        text.includes('[CONCEPTIONCHECK]') ||
        (text.includes('<!--') && text.includes('CONCEPTION_CHECK'));

    if (hasConceptionTag) {
        if (wasPregnant || p.isPregnant) return;
        if (s.lastCheckedMessageId === messageId) return;

        // Быстрая проверка: анальный/оральный → игнор
        const analOralPatterns = [/анальн/i, /в попу/i, /в анус/i, /anal/i, /in.*ass/i, /blowjob/i, /oral/i, /в рот/i, /минет/i];
        if (analOralPatterns.some(p => p.test(text))) return;

        const directPhrases = [/creampie/i, /breed/i, /кончил.*внутрь/i, /cum.*inside/i, /fill.*(?:her|you|me).*up/i];
        const ejakulPatterns = [/кончи[лтв]/i, /сперм/i, /cum[ms]?/i, /ejaculat/i];
        const insidePatterns = [/внутр/i, /вагин/i, /inside/i, /womb/i, /fill/i];

        const hasDirectPhrase = directPhrases.some(p => p.test(text));
        const hasEjak = ejakulPatterns.some(p => p.test(text));
        const hasInside = insidePatterns.some(p => p.test(text));

        if (!hasDirectPhrase && !(hasEjak && hasInside)) return;

        const cycleDayMatch = text.match(/\[CYCLE_DAY:(\d+)\]/);
        if (cycleDayMatch) {
            const d = parseInt(cycleDayMatch[1]);
            if (d >= 1 && d <= 28) {
                s.cycleDay = d;
                s.lastCycleUpdate = Date.now();
            }
        }

        const result = checkConception();
        if (result) injectConceptionResult(result);

        s.lastCheckedMessageId = messageId;
        saveSettingsDebounced();
        syncUI();
        // Обновляем плашку в чате (если включена)
        setTimeout(() => injectChatBadge(), 100);
    }
}
