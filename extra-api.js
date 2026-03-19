// ═══════════════════════════════════════════
// EXTRA API — внешний AI для сканирования контекста
// ═══════════════════════════════════════════

import { saveSettingsDebounced } from '../../../../script.js';
import { getSettings, getPregnancyData, getChildData, getFullChatHistory } from './state.js';
import { showNotification } from './notifications.js';

// Forward declarations — устанавливаются из index.js
let _syncUI = () => {};
let _updatePromptInjection = () => {};
let _applyExtraApiResult = () => {};

export function setExtraApiCallbacks(syncUI, updatePromptInjection, applyResult) {
    _syncUI = syncUI;
    _updatePromptInjection = updatePromptInjection;
    _applyExtraApiResult = applyResult;
}

// ───────────────────────────────────────────
// Низкоуровневый вызов API (OpenAI-compatible)
// ───────────────────────────────────────────
export async function callExtraApi(messages, expectJson = false) {
    const s = getSettings();
    const api = s.extraApi;

    if (!api || !api.enabled || !api.endpoint || !api.key || !api.model) {
        throw new Error('Extra API не настроен или выключен');
    }

    const endpoint = api.endpoint.replace(/\/+$/, '');
    const url = endpoint.endsWith('/chat/completions')
        ? endpoint
        : `${endpoint}/chat/completions`;

    const body = {
        model: api.model,
        messages,
        temperature: 0.3,
        max_tokens: 1024,
    };

    if (expectJson) {
        body.response_format = { type: 'json_object' };
    }

    const response = await fetch(url, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${api.key}`,
        },
        body: JSON.stringify(body),
    });

    if (!response.ok) {
        const errorText = await response.text();
        throw new Error(`HTTP ${response.status}: ${errorText}`);
    }

    const data = await response.json();
    const content = data?.choices?.[0]?.message?.content || '';
    return content;
}

// ───────────────────────────────────────────
// Тест соединения
// ───────────────────────────────────────────
export async function testConnection() {
    try {
        const result = await callExtraApi([
            { role: 'user', content: 'Reply with exactly: OK' }
        ]);
        showNotification(`✅ Extra API: соединение ОК\n${result.slice(0, 80)}`, 'success');
        return true;
    } catch (err) {
        showNotification(`❌ Extra API ошибка:\n${err.message}`, 'warning');
        return false;
    }
}

// ───────────────────────────────────────────
// Получить список моделей
// ───────────────────────────────────────────
export async function refreshModels() {
    const s = getSettings();
    const api = s.extraApi;
    if (!api || !api.endpoint || !api.key) {
        showNotification('Extra API: укажи эндпоинт и ключ', 'warning');
        return [];
    }

    try {
        const endpoint = api.endpoint.replace(/\/+$/, '');
        const url = endpoint.endsWith('/models')
            ? endpoint
            : `${endpoint}/models`;

        const response = await fetch(url, {
            headers: { 'Authorization': `Bearer ${api.key}` }
        });

        if (!response.ok) throw new Error(`HTTP ${response.status}`);

        const data = await response.json();
        const models = (data?.data || []).map(m => m.id).filter(Boolean);
        showNotification(`📋 Найдено моделей: ${models.length}`, 'info');
        return models;
    } catch (err) {
        showNotification(`❌ Ошибка получения моделей:\n${err.message}`, 'warning');
        return [];
    }
}

// ───────────────────────────────────────────
// Сборка контекста для отправки в Extra API
// ───────────────────────────────────────────
function buildContextString(limitMessages = null) {
    const history = getFullChatHistory();

    // Persona через SillyTavern context
    let personaBlock = '';
    try {
        const ctx = SillyTavern.getContext();
        const persona = ctx?.persona || ctx?.user_avatar?.replace(/\.[^.]+$/, '') || '';
        const personaDescription = ctx?.personaDescription || '';
        if (persona || personaDescription) {
            personaBlock = `=== PERSONA ===\n${persona ? `Имя: ${persona}\n` : ''}${personaDescription}\n===============\n\n`;
        }
        // Карточка персонажа
        const charCard = ctx?.characters?.[ctx?.characterId];
        if (charCard) {
            personaBlock += `=== CHARACTER ===\nИмя: ${charCard.name}\n${charCard.description || ''}\n${charCard.personality || ''}\n================\n\n`;
        }
    } catch (e) {
        console.warn('[Reproductive] Could not get persona/char:', e);
    }

    // Выбираем сообщения
    let messages = limitMessages !== null
        ? history.slice(-limitMessages)
        : history; // полная история при первом скане

    const chatBlock = messages
        .map(m => `${m.role === 'user' ? '{{user}}' : '{{char}}'}: ${m.content}`)
        .join('\n');

    return personaBlock + chatBlock;
}

// ───────────────────────────────────────────
// ПРОМПТЫ
// ───────────────────────────────────────────

function buildDetectPrompt(contextStr) {
    const s = getSettings();
    const userNotes = s.scanNotes?.trim()
        ? `\n\nПОЛЬЗОВАТЕЛЬСКИЕ ПОЖЕЛАНИЯ (Priority — учитывай обязательно):\n${s.scanNotes.trim()}`
        : '';

    return `Ты — система анализа состояния персонажа в ролевой игре. Проанализируй контекст и верни ТОЛЬКО один JSON-объект, без лишнего текста.

КОНТЕКСТ ИСТОРИИ:
${contextStr}${userNotes}

ПРАВИЛА:
- Определи статус {{user}}: беременна / у неё есть ребёнок / не беременна (следим за циклом)
- dueDate — это предполагаемая дата родов В КОНТЕКСТЕ РОЛЕВОЙ ИГРЫ (RP-время). Извлеки из контекста или рассчитай от текущей RP-даты + (40-weeks)*7 дней. Формат YYYY-MM-DD.
- personalRecommendations — советы с учётом КОНКРЕТНОГО фона персонажа (его профессии, здоровья, образа жизни из карточки и контекста). До 3 пунктов.
- awarenessWho — список имён персонажей (кроме {{user}}) кто в курсе беременности/состояния. [] если никто не знает.
- traits — черты характера ребёнка из контекста чата. Только из набора: ["calm","active","curious","sensitive","cheerful","shy","stubborn","gentle","noisy","eater"]. Макс. 5.
- mood, hunger, diaper — текущее состояние младенца (если возраст <= 12 мес.).
- conditions — массив особых состояний/особенностей ребёнка из контекста: birthmark, heterochromia, blindness, deafness, allergy, premature, twin_1, etc. Свободные строки на английском, кратко. [] если нет.
- Верни ТОЛЬКО один из трёх вариантов JSON-объекта:

Если не беременна:
{"status":"not_pregnant","cyclePhase":"menstruation/follicular/ovulation/luteal","cycleDay":число 1-28,"daysToOvulation":число или null,"conceptionProbability":"low/medium/high","notes":"краткое пояснение"}

Если беременна:
{"status":"pregnant","weeks":число,"rpDueDate":"YYYY-MM-DD или null (RP-дата)","fetusCount":1-3,"fetusSex":["M"/"F"/"unknown"],"possibleComplications":["список или []"],"miscarriageRisk":"low/medium/high","nextVisit":"описание или null","healthStatus":"normal/warning/critical","personalRecommendations":["совет 1 с учётом фона","совет 2"],"awarenessWho":["имя1","имя2"],"notes":"краткое пояснение"}

Если есть ребёнок:
{"status":"has_child","ageMonths":число,"sex":"M"/"F"/"unknown","name":"имя или null","healthStatus":"normal/warning/critical","mood":"happy/fussy/crying/sleepy","hunger":"full/hungry/starving","diaper":"clean/wet/dirty","traits":["calm","active",...],"conditions":["heterochromia","birthmark",...],"awarenessWho":["имена знающих"],"notes":"краткое пояснение"}

Отвечай ТОЛЬКО JSON, никаких других слов.`;
}

function buildUpdatePromptPregnancy(contextStr) {
    const s = getSettings();
    const p = getPregnancyData();
    const userNotes = s.scanNotes?.trim()
        ? `\n\nПОЛЬЗОВАТЕЛЬСКИЕ ПОЖЕЛАНИЯ:\n${s.scanNotes.trim()}`
        : '';

    return `Ты — система медицинского анализа в ролевой игре. В чате произошло что-то, что может указывать на осложнение беременности.

Текущие данные беременности: ${p.pregnancyWeeks} недель, здоровье: ${p.healthStatus}

КОНТЕКСТ (последние сообщения):
${contextStr}${userNotes}

Проанализируй и верни ТОЛЬКО JSON:
{"type":"pregnancy_update","weeks":число,"healthStatus":"normal/warning/critical","complications":[{"type":"название","severity":"warning/critical","description":"краткое описание"}],"miscarriageRisk":"low/medium/high","personalRecommendations":["персональный совет с учётом фона персонажа"],"awarenessWho":["кто знает"],"notes":"что произошло"}

Если осложнений нет — верни complications как пустой массив и healthStatus: "normal".
Отвечай ТОЛЬКО JSON.`;
}

function buildUpdatePromptChild(contextStr) {
    const child = getChildData();
    const isBaby = child.ageMonths <= 12;
    const traitsDesc = isBaby
        ? `\n- traits: черты характера, только из: ["calm","active","curious","sensitive","cheerful","shy","stubborn","gentle","noisy","eater"]. Макс. 5.\n- mood: happy/fussy/crying/sleepy\n- hunger: full/hungry/starving\n- diaper: clean/wet/dirty`
        : '';
    return `Ты — система анализа в ролевой игре. В чате произошло что-то, что может указывать на проблему с ребёнком.

Текущие данные ребёнка: ${child.ageMonths} месяцев

КОНТЕКСТ (последние сообщения):
${contextStr}

Проанализируй и верни ТОЛЬКО JSON:
{"type":"child_update","ageMonths":число,"healthStatus":"normal/warning/critical","issue":"описание проблемы или null","severity":"low/medium/high","conditions":["особые состояния если есть, иначе []"]${isBaby ? ',"traits":["черты если есть"],"mood":"happy/fussy/crying/sleepy","hunger":"full/hungry/starving","diaper":"clean/wet/dirty"' : ''},"notes":"краткое пояснение"}${traitsDesc}

- conditions: любые выявленные из чата особенности/заболевания (heterochromia, blindness, birthmark, allergy, premature...). Строки на английском, кратко.
Отвечай ТОЛЬКО JSON.`;
}

function buildGenderRevealPrompt(contextStr) {
    const p = getPregnancyData();
    return `Ты — система анализа в ролевой игре. Пол ребёнка только что был раскрыт в истории.

Текущие данные: беременность ${p.pregnancyWeeks} недель, плодов: ${p.fetusCount}

КОНТЕКСТ (последние сообщения):
${contextStr}

Определи пол(а) ребёнка(детей) и верни ТОЛЬКО JSON:
{"type":"gender_reveal","fetusSex":["M"/"F"],"notes":"как и когда узнали"}

Массив fetusSex должен содержать столько элементов, сколько плодов (${p.fetusCount}).
Отвечай ТОЛЬКО JSON.`;
}

// ───────────────────────────────────────────
// Парсинг JSON из ответа модели
// ───────────────────────────────────────────
function extractJson(text) {
    // Пробуем прямой парс
    try {
        return JSON.parse(text.trim());
    } catch {}

    // Ищем JSON в блоке ```json ... ```
    const codeMatch = text.match(/```(?:json)?\s*([\s\S]*?)```/);
    if (codeMatch) {
        try { return JSON.parse(codeMatch[1].trim()); } catch {}
    }

    // Ищем первый { ... }
    const braceMatch = text.match(/\{[\s\S]*\}/);
    if (braceMatch) {
        try { return JSON.parse(braceMatch[0]); } catch {}
    }

    return null;
}

// ───────────────────────────────────────────
// Основное сканирование контекста (полное — при первом запуске)
// ───────────────────────────────────────────
export async function scanContextAndDetect(isFullScan = true) {
    const s = getSettings();
    if (!s.extraApi?.enabled) return null;

    showNotification('🔍 Сканирую контекст...', 'info');

    try {
        const contextStr = buildContextString(isFullScan ? null : (s.scanInterval || 10) * 2);
        const prompt = buildDetectPrompt(contextStr);

        const raw = await callExtraApi([
            { role: 'system', content: 'Ты аналитическая система. Отвечай только JSON.' },
            { role: 'user', content: prompt }
        ], true);

        const result = extractJson(raw);
        if (!result || !result.status) {
            showNotification('⚠️ Extra API: не удалось разобрать ответ', 'warning');
            console.warn('[Reproductive] Extra API bad response:', raw);
            return null;
        }

        console.log('[Reproductive] Extra API detect result:', result);
        _applyExtraApiResult(result);
        saveSettingsDebounced();
        _syncUI();
        _updatePromptInjection();

        const msg = result.status === 'pregnant'
            ? `🤰 Беременна: ${result.weeks} нед.`
            : result.status === 'has_child'
                ? `👶 Ребёнок: ${result.ageMonths} мес.`
                : `🩸 Не беременна, цикл: день ${result.cycleDay}`;
        showNotification(`✅ Статус определён: ${msg}`, 'success');

        return result;
    } catch (err) {
        showNotification(`❌ Ошибка сканирования:\n${err.message}`, 'warning');
        console.error('[Reproductive] scanContextAndDetect error:', err);
        return null;
    }
}

// ───────────────────────────────────────────
// Скан при осложнении (триггер тега [COMPLICATION_POSSIBLE])
// ───────────────────────────────────────────
export async function scanContextForComplication() {
    const s = getSettings();
    if (!s.extraApi?.enabled) return null;

    const p = getPregnancyData();
    const child = getChildData();

    const isPregnancy = p.isPregnant;
    const isChild = child.hasChild;

    if (!isPregnancy && !isChild) return null;

    showNotification('🏥 Анализирую осложнение...', 'info');

    try {
        const contextStr = buildContextString(20); // Последние 20 сообщений
        const prompt = isPregnancy
            ? buildUpdatePromptPregnancy(contextStr)
            : buildUpdatePromptChild(contextStr);

        const raw = await callExtraApi([
            { role: 'system', content: 'Ты медицинская аналитическая система. Отвечай только JSON.' },
            { role: 'user', content: prompt }
        ], true);

        const result = extractJson(raw);
        if (!result || !result.type) {
            console.warn('[Reproductive] Extra API complication bad response:', raw);
            return null;
        }

        console.log('[Reproductive] Extra API complication result:', result);
        _applyExtraApiResult(result);
        saveSettingsDebounced();
        _syncUI();
        _updatePromptInjection();

        if (result.type === 'pregnancy_update') {
            if (result.healthStatus === 'critical') {
                showNotification(`🚨 Критическое осложнение!\n${result.notes || ''}`, 'warning');
            } else if (result.healthStatus === 'warning') {
                showNotification(`⚠️ Осложнение: ${result.notes || ''}`, 'info');
            } else {
                showNotification(`✅ Всё в норме: ${result.notes || ''}`, 'success');
            }
        } else if (result.type === 'child_update') {
            if (result.healthStatus === 'critical' || result.severity === 'high') {
                showNotification(`🚨 Проблема с ребёнком!\n${result.issue || result.notes || ''}`, 'warning');
            } else {
                showNotification(`ℹ️ Ребёнок: ${result.notes || ''}`, 'info');
            }
        }

        return result;
    } catch (err) {
        showNotification(`❌ Ошибка анализа осложнения:\n${err.message}`, 'warning');
        console.error('[Reproductive] scanContextForComplication error:', err);
        return null;
    }
}

// ───────────────────────────────────────────
// Скан при раскрытии пола (триггер тега [BABYGENDER])
// ───────────────────────────────────────────
export async function scanContextForGenderReveal() {
    const s = getSettings();
    if (!s.extraApi?.enabled) return null;

    const p = getPregnancyData();
    if (!p.isPregnant) return null;

    showNotification('👶 Определяю пол ребёнка...', 'info');

    try {
        const contextStr = buildContextString(15);
        const prompt = buildGenderRevealPrompt(contextStr);

        const raw = await callExtraApi([
            { role: 'system', content: 'Ты аналитическая система. Отвечай только JSON.' },
            { role: 'user', content: prompt }
        ], true);

        const result = extractJson(raw);
        if (!result || !result.fetusSex) {
            console.warn('[Reproductive] Extra API gender bad response:', raw);
            return null;
        }

        console.log('[Reproductive] Extra API gender result:', result);
        _applyExtraApiResult(result);
        saveSettingsDebounced();
        _syncUI();
        _updatePromptInjection();

        const sexStr = result.fetusSex.map(s => s === 'M' ? '♂️ Мальчик' : s === 'F' ? '♀️ Девочка' : '❓').join(', ');
        showNotification(`🎉 Пол раскрыт: ${sexStr}`, 'success');

        return result;
    } catch (err) {
        showNotification(`❌ Ошибка определения пола:\n${err.message}`, 'warning');
        console.error('[Reproductive] scanContextForGenderReveal error:', err);
        return null;
    }
}

// ───────────────────────────────────────────
// Периодический скан (вызывается из message-handler)
// ───────────────────────────────────────────
export async function periodicScan() {
    const s = getSettings();
    if (!s.extraApi?.enabled) return;
    await scanContextAndDetect(false);
}
