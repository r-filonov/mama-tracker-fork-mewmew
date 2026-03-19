// ═══════════════════════════════════════════
// STATE — доступ к настройкам и данным
// ═══════════════════════════════════════════

import { extension_settings } from '../../../extensions.js';
import { extensionName, defaultPregnancyData, defaultChildData, LANG } from './config.js';

export function getSettings() {
    return extension_settings[extensionName];
}

export function getCurrentChatId() {
    try {
        const context = typeof SillyTavern?.getContext === 'function'
            ? SillyTavern.getContext()
            : window;
        return context?.chatId || context?.chat_metadata?.chat_id || null;
    } catch (e) {
        return null;
    }
}

export function getPregnancyData() {
    const s = getSettings();
    const chatId = getCurrentChatId();

    if (!chatId) {
        if (!s._tempPregnancyData) {
            s._tempPregnancyData = structuredClone(defaultPregnancyData);
        }
        return s._tempPregnancyData;
    }

    if (!s.chatPregnancyData) s.chatPregnancyData = {};
    if (!s.chatPregnancyData[chatId]) {
        s.chatPregnancyData[chatId] = structuredClone(defaultPregnancyData);
    }

    return s.chatPregnancyData[chatId];
}

export function getChildData() {
    const s = getSettings();
    const chatId = getCurrentChatId();

    if (!chatId) {
        if (!s._tempChildData) {
            s._tempChildData = structuredClone(defaultChildData);
        }
        return s._tempChildData;
    }

    if (!s.chatChildData) s.chatChildData = {};
    if (!s.chatChildData[chatId]) {
        s.chatChildData[chatId] = structuredClone(defaultChildData);
    }

    return s.chatChildData[chatId];
}

export function getExtraApiSettings() {
    return getSettings().extraApi || {};
}

// Полная история чата для отправки в Extra API
export function getFullChatHistory() {
    try {
        const ctx = typeof SillyTavern?.getContext === 'function'
            ? SillyTavern.getContext()
            : null;
        if (!ctx?.chat) return [];

        return ctx.chat
            .filter(m => !m.is_system)
            .map(m => ({
                role: m.is_user ? 'user' : 'assistant',
                content: (m.mes || '').trim(),
            }))
            .filter(m => m.content.length > 0);
    } catch (e) {
        console.warn('[Reproductive] getFullChatHistory error:', e);
        return [];
    }
}

// Определяем язык интерфейса: сначала пробуем ST локаль, потом lang HTML-атрибут
function _detectLang() {
    try {
        // SillyTavern хранит текущий язык в i18n или в атрибуте <html lang="">
        const htmlLang = document.documentElement.lang || '';
        if (htmlLang.startsWith('en')) return 'en';
        if (htmlLang.startsWith('ru')) return 'ru';
        // Попробуем через ST context
        const ctx = typeof SillyTavern?.getContext === 'function' ? SillyTavern.getContext() : null;
        if (ctx?.language) {
            if (String(ctx.language).startsWith('en')) return 'en';
            if (String(ctx.language).startsWith('ru')) return 'ru';
        }
    } catch {}
    return null;
}

export function L(key) {
    try {
        const s = getSettings();
        // Если пользователь явно не менял настройку языка (осталась дефолтная 'ru')
        // — пробуем определить из окружения ST
        const lang = _detectLang() || s?.language || 'ru';
        const keys = key.split('.');
        let result = LANG[lang];
        for (const k of keys) {
            result = result?.[k];
        }
        return result || LANG['ru']?.[key] || key;
    } catch (e) {
        console.error('[Reproductive] L() error:', key, e);
        return key;
    }
}
