// ═══════════════════════════════════════════
// CHAT-BADGE — HTML-плашка статуса в чате
// ═══════════════════════════════════════════

import { getSettings, getPregnancyData, getChildData } from './state.js';

// ───────────────────────────────────────────
// Плейсхолдеры — справка
// ───────────────────────────────────────────
export const PLACEHOLDER_DOCS = {
    pregnancy: [
        { key: '{{weeks}}',         desc: 'Срок в неделях (число)' },
        { key: '{{days}}',          desc: 'Дней сверх полных недель' },
        { key: '{{trimester}}',     desc: 'Триместр (1 / 2 / 3)' },
        { key: '{{dueDate}}',       desc: 'ПДР из RP-контекста (или расчётная)' },
        { key: '{{fetusCount}}',    desc: 'Количество плодов' },
        { key: '{{sex}}',           desc: 'Пол(а) плода(ов) или 🔒 если скрыт' },
        { key: '{{health}}',        desc: 'Статус здоровья (🟢/🟡/🔴 текст)' },
        { key: '{{risk}}',          desc: 'Риск выкидыша (Низкий/Средний/Высокий)' },
        { key: '{{nextVisit}}',     desc: 'Планируемый визит к врачу' },
        { key: '{{progress}}',      desc: 'Процент прогресса 0–100' },
        { key: '{{awareness}}',     desc: 'Кто знает (список через запятую или «Никто»)' },
    ],
    cycle: [
        { key: '{{cycleDay}}',      desc: 'День цикла' },
        { key: '{{phase}}',         desc: 'Фаза (menstruation/follicular/ovulation/luteal)' },
        { key: '{{phaseRu}}',       desc: 'Фаза на русском' },
        { key: '{{daysToOvulation}}', desc: 'Дней до овуляции (или «—»)' },
        { key: '{{conception}}',    desc: 'Вероятность зачатия (Низкая/Средняя/Высокая)' },
    ],
    child: [
        { key: '{{childAge}}',      desc: 'Возраст ребёнка (форматированный)' },
        { key: '{{childAgeMonths}}', desc: 'Возраст в месяцах (число)' },
        { key: '{{childName}}',     desc: 'Имя ребёнка или «—»' },
        { key: '{{childSex}}',      desc: 'Пол ребёнка (♂️/♀️/❓)' },
        { key: '{{childHealth}}',   desc: 'Здоровье ребёнка (🟢/🟡/🔴 текст)' },
        { key: '{{childIssue}}',    desc: 'Текущая проблема со здоровьем (или «—»)' },
    ],
};

// ───────────────────────────────────────────
// Дефолтные HTML-шаблоны
// ───────────────────────────────────────────
export const DEFAULT_TEMPLATES = {
    pregnancy: `<div class="repro-badge repro-badge--pregnant">
  <span class="repro-badge__icon">🤰</span>
  <div class="repro-badge__body">
    <div class="repro-badge__title">Беременность · {{weeks}} нед. · {{trimester}} триместр</div>
    <div class="repro-badge__sub">ПДР: <b>{{dueDate}}</b> · Плод: {{fetusCount}} · {{sex}} · {{health}}</div>
    <div class="repro-badge__bar"><div class="repro-badge__fill" style="width:{{progress}}%"></div></div>
    <div class="repro-badge__meta">Риск: {{risk}} · Знают: {{awareness}}{{#nextVisit}} · Визит: {{nextVisit}}{{/nextVisit}}</div>
  </div>
</div>`,

    cycle: `<div class="repro-badge repro-badge--cycle">
  <span class="repro-badge__icon">🩸</span>
  <div class="repro-badge__body">
    <div class="repro-badge__title">Цикл · день {{cycleDay}} · {{phaseRu}}</div>
    <div class="repro-badge__sub">До овуляции: <b>{{daysToOvulation}}</b> · Зачатие: {{conception}}</div>
  </div>
</div>`,

    child: `<div class="repro-badge repro-badge--child">
  <span class="repro-badge__icon">👶</span>
  <div class="repro-badge__body">
    <div class="repro-badge__title">{{childName}} · {{childAge}} · {{childSex}}</div>
    <div class="repro-badge__sub">Здоровье: {{childHealth}}{{#childIssue}} · ⚠️ {{childIssue}}{{/childIssue}}</div>
  </div>
</div>`,
};

// ───────────────────────────────────────────
// Подстановка плейсхолдеров
// ───────────────────────────────────────────
function getPhaseRu(phase) {
    const map = {
        menstruation: 'Менструация',
        follicular:   'Фолликулярная',
        ovulation:    'Овуляция',
        luteal:       'Лютеиновая',
    };
    return map[phase] || phase || '—';
}

function getHealthText(status) {
    const map = { normal: '🟢 Норма', warning: '🟡 Внимание', critical: '🔴 Критично' };
    return map[status] || status || '—';
}

function getRiskText(risk) {
    const map = { low: 'Низкий', medium: 'Средний', high: 'Высокий' };
    return map[risk] || '—';
}

function getSexDisplay(p, s) {
    if (!p.fetusSex || p.fetusSex.length === 0) return '❓';
    if (!p.genderRevealed && s.hideGenderUntilReveal) return '🔒';
    return p.fetusSex.map(x => x === 'M' ? '♂️' : x === 'F' ? '♀️' : '❓').join(' ');
}

function getConceptionText(prob) {
    const map = { low: 'Низкая', medium: 'Средняя', high: 'Высокая' };
    return map[prob] || '—';
}

// Простой условный блок {{#key}}...{{/key}}
function applyConditional(html, key, value) {
    const tagRe = new RegExp(`\\{\\{#${key}\\}\\}([\\s\\S]*?)\\{\\{/${key}\\}\\}`, 'g');
    if (value && String(value).trim() && String(value) !== '—') {
        return html.replace(tagRe, (_, inner) => inner);
    }
    return html.replace(tagRe, '');
}

function buildVars(s) {
    const p = getPregnancyData();
    const child = getChildData();
    const duration = s.pregnancyDuration || 40;

    // Weeks & days
    let weeks = p.pregnancyWeeks || 0;
    let dayRemainder = 0;
    const trimester = weeks <= 13 ? 1 : weeks <= 26 ? 2 : 3;
    const progress = Math.min(100, Math.round((weeks / duration) * 100));

    // Due date
    let dueDate = p.rpDueDate || '—';
    if (dueDate !== '—') {
        try {
            const d = new Date(dueDate + 'T00:00:00');
            dueDate = d.toLocaleDateString('ru-RU', { day: 'numeric', month: 'short', year: 'numeric' });
        } catch { /* keep raw */ }
    }

    const awareness = p.awarenessWho?.length > 0
        ? p.awarenessWho.join(', ')
        : 'Никто';

    // Cycle data
    const cycleData = s.chatCycleData || {};

    return {
        // pregnancy
        weeks:          String(weeks),
        days:           String(dayRemainder),
        trimester:      String(trimester),
        dueDate,
        fetusCount:     String(p.fetusCount || 1),
        sex:            getSexDisplay(p, s),
        health:         getHealthText(p.healthStatus),
        risk:           getRiskText(p.miscarriageRisk),
        nextVisit:      p.nextVisit || '',
        progress:       String(progress),
        awareness,

        // cycle
        cycleDay:       String(s.currentCycleDay || cycleData.cycleDay || 1),
        phase:          s.cyclePhase || cycleData.phase || '',
        phaseRu:        getPhaseRu(s.cyclePhase || cycleData.phase),
        daysToOvulation: String(s.daysToOvulation ?? cycleData.daysToOvulation ?? '—'),
        conception:     getConceptionText(s.conceptionProbability || cycleData.conceptionProbability),

        // child
        childAge:       _formatChildAge(child.ageMonths),
        childAgeMonths: String(child.ageMonths || 0),
        childName:      child.name || '—',
        childSex:       child.sex === 'M' ? '♂️' : child.sex === 'F' ? '♀️' : '❓',
        childHealth:    getHealthText(child.healthStatus),
        childIssue:     child.lastIssue || '',
    };
}

function _formatChildAge(months) {
    if (!months) return '0 мес.';
    if (months < 12) return `${months} мес.`;
    const y = Math.floor(months / 12);
    const m = months % 12;
    const yStr = y === 1 ? '1 год' : y < 5 ? `${y} года` : `${y} лет`;
    return m > 0 ? `${yStr} ${m} мес.` : yStr;
}

function renderTemplate(html, vars) {
    // Условные блоки сначала
    Object.entries(vars).forEach(([k, v]) => {
        html = applyConditional(html, k, v);
    });
    // Затем простые плейсхолдеры
    Object.entries(vars).forEach(([k, v]) => {
        html = html.replaceAll(`{{${k}}}`, v);
    });
    return html;
}

// ───────────────────────────────────────────
// Проверка парсинга шаблона
// ───────────────────────────────────────────
export function checkTemplateParsing(html) {
    const s = getSettings();
    try {
        const vars = buildVars(s);
        const rendered = renderTemplate(html, vars);
        // Проверяем что нет незакрытых тегов
        const tmp = document.createElement('div');
        tmp.innerHTML = rendered;
        // Проверяем оставшиеся незаменённые плейсхолдеры
        const remaining = rendered.match(/\{\{[a-zA-Z#/][^}]*\}\}/g) || [];
        return { ok: true, rendered, unknownPlaceholders: remaining };
    } catch (err) {
        return { ok: false, error: err.message };
    }
}

// ───────────────────────────────────────────
// Выбор нужного шаблона по статусу
// ───────────────────────────────────────────
function pickTemplate(s) {
    const p = getPregnancyData();
    const child = getChildData();

    const templates = s.chatBadge?.useCustom ? s.chatBadge?.custom : DEFAULT_TEMPLATES;

    if (p.isPregnant)   return { html: templates?.pregnancy || DEFAULT_TEMPLATES.pregnancy, type: 'pregnancy' };
    if (child.hasChild) return { html: templates?.child     || DEFAULT_TEMPLATES.child,     type: 'child' };
    return { html: templates?.cycle || DEFAULT_TEMPLATES.cycle, type: 'cycle' };
}

// ───────────────────────────────────────────
// Инъекция плашки в DOM последнего сообщения
// ───────────────────────────────────────────
const BADGE_ID = 'repro-chat-badge';

export function injectChatBadge() {
    const s = getSettings();
    if (!s.chatBadge?.enabled) {
        removeChatBadge();
        return;
    }

    const { html: template } = pickTemplate(s);
    const vars = buildVars(s);
    const rendered = renderTemplate(template, vars);

    const position = s.chatBadge?.position || 'after'; // 'before' | 'after' | 'floating'

    if (position === 'floating') {
        _injectFloating(rendered);
    } else {
        _injectInMessage(rendered, position);
    }
}

function _injectFloating(html) {
    let el = document.getElementById(BADGE_ID);
    if (!el) {
        el = document.createElement('div');
        el.id = BADGE_ID;
        el.className = 'repro-badge-floating';
        document.body.appendChild(el);
        _restoreFloatingPos(el);
        _makeDraggable(el);
    }
    el.innerHTML = html;
}

function _restoreFloatingPos(el) {
    try {
        const saved = localStorage.getItem('repro_badge_pos');
        if (saved) {
            const { x, y } = JSON.parse(saved);
            el.style.right  = 'auto';
            el.style.bottom = 'auto';
            el.style.left   = `${x}px`;
            el.style.top    = `${y}px`;
        }
    } catch { /* ignore */ }
}

function _makeDraggable(el) {
    let startX, startY, startLeft, startTop;

    el.addEventListener('mousedown', (e) => {
        if (e.button !== 0) return;
        e.preventDefault();

        const rect = el.getBoundingClientRect();
        startX    = e.clientX;
        startY    = e.clientY;
        startLeft = rect.left;
        startTop  = rect.top;

        el.style.right  = 'auto';
        el.style.bottom = 'auto';
        el.style.left   = `${startLeft}px`;
        el.style.top    = `${startTop}px`;

        const onMove = (ev) => {
            const dx = ev.clientX - startX;
            const dy = ev.clientY - startY;
            const newLeft = Math.max(0, Math.min(window.innerWidth  - el.offsetWidth,  startLeft + dx));
            const newTop  = Math.max(0, Math.min(window.innerHeight - el.offsetHeight, startTop  + dy));
            el.style.left = `${newLeft}px`;
            el.style.top  = `${newTop}px`;
        };

        const onUp = () => {
            document.removeEventListener('mousemove', onMove);
            document.removeEventListener('mouseup',   onUp);
            try {
                localStorage.setItem('repro_badge_pos', JSON.stringify({
                    x: parseFloat(el.style.left),
                    y: parseFloat(el.style.top),
                }));
            } catch { /* ignore */ }
        };

        document.addEventListener('mousemove', onMove);
        document.addEventListener('mouseup',   onUp);
    });
}

function _injectInMessage(html, position) {
    // Убираем старую плашку
    document.getElementById(BADGE_ID)?.remove();

    // Находим последнее сообщение персонажа
    const allMsgs = document.querySelectorAll('.mes[is_user="false"], .mes:not([is_user])');

    let lastCharMsg = null;
    for (let i = allMsgs.length - 1; i >= 0; i--) {
        const m = allMsgs[i];
        // Проверяем атрибут is_user
        if (m.getAttribute('is_user') !== 'true') {
            lastCharMsg = m;
            break;
        }
    }

    if (!lastCharMsg) return;

    const container = lastCharMsg.querySelector('.mes_text') || lastCharMsg;

    const el = document.createElement('div');
    el.id = BADGE_ID;
    el.innerHTML = html;

    if (position === 'before') {
        container.prepend(el);
    } else {
        container.append(el);
    }
}

export function removeChatBadge() {
    document.getElementById(BADGE_ID)?.remove();
}
