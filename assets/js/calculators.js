/* ==========================================================================
   TimeWorked — standalone calculators
   Each page marks its root with data-calc="<name>"; the matching initialiser
   runs on DOMContentLoaded. All of them recompute live as you type.
   ========================================================================== */
(function () {
    'use strict';

    var INIT = {};

    document.addEventListener('DOMContentLoaded', function () {
        var roots = document.querySelectorAll('[data-calc]');
        Array.prototype.forEach.call(roots, function (root) {
            var fn = INIT[root.dataset.calc];
            if (fn) fn(root);
        });
    });

    /* ------------------------------------------------------------- Helpers */

    function $(root, id) { return root.querySelector('#' + id); }

    function on(el, events, fn) {
        if (!el) return;
        events.split(' ').forEach(function (evt) { el.addEventListener(evt, fn); });
    }

    /** Wire every input in the card so results follow typing immediately. */
    function live(root, fn) {
        on(root, 'input change', fn);
        fn();
    }

    /**
     * Update one result figure. The markup is
     *   <dd id="..."><span data-value></span><small data-sub></small></dd>
     * so the value and its caption are set independently.
     */
    function setFigure(root, id, value, sub) {
        var el = $(root, id);
        if (!el) return;
        var valueEl = el.querySelector('[data-value]');
        var subEl = el.querySelector('[data-sub]');
        if (valueEl) valueEl.textContent = value; else el.textContent = value;
        if (subEl && sub !== undefined) subEl.textContent = sub;
    }

    /**
     * Read a time field, flagging bad input on the field itself.
     * Returns minutes past midnight, or null.
     */
    function readTime(input) {
        if (!input) return null;
        var raw = input.value.trim();
        if (!raw) { input.classList.remove('invalid'); return null; }
        var mins = TW.parseTime(raw);
        input.classList.toggle('invalid', mins === null);
        return mins;
    }

    function normalizeOnBlur(input) {
        on(input, 'blur', function () {
            var mins = TW.parseTime(input.value);
            if (mins !== null) {
                input.value = TW.formatTime(mins);
                input.classList.remove('invalid');
                input.dispatchEvent(new Event('change', { bubbles: true }));
            }
        });
    }

    function currencySymbol(root) {
        var sel = $(root, 'currency');
        return sel ? sel.value : '$';
    }

    /* ------------------------------------------- Shared shift-table reading */

    /**
     * Sum the in/out pairs in a calculator card.
     * Returns { minutes, pairs: [{minutes, complete}], anyInvalid }.
     */
    function readShifts(root, count) {
        var total = 0;
        var pairs = [];
        var anyInvalid = false;
        for (var i = 1; i <= count; i++) {
            var startEl = $(root, 'start' + i);
            var endEl = $(root, 'end' + i);
            if (!startEl || !endEl) continue;
            var start = readTime(startEl);
            var end = readTime(endEl);
            if (startEl.classList.contains('invalid') || endEl.classList.contains('invalid')) anyInvalid = true;
            if (start === null || end === null) { pairs.push({ minutes: 0, complete: false }); continue; }
            var span = end - start;
            if (span < 0) span += 1440;
            pairs.push({ minutes: span, complete: true });
            total += span;
        }
        return { minutes: total, pairs: pairs, anyInvalid: anyInvalid };
    }

    /* ================================================= Time card calculator */

    INIT.timecard = function (root) {
        for (var i = 1; i <= 3; i++) {
            normalizeOnBlur($(root, 'start' + i));
            normalizeOnBlur($(root, 'end' + i));
        }

        var noteEl = $(root, 'calcNote');
        var breakdownBody = root.querySelector('[data-breakdown]');

        live(root, function () {
            var rounding = Number(($(root, 'roundIncrement') || {}).value || 0);
            var mode = ($(root, 'roundMode') || {}).value || 'nearest';
            var shifts = readShifts(root, 3);

            var worked = 0;
            shifts.pairs.forEach(function (pair) {
                worked += pair.complete ? TW.roundMinutes(pair.minutes, rounding, mode) : 0;
            });

            var brk = Math.max(0, TW.num(($(root, 'breakMinutes') || {}).value, 0));
            var paid = Math.max(0, worked - brk);
            var hours = paid / 60;

            var threshold = Math.max(0, TW.num(($(root, 'otThreshold') || {}).value, 0));
            var multiplier = Math.max(1, TW.num(($(root, 'otMultiplier') || {}).value, 1.5));
            var rate = Math.max(0, TW.num(($(root, 'rate') || {}).value, 0));
            var symbol = currencySymbol(root);

            var overtime = threshold > 0 ? Math.max(0, hours - threshold) : 0;
            var regular = hours - overtime;
            var pay = regular * rate + overtime * rate * multiplier;

            setFigure(root, 'outHours', hours.toFixed(2), 'decimal hours');
            setFigure(root, 'outHM', TW.formatDuration(paid), 'hours and minutes');
            setFigure(root, 'outRegular', regular.toFixed(2), overtime > 0 ? 'at ' + symbol + rate.toFixed(2) : 'all hours');
            setFigure(root, 'outOvertime', overtime.toFixed(2), overtime > 0 ? 'at ' + multiplier + '×' : 'none');
            setFigure(root, 'outPay', TW.money(pay, symbol), 'gross, before tax');

            if (breakdownBody) {
                breakdownBody.textContent = '';
                shifts.pairs.forEach(function (pair, index) {
                    if (!pair.complete) return;
                    var rounded = TW.roundMinutes(pair.minutes, rounding, mode);
                    breakdownBody.appendChild(tr([
                        'Shift ' + (index + 1),
                        TW.formatDuration(pair.minutes),
                        (rounded / 60).toFixed(2) + ' h'
                    ]));
                });
                if (brk > 0) {
                    breakdownBody.appendChild(tr(['Unpaid break', '−' + TW.formatDuration(brk), '−' + (brk / 60).toFixed(2) + ' h']));
                }
                breakdownBody.appendChild(tr(['Paid total', TW.formatDuration(paid), hours.toFixed(2) + ' h']));
            }

            if (noteEl) {
                var notes = [];
                if (shifts.anyInvalid) notes.push('Some times could not be read — try 9:00, 9am or 1730.');
                shifts.pairs.forEach(function (pair, index) {
                    var startEl = $(root, 'start' + (index + 1));
                    var endEl = $(root, 'end' + (index + 1));
                    if (pair.complete && TW.parseTime(endEl.value) <= TW.parseTime(startEl.value)) {
                        notes.push('Shift ' + (index + 1) + ' is treated as crossing midnight.');
                    }
                });
                if (brk > worked && worked > 0) notes.push('The break is longer than the time worked, so paid time is zero.');
                noteEl.textContent = notes.join(' ');
                noteEl.classList.toggle('error', shifts.anyInvalid);
            }
        });

        wireReset(root);
    };

    function tr(cells) {
        var row = document.createElement('tr');
        cells.forEach(function (text) {
            var td = document.createElement('td');
            td.textContent = text;
            row.appendChild(td);
        });
        return row;
    }

    /* ============================================= Hours between two times */

    INIT.hours = function (root) {
        normalizeOnBlur($(root, 'start1'));
        normalizeOnBlur($(root, 'end1'));

        live(root, function () {
            var start = readTime($(root, 'start1'));
            var end = readTime($(root, 'end1'));
            var brk = Math.max(0, TW.num(($(root, 'breakMinutes') || {}).value, 0));
            var rate = Math.max(0, TW.num(($(root, 'rate') || {}).value, 0));
            var symbol = currencySymbol(root);

            if (start === null || end === null) {
                setFigure(root, 'outDecimal', '—', 'decimal hours');
                setFigure(root, 'outHM', '—', 'hours and minutes');
                setFigure(root, 'outMinutes', '—', 'total minutes');
                setFigure(root, 'outPay', '—', 'gross pay');
                setNote(root, 'Enter a start and an end time.');
                return;
            }

            var span = end - start;
            var crossed = span <= 0;
            if (span < 0) span += 1440;
            if (span === 0) span = 0;
            var paid = Math.max(0, span - brk);

            setFigure(root, 'outDecimal', (paid / 60).toFixed(2), 'decimal hours');
            setFigure(root, 'outHM', TW.formatHM(paid), 'hours : minutes');
            setFigure(root, 'outMinutes', String(paid), 'total minutes');
            setFigure(root, 'outPay', TW.money(paid / 60 * rate, symbol), 'gross pay');

            var parts = [];
            parts.push(TW.formatTime12(start) + ' to ' + TW.formatTime12(end % 1440));
            if (crossed && span > 0) parts.push('— crosses midnight, so the next day is assumed.');
            if (brk > 0) parts.push('Break of ' + TW.formatDuration(brk) + ' deducted.');
            setNote(root, parts.join(' '));
        });

        wireReset(root);
    };

    function setNote(root, text) {
        var el = root.querySelector('#calcNote');
        if (el) el.textContent = text;
    }

    /* ==================================================== Overtime pay calc */

    INIT.overtime = function (root) {
        live(root, function () {
            var totalHours = Math.max(0, TW.num(($(root, 'totalHours') || {}).value, 0));
            var rate = Math.max(0, TW.num(($(root, 'rate') || {}).value, 0));
            var otAfter = Math.max(0, TW.num(($(root, 'otAfter') || {}).value, 0));
            var otMult = Math.max(1, TW.num(($(root, 'otMultiplier') || {}).value, 1.5));
            var dtAfter = Math.max(0, TW.num(($(root, 'dtAfter') || {}).value, 0));
            var dtMult = Math.max(1, TW.num(($(root, 'dtMultiplier') || {}).value, 2));
            var symbol = currencySymbol(root);

            // Double time only applies above overtime; guard a nonsense ordering.
            var doubleStart = dtAfter > 0 ? Math.max(dtAfter, otAfter) : Infinity;

            var doubleHours = Math.max(0, totalHours - doubleStart);
            var overtimeHours = Math.max(0, Math.min(totalHours, doubleStart) - otAfter);
            var regularHours = totalHours - overtimeHours - doubleHours;

            var regularPay = regularHours * rate;
            var overtimePay = overtimeHours * rate * otMult;
            var doublePay = doubleHours * rate * dtMult;
            var total = regularPay + overtimePay + doublePay;

            setFigure(root, 'outRegular', regularHours.toFixed(2), TW.money(regularPay, symbol));
            setFigure(root, 'outOvertime', overtimeHours.toFixed(2), TW.money(overtimePay, symbol) + ' at ' + otMult + '×');
            setFigure(root, 'outDouble', doubleHours.toFixed(2), TW.money(doublePay, symbol) + ' at ' + dtMult + '×');
            setFigure(root, 'outTotal', TW.money(total, symbol), 'gross, before tax');

            var body = root.querySelector('[data-breakdown]');
            if (body) {
                body.textContent = '';
                body.appendChild(tr(['Regular', regularHours.toFixed(2) + ' h', TW.money(rate, symbol), TW.money(regularPay, symbol)]));
                body.appendChild(tr(['Overtime (' + otMult + '×)', overtimeHours.toFixed(2) + ' h', TW.money(rate * otMult, symbol), TW.money(overtimePay, symbol)]));
                if (dtAfter > 0) {
                    body.appendChild(tr(['Double time (' + dtMult + '×)', doubleHours.toFixed(2) + ' h', TW.money(rate * dtMult, symbol), TW.money(doublePay, symbol)]));
                }
                body.appendChild(tr(['Total', totalHours.toFixed(2) + ' h', '', TW.money(total, symbol)]));
            }

            var effective = totalHours > 0 ? total / totalHours : 0;
            setNote(root, totalHours > 0
                ? 'Effective rate across all ' + totalHours.toFixed(2) + ' hours: ' + TW.money(effective, symbol) + '/hr.'
                : 'Enter the hours worked in the pay period.');
        });

        wireReset(root);
    };

    /* ============================================ Minutes ⇄ decimal hours */

    INIT.decimal = function (root) {
        var minutesEl = $(root, 'inMinutes');
        var decimalEl = $(root, 'inDecimal');
        var hmEl = $(root, 'inHM');
        var updating = false;

        function push(totalMinutes) {
            if (updating) return;
            updating = true;
            if (document.activeElement !== minutesEl) minutesEl.value = String(Math.round(totalMinutes));
            if (document.activeElement !== decimalEl) decimalEl.value = (totalMinutes / 60).toFixed(4).replace(/0+$/, '').replace(/\.$/, '');
            if (document.activeElement !== hmEl) hmEl.value = TW.formatHM(totalMinutes);
            setFigure(root, 'outDecimal', (totalMinutes / 60).toFixed(2), 'decimal hours');
            setFigure(root, 'outHM', TW.formatDuration(totalMinutes), 'hours and minutes');
            setFigure(root, 'outMinutes', String(Math.round(totalMinutes)), 'total minutes');
            updating = false;
        }

        on(minutesEl, 'input', function () { push(Math.max(0, TW.num(minutesEl.value, 0))); });
        on(decimalEl, 'input', function () { push(Math.max(0, TW.num(decimalEl.value, 0)) * 60); });
        on(hmEl, 'input', function () {
            var parts = hmEl.value.split(':');
            var mins = parts.length === 2
                ? Math.max(0, TW.num(parts[0], 0)) * 60 + Math.max(0, TW.num(parts[1], 0))
                : Math.max(0, TW.num(hmEl.value, 0)) * 60;
            push(mins);
        });

        push(Math.max(0, TW.num(minutesEl.value, 90)));
    };

    /* ================================================ Blank sheet templates */

    var TEMPLATE_COLUMNS = ['Date', 'Day', 'Start 1', 'End 1', 'Start 2', 'End 2', 'Break (min)', 'Hours', 'Notes'];

    INIT.templates = function (root) {
        root.addEventListener('click', function (e) {
            var dl = e.target.closest('[data-template]');
            if (dl) { downloadTemplate(dl.dataset.template, startDay(root)); return; }
            var pr = e.target.closest('[data-print-template]');
            if (pr) { printTemplate(pr.dataset.printTemplate, startDay(root)); }
        });
    };

    function startDay(root) {
        var sel = root.querySelector('#templateStart');
        return sel && sel.value === '0' ? 0 : 1;
    }

    /** Row dates for a blank template, starting from the current period. */
    function templateDates(kind, firstDay) {
        var today = new Date();
        var dates = [];
        var start;
        if (kind === 'monthly') {
            start = new Date(today.getFullYear(), today.getMonth(), 1);
            var month = start.getMonth();
            for (var d = new Date(start); d.getMonth() === month; d = TW.addDays(d, 1)) dates.push(new Date(d));
            return dates;
        }
        start = TW.weekStart(today, firstDay);
        var count = kind === 'biweekly' ? 14 : 7;
        for (var i = 0; i < count; i++) dates.push(TW.addDays(start, i));
        return dates;
    }

    function downloadTemplate(kind, firstDay) {
        var lines = [TEMPLATE_COLUMNS.map(TW.csvCell).join(',')];
        templateDates(kind, firstDay).forEach(function (date) {
            lines.push([
                TW.dateKey(date),
                date.toLocaleDateString('en-US', { weekday: 'short' }),
                '', '', '', '', '', '', ''
            ].map(TW.csvCell).join(','));
        });
        lines.push(['TOTAL', '', '', '', '', '', '', '', ''].map(TW.csvCell).join(','));

        TW.download(
            'timesheet-template-' + kind + '.csv',
            '\ufeff' + lines.join('\r\n') + '\r\n',
            'text/csv'
        );
        TW.toast('Template downloaded — open it in Excel, Numbers or Google Sheets.', { type: 'success' });
    }

    /** Build a blank sheet in the hidden print container, then print it. */
    function printTemplate(kind, firstDay) {
        var sheet = document.getElementById('printSheet');
        if (!sheet) return;
        // The print stylesheet hides every body child that is not .printable,
        // so the sheet has to sit at the top level to survive.
        if (sheet.parentNode !== document.body) document.body.appendChild(sheet);
        var dates = templateDates(kind, firstDay);
        var titles = { weekly: 'Weekly Timesheet', biweekly: 'Biweekly Timesheet', monthly: 'Monthly Timesheet' };

        sheet.textContent = '';

        var heading = document.createElement('h1');
        heading.textContent = titles[kind] || 'Timesheet';
        sheet.appendChild(heading);

        var meta = document.createElement('div');
        meta.className = 'meta';
        ['Employee', 'Employer', 'Period', 'Hourly rate'].forEach(function (label) {
            var wrap = document.createElement('div');
            wrap.appendChild(document.createTextNode(label + ': '));
            wrap.appendChild(document.createElement('span'));
            meta.appendChild(wrap);
        });
        sheet.appendChild(meta);

        var table = document.createElement('table');
        var thead = document.createElement('thead');
        var headRow = document.createElement('tr');
        TEMPLATE_COLUMNS.forEach(function (label) {
            var th = document.createElement('th');
            th.textContent = label;
            headRow.appendChild(th);
        });
        thead.appendChild(headRow);
        table.appendChild(thead);

        var tbody = document.createElement('tbody');
        dates.forEach(function (date) {
            var row = document.createElement('tr');
            TEMPLATE_COLUMNS.forEach(function (label, i) {
                var td = document.createElement('td');
                if (i === 0) td.textContent = date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
                else if (i === 1) td.textContent = date.toLocaleDateString('en-US', { weekday: 'short' });
                else td.innerHTML = '&nbsp;';
                if (label === 'Notes') td.className = 'wide';
                row.appendChild(td);
            });
            tbody.appendChild(row);
        });

        var totalRow = document.createElement('tr');
        TEMPLATE_COLUMNS.forEach(function (label, i) {
            var td = document.createElement('td');
            td.innerHTML = i === 0 ? '<strong>TOTAL</strong>' : '&nbsp;';
            totalRow.appendChild(td);
        });
        tbody.appendChild(totalRow);
        table.appendChild(tbody);
        sheet.appendChild(table);

        var sign = document.createElement('div');
        sign.className = 'sign';
        ['Employee signature & date', 'Manager signature & date'].forEach(function (label) {
            var div = document.createElement('div');
            div.textContent = label;
            sign.appendChild(div);
        });
        sheet.appendChild(sign);

        window.print();
    }

    /* ================================================ Hourly <-> salary */

    var PERIODS_PER_YEAR = { weekly: 52, biweekly: 26, semimonthly: 24, monthly: 12 };

    INIT.salary = function (root) {
        var hourlyEl = $(root, 'hourlyRate');
        var annualEl = $(root, 'annualSalary');
        var lastEdited = 'hourly';

        on(hourlyEl, 'input', function () { lastEdited = 'hourly'; });
        on(annualEl, 'input', function () { lastEdited = 'annual'; });

        live(root, function () {
            var hoursPerWeek = Math.max(0, TW.num(($(root, 'hoursPerWeek') || {}).value, 40));
            var weeksPerYear = Math.max(0, TW.num(($(root, 'weeksPerYear') || {}).value, 52));
            var unpaidWeeks = Math.max(0, TW.num(($(root, 'unpaidWeeks') || {}).value, 0));
            var symbol = currencySymbol(root);

            var paidWeeks = Math.max(0, weeksPerYear - unpaidWeeks);
            var annualHours = hoursPerWeek * paidWeeks;

            var hourly, annual;
            if (lastEdited === 'annual') {
                annual = Math.max(0, TW.num(annualEl.value, 0));
                hourly = annualHours > 0 ? annual / annualHours : 0;
                if (document.activeElement !== hourlyEl) hourlyEl.value = hourly.toFixed(2);
            } else {
                hourly = Math.max(0, TW.num(hourlyEl.value, 0));
                annual = hourly * annualHours;
                if (document.activeElement !== annualEl) annualEl.value = annual.toFixed(2);
            }

            setFigure(root, 'outHourly', TW.money(hourly, symbol), 'per hour');
            setFigure(root, 'outAnnual', TW.money(annual, symbol), 'per year, gross');
            setFigure(root, 'outMonthly', TW.money(annual / 12, symbol), 'per month');
            setFigure(root, 'outWeekly', TW.money(annualHours > 0 ? annual / paidWeeks : 0, symbol), 'per week');

            var body = root.querySelector('[data-breakdown]');
            if (body) {
                body.textContent = '';
                Object.keys(PERIODS_PER_YEAR).forEach(function (key) {
                    var n = PERIODS_PER_YEAR[key];
                    var labels = {
                        weekly: 'Weekly (52 cheques)',
                        biweekly: 'Biweekly (26 cheques)',
                        semimonthly: 'Semi-monthly (24 cheques)',
                        monthly: 'Monthly (12 cheques)'
                    };
                    body.appendChild(tr([labels[key], String(n), TW.money(annual / n, symbol)]));
                });
            }

            setNote(root, annualHours > 0
                ? Math.round(annualHours).toLocaleString() + ' paid hours a year ('
                  + hoursPerWeek + ' h × ' + paidWeeks + ' weeks). Gross, before tax and deductions.'
                : 'Enter the hours worked per week.');
        });

        wireReset(root);
    };

    /* ====================================================== PTO accrual */

    INIT.pto = function (root) {
        live(root, function () {
            var method = ($(root, 'accrualMethod') || {}).value || 'perHour';
            var rate = Math.max(0, TW.num(($(root, 'accrualRate') || {}).value, 0));
            var hoursPerWeek = Math.max(0, TW.num(($(root, 'hoursPerWeek') || {}).value, 40));
            var hoursPerDay = Math.max(0.01, TW.num(($(root, 'hoursPerDay') || {}).value, 8));
            var periodsLeft = Math.max(0, TW.num(($(root, 'periodsLeft') || {}).value, 0));
            var current = Math.max(0, TW.num(($(root, 'currentBalance') || {}).value, 0));
            var capHours = Math.max(0, TW.num(($(root, 'capHours') || {}).value, 0));

            // Everything is normalised to hours accrued per pay period.
            var perPeriod;
            var periodLabel;
            if (method === 'perHour') {
                perPeriod = rate * hoursPerWeek * 2;   // biweekly period
                periodLabel = 'biweekly period';
            } else if (method === 'perPeriod') {
                perPeriod = rate;
                periodLabel = 'pay period';
            } else {                                    // annual allowance in days
                perPeriod = (rate * hoursPerDay) / 26;
                periodLabel = 'biweekly period';
            }

            var earned = perPeriod * periodsLeft;
            var projected = current + earned;
            var capped = capHours > 0 ? Math.min(projected, capHours) : projected;
            var forfeited = projected - capped;

            setFigure(root, 'outPerPeriod', perPeriod.toFixed(2) + ' h', 'accrued each ' + periodLabel);
            setFigure(root, 'outEarned', earned.toFixed(2) + ' h', 'over ' + periodsLeft + ' periods');
            setFigure(root, 'outBalance', capped.toFixed(2) + ' h', (capped / hoursPerDay).toFixed(2) + ' days');
            setFigure(root, 'outAnnual', (perPeriod * 26).toFixed(2) + ' h',
                      (perPeriod * 26 / hoursPerDay).toFixed(1) + ' days a year');

            var body = root.querySelector('[data-breakdown]');
            if (body) {
                body.textContent = '';
                body.appendChild(tr(['Starting balance', current.toFixed(2) + ' h', (current / hoursPerDay).toFixed(2) + ' d']));
                body.appendChild(tr(['Accrued', '+' + earned.toFixed(2) + ' h', '+' + (earned / hoursPerDay).toFixed(2) + ' d']));
                if (forfeited > 0.001) {
                    body.appendChild(tr(['Lost to the cap', '−' + forfeited.toFixed(2) + ' h', '−' + (forfeited / hoursPerDay).toFixed(2) + ' d']));
                }
                body.appendChild(tr(['Projected balance', capped.toFixed(2) + ' h', (capped / hoursPerDay).toFixed(2) + ' d']));
            }

            setNote(root, forfeited > 0.001
                ? 'You would hit the ' + capHours + '-hour cap and stop accruing — ' + forfeited.toFixed(2) + ' hours lost unless you take leave first.'
                : 'A day is treated as ' + hoursPerDay + ' hours. Accrual policies vary; check your handbook for the exact rule.');
        });

        wireReset(root);
    };

    /* ============================================== Add & subtract time */

    INIT.duration = function (root) {
        normalizeOnBlur($(root, 'baseTime'));

        live(root, function () {
            var mode = ($(root, 'mode') || {}).value || 'addToTime';
            var h = TW.num(($(root, 'deltaHours') || {}).value, 0);
            var m = TW.num(($(root, 'deltaMinutes') || {}).value, 0);
            var delta = h * 60 + m;

            var timeRow = root.querySelector('[data-row="time"]');
            var durationRow = root.querySelector('[data-row="duration"]');
            var isClockMode = mode === 'addToTime' || mode === 'subFromTime';
            if (timeRow) timeRow.hidden = !isClockMode;
            if (durationRow) durationRow.hidden = isClockMode;

            if (isClockMode) {
                var base = readTime($(root, 'baseTime'));
                if (base === null) {
                    setFigure(root, 'outPrimary', '—', 'resulting time');
                    setFigure(root, 'outSecondary', '—', '12-hour clock');
                    setFigure(root, 'outTertiary', '—', 'days crossed');
                    setNote(root, 'Enter a starting time.');
                    return;
                }
                var signed = mode === 'subFromTime' ? -delta : delta;
                var total = base + signed;
                var dayShift = Math.floor(total / 1440);
                var within = ((total % 1440) + 1440) % 1440;

                setFigure(root, 'outPrimary', TW.formatTime(within), 'resulting time');
                setFigure(root, 'outSecondary', TW.formatTime12(within), '12-hour clock');
                setFigure(root, 'outTertiary',
                    dayShift === 0 ? 'same day' : (dayShift > 0 ? '+' + dayShift + ' day' + (dayShift === 1 ? '' : 's')
                                                                : dayShift + ' day' + (dayShift === -1 ? '' : 's')),
                    'day change');
                setNote(root, TW.formatTime(base) + (signed < 0 ? ' − ' : ' + ')
                    + TW.formatDuration(Math.abs(signed)) + ' = ' + TW.formatTime(within)
                    + (dayShift ? ' (' + (dayShift > 0 ? 'next' : 'previous') + ' day)' : ''));
                return;
            }

            // Duration arithmetic: sum or difference of two durations.
            var aH = TW.num(($(root, 'aHours') || {}).value, 0);
            var aM = TW.num(($(root, 'aMinutes') || {}).value, 0);
            var a = aH * 60 + aM;
            var result = mode === 'subDurations' ? a - delta : a + delta;

            setFigure(root, 'outPrimary', TW.formatDuration(result), 'hours and minutes');
            setFigure(root, 'outSecondary', (result / 60).toFixed(2), 'decimal hours');
            setFigure(root, 'outTertiary', String(Math.round(result)), 'total minutes');
            setNote(root, TW.formatDuration(a) + (mode === 'subDurations' ? ' − ' : ' + ')
                + TW.formatDuration(delta) + ' = ' + TW.formatDuration(result)
                + (result < 0 ? ' — the second duration is longer than the first.' : ''));
        });

        wireReset(root);
    };

    /* ================================================== Military time */

    INIT.military = function (root) {
        var civilEl = $(root, 'civilTime');
        var militaryEl = $(root, 'militaryTime');
        var syncing = false;

        function render(minutes) {
            if (minutes === null) {
                setFigure(root, 'outMilitary', '—', '24-hour / military');
                setFigure(root, 'outCivil', '—', '12-hour clock');
                setFigure(root, 'outSpoken', '—', 'spoken aloud');
                setNote(root, 'Enter a time in either box.');
                return;
            }
            var military = TW.formatTime(minutes).replace(':', '');
            setFigure(root, 'outMilitary', military, '24-hour / military');
            setFigure(root, 'outCivil', TW.formatTime12(minutes), '12-hour clock');
            setFigure(root, 'outSpoken', spoken(minutes), 'spoken aloud');
            setNote(root, 'Written ' + TW.formatTime(minutes) + ' with a colon, or ' + military
                + ' without. Midnight is 0000 and noon is 1200.');
        }

        function spoken(minutes) {
            var h = Math.floor(minutes / 60);
            var m = minutes % 60;
            var hourWords = h === 0 ? 'zero zero' : (h < 10 ? 'zero ' + h : String(h));
            if (m === 0) return hourWords + ' hundred hours';
            var minuteWords = m < 10 ? 'zero ' + m : String(m);
            return hourWords + ' ' + minuteWords + ' hours';
        }

        function push(minutes, source) {
            if (syncing) return;
            syncing = true;
            if (minutes !== null) {
                if (source !== 'civil' && document.activeElement !== civilEl) civilEl.value = TW.formatTime12(minutes);
                if (source !== 'military' && document.activeElement !== militaryEl) militaryEl.value = TW.formatTime(minutes).replace(':', '');
            }
            render(minutes);
            syncing = false;
        }

        on(civilEl, 'input', function () {
            var mins = TW.parseTime(civilEl.value);
            civilEl.classList.toggle('invalid', civilEl.value.trim() !== '' && mins === null);
            push(mins, 'civil');
        });
        on(militaryEl, 'input', function () {
            var mins = TW.parseTime(militaryEl.value);
            militaryEl.classList.toggle('invalid', militaryEl.value.trim() !== '' && mins === null);
            push(mins, 'military');
        });

        push(TW.parseTime(militaryEl.value || '1430'), 'init');
        wireReset(root);
    };

    /* --------------------------------------------------------------- Reset */

    function wireReset(root) {
        var btn = root.querySelector('[data-reset]');
        if (!btn) return;
        btn.addEventListener('click', function () {
            var fields = root.querySelectorAll('input[data-default], select[data-default]');
            Array.prototype.forEach.call(fields, function (field) {
                field.value = field.dataset.default;
                field.classList.remove('invalid');
            });
            root.dispatchEvent(new Event('change', { bubbles: true }));
        });
    }
}());
