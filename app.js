// ============ STATE ============
  let CATEGORIES = [];
  let ALL_TRANSAKSI = [];
  let ALL_HUTANG = [];
  let trxFilter = 'Semua';
  let debtFilter = 'Saya Hutang';
  let formTipe = 'Pemasukan';
  let debtFormArah = 'Saya Hutang';
  let strukBase64 = null, strukFilename = null, strukMime = null;
  let currentDebtId = null;
  let reportDate = new Date();
  const KATEGORI_COLOR = {};
  let pinEntry = '';
  let editingCategory = null;
  let html5QrInstance = null;

  // ============ UTIL ============
  function rupiah(n) {
    n = Number(n) || 0;
    return 'Rp ' + n.toLocaleString('id-ID', { maximumFractionDigits: 0 });
  }
  function showToast(msg) {
    const t = document.getElementById('toast');
    t.textContent = msg;
    t.classList.add('show');
    setTimeout(() => t.classList.remove('show'), 2400);
  }
  function showLoading(v) {
    document.getElementById('loadingOverlay').classList.toggle('hidden', !v);
  }
  function todayStr() {
    const d = new Date();
    return d.toISOString().slice(0, 10);
  }
  function fmtDateID(str) {
    const d = new Date(str);
    return d.toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' });
  }
  function initials(name) {
    return (name || '?').split(' ').map(w => w[0]).slice(0, 2).join('').toUpperCase();
  }

  // ============ NAVIGATION ============
  function goScreen(name) {
    document.querySelectorAll('.screen').forEach(s => s.classList.remove('active'));
    document.getElementById('screen-' + name).classList.add('active');
    document.querySelectorAll('.nav-item').forEach(n => n.classList.remove('active'));
    const navMap = { beranda: 'beranda', transaksi: 'transaksi', planning: 'planning', profile: 'profile' };
    if (navMap[name]) {
      document.querySelector('.nav-item[data-nav="' + navMap[name] + '"]').classList.add('active');
    }
    if (name === 'tambah') resetTambahForm();
    if (name === 'tambah-hutang') resetDebtForm();
    if (name === 'transaksi') renderTransaksiList();
    if (name === 'hutang') renderDebtList();
    if (name === 'laporan') loadReport();
    if (name === 'pengaturan') renderCategoryManageList();
    if (name === 'profile') loadProfileScreen();
    if (name === 'dashboard') loadDashboardOverview();
    if (name === 'planning') loadPlanningScreen();
    window.scrollTo(0, 0);
  }

  // ============ INIT ============
  window.addEventListener('DOMContentLoaded', () => {
    document.getElementById('inpTanggal').value = todayStr();
    document.getElementById('inpTanggalPinjam').value = todayStr();
    registerServiceWorker();
    requestFullscreenIfPossible();
    const splashStart = Date.now();
    const minSplashMs = 900;
    const finishSplash = () => {
      const wait = Math.max(0, minSplashMs - (Date.now() - splashStart));
      setTimeout(() => {
        const splash = document.getElementById('appSplash');
        if (splash) splash.classList.add('fade-out');
      }, wait);
    };
    if (!checkConfig()) { finishSplash(); return; }
    initLockScreen();
    finishSplash();
  });

  // Fullscreen API sebagai tambahan display:"fullscreen" di manifest — berguna kalau
  // browser membuka lewat standalone dulu tapi belum benar-benar fullscreen (immersive).
  // Aman dipanggil kapan saja: browser yang tidak mendukung akan mengabaikannya begitu saja.
  function requestFullscreenIfPossible() {
    const isStandalone = window.matchMedia('(display-mode: standalone)').matches ||
      window.matchMedia('(display-mode: fullscreen)').matches || window.navigator.standalone;
    if (!isStandalone) return;
    const el = document.documentElement;
    const req = el.requestFullscreen || el.webkitRequestFullscreen || el.msRequestFullscreen;
    if (req) { try { req.call(el); } catch (e) {} }
  }

  function startApp() {
    document.getElementById('appRoot').classList.remove('hidden');
    loadCategories();
    loadDashboard();
    loadLiveAssistance();
    google.script.run.withSuccessHandler(v => {
      document.getElementById('toggleBiometric').checked = v;
    }).getBiometricEnabled();
  }

  // ============ PIN LOCK ============
  function initLockScreen() {
    document.querySelectorAll('.key[data-k]').forEach(k => {
      k.addEventListener('click', () => pinPress(k.dataset.k));
    });
    document.getElementById('btnDel').addEventListener('click', pinBackspace);
    document.getElementById('btnBiometric').addEventListener('click', tryBiometricUnlock);
    // Coba unlock sidik jari otomatis kalau sudah aktif & didukung browser
    google.script.run.withSuccessHandler(enabled => {
      if (enabled) tryBiometricUnlock(true);
    }).getBiometricEnabled();
  }

  function pinPress(digit) {
    if (pinEntry.length >= 6) return;
    pinEntry += digit;
    updatePinDots();
    if (pinEntry.length === 6) checkPinEntry();
  }

  function pinBackspace() {
    pinEntry = pinEntry.slice(0, -1);
    updatePinDots();
  }

  function updatePinDots() {
    document.querySelectorAll('.pin-dot').forEach((d, i) => {
      d.classList.toggle('filled', i < pinEntry.length);
      d.classList.remove('error');
    });
  }

  function checkPinEntry() {
    google.script.run.withSuccessHandler(res => {
      if (res.valid) {
        unlockApp();
      } else {
        document.querySelectorAll('.pin-dot').forEach(d => d.classList.add('error'));
        document.getElementById('lockSub').textContent = 'PIN salah, coba lagi';
        setTimeout(() => { pinEntry = ''; updatePinDots(); }, 400);
      }
    }).withFailureHandler(() => {
      pinEntry = ''; updatePinDots();
      showToast('Gagal memeriksa PIN');
    }).verifyPin(pinEntry);
  }

  function unlockApp() {
    document.getElementById('lockScreen').style.display = 'none';
    startApp();
  }

  // ============ BIOMETRIK (WebAuthn best-effort) ============
  // Catatan: Apps Script menyajikan app dalam iframe sandbox, WebAuthn/sidik jari
  // mensyaratkan top-level browsing context di banyak browser sehingga tidak selalu
  // tersedia di sini. Jika gagal, aplikasi otomatis fallback ke PIN — tidak memblokir user.
  function isWebAuthnSupported() {
    return window.PublicKeyCredential !== undefined;
  }

  function tryBiometricUnlock(silent) {
    if (!isWebAuthnSupported()) {
      if (!silent) showToast('Sidik jari tidak didukung di browser/perangkat ini, gunakan PIN');
      return;
    }
    PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable().then(available => {
      if (!available) {
        if (!silent) showToast('Sensor sidik jari tidak terdeteksi, gunakan PIN');
        return;
      }
      navigator.credentials.get({
        publicKey: {
          challenge: new Uint8Array(32),
          userVerification: 'required',
          timeout: 15000
        }
      }).then(() => {
        unlockApp();
      }).catch(() => {
        if (!silent) showToast('Verifikasi sidik jari gagal/dibatalkan, gunakan PIN');
      });
    }).catch(() => {
      if (!silent) showToast('Sidik jari tidak tersedia di konteks ini, gunakan PIN');
    });
  }

  function toggleBiometric() {
    const on = document.getElementById('toggleBiometric').checked;
    if (on && !isWebAuthnSupported()) {
      showToast('Perangkat/browser ini tidak mendukung sidik jari');
      document.getElementById('toggleBiometric').checked = false;
      return;
    }
    google.script.run.withSuccessHandler(() => {
      showToast(on ? 'Login sidik jari diaktifkan' : 'Login sidik jari dimatikan');
    }).withFailureHandler(onError).setBiometricEnabled(on);
  }

  // ============ UBAH PIN ============
  function openChangePin() {
    document.getElementById('oldPinInput').value = '';
    document.getElementById('newPinInput').value = '';
    document.getElementById('confirmPinInput').value = '';
    document.getElementById('pinModal').classList.remove('hidden');
  }
  function closeChangePin() {
    document.getElementById('pinModal').classList.add('hidden');
  }
  function submitChangePin() {
    const oldPin = document.getElementById('oldPinInput').value;
    const newPin = document.getElementById('newPinInput').value;
    const confirmPin = document.getElementById('confirmPinInput').value;
    if (!/^\d{6}$/.test(newPin)) { showToast('PIN baru harus 6 digit angka'); return; }
    if (newPin !== confirmPin) { showToast('Konfirmasi PIN tidak cocok'); return; }
    showLoading(true);
    google.script.run.withSuccessHandler(res => {
      showLoading(false);
      if (res.success) {
        showToast('PIN berhasil diubah');
        closeChangePin();
      } else {
        showToast(res.error || 'Gagal mengubah PIN');
      }
    }).withFailureHandler(onError).changePin(oldPin, newPin);
  }

  function loadCategories(cb) {
    google.script.run.withSuccessHandler(cats => {
      CATEGORIES = cats;
      cats.forEach(c => KATEGORI_COLOR[c.Nama] = c.Warna);
      populateKategoriSelect();
      if (cb) cb();
    }).getCategories();
  }

  function populateKategoriSelect() {
    const sel = document.getElementById('inpKategori');
    sel.innerHTML = '';
    CATEGORIES.filter(c => c.Tipe === formTipe).forEach(c => {
      const opt = document.createElement('option');
      opt.value = c.Nama;
      opt.textContent = c.Icon + ' ' + c.Nama;
      sel.appendChild(opt);
    });
  }

  // ============ KELOLA KATEGORI ============
  function renderCategoryManageList() {
    const wrap = document.getElementById('categoryManageList');
    if (!CATEGORIES.length) { wrap.innerHTML = '<div class="empty-state">Belum ada kategori</div>'; return; }
    wrap.innerHTML = CATEGORIES.map(c => `
      <div class="cat-manage-item">
        <div class="cat-icon-badge" style="background:${c.Warna}22">${c.Icon}</div>
        <div>
          <div class="cat-manage-name">${escapeHtml(c.Nama)}</div>
          <div class="cat-manage-type">${c.Tipe}</div>
        </div>
        <div class="cat-actions" style="margin-left:auto">
          <span onclick="openEditCategory('${escapeHtml(c.Nama)}')">✏️</span>
          <span onclick="removeCategory('${escapeHtml(c.Nama)}')">🗑️</span>
        </div>
      </div>`).join('');
  }

  function setCatTipe(tipe) {
    document.getElementById('catTipePemasukan').classList.toggle('active', tipe === 'Pemasukan');
    document.getElementById('catTipePengeluaran').classList.toggle('active', tipe === 'Pengeluaran');
  }

  function openAddCategory() {
    editingCategory = null;
    document.getElementById('categoryModalTitle').textContent = 'Tambah Kategori';
    document.getElementById('catNama').value = '';
    document.getElementById('catIcon').value = '';
    document.getElementById('catWarna').value = '#1B7A3D';
    setCatTipe('Pengeluaran');
    document.getElementById('categoryModal').classList.remove('hidden');
  }

  function openEditCategory(nama) {
    const c = CATEGORIES.find(x => x.Nama === nama);
    if (!c) return;
    editingCategory = nama;
    document.getElementById('categoryModalTitle').textContent = 'Edit Kategori';
    document.getElementById('catNama').value = c.Nama;
    document.getElementById('catIcon').value = c.Icon;
    document.getElementById('catWarna').value = c.Warna || '#1B7A3D';
    setCatTipe(c.Tipe);
    document.getElementById('categoryModal').classList.remove('hidden');
  }

  function closeCategoryModal() {
    document.getElementById('categoryModal').classList.add('hidden');
  }

  function saveCategory() {
    const nama = document.getElementById('catNama').value.trim();
    const icon = document.getElementById('catIcon').value.trim() || '📌';
    const warna = document.getElementById('catWarna').value;
    const tipe = document.getElementById('catTipePemasukan').classList.contains('active') ? 'Pemasukan' : 'Pengeluaran';
    if (!nama) { showToast('Isi nama kategori'); return; }
    const payload = { nama, tipe, icon, warna };
    showLoading(true);
    const done = res => {
      showLoading(false);
      if (res.success) {
        showToast('Kategori tersimpan');
        closeCategoryModal();
        loadCategories(renderCategoryManageList);
      } else {
        showToast(res.error || 'Gagal menyimpan kategori');
      }
    };
    if (editingCategory) {
      google.script.run.withSuccessHandler(done).withFailureHandler(onError).updateCategory(editingCategory, payload);
    } else {
      google.script.run.withSuccessHandler(done).withFailureHandler(onError).addCategory(payload);
    }
  }

  function removeCategory(nama) {
    if (!confirm('Hapus kategori "' + nama + '"?')) return;
    showLoading(true);
    google.script.run.withSuccessHandler(() => {
      showLoading(false);
      showToast('Kategori dihapus');
      loadCategories(renderCategoryManageList);
    }).withFailureHandler(onError).deleteCategory(nama);
  }

  // ============ SCAN BARCODE ============
  function openScanner() {
    if (typeof Html5Qrcode === 'undefined') {
      showToast('Fitur scanner belum siap, coba lagi sebentar');
      return;
    }
    document.getElementById('scannerModal').classList.remove('hidden');
    html5QrInstance = new Html5Qrcode('scannerReader');
    html5QrInstance.start(
      { facingMode: 'environment' },
      { fps: 10, qrbox: { width: 240, height: 160 } },
      onBarcodeScanned,
      () => {}
    ).catch(() => {
      showToast('Tidak bisa akses kamera — periksa izin kamera browser');
      closeScanner();
    });
  }

  function closeScanner() {
    document.getElementById('scannerModal').classList.add('hidden');
    if (html5QrInstance) {
      html5QrInstance.stop().then(() => html5QrInstance.clear()).catch(() => {});
      html5QrInstance = null;
    }
  }

  function onBarcodeScanned(code) {
    closeScanner();
    showToast('Barcode terdeteksi: ' + code);
    const catatanEl = document.getElementById('inpCatatan');
    catatanEl.value = code;
    google.script.run.withSuccessHandler(res => {
      if (res.found) catatanEl.value = res.name;
    }).lookupBarcode(code);
  }

  // ============ DASHBOARD ============
  function loadDashboard() {
    showLoading(true);
    google.script.run.withSuccessHandler(data => {
      showLoading(false);
      document.getElementById('saldoTotal').textContent = rupiah(data.saldoTotal);
      document.getElementById('pemasukanBulanIni').textContent = rupiah(data.pemasukanBulanIni);
      document.getElementById('pengeluaranBulanIni').textContent = rupiah(data.pengeluaranBulanIni);
      document.getElementById('bulanChip').textContent = new Date().toLocaleDateString('id-ID', { month: 'long', year: 'numeric' });
      drawDonut('chartRingkasan', 'legendRingkasan', data.kategoriBreakdown);
      renderQuote(data.quote);
      renderTerbaru(data.transaksiTerbaru);
      renderDebtSummaryCard(data.debtSummary);
    }).withFailureHandler(onError).getDashboardData();
  }

  function renderTerbaru(list) {
    const wrap = document.getElementById('listTerbaru');
    if (!list || list.length === 0) {
      wrap.innerHTML = '<div class="empty-state">Belum ada transaksi</div>';
      return;
    }
    wrap.innerHTML = list.map(trxItemHTML).join('');
  }

  function trxItemHTML(t) {
    const income = t.tipe === 'Pemasukan';
    const icon = (CATEGORIES.find(c => c.Nama === t.kategori) || {}).Icon || (income ? '💰' : '🧾');
    const bg = income ? '#DCF5E3' : '#FDECEC';
    return `<div class="trx-item">
      <div class="trx-icon" style="background:${bg}">${icon}</div>
      <div class="trx-mid">
        <div class="trx-name">${escapeHtml(t.catatan || t.kategori)}</div>
        <div class="trx-sub">${fmtDateID(t.tanggal)}</div>
      </div>
      <div class="trx-amt ${income ? 'income' : 'expense'}">${income ? '+' : '-'} ${rupiah(t.jumlah)}</div>
    </div>`;
  }

  function escapeHtml(s) {
    return (s || '').toString().replace(/[&<>"']/g, m => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
  }

  function renderQuote(q) {
    document.getElementById('quoteText').textContent = q.quote || '';
    document.getElementById('quoteAuthor').textContent = q.author ? '— ' + q.author : '';
  }
  function loadQuote() {
    document.getElementById('quoteText').textContent = 'Memuat...';
    google.script.run.withSuccessHandler(renderQuote).getRandomQuote();
  }

  function renderDebtSummaryCard(s) {
    // used only on hutang screen elsewhere; keep summary cached
    window._debtSummary = s;
  }

  // ============ DONUT CHART (canvas, no external lib) ============
  function drawDonut(canvasId, legendId, breakdownObj) {
    const canvas = document.getElementById(canvasId);
    const ctx = canvas.getContext('2d');
    const w = canvas.width, h = canvas.height;
    ctx.clearRect(0, 0, w, h);
    const entries = Object.entries(breakdownObj || {});
    const total = entries.reduce((s, [, v]) => s + v, 0);
    const cx = w / 2, cy = h / 2, rOuter = Math.min(w, h) / 2 - 4, rInner = rOuter * 0.6;
    const legend = document.getElementById(legendId);
    legend.innerHTML = '';

    if (total === 0) {
      ctx.beginPath();
      ctx.arc(cx, cy, rOuter, 0, Math.PI * 2);
      ctx.fillStyle = '#EEF1EF';
      ctx.fill();
      ctx.font = 'bold 12px sans-serif';
      ctx.fillStyle = '#9E9E9E';
      ctx.textAlign = 'center';
      ctx.fillText('Belum ada', cx, cy);
      legend.innerHTML = '<div class="legend-item">Belum ada data pengeluaran</div>';
      return;
    }

    let start = -Math.PI / 2;
    const palette = ['#1E88E5', '#E53935', '#FDD835', '#FB8C00', '#8E24AA', '#9E9E9E', '#1B7A3D'];
    entries.sort((a, b) => b[1] - a[1]);
    entries.forEach(([name, val], i) => {
      const angle = (val / total) * Math.PI * 2;
      const color = KATEGORI_COLOR[name] || palette[i % palette.length];
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.arc(cx, cy, rOuter, start, start + angle);
      ctx.closePath();
      ctx.fillStyle = color;
      ctx.fill();
      start += angle;

      const pct = Math.round((val / total) * 100);
      const item = document.createElement('div');
      item.className = 'legend-item';
      item.innerHTML = `<span class="dotname"><span class="legend-dot" style="background:${color}"></span>${escapeHtml(name)}</span><b>${pct}%</b>`;
      legend.appendChild(item);
    });
    // punch hole
    ctx.beginPath();
    ctx.arc(cx, cy, rInner, 0, Math.PI * 2);
    ctx.fillStyle = '#FFFFFF';
    ctx.fill();
    ctx.font = 'bold 11px sans-serif';
    ctx.fillStyle = '#1A1F1C';
    ctx.textAlign = 'center';
    ctx.fillText('Rp', cx, cy - 4);
    ctx.font = '9px sans-serif';
    ctx.fillStyle = '#6B756F';
    ctx.fillText(total >= 1000000 ? (Math.round(total / 1000000 * 10) / 10) + 'jt' : Math.round(total / 1000) + 'rb', cx, cy + 9);
  }

  function onError(err) {
    showLoading(false);
    showToast('Error: ' + (err.message || err));
  }

  // ============ TRANSAKSI LIST ============
  function setTrxFilter(tipe, el) {
    trxFilter = tipe;
    document.querySelectorAll('#screen-transaksi .tab').forEach(t => t.classList.remove('active'));
    el.classList.add('active');
    renderTransaksiList();
  }

  function renderTransaksiList() {
    showLoading(true);
    google.script.run.withSuccessHandler(list => {
      showLoading(false);
      ALL_TRANSAKSI = list;
      const search = (document.getElementById('searchBox').value || '').toLowerCase();
      let filtered = list;
      if (trxFilter !== 'Semua') filtered = filtered.filter(t => t.tipe === trxFilter);
      if (search) filtered = filtered.filter(t =>
        (t.catatan || '').toLowerCase().includes(search) || (t.kategori || '').toLowerCase().includes(search));

      const wrap = document.getElementById('transaksiListWrap');
      if (filtered.length === 0) {
        wrap.innerHTML = '<div class="empty-state">Tidak ada transaksi</div>';
        return;
      }
      // group by date label (Hari Ini / Kemarin / tanggal)
      let html = '';
      let lastLabel = null;
      filtered.forEach(t => {
        const label = dateGroupLabel(t.tanggal);
        if (label !== lastLabel) {
          html += `<div class="date-sep">${label}</div>`;
          lastLabel = label;
        }
        html += trxItemHTML(t);
      });
      wrap.innerHTML = html;
    }).withFailureHandler(onError).getTransactions(trxFilter);
  }

  function dateGroupLabel(dateStr) {
    const d = new Date(dateStr);
    const today = new Date(); today.setHours(0, 0, 0, 0);
    const yest = new Date(today); yest.setDate(yest.getDate() - 1);
    const dd = new Date(d); dd.setHours(0, 0, 0, 0);
    if (dd.getTime() === today.getTime()) return 'Hari Ini';
    if (dd.getTime() === yest.getTime()) return 'Kemarin';
    return fmtDateID(dateStr);
  }

  // ============ TAMBAH TRANSAKSI ============
  function resetTambahForm() {
    formTipe = 'Pemasukan';
    document.getElementById('segPemasukan').classList.add('active');
    document.getElementById('segPengeluaran').classList.remove('active');
    document.getElementById('inpJumlah').value = '';
    document.getElementById('inpTanggal').value = todayStr();
    document.getElementById('inpCatatan').value = '';
    document.getElementById('uploadPreviewWrap').innerHTML = '📷 Ketuk untuk upload foto struk';
    strukBase64 = null; strukFilename = null; strukMime = null;
    populateKategoriSelect();
  }

  function setFormTipe(tipe) {
    formTipe = tipe;
    document.getElementById('segPemasukan').classList.toggle('active', tipe === 'Pemasukan');
    document.getElementById('segPengeluaran').classList.toggle('active', tipe === 'Pengeluaran');
    populateKategoriSelect();
  }

  function handleStrukUpload(e) {
    const file = e.target.files[0];
    if (!file) return;
    strukFilename = file.name;
    strukMime = file.type;
    const reader = new FileReader();
    reader.onload = evt => {
      strukBase64 = evt.target.result;
      document.getElementById('uploadPreviewWrap').innerHTML = `<img src="${strukBase64}">`;
    };
    reader.readAsDataURL(file);
  }

  function submitTransaksi() {
    const jumlah = document.getElementById('inpJumlah').value;
    if (!jumlah || Number(jumlah) <= 0) { showToast('Isi jumlah transaksi'); return; }
    const payload = {
      tipe: formTipe,
      kategori: document.getElementById('inpKategori').value,
      jumlah: jumlah,
      tanggal: document.getElementById('inpTanggal').value,
      catatan: document.getElementById('inpCatatan').value,
      strukBase64: strukBase64, strukFilename: strukFilename, strukMime: strukMime
    };
    showLoading(true);
    google.script.run.withSuccessHandler(() => {
      showLoading(false);
      showToast('Transaksi tersimpan');
      goScreen('beranda');
      loadDashboard();
    }).withFailureHandler(onError).addTransaction(payload);
  }

  // ============ HUTANG ============
  function setDebtFilter(arah, el) {
    debtFilter = arah;
    document.querySelectorAll('#screen-hutang .tab-light').forEach(t => t.classList.remove('active'));
    el.classList.add('active');
    renderDebtList();
  }

  function renderDebtList() {
    showLoading(true);
    google.script.run.withSuccessHandler(summary => {
      const label = debtFilter === 'Saya Hutang' ? 'Total Hutang Saya' : 'Total Piutang Saya';
      document.getElementById('totalHutangLabel').textContent = label;
      const total = debtFilter === 'Saya Hutang' ? summary.totalSayaHutang : summary.totalOrangHutang;
      const jumlah = debtFilter === 'Saya Hutang' ? summary.jumlahOrangSaya : summary.jumlahOrangLain;
      document.getElementById('totalHutangValue').textContent = rupiah(total);
      document.getElementById('jumlahOrangHutang').textContent = jumlah + ' Orang';
    }).getDebtSummary();

    google.script.run.withSuccessHandler(list => {
      showLoading(false);
      ALL_HUTANG = list;
      const wrap = document.getElementById('listHutang');
      if (list.length === 0) { wrap.innerHTML = '<div class="empty-state">Belum ada data hutang</div>'; return; }
      wrap.innerHTML = list.map(debtItemHTML).join('');
    }).withFailureHandler(onError).getDebts(debtFilter);
  }

  function debtItemHTML(d) {
    const badgeClass = d.status === 'Lunas' ? 'lunas' : 'belum';
    return `<div class="debt-item" onclick="openDebtDetail('${d.id}')">
      <div class="debt-avatar">${initials(d.nama)}</div>
      <div class="trx-mid">
        <div class="debt-name">${escapeHtml(d.nama)}</div>
        <div class="debt-loan-date">Meminjam pada ${fmtDateID(d.tanggalPinjam)}</div>
      </div>
      <div class="debt-right">
        <div class="debt-amount">${rupiah(d.sisa)}</div>
        <div class="debt-due">Jatuh Tempo: ${fmtDateID(d.jatuhTempo)}</div>
        <div class="badge ${badgeClass}">${d.status === 'Lunas' ? '✓ Lunas' : 'Belum Lunas'}</div>
      </div>
    </div>`;
  }

  function openAddDebt() { goScreen('tambah-hutang'); }

  function resetDebtForm() {
    debtFormArah = 'Saya Hutang';
    document.getElementById('segSayaHutang').classList.add('active');
    document.getElementById('segOrangHutang').classList.remove('active');
    document.getElementById('inpNamaHutang').value = '';
    document.getElementById('inpTeleponHutang').value = '';
    document.getElementById('inpJumlahHutang').value = '';
    document.getElementById('inpTanggalPinjam').value = todayStr();
    document.getElementById('inpJatuhTempo').value = '';
    document.getElementById('inpKeteranganHutang').value = '';
  }

  function setDebtFormArah(arah) {
    debtFormArah = arah;
    document.getElementById('segSayaHutang').classList.toggle('active', arah === 'Saya Hutang');
    document.getElementById('segOrangHutang').classList.toggle('active', arah === 'Orang Hutang ke Saya');
  }

  function submitDebt() {
    const nama = document.getElementById('inpNamaHutang').value.trim();
    const jumlah = document.getElementById('inpJumlahHutang').value;
    const jatuhTempo = document.getElementById('inpJatuhTempo').value;
    if (!nama) { showToast('Isi nama'); return; }
    if (!jumlah || Number(jumlah) <= 0) { showToast('Isi jumlah'); return; }
    if (!jatuhTempo) { showToast('Isi jatuh tempo'); return; }
    const payload = {
      arah: debtFormArah,
      nama: nama,
      telepon: document.getElementById('inpTeleponHutang').value,
      jumlah: jumlah,
      tanggalPinjam: document.getElementById('inpTanggalPinjam').value,
      jatuhTempo: jatuhTempo,
      keterangan: document.getElementById('inpKeteranganHutang').value
    };
    showLoading(true);
    google.script.run.withSuccessHandler(() => {
      showLoading(false);
      showToast('Hutang tersimpan');
      goScreen('hutang');
    }).withFailureHandler(onError).addDebt(payload);
  }

  function openDebtDetail(id) {
    currentDebtId = id;
    goScreen('detail-hutang');
    showLoading(true);
    google.script.run.withSuccessHandler(d => {
      showLoading(false);
      renderDebtDetail(d);
    }).withFailureHandler(onError).getDebtDetail(id);
  }

  function renderDebtDetail(d) {
    const wrap = document.getElementById('detailHutangWrap');
    const riwayatHTML = d.riwayat.length
      ? d.riwayat.map(p => `<div class="pay-row"><span>${fmtDateID(p.tanggal)} — Bayar</span><b>${rupiah(p.jumlah)}</b></div>`).join('')
      : '<div class="pay-row"><span>Belum ada pembayaran</span></div>';

    wrap.innerHTML = `
      <div class="detail-avatar-row">
        <div class="detail-avatar">${initials(d.nama)}</div>
        <div>
          <div class="detail-name">${escapeHtml(d.nama)}</div>
          <div class="detail-phone">${escapeHtml(d.telepon || '-')}</div>
        </div>
      </div>
      <div class="card">
        <div class="kv-row"><span>Jumlah Pinjaman</span><b>${rupiah(d.jumlah)}</b></div>
        <div class="kv-row"><span>Tanggal Pinjam</span><b>${fmtDateID(d.tanggalPinjam)}</b></div>
        <div class="kv-row"><span>Jatuh Tempo</span><b>${fmtDateID(d.jatuhTempo)}</b></div>
        <div class="kv-row"><span>Keterangan</span><b>${escapeHtml(d.keterangan || '-')}</b></div>
      </div>
      <div class="card">
        <div class="card-header"><span>Riwayat Pembayaran</span></div>
        ${riwayatHTML}
      </div>
      <div class="sisa-box">
        <span class="lbl">Sisa Hutang</span>
        <span class="val">${rupiah(d.sisa)}</span>
      </div>
      ${d.status === 'Lunas' ? `
        <div class="badge lunas" style="margin-top:14px; text-align:center; width:100%; padding:10px; font-size:13px;">✓ Sudah Lunas</div>
      ` : `
        <div class="action-row">
          <button class="btn-primary" onclick="promptPayment('${d.id}', ${d.sisa})">Catat Pembayaran</button>
          ${d.telepon ? `<button class="btn-secondary" onclick="window.open('https://wa.me/${d.telepon.replace(/^0/,'62').replace(/\\D/g,'')}','_blank')">Hubungi</button>` : ''}
        </div>
        <button class="btn-secondary" onclick="markLunas('${d.id}')">✓ Tandai Lunas</button>
      `}
    `;
  }

  function promptPayment(id, sisa) {
    const val = prompt('Jumlah pembayaran (sisa: ' + rupiah(sisa) + ')', sisa);
    if (val === null) return;
    const amount = Number(val);
    if (!amount || amount <= 0) { showToast('Jumlah tidak valid'); return; }
    showLoading(true);
    google.script.run.withSuccessHandler(() => {
      showLoading(false);
      showToast('Pembayaran tercatat');
      openDebtDetail(id);
    }).withFailureHandler(onError).addPayment(id, amount, '');
  }

  function markLunas(id) {
    if (!confirm('Tandai hutang ini sebagai lunas?')) return;
    showLoading(true);
    google.script.run.withSuccessHandler(() => {
      showLoading(false);
      showToast('Ditandai lunas ✓');
      openDebtDetail(id);
    }).withFailureHandler(onError).markDebtPaid(id);
  }

  function confirmDeleteDebt() {
    showToast('Gunakan "Tandai Lunas" atau edit langsung di Spreadsheet');
  }

  // ============ LAPORAN ============
  let reportTab = 'ringkasan';
  function setReportTab(tab, el) {
    reportTab = tab;
    document.querySelectorAll('#screen-laporan .tab-light').forEach(t => t.classList.remove('active'));
    el.classList.add('active');
    loadReport();
  }

  function loadReport() {
    const label = reportDate.toLocaleDateString('id-ID', { month: 'long', year: 'numeric' });
    document.getElementById('laporanBulanLabel').textContent = label;
    showLoading(true);
    google.script.run.withSuccessHandler(r => {
      showLoading(false);
      document.getElementById('rPemasukan').textContent = rupiah(r.pemasukan);
      document.getElementById('rPengeluaran').textContent = rupiah(r.pengeluaran);
      document.getElementById('rSaldoBersih').textContent = rupiah(r.saldoBersih);
      drawDonut('chartLaporan', 'legendLaporan', r.kategoriBreakdown);
    }).withFailureHandler(onError).getReport(reportDate.getMonth(), reportDate.getFullYear());
  }

  // ============ LIVE ASSISTANCE ============
  function loadLiveAssistance() {
    ['liveKurs', 'liveEmas', 'liveIhsg', 'liveSholat'].forEach(id => document.getElementById(id).textContent = 'Memuat...');
    google.script.run.withSuccessHandler(d => {
      document.getElementById('liveCity').textContent = d.city ? '(' + d.city + ')' : '';
      document.getElementById('liveKurs').textContent = d.kurs ? rupiah(d.kurs.value) : 'Tidak tersedia';
      document.getElementById('liveEmas').textContent = d.emas ? ('$' + d.emas.value.toLocaleString('en-US') + '/oz') : 'Tidak tersedia';
      document.getElementById('liveIhsg').textContent = d.ihsg ? d.ihsg.value.toLocaleString('id-ID') : 'Tidak tersedia';
      if (d.sholat) {
        document.getElementById('liveSholat').innerHTML =
          `Dzuhur ${d.sholat.dzuhur} · Ashar ${d.sholat.ashar} · Maghrib ${d.sholat.maghrib}`;
      } else {
        document.getElementById('liveSholat').textContent = 'Tidak tersedia';
      }
    }).withFailureHandler(() => {
      showToast('Sebagian info realtime gagal dimuat');
    }).getLiveAssistance();
  }

  // ============ PROFILE ============
  function loadProfileScreen() {
    google.script.run.withSuccessHandler(p => {
      document.getElementById('profileName').textContent = p.name;
      document.getElementById('profileLoc').textContent = '📍 ' + p.city + ', ' + p.country;
      document.getElementById('profileAvatar').textContent = initials(p.name);
    }).getProfile();
  }

  function openEditProfile() {
    google.script.run.withSuccessHandler(p => {
      document.getElementById('profileNameInput').value = p.name;
      document.getElementById('profileCityInput').value = p.city;
      document.getElementById('profileCountryInput').value = p.country;
      document.getElementById('profileModal').classList.remove('hidden');
    }).getProfile();
  }
  function closeEditProfile() { document.getElementById('profileModal').classList.add('hidden'); }

  function submitProfile() {
    const payload = {
      name: document.getElementById('profileNameInput').value.trim(),
      city: document.getElementById('profileCityInput').value.trim(),
      country: document.getElementById('profileCountryInput').value.trim()
    };
    if (!payload.name) { showToast('Isi nama'); return; }
    showLoading(true);
    google.script.run.withSuccessHandler(() => {
      showLoading(false);
      showToast('Profil disimpan');
      closeEditProfile();
      loadProfileScreen();
      loadLiveAssistance();
    }).withFailureHandler(onError).updateProfile(payload);
  }

  function lockNow() {
    document.getElementById('appRoot').classList.add('hidden');
    document.getElementById('lockScreen').style.display = 'flex';
    pinEntry = '';
    updatePinDots();
    document.getElementById('lockSub').textContent = 'Masukkan PIN untuk membuka';
  }

  // ============ DASHBOARD OVERVIEW (Profile > Masuk Dashboard) ============
  function loadDashboardOverview() {
    showLoading(true);
    google.script.run.withSuccessHandler(d => {
      showLoading(false);
      document.getElementById('dbSaldo').textContent = rupiah(d.saldoTotal);
      document.getElementById('dbAnggaran').textContent = rupiah(d.totalTerpakaiAnggaran) + ' / ' + rupiah(d.totalAnggaran);
      document.getElementById('dbHutangSaya').textContent = rupiah(d.debtSummary.totalSayaHutang);
      document.getElementById('dbPiutang').textContent = rupiah(d.debtSummary.totalOrangHutang);
      const wrap = document.getElementById('dbSekolahGoals');
      if (!d.sekolahGoals.length) {
        wrap.innerHTML = '<div class="empty-state">Belum ada target pendidikan. Tambah di Planning → Target Tabungan.</div>';
      } else {
        wrap.innerHTML = d.sekolahGoals.map(goalItemHTML).join('');
      }
    }).withFailureHandler(onError).getDashboardOverview();
  }

  // ============ PLANNING ============
  let planningTab = 'anggaran';
  function setPlanningTab(tab, el) {
    planningTab = tab;
    document.querySelectorAll('#screen-planning .tab-light').forEach(t => t.classList.remove('active'));
    el.classList.add('active');
    document.getElementById('planningAnggaranWrap').classList.toggle('hidden', tab !== 'anggaran');
    document.getElementById('planningTargetWrap').classList.toggle('hidden', tab !== 'target');
  }

  function loadPlanningScreen() {
    loadBudgets();
    loadGoals();
  }

  function loadBudgets() {
    const now = new Date();
    showLoading(true);
    google.script.run.withSuccessHandler(list => {
      showLoading(false);
      const wrap = document.getElementById('planningAnggaranWrap');
      if (!list.length) { wrap.innerHTML = '<div class="empty-state">Belum ada anggaran bulan ini. Ketuk + untuk menambah.</div>'; return; }
      wrap.innerHTML = list.map(b => {
        const pct = Math.min(100, Math.round((b.terpakai / b.target) * 100));
        const over = b.terpakai > b.target;
        const icon = (CATEGORIES.find(c => c.Nama === b.kategori) || {}).Icon || '📦';
        return `<div class="budget-item">
          <div class="budget-top"><span>${icon} ${escapeHtml(b.kategori)}</span><span>${pct}%</span></div>
          <div class="budget-bar-track"><div class="budget-bar-fill" style="width:${pct}%; background:${over ? 'var(--red)' : 'var(--green)'}"></div></div>
          <div class="budget-sub"><span>${rupiah(b.terpakai)} terpakai</span><span>${rupiah(b.target)}</span></div>
        </div>`;
      }).join('');
    }).withFailureHandler(onError).getBudgets(now.getMonth(), now.getFullYear());
  }

  function loadGoals() {
    showLoading(true);
    google.script.run.withSuccessHandler(list => {
      showLoading(false);
      const wrap = document.getElementById('planningTargetWrap');
      if (!list.length) { wrap.innerHTML = '<div class="empty-state">Belum ada target tabungan. Ketuk + untuk menambah.</div>'; return; }
      wrap.innerHTML = list.map(goalItemHTML).join('');
    }).withFailureHandler(onError).getGoals();
  }

  function goalItemHTML(g) {
    return `<div class="goal-item">
      <div class="goal-top"><span class="goal-name">🎯 ${escapeHtml(g.nama)}</span><span class="goal-pct">${g.persen}%</span></div>
      <div class="budget-bar-track"><div class="budget-bar-fill" style="width:${g.persen}%; background:var(--green)"></div></div>
      <div class="goal-sub"><span>${rupiah(g.terkumpul)} terkumpul</span><span>Target ${rupiah(g.target)}</span></div>
      <button class="goal-add-btn" onclick="promptGoalContribution('${g.id}')">+ Tambah Tabungan</button>
    </div>`;
  }

  function promptGoalContribution(id) {
    const val = prompt('Jumlah yang ingin ditambahkan ke target ini:', '');
    if (val === null) return;
    const amount = Number(val);
    if (!amount || amount <= 0) { showToast('Jumlah tidak valid'); return; }
    showLoading(true);
    google.script.run.withSuccessHandler(() => {
      showLoading(false);
      showToast('Tabungan ditambahkan');
      loadGoals();
    }).withFailureHandler(onError).addGoalContribution(id, amount);
  }

  function openAddPlanning() {
    if (planningTab === 'anggaran') openBudgetModal(); else openGoalModal();
  }

  function openBudgetModal() {
    const sel = document.getElementById('budgetKategori');
    sel.innerHTML = '';
    CATEGORIES.filter(c => c.Tipe === 'Pengeluaran').forEach(c => {
      const opt = document.createElement('option');
      opt.value = c.Nama; opt.textContent = c.Icon + ' ' + c.Nama;
      sel.appendChild(opt);
    });
    document.getElementById('budgetJumlah').value = '';
    document.getElementById('budgetModal').classList.remove('hidden');
  }
  function closeBudgetModal() { document.getElementById('budgetModal').classList.add('hidden'); }

  function submitBudget() {
    const kategori = document.getElementById('budgetKategori').value;
    const jumlah = document.getElementById('budgetJumlah').value;
    if (!jumlah || Number(jumlah) <= 0) { showToast('Isi jumlah anggaran'); return; }
    const now = new Date();
    showLoading(true);
    google.script.run.withSuccessHandler(res => {
      showLoading(false);
      if (res.success) {
        showToast('Anggaran tersimpan');
        closeBudgetModal();
        loadBudgets();
      } else {
        showToast(res.error || 'Gagal menyimpan');
      }
    }).withFailureHandler(onError).addBudget(kategori, jumlah, now.getMonth(), now.getFullYear());
  }

  function openGoalModal() {
    document.getElementById('goalNama').value = '';
    document.getElementById('goalTarget').value = '';
    document.getElementById('goalTanggal').value = '';
    document.getElementById('goalModal').classList.remove('hidden');
  }
  function closeGoalModal() { document.getElementById('goalModal').classList.add('hidden'); }

  function submitGoal() {
    const nama = document.getElementById('goalNama').value.trim();
    const target = document.getElementById('goalTarget').value;
    const tanggal = document.getElementById('goalTanggal').value;
    if (!nama) { showToast('Isi nama target'); return; }
    if (!target || Number(target) <= 0) { showToast('Isi jumlah target'); return; }
    showLoading(true);
    google.script.run.withSuccessHandler(() => {
      showLoading(false);
      showToast('Target tersimpan');
      closeGoalModal();
      loadGoals();
    }).withFailureHandler(onError).addGoal(nama, target, tanggal, '');
  }

  // ============ PWA ============
  function registerServiceWorker() {
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('./sw.js').catch(err => console.warn('SW gagal register:', err));
    }
  }

  function checkConfig() {
    if (!APPS_SCRIPT_URL || APPS_SCRIPT_URL.indexOf('PASTE_URL') !== -1) {
      document.getElementById('lockScreen').innerHTML =
        '<div style="padding:24px; text-align:center; max-width:320px;">' +
        '<div style="font-size:40px; margin-bottom:10px;">⚙️</div>' +
        '<div style="font-weight:800; font-size:16px; margin-bottom:8px;">Belum Dikonfigurasi</div>' +
        '<div style="font-size:13px; opacity:0.85; line-height:1.5;">Buka file <b>config.js</b> dan isi APPS_SCRIPT_URL dengan URL Web App Apps Script kamu, lalu deploy ulang frontend.</div></div>';
      return false;
    }
    return true;
  }
