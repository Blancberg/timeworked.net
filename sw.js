/* TimeWorked service worker — offline support.
   Static assets are cached on install; pages use stale-while-revalidate so a
   deploy is picked up on the next visit without ever blocking on the network. */

var VERSION = 'tw-v3';
var CORE = [
    '/',
    '/index.html',
    '/time-card-calculator.html',
    '/hours-calculator.html',
    '/overtime-calculator.html',
    '/hourly-to-salary-calculator.html',
    '/pto-accrual-calculator.html',
    '/time-duration-calculator.html',
    '/military-time-converter.html',
    '/decimal-hours-chart.html',
    '/timesheet-templates.html',
    '/guides/',
    '/guides/overtime-laws-by-state.html',
    '/guides/regular-rate-of-pay.html',
    '/guides/timesheet-rounding-rules.html',
    '/guides/meal-and-rest-break-laws.html',
    '/guides/pay-periods-explained.html',
    '/guides/work-hours-in-a-year.html',
    '/guides/no-tax-on-overtime.html',
    '/guides/how-to-fill-out-a-timesheet.html',
    '/guides/timesheet-glossary.html',
    '/privacy.html',
    '/legal.html',
    '/contact.html',
    '/assets/css/base.css',
    '/assets/css/app.css',
    '/assets/css/tools.css',
    '/assets/js/core.js',
    '/assets/js/site.js',
    '/assets/js/timesheet.js',
    '/assets/js/calculators.js',
    '/assets/img/favicon.svg',
    '/manifest.webmanifest'
];

self.addEventListener('install', function (event) {
    event.waitUntil(
        caches.open(VERSION).then(function (cache) {
            // addAll is all-or-nothing; cache each entry so one 404 cannot
            // abort the whole install.
            return Promise.all(CORE.map(function (url) {
                return cache.add(url).catch(function () { return null; });
            }));
        }).then(function () { return self.skipWaiting(); })
    );
});

self.addEventListener('activate', function (event) {
    event.waitUntil(
        caches.keys().then(function (keys) {
            return Promise.all(keys.map(function (key) {
                return key === VERSION ? null : caches.delete(key);
            }));
        }).then(function () { return self.clients.claim(); })
    );
});

self.addEventListener('fetch', function (event) {
    var request = event.request;
    if (request.method !== 'GET') return;

    var url = new URL(request.url);
    if (url.origin !== self.location.origin) return; // analytics, fonts, ads

    event.respondWith(
        caches.open(VERSION).then(function (cache) {
            return cache.match(request).then(function (cached) {
                var network = fetch(request).then(function (response) {
                    if (response && response.status === 200 && response.type === 'basic') {
                        cache.put(request, response.clone());
                    }
                    return response;
                }).catch(function () {
                    return cached || cache.match('/index.html');
                });
                return cached || network;
            });
        })
    );
});
