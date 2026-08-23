/* ==========================================================================
   TimeWorked — shared core
   Time parsing/formatting, rounding, currency, theme, toasts, storage.
   Loaded on every page. Exposes the global `TW`.
   ========================================================================== */
(function (global) {
    'use strict';

    var TW = {};

    /* ------------------------------------------------------------- Time I/O */

    var MINUTES_PER_DAY = 1440;

    /**
     * Parse a loosely-typed time string into minutes past midnight.
     * Accepts: "9", "930", "9:30", "0930", "14:30", "1430", "9a", "9 am",
     *          "9:30p", "9.30pm", "9:30 a.m.", "12am", "noon", "24:00".
     * Returns null when the value cannot be understood.
     */
    TW.parseTime = function (input) {
        if (input === null || input === undefined) return null;
        var str = String(input).trim().toLowerCase();
        if (!str) return null;

        if (str === 'noon' || str === 'midday') return 12 * 60;
        if (str === 'midnight') return 0;

        // Meridiem must appear at the end to count: "9:30 p.m." / "930pm" / "9a"
        var meridiem = null;
        var mer = str.match(/([ap])\.?\s*m?\.?$/);
        if (mer) {
            meridiem = mer[1];
            str = str.slice(0, mer.index);
        }

        // Normalise separators: 9.30 / 9h30 / 9 30 all mean 9:30
        str = str.replace(/[.\s,hH]+/g, ':').replace(/:+$/, '').replace(/^:+/, '');
        if (!str) return null;

        var hours, minutes;

        if (str.indexOf(':') !== -1) {
            var parts = str.split(':');
            if (parts.length > 2) return null;
            if (!/^\d{1,2}$/.test(parts[0])) return null;
            if (parts[1] !== '' && !/^\d{1,2}$/.test(parts[1])) return null;
            hours = parseInt(parts[0], 10);
            minutes = parts[1] === '' ? 0 : parseInt(parts[1], 10);
        } else if (/^\d{1,2}$/.test(str)) {
            hours = parseInt(str, 10);
            minutes = 0;
        } else if (/^\d{3}$/.test(str)) {
            hours = parseInt(str.slice(0, 1), 10);
            minutes = parseInt(str.slice(1), 10);
        } else if (/^\d{4}$/.test(str)) {
            hours = parseInt(str.slice(0, 2), 10);
            minutes = parseInt(str.slice(2), 10);
        } else {
            return null;
        }

        if (isNaN(hours) || isNaN(minutes) || minutes > 59) return null;

        if (meridiem === 'p') {
            if (hours > 12) return null;
            if (hours < 12) hours += 12;
        } else if (meridiem === 'a') {
            if (hours > 12) return null;
            if (hours === 12) hours = 0;
        }

        // 24:00 is a legitimate "end of day" marker.
        if (hours === 24 && minutes === 0) return MINUTES_PER_DAY;
        if (hours > 23) return null;

        return hours * 60 + minutes;
    };

    /** Minutes past midnight -> "HH:MM" (24h). */
    TW.formatTime = function (minutes) {
        if (minutes === null || minutes === undefined || isNaN(minutes)) return '';
        var m = ((Math.round(minutes) % MINUTES_PER_DAY) + MINUTES_PER_DAY) % MINUTES_PER_DAY;
        if (Math.round(minutes) === MINUTES_PER_DAY) return '24:00';
        return pad(Math.floor(m / 60)) + ':' + pad(m % 60);
    };

    /** Minutes past midnight -> "9:30 AM". */
    TW.formatTime12 = function (minutes) {
        if (minutes === null || minutes === undefined || isNaN(minutes)) return '';
        var m = ((Math.round(minutes) % MINUTES_PER_DAY) + MINUTES_PER_DAY) % MINUTES_PER_DAY;
        var h = Math.floor(m / 60);
        var suffix = h >= 12 ? 'PM' : 'AM';
        var h12 = h % 12 === 0 ? 12 : h % 12;
        return h12 + ':' + pad(m % 60) + ' ' + suffix;
    };

    /** Normalise free-form input to canonical "HH:MM", or '' if unparseable. */
    TW.normalizeTime = function (input) {
        var mins = TW.parseTime(input);
        return mins === null ? '' : TW.formatTime(mins);
    };

    /** Duration in minutes -> "8h 30m". */
    TW.formatDuration = function (minutes) {
        var total = Math.round(minutes);
        var sign = total < 0 ? '-' : '';
        total = Math.abs(total);
        var h = Math.floor(total / 60);
        var m = total % 60;
        if (h === 0) return sign + m + 'm';
        if (m === 0) return sign + h + 'h';
        return sign + h + 'h ' + m + 'm';
    };

    /** Duration in minutes -> "08:30" clock-style duration. */
    TW.formatHM = function (minutes) {
        var total = Math.round(Math.abs(minutes));
        return (minutes < 0 ? '-' : '') + pad(Math.floor(total / 60)) + ':' + pad(total % 60);
    };

    /**
     * Elapsed minutes between two times, crossing midnight when end <= start.
     * Returns null if either side is unparseable.
     */
    TW.elapsed = function (start, end) {
        var s = typeof start === 'number' ? start : TW.parseTime(start);
        var e = typeof end === 'number' ? end : TW.parseTime(end);
        if (s === null || e === null) return null;
        var diff = e - s;
        if (diff < 0) diff += MINUTES_PER_DAY;
        return diff;
    };

    /* ------------------------------------------------------------- Rounding */

    /**
     * Round a minute value to an increment.
     * mode: 'nearest' | 'up' | 'down'. An increment of 0 or 1 is a no-op.
     */
    TW.roundMinutes = function (minutes, increment, mode) {
        var inc = Number(increment) || 0;
        if (inc <= 1) return minutes;
        var ratio = minutes / inc;
        var rounded;
        if (mode === 'up') rounded = Math.ceil(ratio);
        else if (mode === 'down') rounded = Math.floor(ratio);
        else rounded = Math.round(ratio);
        return rounded * inc;
    };

    /* ------------------------------------------------------------- Currency */

    TW.CURRENCIES = [
        { code: 'USD', symbol: '$',   label: '$ USD' },
        { code: 'EUR', symbol: '€', label: '€ EUR' },
        { code: 'GBP', symbol: '£', label: '£ GBP' },
        { code: 'JPY', symbol: '¥', label: '¥ JPY' },
        { code: 'INR', symbol: '₹', label: '₹ INR' },
        { code: 'AUD', symbol: 'A$',  label: 'A$ AUD' },
        { code: 'CAD', symbol: 'C$',  label: 'C$ CAD' },
        { code: 'NZD', symbol: 'NZ$', label: 'NZ$ NZD' },
        { code: 'CHF', symbol: 'CHF', label: 'CHF' },
        { code: 'ZAR', symbol: 'R',   label: 'R ZAR' },
        { code: 'SEK', symbol: 'kr',  label: 'kr SEK' },
        { code: 'PHP', symbol: '₱', label: '₱ PHP' }
    ];

    /** Format an amount with a currency symbol, always 2dp. */
    TW.money = function (amount, symbol) {
        var value = Number(amount) || 0;
        var sign = value < 0 ? '-' : '';
        var body = Math.abs(value).toLocaleString(undefined, {
            minimumFractionDigits: 2,
            maximumFractionDigits: 2
        });
        return sign + (symbol || '$') + body;
    };

    /* ----------------------------------------------------------- Local dates */

    /**
     * "YYYY-MM-DD" in LOCAL time. Using toISOString() here would shift the
     * date by a day for any user not on UTC.
     */
    TW.dateKey = function (date) {
        return date.getFullYear() + '-' + pad(date.getMonth() + 1) + '-' + pad(date.getDate());
    };

    /** Parse "YYYY-MM-DD" as a local midnight Date (never UTC). */
    TW.parseDateKey = function (key) {
        var parts = String(key).split('-');
        return new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
    };

    TW.addDays = function (date, days) {
        var d = new Date(date.getTime());
        d.setDate(d.getDate() + days);
        return d;
    };

    /** Monday-start (default) or Sunday-start week containing `date`. */
    TW.weekStart = function (date, startDay) {
        var first = startDay === undefined ? 1 : Number(startDay);
        var d = new Date(date.getFullYear(), date.getMonth(), date.getDate());
        var shift = (d.getDay() - first + 7) % 7;
        d.setDate(d.getDate() - shift);
        return d;
    };

    TW.isWeekend = function (date) {
        var day = date.getDay();
        return day === 0 || day === 6;
    };

    TW.isSameDay = function (a, b) {
        return a.getFullYear() === b.getFullYear()
            && a.getMonth() === b.getMonth()
            && a.getDate() === b.getDate();
    };

    /* -------------------------------------------------------------- Storage */

    TW.storage = {
        available: (function () {
            try {
                var k = '__tw_test__';
                global.localStorage.setItem(k, '1');
                global.localStorage.removeItem(k);
                return true;
            } catch (e) {
                return false;
            }
        })(),
        get: function (key, fallback) {
            if (!this.available) return fallback;
            try {
                var raw = global.localStorage.getItem(key);
                return raw === null ? fallback : JSON.parse(raw);
            } catch (e) {
                return fallback;
            }
        },
        set: function (key, value) {
            if (!this.available) return false;
            try {
                global.localStorage.setItem(key, JSON.stringify(value));
                return true;
            } catch (e) {
                return false;
            }
        },
        remove: function (key) {
            if (!this.available) return;
            try { global.localStorage.removeItem(key); } catch (e) { /* ignore */ }
        }
    };

    /* --------------------------------------------------------------- Toasts */

    var toastStack = null;

    /**
     * Show a transient message. `options.action` renders a button:
     *   TW.toast('Cleared', { action: { label: 'Undo', onClick: fn } })
     */
    TW.toast = function (message, options) {
        options = options || {};
        if (!toastStack) {
            toastStack = document.createElement('div');
            toastStack.className = 'toast-stack';
            toastStack.setAttribute('role', 'status');
            toastStack.setAttribute('aria-live', 'polite');
            document.body.appendChild(toastStack);
        }

        var el = document.createElement('div');
        el.className = 'toast' + (options.type ? ' ' + options.type : '');
        var text = document.createElement('span');
        text.textContent = message;
        el.appendChild(text);

        var timer;
        var dismiss = function () {
            clearTimeout(timer);
            if (el.parentNode) el.parentNode.removeChild(el);
        };

        if (options.action) {
            var btn = document.createElement('button');
            btn.type = 'button';
            btn.textContent = options.action.label;
            btn.addEventListener('click', function () {
                dismiss();
                options.action.onClick();
            });
            el.appendChild(btn);
        }

        toastStack.appendChild(el);
        timer = setTimeout(dismiss, options.duration || (options.action ? 8000 : 3200));
        return dismiss;
    };

    /* ---------------------------------------------------------------- Theme */

    var THEME_KEY = 'timeworked_theme';

    TW.getTheme = function () {
        return document.documentElement.getAttribute('data-theme') || 'dark';
    };

    TW.setTheme = function (theme, persist) {
        document.documentElement.setAttribute('data-theme', theme);
        if (persist !== false) TW.storage.set(THEME_KEY, theme);
        var btns = document.querySelectorAll('[data-theme-toggle]');
        for (var i = 0; i < btns.length; i++) {
            btns[i].setAttribute('aria-label', theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme');
            btns[i].setAttribute('title', theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme');
            var icon = btns[i].querySelector('[data-theme-icon]');
            if (icon) icon.textContent = theme === 'dark' ? '☀️' : '\u{1F319}';
        }
    };

    TW.toggleTheme = function () {
        TW.setTheme(TW.getTheme() === 'dark' ? 'light' : 'dark');
    };

    /* ------------------------------------------------------------- Download */

    TW.download = function (filename, content, mime) {
        var blob = content instanceof Blob
            ? content
            : new Blob([content], { type: (mime || 'text/plain') + ';charset=utf-8;' });
        var url = URL.createObjectURL(blob);
        var link = document.createElement('a');
        link.href = url;
        link.download = filename;
        link.style.display = 'none';
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
    };

    /** Quote a value for CSV. */
    TW.csvCell = function (value) {
        var str = value === null || value === undefined ? '' : String(value);
        return '"' + str.replace(/"/g, '""') + '"';
    };

    /** Minimal RFC4180 CSV parser (handles quotes, embedded commas/newlines). */
    TW.parseCSV = function (text) {
        var rows = [];
        var row = [];
        var field = '';
        var inQuotes = false;
        var i = 0;
        text = String(text).replace(/^﻿/, '');

        while (i < text.length) {
            var ch = text[i];
            if (inQuotes) {
                if (ch === '"') {
                    if (text[i + 1] === '"') { field += '"'; i += 2; continue; }
                    inQuotes = false; i++; continue;
                }
                field += ch; i++; continue;
            }
            if (ch === '"') { inQuotes = true; i++; continue; }
            if (ch === ',') { row.push(field); field = ''; i++; continue; }
            if (ch === '\r') { i++; continue; }
            if (ch === '\n') { row.push(field); rows.push(row); row = []; field = ''; i++; continue; }
            field += ch; i++;
        }
        if (field !== '' || row.length) { row.push(field); rows.push(row); }
        return rows.filter(function (r) { return r.some(function (c) { return c !== ''; }); });
    };

    /* ------------------------------------------------------------- Helpers */

    function pad(n) {
        return (n < 10 ? '0' : '') + n;
    }

    TW.pad = pad;

    TW.clamp = function (value, min, max) {
        return Math.min(max, Math.max(min, value));
    };

    /** Coerce an input value to a non-negative number with a default. */
    TW.num = function (value, fallback) {
        var n = parseFloat(value);
        return isNaN(n) ? (fallback || 0) : n;
    };

    global.TW = TW;
}(window));
