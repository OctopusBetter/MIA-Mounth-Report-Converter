// ==UserScript==
// @name         MIA: РЕКОРДЕР ДІЙ ТА СТОРІНОК (ООП)
// @namespace    http://tampermonkey.net/
// @version      1.1
// @description  Автономний ООП-рекордер дій користувача, кліків, вибору полів, значень та знімків сторінок для точного аналізу та створення нових скриптів
// @match        https://cas.health.mia.software/*
// @match        https://doctor.health.mia.software/*
// @match        https://*.github.io/*
// @match        http://localhost/*
// @match        http://127.0.0.1/*
// @exclude      https://doctor.health.mia.software/login*
// @exclude      https://doctor.health.mia.software/auth*
// @exclude      https://doctor.health.mia.software/logout*
// @grant        GM_xmlhttpRequest
// @grant        GM_setClipboard
// @grant        GM_download
// @connect      127.0.0.1
// @run-at       document-idle
// ==/UserScript==

(function() {
    'use strict';


// ============================================================================
// MODULE: src/recorder/core/SelectorGenerator.js
// ============================================================================
/**
 * SelectorGenerator.js
 * Генератор надійних CSS-селекторів та детальних метаданих DOM-елементів.
 * Дозволяє асистенту однозначно відтворювати дії користувача в коді.
 */
class SelectorGenerator {
    /**
     * Повний збір характеристик елемента
     */
    static describeElement(el) {
        if (!el || !(el instanceof Element)) return null;

        const tag = el.tagName.toLowerCase();
        const id = el.id ? String(el.id).trim() : '';
        const classes = el.className && typeof el.className === 'string'
            ? el.className.split(/\s+/).filter(Boolean).filter(c => !c.startsWith('recorder-'))
            : [];
        const name = el.getAttribute('name') || '';
        const type = el.getAttribute('type') || '';
        const role = el.getAttribute('role') || '';
        const href = el.getAttribute('href') || '';
        const value = el.value !== undefined ? String(el.value) : '';
        const text = el.innerText ? el.innerText.trim().slice(0, 150) : (el.textContent ? el.textContent.trim().slice(0, 150) : '');
        const placeholder = el.getAttribute('placeholder') || '';
        const title = el.getAttribute('title') || '';
        const ariaLabel = el.getAttribute('aria-label') || '';
        const checked = el.checked !== undefined ? !!el.checked : null;

        // Пошук пов'язаного лейблу (label)
        let labelText = '';
        if (id) {
            const labelEl = document.querySelector(`label[for="${id}"]`);
            if (labelEl) labelText = labelEl.innerText.trim();
        }
        if (!labelText) {
            const parentLabel = el.closest('label');
            if (parentLabel) labelText = parentLabel.innerText.trim();
        }
        if (!labelText) {
            const prev = el.previousElementSibling;
            if (prev && prev.tagName.toLowerCase() === 'label') {
                labelText = prev.innerText.trim();
            }
        }

        // Контекст форми, модального вікна або контейнера
        const modal = el.closest('.modal, .modal-dialog, [role="dialog"], #sign-popup');
        const modalTitle = modal ? (modal.querySelector('.modal-title, h4, h5')?.innerText.trim() || modal.id || 'modal') : '';
        const form = el.closest('form');
        const formId = form ? (form.id || form.getAttribute('action') || 'form') : '';

        // Найкращий унікальний селектор
        const selector = this.getBestSelector(el);
        const path = this.getDomPath(el);

        return {
            tag,
            id,
            classes,
            name,
            type,
            role,
            href,
            value,
            text,
            placeholder,
            title,
            ariaLabel,
            checked,
            labelText,
            modalTitle,
            formId,
            selector,
            path
        };
    }

    /**
     * Побудова найнадійнішого компактного селектора
     */
    static getBestSelector(el) {
        if (!el || !(el instanceof Element)) return '';

        const tag = el.tagName.toLowerCase();

        // 1. Унікальний ID (якщо він статичний, а не динамічний хеш Select2)
        if (el.id && !el.id.startsWith('select2-') && !/^\d+$/.test(el.id)) {
            const escapedId = CSS.escape ? CSS.escape(el.id) : el.id;
            const byId = `#${escapedId}`;
            try {
                if (document.querySelectorAll(byId).length === 1) return byId;
            } catch (_) {}
        }

        // 2. data-атрибути
        for (const attr of ['data-action', 'data-step', 'data-field', 'data-eye', 'data-name', 'data-target']) {
            const val = el.getAttribute(attr);
            if (val) {
                const sel = `${tag}[${attr}="${val}"]`;
                try {
                    if (document.querySelectorAll(sel).length === 1) return sel;
                } catch (_) {}
            }
        }

        // 3. Name для полів форми
        if (el.getAttribute('name')) {
            const sel = `${tag}[name="${el.getAttribute('name')}"]`;
            try {
                if (document.querySelectorAll(sel).length === 1) return sel;
            } catch (_) {}
        }

        // 4. Посилання з конкретним href
        if (tag === 'a' && el.getAttribute('href') && !el.getAttribute('href').startsWith('#') && !el.getAttribute('href').startsWith('javascript:')) {
            const sel = `a[href="${el.getAttribute('href')}"]`;
            try {
                if (document.querySelectorAll(sel).length === 1) return sel;
            } catch (_) {}
        }

        // 5. Кнопка або посилання за класом та текстом
        if (el.className && typeof el.className === 'string') {
            const validClasses = el.className.split(/\s+/)
                .filter(Boolean)
                .filter(c => !c.startsWith('recorder-') && !c.includes(':') && !c.startsWith('ng-') && !c.startsWith('active'));
            if (validClasses.length > 0) {
                const classSel = `${tag}.${validClasses.slice(0, 2).join('.')}`;
                try {
                    if (document.querySelectorAll(classSel).length === 1) return classSel;
                } catch (_) {}
            }
        }

        // 6. Якщо всередині модального вікна
        const modal = el.closest('.modal, [role="dialog"], #sign-popup');
        if (modal) {
            const modalPrefix = modal.id ? `#${modal.id}` : '.modal';
            const innerSel = el.id ? `#${el.id}` : (el.className ? `.${el.className.split(/\s+/)[0]}` : tag);
            const combined = `${modalPrefix} ${innerSel}`;
            try {
                if (document.querySelectorAll(combined).length === 1) return combined;
            } catch (_) {}
        }

        // 7. Повний ієрархічний шлях
        return this.getDomPath(el);
    }

    /**
     * Повний ієрархічний шлях DOM
     */
    static getDomPath(el) {
        if (!el || el.nodeType !== Node.ELEMENT_NODE) return '';
        const stack = [];
        let cur = el;

        while (cur && cur.nodeType === Node.ELEMENT_NODE && cur !== document.body && cur !== document.documentElement) {
            let sibIndex = 1;
            let sib = cur.previousElementSibling;
            while (sib) {
                if (sib.tagName === cur.tagName) sibIndex++;
                sib = sib.previousElementSibling;
            }

            const tag = cur.tagName.toLowerCase();
            let nodeStr = tag;
            if (cur.id && !cur.id.startsWith('select2-')) {
                nodeStr += `#${cur.id}`;
                stack.unshift(nodeStr);
                break; // Зупиняємося на першому ID згори
            } else if (cur.classList.length > 0) {
                const primaryClass = Array.from(cur.classList).find(c => !c.startsWith('recorder-') && !c.startsWith('ng-'));
                if (primaryClass) nodeStr += `.${primaryClass}`;
            }

            if (sibIndex > 1) {
                nodeStr += `:nth-of-type(${sibIndex})`;
            }

            stack.unshift(nodeStr);
            cur = cur.parentElement;
        }

        return stack.join(' > ');
    }
}

// ============================================================================
// MODULE: src/recorder/core/SessionStorageService.js
// ============================================================================
/**
 * SessionStorageService.js
 * Керування сховищем сесії запису дій, збереження історії між переходами сторінок.
 */
class SessionStorageService {
    static KEY_ACTIVE = 'mia_recorder_is_active';
    static KEY_SESSION = 'mia_recorder_session';
    static KEY_LATEST = 'mia_latest_recorder_session';

    static isRecording() {
        try {
            return localStorage.getItem(this.KEY_ACTIVE) === 'true';
        } catch (_) {
            return false;
        }
    }

    static setRecording(active) {
        try {
            localStorage.setItem(this.KEY_ACTIVE, active ? 'true' : 'false');
        } catch (_) {}
    }

    static getSession() {
        try {
            const raw = localStorage.getItem(this.KEY_SESSION);
            if (raw) return JSON.parse(raw);
        } catch (_) {}

        return {
            id: 'session_' + Date.now(),
            startedAt: new Date().toISOString(),
            url: window.location.href,
            events: [],
            snapshots: []
        };
    }

    static saveSession(session) {
        try {
            const str = JSON.stringify(session);
            localStorage.setItem(this.KEY_SESSION, str);
            localStorage.setItem(this.KEY_LATEST, str);
        } catch (_) {}
    }

    static addEvent(eventData) {
        const session = this.getSession();
        session.events.push({
            id: session.events.length + 1,
            time: new Date().toLocaleTimeString('uk-UA'),
            timestamp: Date.now(),
            url: window.location.href,
            pathname: window.location.pathname,
            ...eventData
        });
        this.saveSession(session);
        return session;
    }

    static addSnapshot(snapshotMeta) {
        const session = this.getSession();
        session.snapshots.push({
            id: session.snapshots.length + 1,
            time: new Date().toLocaleTimeString('uk-UA'),
            timestamp: Date.now(),
            url: window.location.href,
            ...snapshotMeta
        });
        this.saveSession(session);
        return session;
    }

    static clearSession() {
        const fresh = {
            id: 'session_' + Date.now(),
            startedAt: new Date().toISOString(),
            url: window.location.href,
            events: [],
            snapshots: []
        };
        this.saveSession(fresh);
        return fresh;
    }

    static exportJson() {
        const session = this.getSession();
        return JSON.stringify(session, null, 2);
    }
}

// ============================================================================
// MODULE: src/recorder/core/SnapshotService.js
// ============================================================================
/**
 * SnapshotService.js
 * Створення знімків HTML-сторінки або модального вікна та відправка на локальний міст-сервер.
 */
class SnapshotService {
    static SERVER_URL = 'http://127.0.0.1:8765';

    /**
     * Створення знімка (HTML)
     * @param {string} tag - мітка (наприклад 'reception_opened', 'sign_popup', 'diag_form')
     * @param {Element|null} targetElement - конкретний елемент (наприклад модалка) або вся сторінка
     */
    static async capture(tag = 'snapshot', targetElement = null) {
        const timestamp = Date.now();
        const dateStr = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
        const cleanTag = tag.replace(/[^a-zA-Z0-9_-]/g, '_');
        const filename = `record_${cleanTag}_${dateStr}_${timestamp}.html`;

        const isElementOnly = targetElement && targetElement instanceof Element && targetElement !== document.documentElement;
        const html = isElementOnly ? targetElement.outerHTML : document.documentElement.outerHTML;
        const title = document.title || 'MIA Snapshot';
        const url = window.location.href;

        const meta = {
            filename,
            tag,
            title,
            url,
            isElementOnly: !!isElementOnly,
            sizeKb: Math.round(html.length / 1024)
        };

        SessionStorageService.addSnapshot(meta);

        // Спроба відправити на локальний сервер
        try {
            const payload = JSON.stringify({
                filename,
                tag,
                title,
                url,
                html
            });

            if (typeof GM_xmlhttpRequest !== 'undefined') {
                GM_xmlhttpRequest({
                    method: 'POST',
                    url: `${this.SERVER_URL}/save`,
                    headers: { 'Content-Type': 'application/json' },
                    data: payload,
                    onload: (res) => {
                        console.log(`[Recorder Snapshot] Знімок збережено на диску: ${filename} (${meta.sizeKb} KB)`);
                    },
                    onerror: () => {
                        console.log(`[Recorder Snapshot] Локальний сервер офлайн, знімок збережено в сесії: ${filename}`);
                    }
                });
            } else {
                fetch(`${this.SERVER_URL}/save`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: payload
                }).then(() => {
                    console.log(`[Recorder Snapshot] Знімок збережено на диску: ${filename} (${meta.sizeKb} KB)`);
                }).catch(() => {
                    console.log(`[Recorder Snapshot] Локальний сервер офлайн, знімок зафіксовано в сесії: ${filename}`);
                });
            }
        } catch (err) {
            console.warn('[Recorder Snapshot] Помилка відправки на сервер:', err);
        }

        return meta;
    }
}

// ============================================================================
// MODULE: src/recorder/core/EventInterceptor.js
// ============================================================================
/**
 * EventInterceptor.js
 * Перехоплення дій користувача (кліки, введення тексту, вибір зі списків, перемикання чекбоксів, відкриття модалок).
 */
class EventInterceptor {
    constructor() {
        this.isListening = false;
        this.clickHandler = this.handleClick.bind(this);
        this.changeHandler = this.handleChange.bind(this);
        this.inputHandler = this.handleInput.bind(this);
        this.submitHandler = this.handleSubmit.bind(this);
        this.keydownHandler = this.handleKeyDown.bind(this);
        this.observer = null;
        this.inputDebounceTimer = null;
        this.lastInputTarget = null;
    }

    start() {
        if (this.isListening) return;
        this.isListening = true;

        // Використовуємо useCapture: true для перехоплення до обробки бібліотеками сторінки
        window.addEventListener('click', this.clickHandler, true);
        window.addEventListener('change', this.changeHandler, true);
        window.addEventListener('input', this.inputHandler, true);
        window.addEventListener('submit', this.submitHandler, true);
        window.addEventListener('keydown', this.keydownHandler, true);

        // Спостереження за появою нових модальних вікон
        this.startModalObserver();

        console.log('[MIA Action Recorder] Перехоплення дій АКТИВНЕ');
    }

    stop() {
        if (!this.isListening) return;
        this.isListening = false;

        window.removeEventListener('click', this.clickHandler, true);
        window.removeEventListener('change', this.changeHandler, true);
        window.removeEventListener('input', this.inputHandler, true);
        window.removeEventListener('submit', this.submitHandler, true);
        window.removeEventListener('keydown', this.keydownHandler, true);

        if (this.observer) {
            this.observer.disconnect();
            this.observer = null;
        }

        console.log('[MIA Action Recorder] Перехоплення дій ЗУПИНЕНО');
    }

    handleClick(e) {
        if (!SessionStorageService.isRecording()) return;

        const target = e.target;
        // Ігноруємо кліки по віджету самого рекордера
        if (target.closest('#mia-recorder-panel, #mia-recorder-viewer-overlay')) return;

        const desc = SelectorGenerator.describeElement(target);
        if (!desc) return;

        // Визначаємо змістовний тип кліку
        let actionType = 'click';
        if (desc.tag === 'a') actionType = 'click_link';
        else if (desc.tag === 'button' || desc.role === 'button') actionType = 'click_button';
        else if (desc.type === 'checkbox') actionType = 'toggle_checkbox';
        else if (desc.type === 'radio') actionType = 'select_radio';
        else if (target.closest('.select2-choice, .select2-selection, .select2-results__option')) actionType = 'click_select2';

        const eventData = {
            type: actionType,
            target: desc,
            cursor: { x: e.clientX, y: e.clientY }
        };

        this.recordEvent(eventData);
    }

    handleChange(e) {
        if (!SessionStorageService.isRecording()) return;

        const target = e.target;
        if (target.closest('#mia-recorder-panel, #mia-recorder-viewer-overlay')) return;

        const desc = SelectorGenerator.describeElement(target);
        if (!desc) return;

        let selectedText = '';
        if (target.tagName.toLowerCase() === 'select') {
            const opt = target.options[target.selectedIndex];
            selectedText = opt ? opt.text.trim() : '';
        }

        const eventData = {
            type: 'change',
            target: desc,
            value: desc.value,
            selectedText: selectedText,
            checked: desc.checked
        };

        this.recordEvent(eventData);
    }

    handleInput(e) {
        if (!SessionStorageService.isRecording()) return;

        const target = e.target;
        if (target.closest('#mia-recorder-panel, #mia-recorder-viewer-overlay')) return;

        // Дебаунс для введення тексту, щоб не писати кожен символ
        clearTimeout(this.inputDebounceTimer);
        this.lastInputTarget = target;

        this.inputDebounceTimer = setTimeout(() => {
            if (!this.lastInputTarget) return;
            const desc = SelectorGenerator.describeElement(this.lastInputTarget);
            if (!desc) return;

            const eventData = {
                type: 'input_text',
                target: desc,
                value: desc.value
            };
            this.recordEvent(eventData);
        }, 500);
    }

    handleKeyDown(e) {
        if (!SessionStorageService.isRecording()) return;
        if (e.key === 'Enter' || e.key === 'Tab') {
            const target = e.target;
            if (target.closest && target.closest('#mia-recorder-panel, #mia-recorder-viewer-overlay')) return;

            // Завершуємо відкладене введення тексту перед фіксацією натискання клавіші
            if (this.inputDebounceTimer) {
                clearTimeout(this.inputDebounceTimer);
                this.inputDebounceTimer = null;
                const desc = SelectorGenerator.describeElement(target);
                if (desc) {
                    this.recordEvent({
                        type: 'input_text',
                        target: desc,
                        value: desc.value
                    });
                }
            }

            const desc = SelectorGenerator.describeElement(target);
            this.recordEvent({
                type: 'key_press',
                key: e.key,
                value: target.value || '',
                target: desc
            });
        }
    }

    handleSubmit(e) {
        if (!SessionStorageService.isRecording()) return;

        const form = e.target;
        if (form.closest('#mia-recorder-panel, #mia-recorder-viewer-overlay')) return;

        const desc = SelectorGenerator.describeElement(form);
        const eventData = {
            type: 'form_submit',
            target: desc,
            action: form.getAttribute('action') || '',
            method: form.getAttribute('method') || 'GET'
        };

        this.recordEvent(eventData);
    }

    startModalObserver() {
        this.observer = new MutationObserver((mutations) => {
            if (!SessionStorageService.isRecording()) return;

            for (const m of mutations) {
                if (m.type === 'childList') {
                    for (const node of m.addedNodes) {
                        if (node.nodeType === Node.ELEMENT_NODE) {
                            if (node.matches && (node.matches('.modal, [role="dialog"], #sign-popup') || node.querySelector('.modal, [role="dialog"], #sign-popup'))) {
                                const modal = node.matches('.modal, [role="dialog"], #sign-popup') ? node : node.querySelector('.modal, [role="dialog"], #sign-popup');
                                const title = modal.querySelector('.modal-title, h4, h5')?.innerText.trim() || modal.id || 'modal';
                                
                                this.recordEvent({
                                    type: 'modal_opened',
                                    modalTitle: title,
                                    target: SelectorGenerator.describeElement(modal)
                                });

                                // Автоматичний знімок стану щойно відкритого модального вікна
                                setTimeout(() => {
                                    SnapshotService.capture(`modal_${title}`, modal);
                                }, 300);
                            }
                        }
                    }
                }
            }
        });

        this.observer.observe(document.body, { childList: true, subtree: true });
    }

    recordEvent(eventData) {
        SessionStorageService.addEvent(eventData);

        // Вивід у консоль розробника для швидкої наочності
        const targetStr = eventData.target.text || eventData.target.selector || eventData.target.id || '';
        console.log(`[ACTION LOG] ${eventData.type}:`, targetStr, eventData);

        // Відправка на міст-сервер
        try {
            const payload = JSON.stringify({
                timestamp: new Date().toISOString(),
                url: window.location.href,
                ...eventData
            });

            if (typeof GM_xmlhttpRequest !== 'undefined') {
                GM_xmlhttpRequest({
                    method: 'POST',
                    url: 'http://127.0.0.1:8765/log-action',
                    headers: { 'Content-Type': 'application/json' },
                    data: payload
                });
            } else {
                fetch('http://127.0.0.1:8765/log-action', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: payload
                }).catch(() => {});
            }
        } catch (_) {}

        // Сповіщення UI про оновлення лічильника дій
        window.dispatchEvent(new CustomEvent('mia:recorder:updated'));
    }
}

// ============================================================================
// MODULE: src/recorder/ui/RecorderWidget.js
// ============================================================================
/**
 * RecorderWidget.js
 * Плаваючий інтерфейс рекордера дій (суворий стиль, без емодзі, FontAwesome іконки).
 */
class RecorderWidget {
    constructor(interceptor) {
        this.interceptor = interceptor;
        this.container = null;
        this.viewerModal = null;
        this.isMinimized = false;
        this.init();
    }

    init() {
        this.injectStyles();
        this.renderWidget();
        this.bindEvents();
        this.updateStateUI();

        window.addEventListener('mia:recorder:updated', () => {
            this.updateCounter();
        });
    }

    injectStyles() {
        if (document.getElementById('mia-recorder-styles')) return;

        const style = document.createElement('style');
        style.id = 'mia-recorder-styles';
        style.textContent = `
            #mia-recorder-panel {
                position: fixed;
                bottom: 20px;
                left: 20px;
                z-index: 99999999;
                background: #0f172a;
                border: 1px solid #334155;
                border-radius: 8px;
                box-shadow: 0 10px 25px rgba(0, 0, 0, 0.4);
                color: #f8fafc;
                font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
                font-size: 12px;
                padding: 8px 12px;
                display: flex;
                align-items: center;
                gap: 10px;
                user-select: none;
                transition: all 0.2s ease;
            }

            #mia-recorder-panel.recording {
                border-color: #ef4444;
                box-shadow: 0 0 15px rgba(239, 68, 68, 0.35);
            }

            .mia-rec-drag-handle {
                cursor: grab;
                color: #64748b;
                display: flex;
                align-items: center;
            }

            .mia-rec-status {
                display: flex;
                align-items: center;
                gap: 6px;
                font-weight: 700;
                font-size: 11.5px;
            }

            .mia-rec-indicator {
                width: 8px;
                height: 8px;
                border-radius: 50%;
                background: #94a3b8;
            }
            .mia-rec-indicator.active {
                background: #ef4444;
                box-shadow: 0 0 8px #ef4444;
                animation: mia-rec-pulse 1.2s infinite;
            }
            @keyframes mia-rec-pulse {
                0% { opacity: 1; transform: scale(1); }
                50% { opacity: 0.4; transform: scale(1.2); }
                100% { opacity: 1; transform: scale(1); }
            }

            .mia-rec-btn {
                background: #1e293b;
                border: 1px solid #475569;
                color: #f1f5f9;
                border-radius: 4px;
                padding: 4px 8px;
                font-size: 11.5px;
                font-weight: 600;
                cursor: pointer;
                display: inline-flex;
                align-items: center;
                gap: 5px;
                transition: background 0.15s ease, border-color 0.15s ease;
            }
            .mia-rec-btn:hover {
                background: #334155;
                border-color: #64748b;
            }
            .mia-rec-btn.primary {
                background: #0284c7;
                border-color: #0369a1;
                color: #ffffff;
            }
            .mia-rec-btn.primary:hover {
                background: #0369a1;
            }
            .mia-rec-btn.danger {
                background: #dc2626;
                border-color: #b91c1c;
                color: #ffffff;
            }
            .mia-rec-btn.danger:hover {
                background: #b91c1c;
            }

            .mia-rec-counter {
                background: #1e293b;
                padding: 3px 6px;
                border-radius: 4px;
                font-size: 11px;
                color: #38bdf8;
                font-weight: 600;
                border: 1px solid #334155;
            }

            /* Діалог перегляду сесії */
            #mia-recorder-viewer-overlay {
                position: fixed;
                top: 0;
                left: 0;
                width: 100vw;
                height: 100vh;
                background: rgba(15, 23, 42, 0.8);
                backdrop-filter: blur(3px);
                z-index: 999999999;
                display: flex;
                align-items: center;
                justify-content: center;
                padding: 20px;
                box-sizing: border-box;
            }
            .mia-rec-viewer-dialog {
                background: #ffffff;
                width: 900px;
                max-width: 95vw;
                max-height: 90vh;
                border-radius: 8px;
                display: flex;
                flex-direction: column;
                overflow: hidden;
                box-shadow: 0 25px 50px rgba(0, 0, 0, 0.4);
                font-family: inherit;
                border: 1px solid #cbd5e1;
            }
            .mia-rec-viewer-header {
                padding: 12px 16px;
                background: #0f172a;
                color: #ffffff;
                display: flex;
                align-items: center;
                justify-content: space-between;
                font-weight: 700;
                font-size: 13.5px;
            }
            .mia-rec-viewer-body {
                padding: 14px 16px;
                flex: 1;
                overflow-y: auto;
                background: #f8fafc;
            }
            .mia-rec-event-item {
                background: #ffffff;
                border: 1px solid #e2e8f0;
                border-radius: 6px;
                padding: 8px 12px;
                margin-bottom: 8px;
                display: flex;
                flex-direction: column;
                gap: 4px;
                font-size: 11.5px;
            }
            .mia-rec-event-header {
                display: flex;
                align-items: center;
                justify-content: space-between;
            }
            .mia-rec-badge-type {
                font-size: 10.5px;
                font-weight: 700;
                padding: 2px 6px;
                border-radius: 4px;
                background: #e0f2fe;
                color: #0369a1;
            }
            .mia-rec-code {
                background: #1e293b;
                color: #f1f5f9;
                padding: 3px 6px;
                border-radius: 4px;
                font-family: monospace;
                font-size: 11px;
                word-break: break-all;
            }
            .mia-rec-viewer-footer {
                padding: 10px 16px;
                background: #f1f5f9;
                border-top: 1px solid #cbd5e1;
                display: flex;
                align-items: center;
                justify-content: space-between;
            }
        `;
        document.head.appendChild(style);
    }

    renderWidget() {
        if (document.getElementById('mia-recorder-panel')) {
            this.container = document.getElementById('mia-recorder-panel');
            return;
        }

        const panel = document.createElement('div');
        panel.id = 'mia-recorder-panel';
        panel.innerHTML = `
            <div class="mia-rec-drag-handle" title="Рекордер дій"><i class="fa fa-bars"></i></div>
            <div class="mia-rec-status">
                <span class="mia-rec-indicator" id="mia-rec-ind"></span>
                <span id="mia-rec-status-text">Рекордер дій</span>
            </div>
            <div class="mia-rec-counter" id="mia-rec-counter" title="Кількість зафіксованих дій">0 дій</div>
            <button type="button" class="mia-rec-btn primary" id="mia-rec-btn-toggle" title="Почати / зупинити запис дій">
                <i class="fa fa-circle"></i> <span>Старт</span>
            </button>
            <button type="button" class="mia-rec-btn" id="mia-rec-btn-snap" title="Зберегти повний HTML-знімок поточної сторінки">
                <i class="fa fa-camera"></i> <span>Знімок</span>
            </button>
            <button type="button" class="mia-rec-btn" id="mia-rec-btn-view" title="Переглянути історію дій поточної сесії">
                <i class="fa fa-list"></i> <span>Огляд</span>
            </button>
            <button type="button" class="mia-rec-btn" id="mia-rec-btn-export" title="Зберегти сесію на диск і в буфер обміну">
                <i class="fa fa-download"></i> <span>Експорт</span>
            </button>
            <button type="button" class="mia-rec-btn" id="mia-rec-btn-clear" title="Очистити історію сесії">
                <i class="fa fa-trash"></i>
            </button>
        `;
        document.body.appendChild(panel);
        this.container = panel;
    }

    bindEvents() {
        const p = this.container;
        if (!p) return;

        // Перемикання старту / зупинки
        p.querySelector('#mia-rec-btn-toggle').addEventListener('click', () => {
            const isRec = SessionStorageService.isRecording();
            if (isRec) {
                this.stopRecording();
            } else {
                this.startRecording();
            }
        });

        // Ручний знімок
        p.querySelector('#mia-rec-btn-snap').addEventListener('click', async () => {
            const btn = p.querySelector('#mia-rec-btn-snap span');
            const originalText = btn.textContent;
            btn.textContent = 'Збереження...';
            await SnapshotService.capture('manual_snapshot');
            btn.textContent = originalText;
            this.updateCounter();
        });

        // Огляд сесії
        p.querySelector('#mia-rec-btn-view').addEventListener('click', () => {
            this.openViewerModal();
        });

        // Експорт
        p.querySelector('#mia-rec-btn-export').addEventListener('click', () => {
            this.exportSession();
        });

        // Очистити
        p.querySelector('#mia-rec-btn-clear').addEventListener('click', () => {
            if (confirm('Очистити записані дії поточної сесії?')) {
                SessionStorageService.clearSession();
                this.updateCounter();
            }
        });
    }

    startRecording() {
        SessionStorageService.setRecording(true);
        this.interceptor.start();
        this.updateStateUI();
        // Автоматичний початковий знімок точки старту
        SnapshotService.capture('session_start');
        console.log('[MIA Action Recorder] Сесію запису РОЗПОЧАТО');
    }

    stopRecording() {
        SessionStorageService.setRecording(false);
        this.interceptor.stop();
        this.updateStateUI();
        // Фінальний знімок
        SnapshotService.capture('session_stop');
        console.log('[MIA Action Recorder] Сесію запису ЗУПИНЕНО');
        this.exportSession(false);
    }

    updateStateUI() {
        const isRec = SessionStorageService.isRecording();
        const ind = this.container.querySelector('#mia-rec-ind');
        const text = this.container.querySelector('#mia-rec-status-text');
        const btn = this.container.querySelector('#mia-rec-btn-toggle');

        if (isRec) {
            this.container.classList.add('recording');
            ind.classList.add('active');
            text.textContent = 'Запис іде...';
            btn.className = 'mia-rec-btn danger';
            btn.innerHTML = '<i class="fa fa-stop"></i> <span>Стоп</span>';
        } else {
            this.container.classList.remove('recording');
            ind.classList.remove('active');
            text.textContent = 'Рекордер дій';
            btn.className = 'mia-rec-btn primary';
            btn.innerHTML = '<i class="fa fa-circle"></i> <span>Старт</span>';
        }

        this.updateCounter();
    }

    updateCounter() {
        const session = SessionStorageService.getSession();
        const evCount = session.events.length;
        const snCount = session.snapshots.length;
        const badge = this.container.querySelector('#mia-rec-counter');
        if (badge) {
            badge.textContent = `${evCount} дій / ${snCount} знімків`;
        }
    }

    exportSession(autoDownload = true) {
        const session = SessionStorageService.getSession();
        const jsonStr = JSON.stringify(session, null, 2);

        // 1. Копіюємо в буфер обміну
        if (typeof GM_setClipboard !== 'undefined') {
            GM_setClipboard(jsonStr);
        } else if (navigator.clipboard) {
            navigator.clipboard.writeText(jsonStr).catch(() => {});
        }

        // 2. Відправляємо на локальний Python-міст сервер
        try {
            if (typeof GM_xmlhttpRequest !== 'undefined') {
                GM_xmlhttpRequest({
                    method: 'POST',
                    url: 'http://127.0.0.1:8765/save-session',
                    headers: { 'Content-Type': 'application/json' },
                    data: jsonStr
                });
            } else {
                fetch('http://127.0.0.1:8765/save-session', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: jsonStr
                }).catch(() => {});
            }
        } catch (_) {}

        // 3. Завантаження JSON файлу у браузері
        if (autoDownload) {
            const blob = new Blob([jsonStr], { type: 'application/json' });
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = `mia_actions_session_${Date.now()}.json`;
            document.body.appendChild(a);
            a.click();
            document.body.removeChild(a);
            URL.revokeObjectURL(url);
        }

        this.showToast(`Сесію збережено (${session.events.length} дій скопійовано в буфер)`);
    }

    openViewerModal() {
        let overlay = document.getElementById('mia-recorder-viewer-overlay');
        if (overlay) overlay.remove();

        const session = SessionStorageService.getSession();
        overlay = document.createElement('div');
        overlay.id = 'mia-recorder-viewer-overlay';

        const eventsHtml = session.events.length === 0
            ? '<div style="text-align:center; color:#64748b; padding:40px;">Зафіксованих дій поки немає. Натисніть "Старт" та виконайте кліки чи введення даних.</div>'
            : session.events.map(ev => {
                const target = ev.target || {};
                return `
                    <div class="mia-rec-event-item">
                        <div class="mia-rec-event-header">
                            <div>
                                <strong style="color:#0f172a;">#${ev.id} [${ev.time}]</strong>
                                <span class="mia-rec-badge-type">${ev.type.toUpperCase()}</span>
                            </div>
                            <span style="color:#64748b; font-size:11px;">${target.tag ? `<${target.tag}>` : ''}</span>
                        </div>
                        ${target.text ? `<div><strong>Текст / Назва:</strong> "${target.text}"</div>` : ''}
                        ${target.labelText ? `<div><strong>Лейбл:</strong> "${target.labelText}"</div>` : ''}
                        ${ev.value !== undefined ? `<div><strong>Значення:</strong> <span class="mia-rec-code">${ev.value}</span></div>` : ''}
                        ${ev.selectedText ? `<div><strong>Обраний пункт:</strong> "${ev.selectedText}"</div>` : ''}
                        ${target.selector ? `<div><strong>Селектор:</strong> <span class="mia-rec-code">${target.selector}</span></div>` : ''}
                        ${target.modalTitle ? `<div><strong>Модальне вікно:</strong> ${target.modalTitle}</div>` : ''}
                    </div>
                `;
            }).join('');

        overlay.innerHTML = `
            <div class="mia-rec-viewer-dialog">
                <div class="mia-rec-viewer-header">
                    <div><i class="fa fa-history"></i> Журнал дій сесії (${session.events.length} дій, ${session.snapshots.length} знімків)</div>
                    <button type="button" id="mia-rec-close-viewer" style="background:transparent; border:none; color:#94a3b8; font-size:20px; cursor:pointer;">&times;</button>
                </div>
                <div class="mia-rec-viewer-body">
                    ${eventsHtml}
                </div>
                <div class="mia-rec-viewer-footer">
                    <div>
                        <span style="font-size:11.5px; color:#64748b;">Сесія зберігається в LocalStorage та готова до аналізу</span>
                    </div>
                    <div style="display:flex; gap:8px;">
                        <button type="button" class="mia-rec-btn primary" id="mia-rec-viewer-copy">
                            <i class="fa fa-clipboard"></i> Копіювати JSON
                        </button>
                        <button type="button" class="mia-rec-btn" id="mia-rec-viewer-close-btn">Закрити</button>
                    </div>
                </div>
            </div>
        `;

        document.body.appendChild(overlay);

        overlay.querySelector('#mia-rec-close-viewer').addEventListener('click', () => overlay.remove());
        overlay.querySelector('#mia-rec-viewer-close-btn').addEventListener('click', () => overlay.remove());
        overlay.querySelector('#mia-rec-viewer-copy').addEventListener('click', () => {
            this.exportSession(false);
            overlay.remove();
        });
    }

    showToast(message) {
        let toast = document.getElementById('mia-rec-toast');
        if (!toast) {
            toast = document.createElement('div');
            toast.id = 'mia-rec-toast';
            toast.style.cssText = 'position:fixed; top:20px; right:20px; z-index:999999999; background:#0284c7; color:#fff; font-size:12px; font-weight:600; padding:8px 14px; border-radius:6px; box-shadow:0 10px 25px rgba(0,0,0,0.3); transition:all 0.25s ease;';
            document.body.appendChild(toast);
        }
        toast.textContent = message;
        toast.style.opacity = '1';
        toast.style.transform = 'translateY(0)';
        setTimeout(() => {
            toast.style.opacity = '0';
            toast.style.transform = 'translateY(-10px)';
        }, 2500);
    }
}

// ============================================================================
// MODULE: src/recorder/index.js
// ============================================================================
/**
 * index.js
 * Точка входу модуля РЕКОРДЕРА ДІЙ ТА СТОРІНОК.
 */
(function() {
    'use strict';

    // Заборона запуску рекордера на сторінках авторизації та виходу
    const currentPath = window.location.pathname || '';
    if (currentPath.startsWith('/login') || 
        currentPath.startsWith('/auth') || 
        currentPath.startsWith('/logout')) {
        return;
    }

    // Запобігаємо подвійній ініціалізації
    if (window.__MIA_RECORDER_INITIALIZED__) return;
    window.__MIA_RECORDER_INITIALIZED__ = true;

    console.log('[MIA Action Recorder] Ініціалізація автономного ООП-рекордера...');

    const interceptor = new EventInterceptor();
    const widget = new RecorderWidget(interceptor);

    // Якщо запис був активним до переходу / перезавантаження сторінки — автоматично продовжуємо запис
    if (SessionStorageService.isRecording()) {
        interceptor.start();
        console.log('[MIA Action Recorder] Продовження активної сесії запису після переходу на нову сторінку:', window.location.pathname);
    }

    // Публічний API для взаємодії
    window.MiaRecorderModule = {
        start: () => widget.startRecording(),
        stop: () => widget.stopRecording(),
        capture: (tag) => SnapshotService.capture(tag),
        getSession: () => SessionStorageService.getSession(),
        exportJson: () => SessionStorageService.exportJson(),
        clear: () => SessionStorageService.clearSession()
    };
})();

})();
