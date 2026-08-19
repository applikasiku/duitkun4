# Deploy — Keuangan App (PWA Frontend + Apps Script API Backend)

Arsitektur sekarang dipisah jadi 2 bagian:
1. **Backend** — `Code.gs` (+ sheet `Index/Stylesheet/JavaScript.html` tetap ada tapi opsional, hanya dipakai kalau kamu mau buka Web App-nya langsung). Di-deploy sebagai **Web App**, berfungsi sebagai REST API JSON.
2. **Frontend** — folder ini (`index.html`, `style.css`, `app.js`, `config.js`, `api.js`, `sw.js`, `manifest.json`, `icons/`). Static site murni, di-hosting di **Firebase Hosting** atau **GitHub Pages**, PWA installable 100% dengan offline app-shell caching.

---

## LANGKAH 1 — Deploy Backend (Apps Script)
1. Ikuti `README.md` di folder project Apps Script (Code.gs dkk) seperti biasa: buat Spreadsheet baru → Extensions → Apps Script → paste semua file.
2. Jalankan `setupSheets()` sekali dari editor (Run) untuk membuat semua sheet + default data.
3. Jalankan `generateApiKey()` sekali dari editor (Run) → buka **View → Logs** (atau `Ctrl+Enter`) → copy API key yang muncul.
4. **Deploy → New deployment → Web app**. Execute as: **Me**. Who has access: **Anyone**. Deploy → copy URL (`https://script.google.com/macros/s/XXXXX/exec`).

## LANGKAH 2 — Konfigurasi Frontend
Edit file `config.js` di folder ini:
```js
const APPS_SCRIPT_URL = 'https://script.google.com/macros/s/XXXXX/exec'; // dari langkah 1.4
const API_KEY = 'hasil-generateApiKey-tadi';
```
Tanpa ini diisi, aplikasi akan menampilkan layar "Belum Dikonfigurasi" saat dibuka.

## LANGKAH 3A — Hosting via Firebase Hosting
```bash
npm install -g firebase-tools
firebase login
cd keuangan-frontend        # folder ini
firebase init hosting       # pilih project Firebase kamu, atau buat baru di console.firebase.google.com
# saat ditanya "public directory" -> isi "." (folder saat ini)
# saat ditanya "configure as single-page app" -> Yes
# JANGAN overwrite index.html yang sudah ada
firebase deploy
```
Edit `.firebaserc` dan ganti `GANTI-DENGAN-ID-PROJECT-FIREBASE-ANDA` dengan project ID Firebase kamu (atau biarkan `firebase init` yang mengisi otomatis).

Setelah deploy selesai, kamu dapat URL seperti `https://nama-project.web.app` — buka dari HP, browser akan menawarkan "Add to Home Screen" / "Install App" secara otomatis (installable PWA sungguhan, bukan lagi terbatas iframe Apps Script).

## LANGKAH 3B — Hosting via GitHub Pages (alternatif gratis)
1. Push folder ini ke repo GitHub baru (root repo, atau folder `/docs`).
2. Repo → **Settings → Pages** → Source: pilih branch `main`, folder `/` (root) atau `/docs`.
3. Tunggu beberapa menit → GitHub kasih URL `https://username.github.io/nama-repo/`.
4. Buka URL itu dari HP → install PWA seperti biasa.

**Catatan GitHub Pages**: Service worker (`sw.js`) butuh HTTPS — GitHub Pages sudah HTTPS by default jadi aman. Kalau repo di-serve dari subfolder (`/nama-repo/`), pastikan semua path di `manifest.json`/`sw.js`/`index.html` tetap relatif (`./`) seperti sudah disiapkan di sini — tidak perlu diubah.

---

## Kenapa harus text/plain untuk POST? (Catatan teknis CORS)
`api.js` sengaja mengirim request dengan `Content-Type: text/plain`, bukan `application/json`. Kalau pakai `application/json`, browser akan mengirim **preflight request** (`OPTIONS`) dulu sebelum request sungguhan — dan Apps Script Web App **tidak mendukung method OPTIONS**, jadi request akan gagal total. `text/plain` termasuk kategori "CORS-safelisted", jadi tidak memicu preflight. Di sisi server (`doPost` di Code.gs), body tetap di-parse sebagai JSON seperti biasa — cuma header content-type-nya yang disamarkan.

## Keamanan API Key — batasannya
`API_KEY` di `config.js` mencegah orang random yang tidak tahu key ikut memanggil API kamu. Tapi karena ini frontend statis (semua file bisa dibuka & dibaca lewat "View Source" oleh siapa pun yang tahu URL hosting-nya), **key ini bukan rahasia sungguhan** — siapa pun yang buka `config.js` di browser bisa melihat key-nya. Ini setara dengan proteksi "security through obscurity", cukup untuk mencegah scan/bot acak, **bukan** untuk melindungi dari orang yang sengaja menargetkan aplikasi kamu. Kalau butuh keamanan lebih serius (multi-user sungguhan, dsb), perlu lapisan auth yang lebih kuat (misal Firebase Auth + Cloud Functions sebagai perantara) — di luar cakupan setup ini.

## Update — Rebrand DUITKU, Fullscreen & Splash Screen
- **Nama & ikon**: diganti jadi "DUITKU" (manifest `name`/`short_name`, judul tab, judul lock screen), ikon di-generate dari logo yang kamu upload (`icons/icon-192.png`, `icon-512.png`, + versi maskable dengan safe-zone untuk Android adaptive icon, + `apple-touch-icon.png` untuk iOS).
- **Warna**: tema aplikasi (`style.css`) diganti dari hijau ke biru-emas mengikuti warna logo (`--green` sekarang bernilai biru `#0A3CA0`/`#071B52`, ditambah `--gold #FDC905` untuk aksen seperti titik PIN dan spinner splash).
- **Fullscreen**: `manifest.json` di-set `"display": "fullscreen"` (dengan fallback `display_override: ["fullscreen","standalone","minimal-ui"]` kalau browser tidak mendukung mode fullscreen). Ditambah pemanggilan Fullscreen API di `app.js` sebagai penguat saat app dibuka dari homescreen. **Karena manifest berubah, kamu WAJIB uninstall/hapus ikon lama dari homescreen dan install ulang** — perubahan manifest tidak otomatis ter-apply ke shortcut yang sudah pernah di-install.
- **Splash screen**: dua lapis —
  1. Splash **dalam-app** (`#appSplash` di `index.html` + CSS di `style.css`): logo + nama "DUITKU" + spinner, tampil ~0.9 detik setiap kali app dibuka, jalan di semua platform (Android/iOS/desktop).
  2. Splash **native iOS** (`apple-touch-startup-image` di `<head>`, file di folder `splash/`): dipakai Safari khusus saat app dibuka dari homescreen di iPhone, sebelum halaman sempat render. Sudah disiapkan untuk beberapa ukuran iPhone populer (SE/8, 12/13/14, 11 Pro Max/XS Max, 12/13/14 Pro Max) — device lain akan otomatis fallback ke splash dalam-app di atas.
- **Kenapa sebelumnya ikon muncul huruf "G"**: itu tandanya Chrome menambahkan sebagai *shortcut biasa* (bukan PWA terinstall) karena manifest lama belum lengkap/tervalidasi saat kamu install. Setelah update ini (manifest lebih lengkap + ikon valid), hapus shortcut lama dan **"Add to Home Screen" ulang** — seharusnya sekarang muncul dengan ikon Duitku asli dan terbuka fullscreen tanpa address bar.

## Yang berubah dari versi Apps-Script-only
- PIN, sidik jari, scan barcode, planning, live assistance, semua fitur — **tidak ada yang hilang**, logic-nya sama persis (`app.js` isinya identik dengan `JavaScript.html` sebelumnya, cuma `google.script.run` sekarang "dipalsukan" oleh `api.js` supaya manggil Apps Script lewat `fetch()`).
- Sekarang **benar-benar installable** sebagai PWA (ikon di homescreen, buka fullscreen tanpa address bar) karena tidak lagi di-serve dari iframe sandbox Apps Script.
- Ada **offline app-shell caching** (`sw.js`) — tampilan aplikasi tetap bisa dibuka meski offline, tapi data (transaksi, hutang, dll) tetap butuh koneksi internet karena datanya live dari Google Sheets.
