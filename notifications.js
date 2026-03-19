// ═══════════════════════════════════════════
// NOTIFICATIONS — всплывающие уведомления
// ═══════════════════════════════════════════
// Стили — только в style.css (не дублируем здесь)

import { getSettings } from './state.js';

export function initCustomNotifications() {
    if ($('#custom-notification-container').length > 0) return;
    $('body').append('<div id="custom-notification-container"></div>');
}

export function showNotification(message, type = 'info') {
    const s = getSettings();
    if (!s.showNotifications) return;

    initCustomNotifications();

    const container = $('#custom-notification-container');
    const notification = $(`
        <div class="custom-notification ${type}">
            <button class="close-btn" aria-label="Закрыть">×</button>
            <div class="notif-body">${message}</div>
        </div>
    `);

    container.append(notification);

    notification.find('.close-btn').on('click', function() {
        notification.css('animation', 'repro-slideOut 0.25s ease-in forwards');
        setTimeout(() => notification.remove(), 250);
    });

    // Авто-исчезание через 4 сек
    setTimeout(() => {
        notification.css('animation', 'repro-slideOut 0.25s ease-in forwards');
        setTimeout(() => notification.remove(), 250);
    }, 4000);
}
