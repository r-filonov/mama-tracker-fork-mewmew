// ═══════════════════════════════════════════
// INDEX — точка входа расширения
// ═══════════════════════════════════════════

import { eventSource, event_types, saveSettingsDebounced } from '../../../../script.js';
import { extension_settings } from '../../../extensions.js';
import { extensionName, defaultSettings } from './config.js';
import { getSettings, getCurrentChatId } from './state.js';
import { initCustomNotifications } from './notifications.js';
import { setSyncUI, setUpdatePromptInjection, applyExtraApiResult } from './pregnancy.js';
import { updatePromptInjection } from './prompts.js';
import { syncUI, setupUI } from './ui.js';
import { onMessageReceived } from './message-handler.js';
import { setExtraApiCallbacks, scanContextAndDetect } from './extra-api.js';

function loadSettings() {
    try {
        if (!extension_settings[extensionName]) {
            extension_settings[extensionName] = structuredClone(defaultSettings);
        } else {
            const s = extension_settings[extensionName];

            // Миграция старых данных беременности
            if (s.isPregnant !== undefined && !s.chatPregnancyData) {
                console.log('[Reproductive] Migrating old pregnancy data...');
                s.chatPregnancyData = {};
                if (s.isPregnant) {
                    const chatId = getCurrentChatId();
                    if (chatId) {
                        s.chatPregnancyData[chatId] = {
                            isPregnant: s.isPregnant,
                            conceptionDate: s.conceptionDate,
                            pregnancyWeeks: s.pregnancyWeeks,
                            rpDate: s.rpDate,
                            fetusCount: s.fetusCount,
                            fetusSex: s.fetusSex,
                            genderRevealed: true,
                            complications: s.complications || [],
                            healthStatus: s.healthStatus || 'normal',
                            miscarriageRisk: 'low',
                            lastComplicationCheck: s.lastComplicationCheck,
                            lastComplicationCheckRpDate: null,
                            lastDoctorVisitRpDate: null,
                        };
                    }
                }
                delete s.isPregnant; delete s.conceptionDate; delete s.pregnancyWeeks;
                delete s.rpDate; delete s.fetusCount; delete s.fetusSex;
                delete s.complications; delete s.healthStatus; delete s.lastComplicationCheck;
            }

            // Удаляем устаревшие поля рас
            delete s.racePreset; delete s.fertilityModifier;
            delete s.cycleLength; delete s.customRaceName; delete s.specialTraits;

            // Добавляем недостающие ключи из defaults
            for (const key in defaultSettings) {
                if (s[key] === undefined) {
                    s[key] = defaultSettings[key];
                }
            }

            // Инициализируем chatChildData если нет
            if (!s.chatChildData) s.chatChildData = {};
        }
        console.log('[Reproductive] Settings loaded');
    } catch (error) {
        console.error('[Reproductive] Error loading settings:', error);
        extension_settings[extensionName] = structuredClone(defaultSettings);
    }
}

jQuery(async () => {
    try {
        console.log('[Reproductive] System Loading...');

        loadSettings();
        console.log('[Reproductive] Settings OK');

        // Связываем circular deps
        setSyncUI(syncUI);
        setUpdatePromptInjection(updatePromptInjection);

        // Связываем Extra API callbacks
        setExtraApiCallbacks(syncUI, updatePromptInjection, applyExtraApiResult);

        initCustomNotifications();
        console.log('[Reproductive] Notifications OK');

        setupUI();
        console.log('[Reproductive] UI OK');

        updatePromptInjection();
        console.log('[Reproductive] Initial prompt injection OK');

        eventSource.on(event_types.MESSAGE_SENT, () => {
            updatePromptInjection();
        });

        eventSource.on(event_types.MESSAGE_RECEIVED, onMessageReceived);

        if (event_types.CHAT_CHANGED) {
            // Флаг: первый CHAT_CHANGED при запуске ST — не сканируем автоматически
            let _isFirstChatChanged = true;

            eventSource.on(event_types.CHAT_CHANGED, () => {
                console.log('[Reproductive] CHAT_CHANGED');
                const s = getSettings();
                s.lastCheckedMessageId = null;
                s.messageCount = 0; // Сброс счётчика при смене чата

                syncUI();
                updatePromptInjection();

                // При первом событии (сразу после запуска ST) — скип авто-скана
                if (_isFirstChatChanged) {
                    _isFirstChatChanged = false;
                    console.log('[Reproductive] First CHAT_CHANGED — skipping auto-scan');
                    return;
                }

                // При переходе в новый чат — сканируем всю историю (если Extra API включён)
                const api = s.extraApi;
                if (api?.enabled && api?.endpoint && api?.key && api?.model) {
                    setTimeout(() => {
                        scanContextAndDetect(true)
                            .catch(e => console.warn('[Reproductive] Initial chat scan error:', e));
                    }, 1200); // Небольшая задержка, чтобы история загрузилась
                }
            });
        }

        console.log('[Reproductive] System Ready!');

    } catch (error) {
        console.error('[Reproductive] FATAL ERROR:', error);
    }
});
