// Service Worker — Keuangan App
// Strategi: cache-first untuk app shell (HTML/CSS/JS/ikon), supaya aplikasi tetap bisa
// dibuka & installable secara offline. Panggilan API ke Apps Script SELALU lewat jaringan
// (data keuangan harus selalu terbaru) — kalau offline, panggilan API akan gagal dan
// ditangani oleh app.js (toast error), bukan oleh service worker ini.

const CACHE_NAME = 'duitku-app-shell-v2';
const APP_SHELL = [
  './',
  './index.html',
  './style.css',
  './config.js',
  './api.js',
  './app.js',
  './manifest.json',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-192-maskable.png',
  './icons/icon-512-maskable.png',
  './icons/apple-touch-icon.png',
  './icons/favicon-32.png',
  './splash/splash-750x1334.png',
  './splash/splash-1170x2532.png',
  './splash/splash-1242x2688.png',
  './splash/splash-1284x2778.png'
];

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then(cache => cache.addAll(APP_SHELL))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys().then(names =>
      Promise.all(names.filter(n => n !== CACHE_NAME).map(n => caches.delete(n)))
    ).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', event => {
  const url = new URL(event.request.url);

  // Jangan cache/intercept panggilan ke Apps Script API — selalu network.
  if (url.hostname.includes('script.google.com') || url.hostname.includes('googleusercontent.com')) {
    return; // biarkan browser handle langsung (network)
  }

  // Untuk asset sendiri (same-origin): cache-first, fallback network, lalu simpan ke cache.
  if (url.origin === self.location.origin) {
    event.respondWith(
      caches.match(event.request).then(cached => {
        if (cached) return cached;
        return fetch(event.request).then(res => {
          const clone = res.clone();
          caches.open(CACHE_NAME).then(cache => cache.put(event.request, clone));
          return res;
        }).catch(() => {
          // Navigasi offline tanpa cache -> fallback ke index.html (app shell)
          if (event.request.mode === 'navigate') return caches.match('./index.html');
        });
      })
    );
  }
  // Request ke domain lain (CDN html5-qrcode, API kurs/emas dll bila dipanggil client-side)
  // dibiarkan lewat jaringan seperti biasa.
});
