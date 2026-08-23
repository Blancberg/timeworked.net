/* ==========================================================================
   TimeWorked — timesheet application
   ========================================================================== */
(function () {
    'use strict';

    var DATA_KEY = 'timeworked_data';
    var SETTINGS_KEY = 'timeworked_settings';
    var SHIFTS = 3;

    var DEFAULT_SETTINGS = {
        hourlyRate: 25,
        currency: '$',
        overtimeThreshold: 8,      // hours per day; 0 disables daily OT
        weeklyThreshold: 40,       // hours per week; 0 disables weekly OT
        overtimeMultiplier: 1.5,
        roundIncrement: 0,         // minutes; 0 or 1 = no rounding
        roundMode: 'nearest',      // nearest | up | down
        weekStartDay: 1,           // 0 = Sunday, 1 = Monday
        defaultBreak: 0,           // minutes deducted from each worked day
        employeeName: '',
        employerName: ''
    };

    var state = {
        data: {},
        settings: Object.assign({}, DEFAULT_SETTINGS),
        weekStart: null,
        undo: null
    };

    var els = {};
    var saveTimer = null;

    /* ------------------------------------------------------------- Boot up */

    document.addEventListener('DOMContentLoaded', function () {
        cacheElements();
        load();
        state.weekStart = TW.weekStart(new Date(), state.settings.weekStartDay);
        bindControls();
        syncControls();
        render();
    });

    function cacheElements() {
        [
            'timesheetBody', 'weekLabel', 'statusDot', 'statusText',
            'hourlyRate', 'currency', 'overtimeThreshold', 'overtimeMultiplier',
            'weeklyThreshold', 'roundIncrement', 'roundMode', 'weekStartDay',
            'defaultBreak', 'employeeName', 'employerName',
            'summaryHours', 'summaryRegular', 'summaryOvertime', 'summaryEarnings',
            'summaryDays', 'summaryAvg', 'summaryHoursSub', 'summaryOvertimeSub',
            'summaryEarningsSub', 'settingsPanel', 'settingsToggle', 'importFile',
            'printName', 'printEmployer', 'printPeriod', 'printRate', 'printGenerated'
        ].forEach(function (id) {
            els[id] = document.getElementById(id);
        });
    }

    /* -------------------------------------------------------- Persistence */

    function load() {
        var data = TW.storage.get(DATA_KEY, null);
        if (data && typeof data === 'object') state.data = data;
        var saved = TW.storage.get(SETTINGS_KEY, null);
        if (saved && typeof saved === 'object') {
            state.settings = Object.assign({}, DEFAULT_SETTINGS, saved);
        }
    }

    /** Debounced write; typing rapidly should not hit storage on every key. */
    function save() {
        showStatus('saving');
        clearTimeout(saveTimer);
        saveTimer = setTimeout(writeNow, 350);
    }

    /** Write immediately, cancelling any pending debounced write. */
    function flushSave() {
        if (saveTimer === null) return;
        clearTimeout(saveTimer);
        writeNow();
    }

    function writeNow() {
        saveTimer = null;
        var okData = TW.storage.set(DATA_KEY, state.data);
        var okSettings = TW.storage.set(SETTINGS_KEY, state.settings);
        if (okData && okSettings) {
            showStatus('saved');
        } else {
            showStatus('error', TW.storage.available
                ? 'Could not save — browser storage is full. Export a backup.'
                : 'Not saved — storage is unavailable in this browser mode.');
        }
    }

    function showStatus(kind, message) {
        if (!els.statusDot) return;
        els.statusDot.className = 'status-dot' + (kind === 'saved' ? '' : ' ' + kind);
        els.statusText.textContent = message || (kind === 'saving'
            ? 'Saving…'
            : 'All changes saved on this device');
    }

    /* ---------------------------------------------------------- Calculation */

    /** Worked minutes for one day, after rounding and break deduction. */
    function dayMinutes(dayData) {
        if (!dayData) return 0;
        var total = 0;
        for (var i = 1; i <= SHIFTS; i++) {
            var span = TW.elapsed(dayData['start' + i], dayData['end' + i]);
            if (span === null) continue;
            total += TW.roundMinutes(span, state.settings.roundIncrement, state.settings.roundMode);
        }
        if (total <= 0) return 0;
        var brk = dayData.brk === undefined || dayData.brk === ''
            ? state.settings.defaultBreak
            : TW.num(dayData.brk, 0);
        return Math.max(0, total - Math.max(0, brk));
    }

    /**
     * Split a week into regular / overtime hours.
     * Daily overtime is applied first, then any weekly threshold is applied to
     * whatever regular hours remain, so the same hour is never counted twice.
     */
    function splitWeek(dailyHours) {
        var dailyThreshold = TW.num(state.settings.overtimeThreshold, 0);
        var weeklyThreshold = TW.num(state.settings.weeklyThreshold, 0);

        var regular = 0;
        var overtime = 0;
        var perDay = dailyHours.map(function (hours) {
            var ot = dailyThreshold > 0 ? Math.max(0, hours - dailyThreshold) : 0;
            var reg = hours - ot;
            regular += reg;
            overtime += ot;
            return { hours: hours, regular: reg, overtime: ot };
        });

        if (weeklyThreshold > 0 && regular > weeklyThreshold) {
            var weeklyOT = regular - weeklyThreshold;
            // Attribute weekly overtime to the latest days of the week first.
            var remaining = weeklyOT;
            for (var i = perDay.length - 1; i >= 0 && remaining > 1e-9; i--) {
                var move = Math.min(perDay[i].regular, remaining);
                perDay[i].regular -= move;
                perDay[i].overtime += move;
                remaining -= move;
            }
            regular -= weeklyOT;
            overtime += weeklyOT;
        }

        return { perDay: perDay, regular: regular, overtime: overtime };
    }

    function payFor(regular, overtime) {
        var rate = TW.num(state.settings.hourlyRate, 0);
        var mult = TW.num(state.settings.overtimeMultiplier, 1.5);
        return regular * rate + overtime * rate * mult;
    }

    /* -------------------------------------------------------------- Render */

    function weekDates() {
        var dates = [];
        for (var i = 0; i < 7; i++) dates.push(TW.addDays(state.weekStart, i));
        return dates;
    }

    function render() {
        renderWeekLabel();
        renderRows();
        recalculate();
    }

    function renderWeekLabel() {
        var end = TW.addDays(state.weekStart, 6);
        // The year lives on the end date so localised formats stay well-formed.
        var label = state.weekStart.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
            + ' – ' + end.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
        if (els.weekLabel) els.weekLabel.textContent = label;
        if (els.printPeriod) els.printPeriod.textContent = label;
        if (els.printGenerated) {
            els.printGenerated.textContent = new Date().toLocaleDateString();
        }
        updatePrintHeader();
    }

    function updatePrintHeader() {
        if (els.printName) els.printName.textContent = state.settings.employeeName || '—';
        if (els.printEmployer) els.printEmployer.textContent = state.settings.employerName || '—';
        if (els.printRate) {
            els.printRate.textContent = TW.money(state.settings.hourlyRate, state.settings.currency) + '/hr';
        }
    }

    function renderRows() {
        var tbody = els.timesheetBody;
        var today = new Date();
        var fragment = document.createDocumentFragment();

        weekDates().forEach(function (date) {
            var key = TW.dateKey(date);
            var dayData = state.data[key] || {};
            var weekend = TW.isWeekend(date);

            var row = document.createElement('tr');
            row.className = (weekend ? 'weekend' : '') + (TW.isSameDay(date, today) ? ' is-today' : '');
            row.dataset.date = key;

            // Day label
            var dayTd = document.createElement('td');
            dayTd.className = 'cell-day';
            var dayCell = document.createElement('div');
            dayCell.className = 'day-cell' + (weekend ? ' weekend' : '');
            dayCell.appendChild(span('day-name', date.toLocaleDateString(undefined, { weekday: 'short' })));
            dayCell.appendChild(span('day-date', date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })));
            dayTd.appendChild(dayCell);
            row.appendChild(dayTd);

            // Shift inputs
            for (var i = 1; i <= SHIFTS; i++) {
                row.appendChild(inputCell('time-input', key, 'start' + i, dayData['start' + i], '--:--', 'Start ' + i));
                row.appendChild(inputCell('time-input', key, 'end' + i, dayData['end' + i], '--:--', 'End ' + i));
            }

            // Unpaid break
            var brkTd = inputCell('num-input', key, 'brk', dayData.brk, String(state.settings.defaultBreak || 0), 'Break (min)');
            brkTd.querySelector('input').inputMode = 'numeric';
            row.appendChild(brkTd);

            // Computed cells
            var hoursTd = document.createElement('td');
            hoursTd.className = 'hours-cell';
            hoursTd.dataset.role = 'hours';
            hoursTd.dataset.label = 'Hours';
            row.appendChild(hoursTd);

            var earnTd = document.createElement('td');
            earnTd.className = 'earnings-cell';
            earnTd.dataset.role = 'earnings';
            earnTd.dataset.label = 'Pay';
            row.appendChild(earnTd);

            // Notes
            var notesTd = inputCell('notes-input', key, 'notes', dayData.notes, 'Add notes…', 'Notes');
            notesTd.classList.add('cell-notes');
            row.appendChild(notesTd);

            fragment.appendChild(row);
        });

        // Week total row
        var totalRow = document.createElement('tr');
        totalRow.className = 'total-row';
        var labelTd = document.createElement('td');
        labelTd.className = 'total-label';
        labelTd.textContent = 'Week total';
        totalRow.appendChild(labelTd);

        var spacer = document.createElement('td');
        spacer.colSpan = SHIFTS * 2 + 1;
        totalRow.appendChild(spacer);

        var totalHoursTd = document.createElement('td');
        totalHoursTd.className = 'total-hours';
        totalHoursTd.dataset.label = 'Total hours';
        totalHoursTd.id = 'totalHours';
        totalRow.appendChild(totalHoursTd);

        var totalEarnTd = document.createElement('td');
        totalEarnTd.className = 'total-earnings';
        totalEarnTd.dataset.label = 'Total pay';
        totalEarnTd.id = 'totalEarnings';
        totalRow.appendChild(totalEarnTd);

        totalRow.appendChild(document.createElement('td'));
        fragment.appendChild(totalRow);

        tbody.textContent = '';
        tbody.appendChild(fragment);
    }

    function span(className, text) {
        var el = document.createElement('span');
        el.className = className;
        el.textContent = text;
        return el;
    }

    /** Build a <td> containing an input. Values are set as properties, never
     *  interpolated into markup, so quotes and angle brackets are safe. */
    function inputCell(className, dateKey, field, value, placeholder, label) {
        var td = document.createElement('td');
        td.dataset.label = label;
        td.className = 'cell-' + field;
        var input = document.createElement('input');
        input.type = 'text';
        input.className = className;
        input.value = value === undefined || value === null ? '' : value;
        input.placeholder = placeholder;
        input.dataset.date = dateKey;
        input.dataset.field = field;
        input.setAttribute('aria-label', label + ' for ' + dateKey);
        input.autocomplete = 'off';
        input.spellcheck = false;
        td.appendChild(input);
        return td;
    }

    function recalculate() {
        var dates = weekDates();
        var keys = dates.map(TW.dateKey);
        var hoursPerDay = keys.map(function (key) {
            return dayMinutes(state.data[key]) / 60;
        });

        var split = splitWeek(hoursPerDay);
        var totalHours = 0;
        var totalPay = 0;
        var daysWorked = 0;

        keys.forEach(function (key, i) {
            var d = split.perDay[i];
            var pay = payFor(d.regular, d.overtime);
            totalHours += d.hours;
            totalPay += pay;
            if (d.hours > 0) daysWorked++;

            var row = els.timesheetBody.querySelector('tr[data-date="' + key + '"]');
            if (!row) return;
            var hoursCell = row.querySelector('[data-role="hours"]');
            var earnCell = row.querySelector('[data-role="earnings"]');
            hoursCell.textContent = d.hours.toFixed(2);
            hoursCell.title = TW.formatDuration(d.hours * 60);
            hoursCell.classList.toggle('zero', d.hours === 0);
            hoursCell.classList.toggle('overtime', d.overtime > 0);
            earnCell.textContent = TW.money(pay, state.settings.currency);
        });

        setText('totalHours', totalHours.toFixed(2));
        setText('totalEarnings', TW.money(totalPay, state.settings.currency));

        setText('summaryHours', totalHours.toFixed(2));
        setText('summaryRegular', split.regular.toFixed(2));
        setText('summaryOvertime', split.overtime.toFixed(2));
        setText('summaryEarnings', TW.money(totalPay, state.settings.currency));
        setText('summaryDays', String(daysWorked));
        setText('summaryAvg', daysWorked > 0 ? (totalHours / daysWorked).toFixed(2) : '0.00');

        setText('summaryHoursSub', TW.formatDuration(totalHours * 60));
        setText('summaryOvertimeSub', split.overtime > 0
            ? 'at ' + TW.num(state.settings.overtimeMultiplier, 1.5) + '×'
            : 'none this week');
        setText('summaryEarningsSub', totalHours > 0
            ? TW.money(totalPay / totalHours, state.settings.currency) + '/hr effective'
            : 'before tax');
    }

    function setText(id, value) {
        var el = document.getElementById(id);
        if (el) el.textContent = value;
    }

    /* -------------------------------------------------------------- Events */

    function bindControls() {
        // Grid input (delegated — rows are re-created on every render)
        els.timesheetBody.addEventListener('input', onGridInput);
        els.timesheetBody.addEventListener('blur', onGridBlur, true);
        els.timesheetBody.addEventListener('keydown', onGridKeydown);

        bindSetting('hourlyRate', 'hourlyRate', parseNumber(0));
        bindSetting('currency', 'currency', String, true);
        bindSetting('overtimeThreshold', 'overtimeThreshold', parseNumber(0));
        bindSetting('overtimeMultiplier', 'overtimeMultiplier', parseNumber(1));
        bindSetting('weeklyThreshold', 'weeklyThreshold', parseNumber(0));
        bindSetting('roundIncrement', 'roundIncrement', parseNumber(0));
        bindSetting('roundMode', 'roundMode', String);
        bindSetting('defaultBreak', 'defaultBreak', parseNumber(0), true);
        bindSetting('employeeName', 'employeeName', String);
        bindSetting('employerName', 'employerName', String);

        if (els.weekStartDay) {
            els.weekStartDay.addEventListener('change', function () {
                state.settings.weekStartDay = Number(els.weekStartDay.value);
                state.weekStart = TW.weekStart(state.weekStart, state.settings.weekStartDay);
                save();
                render();
            });
        }

        if (els.settingsToggle) {
            els.settingsToggle.addEventListener('click', function () {
                var open = els.settingsPanel.classList.toggle('open');
                els.settingsToggle.setAttribute('aria-expanded', String(open));
            });
        }

        if (els.importFile) {
            els.importFile.addEventListener('change', onImportFile);
        }

        document.addEventListener('keydown', onGlobalKeydown);
        window.addEventListener('beforeprint', updatePrintHeader);

        // Never lose the last keystroke to a closed tab or a backgrounded app.
        window.addEventListener('pagehide', flushSave);
        document.addEventListener('visibilitychange', function () {
            if (document.visibilityState === 'hidden') flushSave();
        });

        // Toolbar actions
        delegateClick('[data-action]', function (el) {
            var action = el.dataset.action;
            if (ACTIONS[action]) ACTIONS[action]();
        });
    }

    function parseNumber(min) {
        return function (value) {
            return Math.max(min, TW.num(value, min));
        };
    }

    /** Wire an <input>/<select> to a settings key. */
    function bindSetting(elementId, key, coerce, rerender) {
        var el = els[elementId];
        if (!el) return;
        var handler = function () {
            state.settings[key] = coerce(el.value);
            save();
            if (rerender) render(); else { recalculate(); updatePrintHeader(); }
        };
        el.addEventListener('change', handler);
        if (el.tagName === 'INPUT' && el.type !== 'number') el.addEventListener('input', handler);
    }

    function delegateClick(selector, fn) {
        document.addEventListener('click', function (e) {
            var el = e.target.closest(selector);
            if (el) fn(el);
        });
    }

    function onGridInput(e) {
        var input = e.target;
        if (!input.dataset || !input.dataset.field) return;
        setValue(input.dataset.date, input.dataset.field, input.value);
        if (input.dataset.field !== 'notes') {
            input.classList.remove('invalid');
            recalculate();
        }
        save();
    }

    function onGridBlur(e) {
        var input = e.target;
        if (!input.dataset || !input.dataset.field) return;
        var field = input.dataset.field;
        if (field === 'notes') return;

        if (field === 'brk') {
            var raw = input.value.trim();
            if (raw === '') { setValue(input.dataset.date, field, ''); return; }
            var mins = Math.max(0, Math.round(TW.num(raw, 0)));
            input.value = String(mins);
            setValue(input.dataset.date, field, String(mins));
            recalculate();
            save();
            return;
        }

        var raw2 = input.value.trim();
        if (raw2 === '') {
            input.classList.remove('invalid');
            setValue(input.dataset.date, field, '');
            recalculate();
            save();
            return;
        }
        var normalized = TW.normalizeTime(raw2);
        if (!normalized) {
            input.classList.add('invalid');
            input.title = 'Not a time we recognise. Try 9:00, 9am or 1730.';
            return;
        }
        input.classList.remove('invalid');
        input.title = '';
        input.value = normalized;
        setValue(input.dataset.date, field, normalized);
        recalculate();
        save();
    }

    function setValue(dateKey, field, value) {
        if (!state.data[dateKey]) state.data[dateKey] = {};
        if (value === '') {
            delete state.data[dateKey][field];
            if (Object.keys(state.data[dateKey]).length === 0) delete state.data[dateKey];
        } else {
            state.data[dateKey][field] = value;
        }
    }

    function onGridKeydown(e) {
        var input = e.target;
        if (!input.dataset || !input.dataset.field) return;

        var inputs = Array.prototype.slice.call(
            els.timesheetBody.querySelectorAll('input')
        );
        var index = inputs.indexOf(input);
        if (index === -1) return;
        var perRow = SHIFTS * 2 + 2; // shifts + break + notes

        var target = null;
        if (e.key === 'Enter' || (e.key === 'ArrowDown' && !e.shiftKey)) {
            target = inputs[index + perRow];
        } else if (e.key === 'ArrowUp' && !e.shiftKey) {
            target = inputs[index - perRow];
        } else if (e.key === 'ArrowRight' && atEnd(input)) {
            target = inputs[index + 1];
        } else if (e.key === 'ArrowLeft' && atStart(input)) {
            target = inputs[index - 1];
        }

        if (target) {
            e.preventDefault();
            target.focus();
            target.select();
        }
    }

    function atStart(input) {
        return input.selectionStart === 0 && input.selectionEnd === 0;
    }

    function atEnd(input) {
        return input.selectionStart === input.value.length
            && input.selectionEnd === input.value.length;
    }

    function onGlobalKeydown(e) {
        var mod = e.ctrlKey || e.metaKey;
        if (!mod) return;
        if (e.key === 'ArrowLeft') { e.preventDefault(); changeWeek(-1); }
        else if (e.key === 'ArrowRight') { e.preventDefault(); changeWeek(1); }
        else if (e.key.toLowerCase() === 's') { e.preventDefault(); ACTIONS.exportCSV(); }
    }

    /* ------------------------------------------------------------- Actions */

    function changeWeek(delta) {
        state.weekStart = TW.addDays(state.weekStart, delta * 7);
        render();
    }

    function snapshot(label, restoreFn) {
        state.undo = { label: label, restore: restoreFn };
    }

    var ACTIONS = {
        prevWeek: function () { changeWeek(-1); },
        nextWeek: function () { changeWeek(1); },

        today: function () {
            state.weekStart = TW.weekStart(new Date(), state.settings.weekStartDay);
            render();
        },

        copyPrevWeek: function () {
            var previous = TW.addDays(state.weekStart, -7);
            var before = JSON.stringify(state.data);
            var copied = 0;
            for (var i = 0; i < 7; i++) {
                var from = state.data[TW.dateKey(TW.addDays(previous, i))];
                if (!from) continue;
                var target = TW.dateKey(TW.addDays(state.weekStart, i));
                state.data[target] = Object.assign({}, from);
                copied++;
            }
            if (!copied) {
                TW.toast('Last week is empty — nothing to copy.');
                return;
            }
            save();
            render();
            TW.toast('Copied ' + copied + ' day' + (copied === 1 ? '' : 's') + ' from last week.', {
                type: 'success',
                action: { label: 'Undo', onClick: function () { restoreData(before); } }
            });
        },

        fillWeek: function () {
            // Repeat the first day that has times across the remaining weekdays.
            var dates = weekDates();
            var source = null;
            for (var i = 0; i < dates.length; i++) {
                var d = state.data[TW.dateKey(dates[i])];
                if (d && (d.start1 || d.end1)) { source = d; break; }
            }
            if (!source) {
                TW.toast('Enter times on one day first, then Fill week repeats them.');
                return;
            }
            var before = JSON.stringify(state.data);
            dates.forEach(function (date) {
                if (TW.isWeekend(date)) return;
                var key = TW.dateKey(date);
                var existing = state.data[key] || {};
                if (existing.start1 || existing.end1) return;
                var copy = Object.assign({}, source);
                delete copy.notes;
                state.data[key] = Object.assign(copy, existing);
            });
            save();
            render();
            TW.toast('Filled the weekdays with those hours.', {
                type: 'success',
                action: { label: 'Undo', onClick: function () { restoreData(before); } }
            });
        },

        clearWeek: function () {
            var before = JSON.stringify(state.data);
            var removed = 0;
            weekDates().forEach(function (date) {
                var key = TW.dateKey(date);
                if (state.data[key]) { delete state.data[key]; removed++; }
            });
            if (!removed) { TW.toast('This week is already empty.'); return; }
            save();
            render();
            TW.toast('Cleared this week.', {
                action: { label: 'Undo', onClick: function () { restoreData(before); } }
            });
        },

        clearAll: function () {
            var count = Object.keys(state.data).length;
            if (!count) { TW.toast('There is nothing stored yet.'); return; }
            if (!confirm('Delete all ' + count + ' saved day' + (count === 1 ? '' : 's') + ' of timesheet data?\n\nExport a backup first if you need these records.')) return;
            var before = JSON.stringify(state.data);
            state.data = {};
            save();
            render();
            TW.toast('All timesheet data deleted.', {
                type: 'error',
                action: { label: 'Undo', onClick: function () { restoreData(before); } }
            });
        },

        print: function () { window.print(); },

        exportCSV: function () { exportCSV('all'); },
        exportWeekCSV: function () { exportCSV('week'); },

        exportJSON: function () {
            var payload = {
                format: 'timeworked-backup',
                version: 1,
                exportedAt: new Date().toISOString(),
                settings: state.settings,
                days: state.data
            };
            TW.download(
                'timeworked-backup-' + TW.dateKey(new Date()) + '.json',
                JSON.stringify(payload, null, 2),
                'application/json'
            );
            TW.toast('Backup downloaded.', { type: 'success' });
        },

        importData: function () {
            if (els.importFile) { els.importFile.value = ''; els.importFile.click(); }
        }
    };

    function restoreData(serialized) {
        state.data = JSON.parse(serialized);
        save();
        render();
        TW.toast('Restored.');
    }

    /* -------------------------------------------------------------- Export */

    function exportCSV(scope) {
        var keys;
        if (scope === 'week') {
            keys = weekDates().map(TW.dateKey).filter(function (k) { return state.data[k]; });
        } else {
            keys = Object.keys(state.data).sort();
        }

        if (!keys.length) {
            TW.toast('Nothing to export yet.');
            return;
        }

        var header = ['Date', 'Day', 'Start 1', 'End 1', 'Start 2', 'End 2',
            'Start 3', 'End 3', 'Break (min)', 'Hours', 'Regular hours',
            'Overtime hours', 'Rate', 'Pay', 'Currency', 'Notes'];
        var lines = [header.map(TW.csvCell).join(',')];

        // Group by week so daily and weekly overtime are attributed correctly.
        var byWeek = {};
        keys.forEach(function (key) {
            var weekKey = TW.dateKey(TW.weekStart(TW.parseDateKey(key), state.settings.weekStartDay));
            (byWeek[weekKey] = byWeek[weekKey] || []).push(key);
        });

        Object.keys(byWeek).sort().forEach(function (weekKey) {
            var start = TW.parseDateKey(weekKey);
            var allKeys = [];
            for (var i = 0; i < 7; i++) allKeys.push(TW.dateKey(TW.addDays(start, i)));
            var hours = allKeys.map(function (k) { return dayMinutes(state.data[k]) / 60; });
            var split = splitWeek(hours);

            allKeys.forEach(function (key, i) {
                if (byWeek[weekKey].indexOf(key) === -1) return;
                var day = state.data[key] || {};
                var d = split.perDay[i];
                var date = TW.parseDateKey(key);
                lines.push([
                    key,
                    date.toLocaleDateString('en-US', { weekday: 'short' }),
                    day.start1 || '', day.end1 || '',
                    day.start2 || '', day.end2 || '',
                    day.start3 || '', day.end3 || '',
                    day.brk === undefined ? (state.settings.defaultBreak || 0) : day.brk,
                    d.hours.toFixed(2),
                    d.regular.toFixed(2),
                    d.overtime.toFixed(2),
                    TW.num(state.settings.hourlyRate, 0).toFixed(2),
                    payFor(d.regular, d.overtime).toFixed(2),
                    state.settings.currency,
                    day.notes || ''
                ].map(TW.csvCell).join(','));
            });
        });

        // The BOM keeps Excel from mangling non-ASCII currency symbols.
        var csv = '﻿' + lines.join('\r\n') + '\r\n';
        var name = scope === 'week'
            ? 'timesheet-' + TW.dateKey(state.weekStart) + '.csv'
            : 'timesheet-all-' + TW.dateKey(new Date()) + '.csv';
        TW.download(name, csv, 'text/csv');
        TW.toast('Exported ' + keys.length + ' day' + (keys.length === 1 ? '' : 's') + '.', { type: 'success' });
    }

    /* -------------------------------------------------------------- Import */

    function onImportFile(e) {
        var file = e.target.files && e.target.files[0];
        if (!file) return;
        var reader = new FileReader();
        reader.onload = function () {
            try {
                var text = String(reader.result);
                var result = /\.json$/i.test(file.name) || text.trim()[0] === '{'
                    ? importJSON(text)
                    : importCSV(text);
                if (result.imported === 0) {
                    TW.toast('No rows in that file matched the timesheet format.', { type: 'error' });
                    return;
                }
                save();
                render();
                TW.toast('Imported ' + result.imported + ' day' + (result.imported === 1 ? '' : 's') +
                    (result.skipped ? ' (' + result.skipped + ' skipped)' : '') + '.', {
                    type: 'success',
                    action: { label: 'Undo', onClick: function () { restoreData(result.before); } }
                });
            } catch (err) {
                TW.toast('Could not read that file: ' + err.message, { type: 'error', duration: 6000 });
            }
        };
        reader.onerror = function () {
            TW.toast('Could not read that file.', { type: 'error' });
        };
        reader.readAsText(file);
    }

    function importJSON(text) {
        var before = JSON.stringify(state.data);
        var payload = JSON.parse(text);
        var days = payload.days || payload.data || payload;
        var imported = 0;
        Object.keys(days).forEach(function (key) {
            if (!/^\d{4}-\d{2}-\d{2}$/.test(key)) return;
            var day = sanitizeDay(days[key]);
            if (day) { state.data[key] = day; imported++; }
        });
        if (payload.settings) {
            state.settings = Object.assign({}, state.settings, payload.settings);
            syncControls();
        }
        return { imported: imported, skipped: 0, before: before };
    }

    function importCSV(text) {
        var before = JSON.stringify(state.data);
        var rows = TW.parseCSV(text);
        if (!rows.length) return { imported: 0, skipped: 0, before: before };

        var header = rows[0].map(function (h) { return h.trim().toLowerCase(); });
        var hasHeader = header.indexOf('date') !== -1;
        var index = function (name) { return header.indexOf(name); };

        var map = hasHeader ? {
            date: index('date'),
            start1: index('start 1'), end1: index('end 1'),
            start2: index('start 2'), end2: index('end 2'),
            start3: index('start 3'), end3: index('end 3'),
            brk: index('break (min)'),
            notes: index('notes')
        } : { date: 0, start1: 2, end1: 3, start2: 4, end2: 5, start3: 6, end3: 7, brk: 8, notes: -1 };

        var imported = 0;
        var skipped = 0;
        rows.slice(hasHeader ? 1 : 0).forEach(function (row) {
            var rawDate = (row[map.date] || '').trim();
            if (!/^\d{4}-\d{2}-\d{2}$/.test(rawDate)) { skipped++; return; }
            var day = {};
            ['start1', 'end1', 'start2', 'end2', 'start3', 'end3'].forEach(function (field) {
                var i = map[field];
                if (i < 0) return;
                var value = TW.normalizeTime((row[i] || '').trim());
                if (value) day[field] = value;
            });
            if (map.brk >= 0) {
                var brk = (row[map.brk] || '').trim();
                if (brk !== '' && !isNaN(Number(brk))) day.brk = String(Math.max(0, Math.round(Number(brk))));
            }
            if (map.notes >= 0 && row[map.notes]) day.notes = String(row[map.notes]).slice(0, 500);
            if (Object.keys(day).length === 0) { skipped++; return; }
            state.data[rawDate] = day;
            imported++;
        });

        return { imported: imported, skipped: skipped, before: before };
    }

    /** Keep only known fields, as strings, from untrusted imported data. */
    function sanitizeDay(raw) {
        if (!raw || typeof raw !== 'object') return null;
        var day = {};
        ['start1', 'end1', 'start2', 'end2', 'start3', 'end3'].forEach(function (field) {
            var value = TW.normalizeTime(raw[field]);
            if (value) day[field] = value;
        });
        if (raw.brk !== undefined && raw.brk !== '' && !isNaN(Number(raw.brk))) {
            day.brk = String(Math.max(0, Math.round(Number(raw.brk))));
        }
        if (typeof raw.notes === 'string' && raw.notes) day.notes = raw.notes.slice(0, 500);
        return Object.keys(day).length ? day : null;
    }

    /* ------------------------------------------------- Control synchronising */

    function syncControls() {
        setControl('hourlyRate', state.settings.hourlyRate);
        setControl('currency', state.settings.currency);
        setControl('overtimeThreshold', state.settings.overtimeThreshold);
        setControl('overtimeMultiplier', state.settings.overtimeMultiplier);
        setControl('weeklyThreshold', state.settings.weeklyThreshold);
        setControl('roundIncrement', state.settings.roundIncrement);
        setControl('roundMode', state.settings.roundMode);
        setControl('weekStartDay', state.settings.weekStartDay);
        setControl('defaultBreak', state.settings.defaultBreak);
        setControl('employeeName', state.settings.employeeName);
        setControl('employerName', state.settings.employerName);
    }

    function setControl(id, value) {
        if (els[id] && value !== undefined && value !== null) els[id].value = value;
    }

    // Exposed for tests and for the inline no-JS fallback path.
    window.TWTimesheet = {
        state: state,
        dayMinutes: dayMinutes,
        splitWeek: splitWeek,
        payFor: payFor
    };
}());
