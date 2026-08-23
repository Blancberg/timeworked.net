/* ==========================================================================
   TimeWorked — site chrome
   Theme toggle, footer year, service-worker registration, storage warning.
   ========================================================================== */
(function () {
    'use strict';

    document.addEventListener('DOMContentLoaded', function () {
        // Theme toggle buttons (the initial theme is applied by an inline
        // script in <head> so there is no flash of the wrong palette).
        TW.setTheme(TW.getTheme(), false);
        var toggles = document.querySelectorAll('[data-theme-toggle]');
        Array.prototype.forEach.call(toggles, function (btn) {
            btn.addEventListener('click', function () { TW.toggleTheme(); });
        });

        // Current year in footers
        var years = document.querySelectorAll('[data-year]');
        Array.prototype.forEach.call(years, function (el) {
            el.textContent = new Date().getFullYear();
        });


        // Dropdown menus built on <details>: close on outside click, on Escape,
        // and after any item inside is activated.
        var menus = document.querySelectorAll('details.menu');
        if (menus.length) {
            document.addEventListener('click', function (e) {
                Array.prototype.forEach.call(menus, function (menu) {
                    if (!menu.open) return;
                    if (!menu.contains(e.target) || e.target.closest('.menu-panel button, .menu-panel a')) {
                        menu.open = false;
                    }
                });
            });
            document.addEventListener('keydown', function (e) {
                if (e.key !== 'Escape') return;
                Array.prototype.forEach.call(menus, function (menu) { menu.open = false; });
            });

            // Opening one dropdown closes the others.
            Array.prototype.forEach.call(menus, function (menu) {
                menu.addEventListener('toggle', function () {
                    if (!menu.open) return;
                    Array.prototype.forEach.call(menus, function (other) {
                        if (other !== menu) other.open = false;
                    });
                });
            });
        }

        if (!TW.storage.available) {
            TW.toast('Private browsing detected — your work will not be saved between visits.', {
                type: 'error',
                duration: 6000
            });
        }
    });

    // Offline support
    if ('serviceWorker' in navigator && location.protocol !== 'file:') {
        window.addEventListener('load', function () {
            navigator.serviceWorker.register('/sw.js').catch(function () { /* offline is optional */ });
        });
    }
}());
