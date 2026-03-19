// ═══════════════════════════════════════════
// HELPERS — чистые функции без зависимостей
// ═══════════════════════════════════════════

import { L } from './state.js';

export function getSeededRandomSymptoms(arr, count, seed) {
    function seededRandom(s) {
        const x = Math.sin(s) * 10000;
        return x - Math.floor(x);
    }
    const indexed = arr.map((item, idx) => ({ item, idx }));
    indexed.sort((a, b) => {
        return seededRandom(seed * 1000 + a.idx) - seededRandom(seed * 1000 + b.idx);
    });
    return indexed.slice(0, count).map(x => x.item).join(', ');
}

export function roll(max = 100) {
    return Math.floor(Math.random() * max) + 1;
}

export function getPhaseInfo(day) {
    if (day <= 5)  return { name: L('phaseMenstruation'), icon: 'fa-droplet',  color: '#ff4444' };
    if (day <= 11) return { name: L('phaseFollicular'),   icon: 'fa-seedling', color: '#66bb6a' };
    if (day <= 16) return { name: L('phaseOvulation'),    icon: 'fa-fire',     color: '#ff6b6b' };
    return             { name: L('phaseLuteal'),       icon: 'fa-moon',     color: '#ffd43b' };
}

export function getCycleModifier(day) {
    if (day >= 12 && day <= 16) return 1.65;
    if (day >= 8  && day <= 11) return 0.5;
    if (day >= 17) return 0.25;
    return 0.25;
}

export function calculateWeeksFromDates(conceptionDate, rpDate, fallbackWeeks = 0) {
    if (conceptionDate && rpDate) {
        const rpTime = new Date(rpDate).getTime();
        const conceptionTime = new Date(conceptionDate).getTime();
        const diffMs = rpTime - conceptionTime;
        if (diffMs > 0) {
            const totalDays = Math.floor(diffMs / 86400000);
            return { weeks: Math.floor(totalDays / 7), days: totalDays % 7 };
        }
    }
    return { weeks: fallbackWeeks, days: 0 };
}

export function getSymptomsForProgress(progressPercent, weeks) {
    const isEn = L('_lang') === 'en';
    let pool, count;
    if (progressPercent <= 10) {
        pool = isEn
            ? ['missed period', 'mild morning nausea', 'fatigue', 'mood swings', 'heightened sense of smell', 'breast tingling', 'daytime sleepiness', 'light cramps']
            : ['задержка менструации', 'лёгкая тошнота по утрам', 'повышенная усталость', 'перепады настроения', 'обострение обоняния', 'покалывание в груди', 'сонливость днём', 'лёгкие спазмы внизу живота'];
        count = 3;
    } else if (progressPercent <= 20) {
        pool = isEn
            ? ['morning sickness', 'breast tenderness', 'frequent urination', 'metallic taste', 'aversion to smells', 'dizziness', 'constipation', 'emotional instability']
            : ['токсикоз (тошнота/рвота)', 'чувствительность груди', 'частое мочеиспускание', 'металлический привкус во рту', 'отвращение к запахам', 'головокружение', 'запоры', 'эмоциональная нестабильность'];
        count = 4;
    } else if (progressPercent <= 30) {
        pool = isEn
            ? ['bump becoming visible', 'morning sickness easing', 'emotional swings', 'skin pigmentation', 'veins on breasts', 'increased appetite', 'shortness of breath']
            : ['живот начинает округляться', 'токсикоз ослабевает', 'эмоциональные перепады', 'пигментация кожи', 'венозная сетка на груди', 'повышенный аппетит', 'одышка при подъёме'];
        count = 4;
    } else if (progressPercent <= 40) {
        pool = isEn
            ? ['first fetal movements', 'increased libido', 'energy returning', 'breast growth', 'thicker hair', 'leg cramps', 'nasal congestion']
            : ['первые шевеления плода', 'либидо возрастает', 'энергия возвращается', 'грудь увеличивается', 'волосы гуще', 'судороги в икрах', 'заложенность носа'];
        count = 4;
    } else if (progressPercent <= 50) {
        pool = isEn
            ? ['noticeable belly', 'rapid heartbeat', 'stretch marks', 'colostrum leakage', 'leg cramps', 'heartburn', 'darkening areolas']
            : ['живот заметно увеличен', 'учащённое сердцебиение', 'растяжки', 'молозиво из сосков', 'судороги в ногах', 'изжога', 'потемнение ареол'];
        count = 5;
    } else if (progressPercent <= 70) {
        pool = isEn
            ? ['abdominal heaviness', 'leg swelling in evenings', 'back pain', 'shortness of breath when walking', 'heartburn', 'insomnia', 'active fetal kicks', 'varicose veins']
            : ['тяжесть в животе', 'отёки ног к вечеру', 'боли в пояснице', 'одышка при ходьбе', 'изжога', 'бессонница', 'активные толчки плода', 'варикоз'];
        count = 5;
    } else if (progressPercent <= 90) {
        pool = isEn
            ? ['heavy fatigue', 'frequent bathroom trips', 'Braxton Hicks contractions', 'difficulty breathing', 'swelling', 'insomnia', 'pelvic pain', 'waddling gait']
            : ['сильная усталость', 'частые походы в туалет', 'тренировочные схватки', 'тяжело дышать', 'отёки', 'бессонница', 'боли в тазу', 'утиная походка'];
        count = 6;
    } else if (progressPercent <= 100) {
        pool = isEn
            ? ['belly dropped', 'mucus plug discharged', 'contractions intensifying', 'water leaking', 'diarrhea', 'pulling pains', 'nesting instinct']
            : ['живот опустился', 'отхождение пробки', 'схватки учащаются', 'подтекание вод', 'диарея', 'тянущие боли', 'синдром гнездования'];
        count = 5;
    } else {
        return `<i class="fa-solid fa-triangle-exclamation"></i> ${isEn ? 'OVERDUE! Risk of complications' : 'ПЕРЕНАШИВАНИЕ! Риск осложнений'}`;
    }
    return getSeededRandomSymptoms(pool, count, weeks);
}

export function getRecommendationsForProgress(progressPercent) {
    const isEn = L('_lang') === 'en';
    const recs = isEn ? [
        [10,  'Early stage — rest and proper nutrition'],
        [20,  'First trimester — monitoring, small frequent meals'],
        [30,  'Weight control, vitamins, avoid overheating'],
        [40,  'Mid-term — gender can now be determined, stretch mark massage'],
        [50,  'Belly support band, iron supplements, stretch mark cream'],
        [70,  'Sleep on left side, rest, regular check-ups'],
        [90,  'Birth preparation, exercises, frequent monitoring'],
        [100, 'LABOUR SOON! Stay ready!'],
    ] : [
        [10,  'Начальная стадия, отдых, правильное питание'],
        [20,  'Первый триместр, наблюдение, дробное питание'],
        [30,  'Контроль веса, витамины, избегать перегрева'],
        [40,  'Середина срока, можно определить пол, массаж от растяжек'],
        [50,  'Бандаж для живота, железо, крем от растяжек'],
        [70,  'Сон на левом боку, отдых, регулярное наблюдение'],
        [90,  'Подготовка к родам, упражнения, частое наблюдение'],
        [100, 'РОДЫ СКОРО! Быть готовой!'],
    ];
    for (const [threshold, text] of recs) {
        if (progressPercent <= threshold) return text;
    }
    return `<i class="fa-solid fa-triangle-exclamation"></i> ${isEn ? 'URGENT! Labour induction possible' : 'СРОЧНО! Возможна стимуляция родов'}`;
}

export function getFetusSizeForProgress(progressPercent) {
    const sizes = [
        [5,  'маковое зёрнышко (~1-2 мм)',     'fa-seedling'],
        [10, 'рисовое зерно (~5-10 мм)',        'fa-seedling'],
        [15, 'виноградинка (~2-3 см)',           'fa-circle-dot'],
        [20, 'лайм (~5-6 см)',                   'fa-lemon'],
        [25, 'лимон (~7-8 см)',                  'fa-lemon'],
        [30, 'авокадо (~10-12 см)',              'fa-apple-whole'],
        [35, 'манго (~14-16 см)',                'fa-apple-whole'],
        [40, 'банан (~18-20 см)',                'fa-apple-whole'],
        [50, 'кукурузный початок (~25-28 см)',   'fa-wheat-awn'],
        [60, 'баклажан (~30-35 см)',             'fa-carrot'],
        [70, 'кабачок (~38-40 см)',              'fa-carrot'],
        [80, 'дыня (~42-45 см)',                 'fa-circle'],
        [90, 'арбуз (~45-48 см)',                'fa-circle'],
    ];
    for (const [threshold, text, icon] of sizes) {
        if (progressPercent <= threshold) {
            return `<i class="fa-solid ${icon}"></i> ${text}`;
        }
    }
    return `<i class="fa-solid fa-baby"></i> доношенный (~48-52 см, 2.5-4 кг)`;
}

export function formatSexIcons(fetusSex) {
    if (!fetusSex || fetusSex.length === 0) return '';
    return fetusSex.map(sex => {
        if (sex === 'M') return `<i class="fa-solid fa-mars" style="color:#7ecfff"></i>`;
        if (sex === 'F') return `<i class="fa-solid fa-venus" style="color:#ffb3de"></i>`;
        return `<i class="fa-solid fa-question"></i>`;
    }).join(' ');
}

export function formatFetusCount(count) {
    if (count === 1) return L('fetusOne');
    if (count === 2) return L('fetusTwo');
    return L('fetusThree');
}

export function getHealthInfo(healthStatus) {
    if (healthStatus === 'warning')  return { text: L('healthWarning'),  icon: 'fa-triangle-exclamation', color: '#ffaa00' };
    if (healthStatus === 'critical') return { text: L('healthCritical'), icon: 'fa-circle-exclamation',   color: '#ff4444' };
    return                                 { text: L('healthNormal'),   icon: 'fa-circle-check',         color: '#00ff88' };
}
