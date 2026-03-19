// ═══════════════════════════════════════════
// CHILD TRACKER — трекер ребёнка
// ═══════════════════════════════════════════

import { saveSettingsDebounced } from '../../../../script.js';
import { getChildData } from './state.js';
import { showNotification } from './notifications.js';

// ───────────────────────────────────────────
// Вехи развития по месяцам
// ───────────────────────────────────────────
const MILESTONES = [
    { month: 1, text: 'Фокусирует взгляд на лице, реагирует на голос' },
    { month: 2, text: 'Первая социальная улыбка, гулит' },
    { month: 3, text: 'Держит голову лёжа на животе, следит за предметом' },
    { month: 4, text: 'Смеётся вслух, тянется к игрушкам' },
    { month: 5, text: 'Переворачивается со спины на живот' },
    { month: 6, text: 'Сидит с поддержкой, начинается прикорм' },
    { month: 7, text: 'Ползает по-пластунски, лепечет' },
    { month: 8, text: 'Встаёт у опоры, понимает "нет"' },
    { month: 9, text: 'Машет «пока-пока», клещевой захват пальцами' },
    { month: 10, text: 'Стоит без опоры несколько секунд' },
    { month: 11, text: 'Делает первые шаги с поддержкой' },
    { month: 12, text: '🎂 Первый день рождения! Первые слова, ходит' },
    { month: 15, text: 'Ходит самостоятельно, запасает слова' },
    { month: 18, text: 'Словарный запас 10–20 слов, кормит куклу' },
    { month: 24, text: '🎂 2 года! Фразы из двух слов, бегает' },
    { month: 30, text: 'Предложения из 3 слов, знает своё имя' },
    { month: 36, text: '🎂 3 года! Рисует круги, играет с детьми' },
    { month: 48, text: '🎂 4 года! Рассказывает сказки, вырезает ножницами' },
    { month: 60, text: '🎂 5 лет! Считает до 10, одевается самостоятельно' },
];

// ───────────────────────────────────────────
// Получить текущие вехи для возраста
// ───────────────────────────────────────────
export function getChildMilestones(ageMonths) {
    const reached = MILESTONES.filter(m => m.month <= ageMonths);
    const upcoming = MILESTONES.find(m => m.month > ageMonths);

    return {
        current: reached.slice(-3), // последние 3 достигнутые
        next: upcoming || null,
    };
}

// ───────────────────────────────────────────
// Получить строку возраста
// ───────────────────────────────────────────
export function formatChildAge(ageMonths) {
    if (ageMonths < 1) return 'Новорождённый';
    if (ageMonths < 12) return `${ageMonths} мес.`;
    const years = Math.floor(ageMonths / 12);
    const months = ageMonths % 12;
    const yearStr = years === 1 ? '1 год' : years < 5 ? `${years} года` : `${years} лет`;
    return months > 0 ? `${yearStr} ${months} мес.` : yearStr;
}

// ───────────────────────────────────────────
// Применить обновление от Extra API
// ───────────────────────────────────────────
export function applyChildUpdate(json) {
    const child = getChildData();

    if (json.status === 'has_child') {
        child.hasChild = true;
        if (json.ageMonths !== undefined) child.ageMonths = json.ageMonths;
        if (json.sex) child.sex = json.sex;
        if (json.name) child.name = json.name;
        if (json.healthStatus) child.healthStatus = json.healthStatus;
        if (json.notes) child.notes = json.notes;
        if (json.mood) child.mood = json.mood;
        if (json.hunger) child.hunger = json.hunger;
        if (json.diaper) child.diaper = json.diaper;
        if (Array.isArray(json.traits)) child.traits = json.traits;
        if (Array.isArray(json.conditions)) child.conditions = json.conditions;
        console.log('[Reproductive] Child data applied from Extra API:', child);
        return;
    }

    if (json.type === 'child_update') {
        if (json.ageMonths !== undefined) child.ageMonths = json.ageMonths;
        if (json.healthStatus) child.healthStatus = json.healthStatus;
        if (json.issue) child.lastIssue = json.issue;
        if (json.notes) child.notes = json.notes;
        if (json.mood) child.mood = json.mood;
        if (json.hunger) child.hunger = json.hunger;
        if (json.diaper) child.diaper = json.diaper;
        if (Array.isArray(json.traits)) child.traits = json.traits;
        if (Array.isArray(json.conditions)) child.conditions = json.conditions;
        console.log('[Reproductive] Child update applied:', json);
    }
}

// ───────────────────────────────────────────
// Сброс данных ребёнка
// ───────────────────────────────────────────
export function resetChild() {
    const child = getChildData();
    Object.assign(child, {
        hasChild: false,
        ageMonths: 0,
        birthDate: null,
        name: '',
        sex: null,
        healthStatus: 'normal',
        notes: '',
        lastIssue: null,
        mood: 'happy',
        hunger: 'full',
        diaper: 'clean',
        traits: [],
        conditions: [],
    });
    saveSettingsDebounced();
    showNotification('👶 Данные ребёнка сброшены', 'info');
}

// ───────────────────────────────────────────
// Обновить состояние младенца (настроение/голод/памперс)
// ───────────────────────────────────────────
export function updateBabyState(field, value) {
    const child = getChildData();
    if (['mood', 'hunger', 'diaper'].includes(field)) {
        child[field] = value;
        saveSettingsDebounced();
    }
}

// ───────────────────────────────────────────
// Переключить черту характера
// ───────────────────────────────────────────
export function toggleBabyTrait(trait) {
    const child = getChildData();
    if (!child.traits) child.traits = [];
    const idx = child.traits.indexOf(trait);
    if (idx === -1) {
        if (child.traits.length < 5) child.traits.push(trait); // max 5 черт
    } else {
        child.traits.splice(idx, 1);
    }
    saveSettingsDebounced();
}

// ───────────────────────────────────────────
// Управление редкими особенностями ребёнка
// ───────────────────────────────────────────
export function addCondition(conditionText) {
    const child = getChildData();
    if (!child.conditions) child.conditions = [];
    const v = conditionText.trim();
    if (v && !child.conditions.includes(v)) {
        child.conditions.push(v);
        saveSettingsDebounced();
        return true;
    }
    return false;
}

export function removeCondition(conditionText) {
    const child = getChildData();
    if (!child.conditions) return;
    const idx = child.conditions.indexOf(conditionText);
    if (idx !== -1) {
        child.conditions.splice(idx, 1);
        saveSettingsDebounced();
    }
}

// ───────────────────────────────────────────
// Список доступных черт характера/особенностей
// ───────────────────────────────────────────
export function getBabyTraitsList(lang = 'ru') {
    return lang === 'en' ? [
        { id: 'calm',      label: '😌 Calm',       color: '#88dd88' },
        { id: 'active',    label: '⚡ Active',      color: '#ffcc44' },
        { id: 'curious',   label: '🔍 Curious',     color: '#4a9eff' },
        { id: 'sensitive', label: '🌸 Sensitive',   color: '#ff9ff3' },
        { id: 'cheerful',  label: '😄 Cheerful',    color: '#00ff88' },
        { id: 'shy',       label: '🙈 Shy',         color: '#74b9ff' },
        { id: 'stubborn',  label: '🐂 Stubborn',    color: '#ff6b6b' },
        { id: 'gentle',    label: '🕊 Gentle',      color: '#a29bfe' },
        { id: 'noisy',     label: '📢 Loud',        color: '#fd79a8' },
        { id: 'eater',     label: '🍼 Good eater',  color: '#fdcb6e' },
    ] : [
        { id: 'calm',      label: '😌 Спокойный',    color: '#88dd88' },
        { id: 'active',    label: '⚡ Активный',     color: '#ffcc44' },
        { id: 'curious',   label: '🔍 Любопытный',   color: '#4a9eff' },
        { id: 'sensitive', label: '🌸 Чувствительный', color: '#ff9ff3' },
        { id: 'cheerful',  label: '😄 Жизнерадостный', color: '#00ff88' },
        { id: 'shy',       label: '🙈 Застенчивый',  color: '#74b9ff' },
        { id: 'stubborn',  label: '🐂 Упрямый',      color: '#ff6b6b' },
        { id: 'gentle',    label: '🕊 Нежный',       color: '#a29bfe' },
        { id: 'noisy',     label: '📢 Шумный',       color: '#fd79a8' },
        { id: 'eater',     label: '🍼 Хороший едок', color: '#fdcb6e' },
    ];
}

// ───────────────────────────────────────────
// Установить ребёнка вручную
// ───────────────────────────────────────────
export function setChildManually(ageMonths, sex = null, name = '') {
    const child = getChildData();
    child.hasChild = true;
    child.ageMonths = ageMonths;
    child.sex = sex;
    child.name = name;
    child.healthStatus = 'normal';
    child.birthDate = new Date().toISOString();
    saveSettingsDebounced();
    showNotification(`👶 Ребёнок установлен: ${formatChildAge(ageMonths)}`, 'success');
}
