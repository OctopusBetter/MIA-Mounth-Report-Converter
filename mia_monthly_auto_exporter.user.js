// ==UserScript==
// @name         MIA Monthly Report Auto Exporter & Importer
// @namespace    http://tampermonkey.net/
// @version      1.0
// @description  Последовательно открывает отчёты МІА, выбирает "за минулий місяць", настраивает поля, скачивает XLS и импортирует в конвертер.
// @match        https://cas.health.mia.software/statistic/*
// @match        file:///*
// @match        http://localhost/*
// @match        http://127.0.0.1/*
// @match        https://*.github.io/*
// @grant        GM_setValue
// @grant        GM_getValue
// @grant        GM_deleteValue
// @grant        GM_openInTab
// @grant        unsafeWindow
// @run-at       document-idle
// ==/UserScript==

(function () {
    'use strict';

    const TASKS = [
        { key: 'zapis', url: 'https://cas.health.mia.software/statistic/appointment-coupon', label: 'Запис на прийом' },
        { key: 'priyom', url: 'https://cas.health.mia.software/statistic/ambulatory', label: 'Амбулаторний прийом лікаря', extraMeasures: true },
        { key: 'ehealth_ext', url: 'https://cas.health.mia.software/statistic/referral-ambulatory-with-ehealth', label: 'Зареєстровані в eHealth направлення' },
        { key: 'mvtn', url: 'https://cas.health.mia.software/statistic/composition-ambulatory', label: 'МВТН (Амбулаторія)' },
        { key: 'diag_zvit', url: 'https://cas.health.mia.software/statistic/diagnostic-ambulatory', label: 'Створені діагностичні звіти' },
        { key: 'vlk', url: 'https://cas.health.mia.software/statistic/med-exam', label: 'Медогляд ВЛК', medExamType: 'ВЛК' },
        { key: 'profoglyad', url: 'https://cas.health.mia.software/statistic/med-exam', label: 'Медогляд Профогляд', medExamType: 'Профогляд' }
    ];

    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

    async function waitFor(fn, timeoutMs = 300000, intervalMs = 500) {
        const start = Date.now();
        while (Date.now() - start < timeoutMs) {
            const res = fn();
            if (res) return res;
            await sleep(intervalMs);
        }
        throw new Error('Timeout waiting for element');
    }

    function findButtonByText(text) {
        const btns = Array.from(document.querySelectorAll('button'));
        return btns.find((b) => b.textContent && b.textContent.trim().includes(text));
    }

    // =========================================================================
    // 1. СТРАНИЦА КОНВЕРТЕРА
    // =========================================================================
    const startBtn = document.getElementById('mia-auto-export-btn');
    if (startBtn) {
        unsafeWindow.__MIA_AUTO_EXPORTER_READY__ = true;
        const statusEl = document.getElementById('mia-auto-status');

        startBtn.addEventListener('click', () => {
            TASKS.forEach((t) => GM_deleteValue('mia_file_' + t.key));
            GM_setValue('mia_queue_index', 0);
            GM_setValue('mia_queue_active', true);

            if (statusEl) statusEl.textContent = 'Запуск... Відкриваю 1/7: ' + TASKS[0].label;
            GM_openInTab(TASKS[0].url, { active: true, insert: true });
        });

        // Проверяем, какие файлы уже получены
        const importedKeys = new Set();
        setInterval(() => {
            const active = GM_getValue('mia_queue_active', false);
            if (!active && importedKeys.size === 0) return;

            TASKS.forEach((t) => {
                if (importedKeys.has(t.key)) return;
                const fileObj = GM_getValue('mia_file_' + t.key, null);
                if (fileObj && fileObj.data) {
                    importedKeys.add(t.key);
                    if (typeof unsafeWindow.importAutoReport === 'function') {
                        unsafeWindow.importAutoReport(t.key, fileObj.data, fileObj.name || t.label + '.xls');
                    }
                    GM_deleteValue('mia_file_' + t.key);
                }
            });

            if (statusEl) {
                if (importedKeys.size === TASKS.length) {
                    statusEl.textContent = `✅ Усі ${TASKS.length}/${TASKS.length} файлів успішно завантажено та імпортовано!`;
                    GM_setValue('mia_queue_active', false);
                } else if (active) {
                    const idx = GM_getValue('mia_queue_index', 0);
                    const cur = TASKS[idx] ? TASKS[idx].label : '';
                    statusEl.textContent = `⏳ Отримано ${importedKeys.size}/${TASKS.length}. Поточний: ${cur}`;
                }
            }
        }, 1000);

        return;
    }

    // =========================================================================
    // 2. СТРАНИЦЫ МІА (cas.health.mia.software/statistic/*)
    // =========================================================================
    if (!location.href.startsWith('https://cas.health.mia.software/statistic/')) return;

    // Если открыто вручную (не через кнопку конвертера) — ничего не делаем
    const isActive = GM_getValue('mia_queue_active', false);
    if (!isActive) return;

    const queueIdx = GM_getValue('mia_queue_index', 0);
    const task = TASKS[queueIdx];
    if (!task || !location.href.startsWith(task.url)) return;

    // Перехват Blob при скачивании XLS
    let capturedResolve = null;
    const origCreateObjectURL = unsafeWindow.URL.createObjectURL;
    unsafeWindow.URL.createObjectURL = function (blob) {
        const url = origCreateObjectURL.apply(this, arguments);
        if (capturedResolve && blob instanceof Blob && blob.size > 0) {
            const reader = new FileReader();
            reader.onloadend = () => {
                const base64 = reader.result.split(',')[1];
                capturedResolve({ data: base64, name: task.label + '.xls' });
                capturedResolve = null;
            };
            reader.readAsDataURL(blob);
        }
        return url;
    };

    async function selectLastMonth() {
        // Ищем кнопку/селектор периода и выбираем "за минулий місяць"
        const triggers = Array.from(document.querySelectorAll('button, [role="combobox"], [role="button"]'));
        for (const el of triggers) {
            const txt = (el.textContent || '').toLowerCase();
            if (txt.includes('період') || txt.includes('місяць') || txt.includes('сьогодні') || txt.includes('тиждень') || /\d{2}\.\d{2}\.\d{4}/.test(txt)) {
                el.click();
                await sleep(400);
                const opt = Array.from(document.querySelectorAll('li, div, span, button, [role="option"]'))
                    .find((o) => o.textContent && o.textContent.trim().toLowerCase() === 'за минулий місяць');
                if (opt) {
                    opt.click();
                    await sleep(400);
                    return true;
                }
            }
        }
        return false;
    }

    async function selectMedExamType(typeText) {
        const triggers = Array.from(document.querySelectorAll('button, [role="combobox"], select'));
        for (const el of triggers) {
            const txt = (el.textContent || '').trim();
            if (txt.includes('ВЛК') || txt.includes('Профогляд') || txt.includes('Тип') || txt.includes('Оберіть')) {
                el.click();
                await sleep(400);
                const opt = Array.from(document.querySelectorAll('li, div, span, [role="option"]'))
                    .find((o) => o.textContent && o.textContent.trim().includes(typeText));
                if (opt) {
                    opt.click();
                    await sleep(400);
                    return true;
                }
            }
        }
        return false;
    }

    async function enableExtraMeasures() {
        const fieldsTab = document.querySelector('#fm-tab-fields a, #fm-tab-fields');
        if (!fieldsTab) return;
        fieldsTab.click();
        await sleep(600);

        const needed = [
            'Причини звернення (скарги), %',
            "Об'єктивний огляд, %",
            'Діагноз, %',
            'Розширений діагноз, %',
            'Заключення, %',
            'Рекомендації, %'
        ];

        const items = Array.from(document.querySelectorAll('li.fm-measure[aria-label]'));
        for (const label of needed) {
            const li = items.find((el) => el.getAttribute('aria-label') === label);
            if (li && !li.classList.contains('fm-checked')) {
                li.click();
                await sleep(150);
            }
        }

        const applyBtn = findButtonByText('Застосувати');
        if (applyBtn) {
            applyBtn.click();
            await sleep(800);
        }
    }

    async function runTask() {
        // 1. Ждём появления кнопки "Сформувати" (если не залогинен — просто ждём)
        const formBtn = await waitFor(() => findButtonByText('Сформувати'));
        await sleep(500);

        // 2. Выбираем "за минулий місяць"
        await selectLastMonth();

        // 3. Если Медогляд — выбираем ВЛК или Профогляд
        if (task.medExamType) {
            await selectMedExamType(task.medExamType);
        }

        // 4. Нажимаем "Сформувати"
        formBtn.click();

        // 5. Ждём появления таблицы Flexmonster (#fm-tab-export)
        await waitFor(() => document.querySelector('#fm-tab-export'));
        await sleep(1000);

        // 6. Если Амбулаторний прийом — включаем дополнительные % поля
        if (task.extraMeasures) {
            await enableExtraMeasures();
        }

        // 7. Запускаем экспорт в Excel и перехватываем Blob
        const downloadPromise = new Promise((resolve) => {
            capturedResolve = resolve;
            setTimeout(() => {
                if (capturedResolve) {
                    capturedResolve = null;
                    resolve(null);
                }
            }, 20000);
        });

        const exportTab = document.querySelector('#fm-tab-export a, #fm-tab-export');
        exportTab.click();
        await sleep(400);

        const excelBtn = await waitFor(() => document.querySelector('#fm-tab-export-excel'), 5000);
        excelBtn.click();

        const fileResult = await downloadPromise;
        if (fileResult && fileResult.data) {
            GM_setValue('mia_file_' + task.key, fileResult);
        }

        await sleep(800);

        // 8. Переходим к следующей задаче
        const nextIdx = queueIdx + 1;
        if (nextIdx < TASKS.length) {
            GM_setValue('mia_queue_index', nextIdx);
            GM_openInTab(TASKS[nextIdx].url, { active: true, insert: true });
        } else {
            GM_setValue('mia_queue_active', false);
        }

        window.close();
    }

    runTask().catch((err) => {
        console.error('[MIA Auto Exporter]', err);
    });
})();
