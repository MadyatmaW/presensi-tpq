/**
 * ============================================================================
 * LOGIKA FRONTEND & INTEGRASI SUPABASE - TPQ MASJID AD-DU'A BANDAR LAMPUNG
 * Fitur: Persistent Auth, Geofencing 300M, Realtime Admin Notif, PDF Invoice
 * ============================================================================
 */

// 1. KONFIGURASI KREDENSIAL SUPABASE (Ganti dengan Project URL & Anon Key Anda)
const SUPABASE_URL = 'https://uedunpkmsuhsjipacsga.supabase.co/rest/v1/';
const SUPABASE_ANON_KEY = 'sb_publishable_8Krs9APt9jKu-x766mblOw_NiHfLfJ6';

const isConfigured = SUPABASE_URL !== 'https://YOUR_PROJECT_ID.supabase.co' && SUPABASE_ANON_KEY !== 'YOUR_SUPABASE_ANON_KEY';
const supabaseClient = isConfigured
    ? window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
        auth: {
            persistSession: true,
            autoRefreshToken: true,
            detectSessionInUrl: true
        }
    })
    : null;

// State Global Aplikasi
let currentUser = null;
let currentProfile = null;
let currentRecap = null;
let currentHistory = [];
let allTeachersCache = [];
let appSettings = {
    tpq_lat: -5.382412,
    tpq_lng: 105.274115,
    max_radius_meter: 300,
    tarif_gabung: 20000,
    denda_alpa: 50000,
    jam_pagi_buka: '07:00',
    jam_pagi_telat: '08:01',
    jam_pagi_tutup: '08:16',
    jam_sore_buka: '14:30',
    jam_sore_telat_guru: '16:01',
    jam_sore_telat_admin: '15:01',
    jam_sore_tutup: '16:16',
    jam_malam_buka: '17:55',
    jam_malam_telat: '18:40',
    jam_malam_tutup: '19:00'
};

let latestGps = { lat: null, lng: null, distance: null };
let isAdminPanelActive = false;

// ============================================================================
// INISIALISASI APLIKASI & PERSISTENT SESSION
// ============================================================================
document.addEventListener('DOMContentLoaded', async () => {
    lucide.createIcons();
    startLiveClockWIB();

    const now = new Date();
    const yyyyMm = now.toISOString().slice(0, 7);
    const yyyyMmDd = now.toISOString().slice(0, 10);

    document.getElementById('guru-filter-bulan').value = yyyyMm;
    document.getElementById('adm-rekap-bulan').value = yyyyMm;
    document.getElementById('adm-filter-tanggal').value = yyyyMmDd;

    if (!isConfigured) {
        // Aktifkan Banner Simulasi Pratinjau jika kredensial Supabase belum diisi
        document.getElementById('demo-mode-banner').classList.remove('hidden');
        document.getElementById('demo-quick-login').classList.remove('hidden');

        // Cek apakah sesi demo tersimpan di localStorage agar tetap 1x login
        const savedDemoRole = localStorage.getItem('tpq_demo_role');
        if (savedDemoRole) {
            loginDemoRole(savedDemoRole);
        }
        return;
    }

    // Cek sesi persisten Supabase Auth (Sekali login untuk seterusnya)
    const { data: { session } } = await supabaseClient.auth.getSession();
    if (session && session.user) {
        currentUser = session.user;
        await bootstrapAuthenticatedUser();
    }
});

// Jam Digital Real-Time WIB
function startLiveClockWIB() {
    const updateClock = () => {
        const now = new Date();
        const timeStr = now.toLocaleTimeString('id-ID', {
            timeZone: 'Asia/Jakarta',
            hour12: false,
            hour: '2-digit',
            minute: '2-digit',
            second: '2-digit'
        });
        const dateStr = now.toLocaleDateString('id-ID', {
            timeZone: 'Asia/Jakarta',
            weekday: 'long',
            day: 'numeric',
            month: 'short',
            year: 'numeric'
        });
        const clockEl = document.getElementById('live-clock');
        const dateEl = document.getElementById('live-date');
        if (clockEl) clockEl.textContent = timeStr + ' WIB';
        if (dateEl) dateEl.textContent = dateStr;
    };
    updateClock();
    setInterval(updateClock, 1000);
}

// Toast Notification Modern (Pengganti alert())
function showToast(message, type = 'info') {
    const container = document.getElementById('toast-container');
    const colors = {
        success: 'bg-emerald-600 text-white',
        error: 'bg-rose-600 text-white',
        warning: 'bg-amber-500 text-slate-950',
        info: 'bg-slate-900 text-white'
    };
    const toast = document.createElement('div');
    toast.className = 'toast-enter pointer-events-auto px-4 py-3 rounded-2xl shadow-xl text-xs font-bold flex items-center justify-between gap-3 mb-2 ' + (colors[type] || colors.info);
    toast.innerHTML = '<span>' + message + '</span><button onclick="this.parentElement.remove()" class="opacity-80 hover:opacity-100">✕</button>';
    container.appendChild(toast);
    setTimeout(() => {
        if (toast.parentElement) toast.remove();
    }, 4500);
}

// ============================================================================
// AUTENTIKASI & BOOTSTRAP DATA USER
// ============================================================================
async function handleLogin(e) {
    e.preventDefault();
    const rawIdentity = document.getElementById('login-identity').value.trim();
    const password = document.getElementById('login-password').value.trim();

    if (!isConfigured) {
        showToast('Mode Pratinjau: Silakan klik salah satu tombol Simulasi Akun di bawah.', 'warning');
        return;
    }

    const email = rawIdentity.includes('@') ? rawIdentity : rawIdentity.toLowerCase() + '@tpqaddua.id';
    const btn = document.getElementById('btn-login-submit');
    btn.disabled = true;
    btn.innerHTML = '<span>Memverifikasi Sesi...</span>';

    try {
        const { data, error } = await supabaseClient.auth.signInWithPassword({ email, password });
        if (error) throw error;
        currentUser = data.user;
        showToast('Login berhasil! Sesi tersimpan permanen di perangkat Anda.', 'success');
        await bootstrapAuthenticatedUser();
    } catch (err) {
        showToast('Login gagal: ' + (err.message || 'Periksa kembali ID/Email & PIN Anda.'), 'error');
    } finally {
        btn.disabled = false;
        btn.innerHTML = '<span>Masuk & Simpan Sesi</span>';
    }
}

async function bootstrapAuthenticatedUser() {
    // 1. Muat Pengaturan Sistem
    const { data: settingsRows } = await supabaseClient.from('app_settings').select('*');
    if (settingsRows) {
        settingsRows.forEach(row => {
            appSettings[row.key] = isNaN(row.value) ? row.value : Number(row.value);
        });
    }

    // 2. Muat Profil User Login
    const { data: profile, error } = await supabaseClient
        .from('profiles')
        .select('*')
        .eq('id', currentUser.id)
        .single();

    if (error || !profile) {
        showToast('Profil guru belum terdaftar di database.', 'error');
        return;
    }
    currentProfile = profile;

    // 3. Muat Daftar Semua Guru Aktif (Untuk Pilihan Badal & Monitoring)
    const { data: teachers } = await supabaseClient
        .from('profiles')
        .select('*')
        .eq('is_active', true)
        .order('nama_lengkap', { ascending: true });
    allTeachersCache = teachers || [];

    renderAppShell();
    await loadGuruDashboardData();

    // Jika PJ Admin, aktifkan fitur khusus & Supabase Realtime Notifikasi
    if (isUserPjAdmin()) {
        setupAdminFeatures();
    }
}

function isUserPjAdmin() {
    return currentProfile && currentProfile.tingkatan === 'PJ' &&
        currentProfile.jabatan_detail.toLowerCase().includes('admin');
}

function renderAppShell() {
    document.getElementById('view-login').classList.add('hidden');
    document.getElementById('view-app').classList.remove('hidden');

    document.getElementById('user-avatar').textContent = currentProfile.nama_lengkap.charAt(0).toUpperCase();
    document.getElementById('user-name').textContent = currentProfile.nama_lengkap;
    document.getElementById('user-role-badge').textContent =
        currentProfile.jabatan_detail + ' (' + currentProfile.kategori + ') • Halaqoh: ' + currentProfile.halaqoh_1;

    let sesiDesc = 'Sesi Wajib: ' + currentProfile.sesi_wajib;
    if (currentProfile.tingkatan === 'PJ') {
        sesiDesc = 'Jadwal Tetap Sore (Pagi/Malam Wajib Alasan)';
    } else if (currentProfile.tingkatan === 'Admin & Keuangan') {
        sesiDesc = 'Pagi (Opsional) & Sore (Telat 15:01)';
    } else if (currentProfile.tingkatan === 'Pengganti') {
        sesiDesc = 'Jadwal Tetap Sore (' + (currentProfile.kategori === 'Ikhwan' ? 'A' : 'B') + ') & Badal';
    }
    document.getElementById('user-session-tag').textContent = sesiDesc;

    if (currentProfile.is_online_malam && ['E', 'F'].includes(currentProfile.sesi_wajib)) {
        document.getElementById('gps-status-hint').innerHTML =
            '<i data-lucide="wifi" class="w-3.5 h-3.5 text-emerald-400"></i><span>Mode Halaqoh Malam Online (Bebas Radius GPS)</span>';
    }

    // Isi dropdown pilihan guru badal pada modal izin
    const badalSelect = document.getElementById('izin-badal-user');
    badalSelect.innerHTML = '<option value="">-- Pilih Nama Guru Pengganti --</option>';
    allTeachersCache.forEach(t => {
        if (t.id !== currentProfile.id) {
            const opt = document.createElement('option');
            opt.value = t.id;
            opt.textContent = t.nama_lengkap + ' (' + t.tingkatan + ' - ' + t.kategori + ')';
            badalSelect.appendChild(opt);
        }
    });

    // Set default sesi izin sesuai sesi wajib guru
    document.getElementById('izin-sesi').value = currentProfile.sesi_wajib;
    lucide.createIcons();
}

// ============================================================================
// GEOFENCING 300M (HAVERSINE) & MODAL PRESENSI
// ============================================================================
function calculateHaversine(lat1, lon1, lat2, lon2) {
    const R = 6371000;
    const dLat = (lat2 - lat1) * Math.PI / 180;
    const dLon = (lon2 - lon1) * Math.PI / 180;
    const a = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
        Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) *
        Math.sin(dLon / 2) * Math.sin(dLon / 2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    return Math.round(R * c);
}

function preparePresensiModal() {
    const selectSesi = document.getElementById('presensi-sesi');
    selectSesi.innerHTML = '';

    const isIkhwan = currentProfile.kategori === 'Ikhwan';
    const options = isIkhwan
        ? [
            { val: 'A', label: 'Sesi Sore — Kode A (Halaqoh Ikhwan)' },
            { val: 'C', label: 'Sesi Pagi — Kode C (Halaqoh Ikhwan)' },
            { val: 'E', label: 'Sesi Malam — Kode E (Halaqoh Ikhwan)' }
        ]
        : [
            { val: 'B', label: 'Sesi Sore — Kode B (Halaqoh Akhwat)' },
            { val: 'D', label: 'Sesi Pagi — Kode D (Halaqoh Akhwat)' },
            { val: 'F', label: 'Sesi Malam — Kode F (Halaqoh Akhwat)' }
        ];

    options.forEach(opt => {
        // Filter opsi sesuai aturan tingkatan
        if (currentProfile.tingkatan === 'Admin & Keuangan' && ['E', 'F'].includes(opt.val)) return;
        if (currentProfile.tingkatan === 'Pengganti' && !['A', 'B'].includes(opt.val)) return;
        if (currentProfile.tingkatan === 'Guru' && opt.val !== currentProfile.sesi_wajib) return;

        const el = document.createElement('option');
        el.value = opt.val;
        el.textContent = opt.label;
        selectSesi.appendChild(el);
    });

    selectSesi.value = currentProfile.sesi_wajib;
    checkPjSpecialReasonVisibility();
    openModal('modal-presensi');
    detectCurrentLocation();
}

function checkPjSpecialReasonVisibility() {
    const sesi = document.getElementById('presensi-sesi').value;
    const pjWrapper = document.getElementById('pj-reason-wrapper');
    const isSore = ['A', 'B'].includes(sesi);

    if (currentProfile.tingkatan === 'PJ' && !isSore) {
        pjWrapper.classList.remove('hidden');
    } else {
        pjWrapper.classList.add('hidden');
    }
}

function detectCurrentLocation() {
    const distText = document.getElementById('gps-distance-text');
    const coordText = document.getElementById('gps-coord-text');

    if (!navigator.geolocation) {
        distText.textContent = 'Browser tidak mendukung GPS';
        return;
    }

    distText.textContent = 'Mengunci titik koordinat GPS...';
    navigator.geolocation.getCurrentPosition(
        (pos) => {
            latestGps.lat = pos.coords.latitude;
            latestGps.lng = pos.coords.longitude;
            latestGps.distance = calculateHaversine(
                latestGps.lat,
                latestGps.lng,
                Number(appSettings.tpq_lat),
                Number(appSettings.tpq_lng)
            );

            const maxRad = Number(appSettings.max_radius_meter);
            const isWithin = latestGps.distance <= maxRad;
            distText.textContent = 'Jarak ke TPQ: ' + latestGps.distance + ' Meter ' + (isWithin ? '(Dalam Radius)' : '(Di Luar Radius ' + maxRad + 'M!)');
            distText.className = 'font-bold ' + (isWithin ? 'text-emerald-700' : 'text-rose-600');
            coordText.textContent = 'Lat: ' + latestGps.lat.toFixed(5) + ', Lng: ' + latestGps.lng.toFixed(5);
        },
        (err) => {
            distText.textContent = 'Gagal mengakses GPS (' + err.message + ')';
            distText.className = 'font-bold text-rose-600';
        },
        { enableHighAccuracy: true, timeout: 10000 }
    );
}

async function submitPresensiAction(e) {
    e.preventDefault();
    const sesi = document.getElementById('presensi-sesi').value;
    const alasanPj = document.getElementById('presensi-alasan-pj').value.trim();
    const isGabung = document.getElementById('presensi-is-gabung').checked;

    const isMalam = ['E', 'F'].includes(sesi);
    const isOnlineExempt = isMalam && currentProfile.is_online_malam;

    if (currentProfile.tingkatan === 'PJ' && !['A', 'B'].includes(sesi) && !alasanPj) {
        showToast('PJ wajib mengisi alasan khusus jika presensi di sesi pagi/malam!', 'error');
        return;
    }

    if (!isOnlineExempt) {
        if (latestGps.lat === null) {
            showToast('Koordinat GPS belum terkunci. Pastikan izin lokasi aktif!', 'error');
            return;
        }
        if (latestGps.distance > Number(appSettings.max_radius_meter)) {
            showToast('Presensi ditolak! Jarak Anda ' + latestGps.distance + 'm (Maks ' + appSettings.max_radius_meter + 'm).', 'error');
            return;
        }
    }

    const btn = document.getElementById('btn-confirm-presensi');
    btn.disabled = true;
    btn.textContent = 'Menyimpan Presensi...';

    try {
        if (!isConfigured) {
            // Optimistic UI pada Mode Simulasi
            const nowStr = new Date().toTimeString().slice(0, 8);
            currentHistory.unshift({
                tanggal: new Date().toISOString().slice(0, 10),
                sesi: sesi,
                waktu_absen: nowStr,
                status: 'Hadir',
                jarak_meter: isOnlineExempt ? 0 : latestGps.distance,
                is_gabung: isGabung,
                keterangan: alasanPj || (isGabung ? 'Gabung Halaqoh' : 'Presensi Reguler')
            });
            currentRecap.total_hadir_murni += 1;
            if (isGabung) currentRecap.total_gabung += 1;
            recomputeDemoRecap();
            renderGuruStatsAndHistory();
            closeModal('modal-presensi');
            showToast('Presensi berhasil dicatat! (Simulasi)', 'success');
            return;
        }

        const { data, error } = await supabaseClient.rpc('rpc_submit_presensi', {
            p_sesi: sesi,
            p_lat: latestGps.lat,
            p_lng: latestGps.lng,
            p_alasan_khusus_pj: alasanPj,
            p_is_gabung: isGabung,
            p_keterangan: isGabung ? 'Menggabungkan kelas halaqoh' : ''
        });

        if (error) throw error;
        if (!data.success) {
            showToast(data.message, 'error');
            return;
        }

        closeModal('modal-presensi');
        showToast(data.message, 'success');
        await loadGuruDashboardData();
    } catch (err) {
        showToast('Terjadi kesalahan: ' + err.message, 'error');
    } finally {
        btn.disabled = false;
        btn.textContent = 'Kirim Presensi Sekarang';
    }
}

// ============================================================================
// SUBMIT PERIZINAN & PENUNJUKAN BADAL
// ============================================================================
async function submitIzinAction(e) {
    e.preventDefault();
    const sesi = document.getElementById('izin-sesi').value;
    const jenis = document.getElementById('izin-jenis').value;
    const alasan = document.getElementById('izin-alasan').value.trim();
    const badalId = document.getElementById('izin-badal-user').value;
    const badalKet = document.getElementById('izin-badal-ket').value.trim();

    if (!badalId || !badalKet) {
        showToast('Wajib memilih Nama Guru Badal dan mengisi Keterangan Badal!', 'error');
        return;
    }

    try {
        if (!isConfigured) {
            const badalObj = allTeachersCache.find(t => t.id === badalId);
            currentHistory.unshift({
                tanggal: new Date().toISOString().slice(0, 10),
                sesi: sesi,
                waktu_absen: new Date().toTimeString().slice(0, 8),
                status: 'Izin',
                keterangan: jenis + ': ' + alasan + ' (Badal: ' + (badalObj ? badalObj.nama_lengkap : '-') + ')'
            });
            currentRecap.total_izin += 1;
            renderGuruStatsAndHistory();
            closeModal('modal-izin');
            showToast('Perizinan tersimpan & +1 hadir badal dicatat untuk pengganti!', 'success');
            return;
        }

        const { data, error } = await supabaseClient.rpc('rpc_submit_izin_badal', {
            p_sesi: sesi,
            p_jenis_izin: jenis,
            p_alasan_izin: alasan,
            p_badal_user_id: badalId,
            p_keterangan_badal: badalKet
        });

        if (error) throw error;
        if (!data.success) {
            showToast(data.message, 'error');
            return;
        }

        closeModal('modal-izin');
        showToast(data.message, 'success');
        await loadGuruDashboardData();
    } catch (err) {
        showToast('Gagal menyimpan izin: ' + err.message, 'error');
    }
}

// ============================================================================
// DATA REKAP & RIWAYAT GURU
// ============================================================================
async function loadGuruDashboardData() {
    const periode = document.getElementById('guru-filter-bulan').value;
    const [yr, mo] = periode.split('-');
    const monthNames = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
    document.getElementById('guru-periode-label').textContent = 'Periode ' + monthNames[Number(mo) - 1] + ' ' + yr;

    if (!isConfigured) {
        renderGuruStatsAndHistory();
        return;
    }

    // 1. Ambil Rekap Bulanan Guru
    const { data: recap } = await supabaseClient
        .from('monthly_recaps')
        .select('*')
        .eq('user_id', currentProfile.id)
        .eq('periode_bulan', periode)
        .maybeSingle();

    currentRecap = recap || {
        periode_bulan: periode,
        total_hadir_murni: 0,
        total_badal: 0,
        total_gabung: 0,
        total_izin: 0,
        total_alpa: 0,
        total_telat: 0,
        jumlah_hadir_bersih: 0,
        nominal_mukafaah: currentProfile.nominal_mukafaah,
        jumlah_mukafaah: 0,
        nominal_gabung: 0,
        tunjangan_manual: 0,
        potongan_manual: 0,
        keterangan_tunjangan: '-',
        total_mukafaah: 0,
        is_approved: false
    };

    // 2. Ambil Log Presensi & Izin Bulan Berjalan
    const startDate = periode + '-01';
    const endDate = periode + '-31';
    const { data: logs } = await supabaseClient
        .from('attendances')
        .select('*')
        .eq('user_id', currentProfile.id)
        .gte('tanggal', startDate)
        .lte('tanggal', endDate)
        .order('tanggal', { ascending: false });

    currentHistory = logs || [];
    renderGuruStatsAndHistory();
}

function renderGuruStatsAndHistory() {
    const r = currentRecap;
    document.getElementById('stat-guru-hadir').textContent = (r.total_hadir_murni + r.total_badal);
    document.getElementById('stat-guru-izin').textContent = r.total_izin;
    document.getElementById('stat-guru-telat').textContent = r.total_telat;
    document.getElementById('stat-guru-alpa').textContent = r.total_alpa;
    document.getElementById('stat-guru-badal').textContent = r.total_badal;
    document.getElementById('stat-guru-gabung').textContent = r.total_gabung;

    // Render Invoice Preview
    document.getElementById('inv-nominal-harian').textContent = formatRupiah(r.nominal_mukafaah);
    document.getElementById('inv-hadir-bersih').textContent = r.jumlah_hadir_bersih + ' Hari';
    document.getElementById('inv-jumlah-mukafaah').textContent = formatRupiah(r.jumlah_mukafaah);
    document.getElementById('inv-jml-gabung').textContent = r.total_gabung;
    document.getElementById('inv-nominal-gabung').textContent = '+ ' + formatRupiah(r.nominal_gabung);
    document.getElementById('inv-tunjangan').textContent = '+ ' + formatRupiah(r.tunjangan_manual);
    document.getElementById('inv-potongan').textContent = '- ' + formatRupiah(r.potongan_manual);
    document.getElementById('inv-keterangan').textContent = r.keterangan_tunjangan || '-';
    document.getElementById('inv-total-akhir').textContent = formatRupiah(r.total_mukafaah);

    const accBadge = document.getElementById('invoice-acc-status');
    const btnInv = document.getElementById('btn-download-invoice');
    const btnInvTxt = document.getElementById('btn-download-invoice-text');

    if (r.is_approved) {
        accBadge.className = 'mt-1 inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-extrabold bg-emerald-100 text-emerald-800';
        accBadge.innerHTML = '<i data-lucide="badge-check" class="w-3.5 h-3.5"></i><span>Sudah di-ACC PJ Admin</span>';
        btnInv.disabled = false;
        btnInvTxt.textContent = 'Download Invoice Resmi (PDF)';
    } else {
        accBadge.className = 'mt-1 inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-extrabold bg-amber-100 text-amber-800';
        accBadge.innerHTML = '<i data-lucide="clock" class="w-3.5 h-3.5"></i><span>Menunggu ACC PJ Admin</span>';
        btnInv.disabled = true;
        btnInvTxt.textContent = 'Download Invoice PDF (Terkunci - Belum ACC)';
    }

    // Render List Riwayat Harian
    const listEl = document.getElementById('guru-history-list');
    if (currentHistory.length === 0) {
        listEl.innerHTML = '<div class="card-soft p-6 text-center text-xs text-slate-400">Belum ada catatan presensi atau perizinan pada bulan ini.</div>';
    } else {
        let html = '';
        currentHistory.forEach(item => {
            const badgeStyle = {
                Hadir: 'bg-emerald-100 text-emerald-800',
                Telat: 'bg-sky-100 text-sky-800',
                Izin: 'bg-amber-100 text-amber-800',
                Alpa: 'bg-rose-100 text-rose-800'
            }[item.status] || 'bg-slate-100 text-slate-800';

            const jamStr = item.waktu_absen && item.waktu_absen.includes('T')
                ? new Date(item.waktu_absen).toLocaleTimeString('id-ID', { timeZone: 'Asia/Jakarta', hour: '2-digit', minute: '2-digit' }) + ' WIB'
                : (item.waktu_absen || '-');

            html += '<div class="card-soft p-3.5 flex items-center justify-between gap-3">' +
                '<div class="min-w-0">' +
                '<div class="flex items-center gap-2">' +
                '<span class="text-xs font-extrabold text-slate-900">' + item.tanggal + '</span>' +
                '<span class="text-[10px] font-bold px-2 py-0.5 rounded bg-slate-100 text-slate-700">Sesi ' + item.sesi + '</span>' +
                (item.is_badal ? '<span class="text-[10px] font-bold px-2 py-0.5 rounded bg-amber-100 text-amber-800">BADAL</span>' : '') +
                (item.is_gabung ? '<span class="text-[10px] font-bold px-2 py-0.5 rounded bg-purple-100 text-purple-800">GABUNG</span>' : '') +
                '</div>' +
                '<p class="text-[11px] text-slate-500 mt-1 truncate">' + (item.keterangan || 'Presensi tepat waktu • Jarak ' + Math.round(item.jarak_meter || 0) + 'm') + '</p>' +
                '</div>' +
                '<div class="text-right shrink-0">' +
                '<span class="inline-block px-2.5 py-1 rounded-full text-[11px] font-extrabold ' + badgeStyle + '">' + item.status + '</span>' +
                '<p class="text-[10px] text-slate-400 mt-1">' + jamStr + '</p>' +
                '</div></div>';
        });
        listEl.innerHTML = html;
    }
    lucide.createIcons();
}

function switchGuruTab(tab) {
    const isRiwayat = tab === 'riwayat';
    document.getElementById('guru-panel-riwayat').classList.toggle('hidden', !isRiwayat);
    document.getElementById('guru-panel-invoice').classList.toggle('hidden', isRiwayat);

    document.getElementById('tab-btn-riwayat').className = isRiwayat
        ? 'flex-1 py-2.5 text-xs font-extrabold rounded-xl bg-white text-slate-900 shadow-sm transition'
        : 'flex-1 py-2.5 text-xs font-extrabold rounded-xl text-slate-600 hover:text-slate-900 transition';

    document.getElementById('tab-btn-invoice').className = !isRiwayat
        ? 'flex-1 py-2.5 text-xs font-extrabold rounded-xl bg-white text-slate-900 shadow-sm transition'
        : 'flex-1 py-2.5 text-xs font-extrabold rounded-xl text-slate-600 hover:text-slate-900 transition';
}

// ============================================================================
// GENERATOR PDF INVOICE RESMI TPQ MASJID AD-DU'A & LAPORAN PENGURUS
// ============================================================================
function downloadInvoicePDF() {
    if (!currentRecap || !currentRecap.is_approved) {
        showToast('Invoice belum di-ACC oleh PJ Admin!', 'error');
        return;
    }

    const { jsPDF } = window.jspdf;
    const doc = new jsPDF();
    const r = currentRecap;

    // Kop Surat TPQ Masjid Ad-Du'a (Mengacu persis pada lampiran PDF Invoice)
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(14);
    doc.text("TAMAN PENDIDIKAN AL-QUR'AN MASJID AD-DU'A", 105, 18, { align: 'center' });
    doc.setFontSize(12);
    doc.text("TPQ AD-DU'A", 105, 24, { align: 'center' });
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    doc.text("Jl. Sultan Agung, Puri Way Halim, Bandar Lampung", 105, 30, { align: 'center' });
    doc.text("email: tpqaddua@gmail.com | Telp. 0822-6927-2421", 105, 35, { align: 'center' });
    doc.setLineWidth(0.7);
    doc.line(15, 39, 195, 39);

    // Identitas Pengajar
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.text('HALAQOH / JABATAN', 18, 48);
    doc.text(': ' + currentProfile.jabatan_detail + ' (' + currentProfile.halaqoh_1 + ')', 68, 48);
    doc.text('NAMA PENGAJAR', 18, 55);
    doc.text(': ' + currentProfile.nama_lengkap, 68, 55);
    doc.text('NOMINAL MUKAFAAH', 18, 62);
    doc.text(': ' + formatRupiah(r.nominal_mukafaah) + ' / hari', 68, 62);
    doc.text('NO. REKENING', 18, 69);
    doc.text(': ' + currentProfile.no_rekening + ' (a.n. ' + currentProfile.atas_nama_rekening + ')', 68, 69);

    // Tabel Rincian Kehadiran & Mukafaah
    doc.autoTable({
        startY: 76,
        theme: 'grid',
        headStyles: { fillColor: [15, 23, 42], textColor: 255, fontStyle: 'bold' },
        styles: { fontSize: 9.5, cellPadding: 3.5 },
        head: [['RINCIAN KEHADIRAN & KOMPONEN', 'JUMLAH / NILAI']],
        body: [
            ['Hadir Mengajar Murni', r.total_hadir_murni + ' Hari'],
            ['Badal (Menggantikan Guru Izin)', r.total_badal + ' Kali (+1x Hadir)'],
            ['Izin / Sakit', r.total_izin + ' Hari'],
            ['Alpha (-1x Presensi)', r.total_alpa + ' Hari'],
            ['Terlambat', r.total_telat + ' Kali'],
            ['Total Kehadiran Dihitung', r.jumlah_hadir_bersih + ' Hari'],
            ['JUMLAH MUKAFAAH POKOK', formatRupiah(r.jumlah_mukafaah)],
            ['GABUNG (' + r.total_gabung + 'x @ Rp 20.000)', formatRupiah(r.nominal_gabung)],
            ['TUNJANGAN / TAMBAHAN', formatRupiah(r.tunjangan_manual)],
            ['POTONGAN / DENDA', formatRupiah(r.potongan_manual)],
            ['KETERANGAN TAMBAHAN / POTONGAN', r.keterangan_tunjangan || '-'],
            [{ content: 'TOTAL MUKAFAAH DITERIMA', styles: { fontStyle: 'bold', fillColor: [241, 245, 249] } },
             { content: formatRupiah(r.total_mukafaah), styles: { fontStyle: 'bold', fillColor: [241, 245, 249] } }]
        ]
    });

    const finalY = doc.lastAutoTable.finalY + 10;
    doc.setFont('helvetica', 'italic');
    doc.setFontSize(8.5);
    doc.text('*Mukafaah periode bulan ' + r.periode_bulan + ' — Telah diverifikasi & di-ACC oleh PJ Admin TPQ Ad-Du\'a.', 18, finalY);

    doc.save('Invoice_' + currentProfile.kode_guru + '_' + currentProfile.nama_lengkap + '_' + r.periode_bulan + '.pdf');
    showToast('Invoice PDF berhasil diunduh!', 'success');
}

function downloadLaporanBulananGuruPDF() {
    const { jsPDF } = window.jspdf;
    const doc = new jsPDF();
    const periode = document.getElementById('guru-filter-bulan').value;

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(13);
    doc.text("LAPORAN PRESENSI & PERIZINAN BULANAN PENGAJAR", 105, 18, { align: 'center' });
    doc.setFontSize(10);
    doc.text("TPQ MASJID AD-DU'A BANDAR LAMPUNG", 105, 24, { align: 'center' });

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9.5);
    doc.text('Nama Pengajar : ' + currentProfile.nama_lengkap, 15, 34);
    doc.text('Jabatan / Halaqoh : ' + currentProfile.jabatan_detail + ' / ' + currentProfile.halaqoh_1, 15, 40);
    doc.text('Periode Bulan : ' + periode, 15, 46);

    const rows = currentHistory.map((h, i) => [
        i + 1,
        h.tanggal,
        'Sesi ' + h.sesi,
        h.status,
        h.is_badal ? 'Ya' : '-',
        h.is_gabung ? 'Ya' : '-',
        h.keterangan || '-'
    ]);

    doc.autoTable({
        startY: 52,
        headStyles: { fillColor: [30, 27, 75] },
        styles: { fontSize: 8.5 },
        head: [['No', 'Tanggal', 'Sesi', 'Status', 'Badal', 'Gabung', 'Keterangan']],
        body: rows.length ? rows : [['-', '-', '-', 'Belum ada data', '-', '-', '-']]
    });

    doc.save('Laporan_Presensi_' + currentProfile.nama_lengkap + '_' + periode + '.pdf');
    showToast('Laporan bulanan untuk pengurus berhasil diunduh!', 'success');
}

// ============================================================================
// FITUR KHUSUS PJ ADMIN (MONITORING, ACC INVOICE, MASTER GURU, REALTIME NOTIF)
// ============================================================================
function setupAdminFeatures() {
    document.getElementById('btn-admin-notif').classList.remove('hidden');
    document.getElementById('btn-toggle-admin-mode').classList.remove('hidden');

    if (isConfigured) {
        // Subscribe Supabase Realtime untuk notifikasi Telat, Izin & Auto-Alpa
        supabaseClient
            .channel('admin-notif-channel')
            .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'admin_notifications' }, payload => {
                showToast('NOTIFIKASI BARU: ' + payload.new.pesan, 'warning');
                loadAdminNotifications();
            })
            .subscribe();

        loadAdminNotifications();
    }
}

function toggleAdminView() {
    isAdminPanelActive = !isAdminPanelActive;
    document.getElementById('section-guru').classList.toggle('hidden', isAdminPanelActive);
    document.getElementById('teacher-primary-action').classList.toggle('hidden', isAdminPanelActive);
    document.getElementById('section-admin').classList.toggle('hidden', !isAdminPanelActive);

    document.getElementById('label-toggle-admin').textContent = isAdminPanelActive ? 'Mode Guru' : 'Panel PJ Admin';

    if (isAdminPanelActive) {
        loadAdminDailyMonitoring();
        loadAdminMonthlyRecaps();
        renderMasterGuruList();
        populateSettingsForm();
    }
}

function switchAdminTab(tab) {
    ['harian', 'rekap', 'semester', 'guru', 'aturan'].forEach(t => {
        document.getElementById('admin-panel-' + t).classList.toggle('hidden', t !== tab);
        document.getElementById('adm-tab-' + t).className = t === tab
            ? 'adm-tab-btn shrink-0 px-3.5 py-2 rounded-xl text-xs font-extrabold bg-slate-900 text-white'
            : 'adm-tab-btn shrink-0 px-3.5 py-2 rounded-xl text-xs font-extrabold text-slate-600 hover:bg-slate-100';
    });

    if (tab === 'semester') loadAdminSemesterRecap();
}

async function loadAdminDailyMonitoring() {
    const tgl = document.getElementById('adm-filter-tanggal').value;
    const kat = document.getElementById('adm-filter-kategori-harian').value;
    const container = document.getElementById('admin-daily-list');

    if (!isConfigured) {
        container.innerHTML = '<div class="card-soft p-4 text-xs text-slate-500">Data monitoring harian akan tampil secara real-time dari tabel <code>attendances</code> Supabase.</div>';
        return;
    }

    let query = supabaseClient
        .from('attendances')
        .select('*, profiles!attendances_user_id_fkey(nama_lengkap, kategori, jabatan_detail, halaqoh_1)')
        .eq('tanggal', tgl)
        .order('waktu_absen', { ascending: false });

    const { data: rows } = await query;
    const filtered = (rows || []).filter(r => kat === 'ALL' || (r.profiles && r.profiles.kategori === kat));

    document.getElementById('adm-stat-hadir').textContent = filtered.filter(r => r.status === 'Hadir').length;
    document.getElementById('adm-stat-telat').textContent = filtered.filter(r => r.status === 'Telat').length;
    document.getElementById('adm-stat-izin').textContent = filtered.filter(r => r.status === 'Izin').length;
    document.getElementById('adm-stat-alpa').textContent = filtered.filter(r => r.status === 'Alpa').length;

    if (!filtered.length) {
        container.innerHTML = '<div class="card-soft p-6 text-center text-xs text-slate-400">Belum ada aktivitas presensi pada tanggal ' + tgl + '.</div>';
        return;
    }

    container.innerHTML = filtered.map(r => {
        const p = r.profiles || {};
        return '<div class="card-soft p-3.5 flex items-center justify-between gap-3">' +
            '<div>' +
            '<p class="text-xs font-extrabold text-slate-900">' + (p.nama_lengkap || '-') + ' <span class="text-slate-400 font-normal">(' + (p.kategori || '-') + ')</span></p>' +
            '<p class="text-[11px] text-slate-500 mt-0.5">Sesi ' + r.sesi + ' • ' + (r.keterangan || 'Halaqoh ' + (p.halaqoh_1 || '-')) + '</p>' +
            '</div>' +
            '<span class="px-2.5 py-1 rounded-full text-[11px] font-extrabold bg-slate-100 text-slate-800">' + r.status + '</span>' +
            '</div>';
    }).join('');
}

async function loadAdminMonthlyRecaps() {
    const periode = document.getElementById('adm-rekap-bulan').value;
    const kat = document.getElementById('adm-rekap-kategori').value;
    const search = document.getElementById('adm-rekap-search').value.toLowerCase();
    const tbody = document.getElementById('admin-rekap-tbody');

    if (!isConfigured) {
        tbody.innerHTML = '<tr><td colspan="8" class="p-4 text-center text-slate-400">Hubungkan Supabase untuk mengelola rekap bulanan seluruh guru & ACC Invoice.</td></tr>';
        return;
    }

    const { data: recaps } = await supabaseClient
        .from('monthly_recaps')
        .select('*, profiles(nama_lengkap, kategori, halaqoh_1, halaqoh_2, no_rekening, atas_nama_rekening)')
        .eq('periode_bulan', periode);

    const filtered = (recaps || []).filter(r => {
        const p = r.profiles || {};
        const matchKat = kat === 'ALL' || p.kategori === kat;
        const matchName = !search || (p.nama_lengkap || '').toLowerCase().includes(search);
        return matchKat && matchName;
    });

    if (!filtered.length) {
        tbody.innerHTML = '<tr><td colspan="8" class="p-5 text-center text-slate-400">Belum ada data rekap pada periode ' + periode + '.</td></tr>';
        return;
    }

    window._adminRecapsCache = filtered;
    tbody.innerHTML = filtered.map(r => {
        const p = r.profiles || {};
        return '<tr class="hover:bg-slate-50">' +
            '<td class="p-3"><p class="font-extrabold text-slate-900">' + p.nama_lengkap + '</p><span class="text-[10px] text-slate-500">' + p.kategori + ' • ' + p.halaqoh_1 + '</span></td>' +
            '<td class="p-3 text-center font-bold">' + r.total_hadir_murni + '/' + r.total_badal + '/' + r.total_gabung + '</td>' +
            '<td class="p-3 text-center font-bold">' + r.total_izin + '/' + r.total_alpa + '/' + r.total_telat + '</td>' +
            '<td class="p-3 text-right font-extrabold">' + r.jumlah_hadir_bersih + '</td>' +
            '<td class="p-3 text-right font-extrabold text-rose-600">' + formatRupiah(r.total_mukafaah) + '</td>' +
            '<td class="p-3"><p class="font-bold">' + p.no_rekening + '</p><span class="text-[10px] text-slate-500">' + p.atas_nama_rekening + '</span></td>' +
            '<td class="p-3 text-center">' + (r.is_approved
                ? '<span class="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 font-bold text-[10px]">Sudah ACC</span>'
                : '<span class="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 font-bold text-[10px]">Belum ACC</span>') + '</td>' +
            '<td class="p-3 text-center"><button onclick="openAdminAccModal(\'' + r.id + '\')" class="px-2.5 py-1.5 bg-slate-900 text-white rounded-lg font-bold text-[11px]">Edit & ACC</button></td>' +
            '</tr>';
    }).join('');
}

function openAdminAccModal(recapId) {
    const r = (window._adminRecapsCache || []).find(item => item.id === recapId);
    if (!r) return;
    document.getElementById('acc-recap-id').value = r.id;
    document.getElementById('acc-guru-name').textContent = r.profiles.nama_lengkap;
    document.getElementById('acc-guru-summary').textContent = 'Hadir Bersih: ' + r.jumlah_hadir_bersih + ' hari | Pokok: ' + formatRupiah(r.jumlah_mukafaah);
    document.getElementById('acc-tunjangan').value = r.tunjangan_manual || 0;
    document.getElementById('acc-potongan').value = r.potongan_manual || 0;
    document.getElementById('acc-keterangan').value = r.keterangan_tunjangan || '';
    document.getElementById('acc-is-approved').checked = !!r.is_approved;
    openModal('modal-admin-acc');
}

async function saveAdminRecapAcc(e) {
    e.preventDefault();
    const id = document.getElementById('acc-recap-id').value;
    const tunjangan = Number(document.getElementById('acc-tunjangan').value || 0);
    const potongan = Number(document.getElementById('acc-potongan').value || 0);
    const keterangan = document.getElementById('acc-keterangan').value.trim();
    const isApproved = document.getElementById('acc-is-approved').checked;

    const r = (window._adminRecapsCache || []).find(item => item.id === id);
    const totalAkhir = Math.max(0, (r.jumlah_mukafaah + r.nominal_gabung + tunjangan - potongan));

    const { error } = await supabaseClient
        .from('monthly_recaps')
        .update({
            tunjangan_manual: tunjangan,
            potongan_manual: potongan,
            keterangan_tunjangan: keterangan,
            total_mukafaah: totalAkhir,
            is_approved: isApproved,
            approved_at: isApproved ? new Date().toISOString() : null,
            approved_by: isApproved ? currentProfile.id : null
        })
        .eq('id', id);

    if (error) {
        showToast('Gagal menyimpan ACC: ' + error.message, 'error');
        return;
    }

    closeModal('modal-admin-acc');
    showToast('Rekap & status ACC berhasil diperbarui!', 'success');
    await loadAdminMonthlyRecaps();
}

async function approveAllInvoicesMonth() {
    if (!isConfigured) return;
    const periode = document.getElementById('adm-rekap-bulan').value;
    const { error } = await supabaseClient
        .from('monthly_recaps')
        .update({ is_approved: true, approved_at: new Date().toISOString(), approved_by: currentProfile.id })
        .eq('periode_bulan', periode);

    if (error) {
        showToast('Gagal ACC massal: ' + error.message, 'error');
        return;
    }
    showToast('Seluruh invoice periode ' + periode + ' telah di-ACC!', 'success');
    await loadAdminMonthlyRecaps();
}

async function loadAdminSemesterRecap() {
    const semester = document.getElementById('adm-filter-semester').value;
    const tbody = document.getElementById('admin-semester-tbody');
    if (!isConfigured) return;

    const { data } = await supabaseClient
        .from('monthly_recaps')
        .select('*, profiles(nama_lengkap, kategori)')
        .eq('semester', semester);

    const grouped = {};
    (data || []).forEach(r => {
        if (!grouped[r.user_id]) {
            grouped[r.user_id] = {
                nama: r.profiles ? r.profiles.nama_lengkap : '-',
                kategori: r.profiles ? r.profiles.kategori : '-',
                hadir: 0, badal: 0, izin: 0, alpa: 0, total: 0
            };
        }
        grouped[r.user_id].hadir += r.jumlah_hadir_bersih;
        grouped[r.user_id].badal += r.total_badal;
        grouped[r.user_id].izin += r.total_izin;
        grouped[r.user_id].alpa += r.total_alpa;
        grouped[r.user_id].total += r.total_mukafaah;
    });

    const list = Object.values(grouped);
    tbody.innerHTML = list.length ? list.map(g =>
        '<tr><td class="p-3 font-extrabold">' + g.nama + '</td>' +
        '<td class="p-3">' + g.kategori + '</td>' +
        '<td class="p-3 text-center font-bold">' + g.hadir + '</td>' +
        '<td class="p-3 text-center font-bold">' + g.badal + '</td>' +
        '<td class="p-3 text-center font-bold">' + g.izin + '</td>' +
        '<td class="p-3 text-center font-bold text-rose-600">' + g.alpa + '</td>' +
        '<td class="p-3 text-right font-extrabold text-emerald-700">' + formatRupiah(g.total) + '</td></tr>'
    ).join('') : '<tr><td colspan="7" class="p-5 text-center text-slate-400">Belum ada data semester ' + semester + '.</td></tr>';
}

function renderMasterGuruList() {
    const container = document.getElementById('admin-guru-list');
    container.innerHTML = allTeachersCache.map(t =>
        '<div class="card-soft p-3.5 flex items-center justify-between gap-3">' +
        '<div>' +
        '<p class="text-xs font-extrabold text-slate-900">' + t.nama_lengkap + ' <span class="text-[10px] font-bold px-2 py-0.5 rounded bg-indigo-50 text-indigo-800">' + t.tingkatan + '</span></p>' +
        '<p class="text-[11px] text-slate-500 mt-0.5">' + t.kategori + ' • Sesi ' + t.sesi_wajib + ' • Halaqoh: ' + t.halaqoh_1 + ' • ' + formatRupiah(t.nominal_mukafaah) + '/hari</p>' +
        '</div>' +
        '<button onclick="openEditGuruModal(\'' + t.id + '\')" class="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 rounded-xl text-xs font-bold text-slate-800">Edit</button>' +
        '</div>'
    ).join('');
}

function openEditGuruModal(userId) {
    const t = userId ? allTeachersCache.find(item => item.id === userId) : null;
    document.getElementById('modal-guru-title').textContent = t ? 'Edit Data Pengajar' : 'Tambah Pengajar Baru';
    document.getElementById('mg-id').value = t ? t.id : '';
    document.getElementById('mg-kode').value = t ? t.kode_guru : '';
    document.getElementById('mg-kategori').value = t ? t.kategori : 'Ikhwan';
    document.getElementById('mg-nama').value = t ? t.nama_lengkap : '';
    document.getElementById('mg-tingkatan').value = t ? t.tingkatan : 'Guru';
    document.getElementById('mg-jabatan').value = t ? t.jabatan_detail : 'Pengajar';
    document.getElementById('mg-h1').value = t ? t.halaqoh_1 : '';
    document.getElementById('mg-h2').value = t ? t.halaqoh_2 : '-';
    document.getElementById('mg-sesi').value = t ? t.sesi_wajib : 'A';
    document.getElementById('mg-online').checked = t ? !!t.is_online_malam : false;
    document.getElementById('mg-nominal').value = t ? t.nominal_mukafaah : 50000;
    document.getElementById('mg-rek').value = t ? t.no_rekening : '';
    document.getElementById('mg-an').value = t ? t.atas_nama_rekening : '';
    openModal('modal-edit-guru');
}

function autoAdjustDefaultSession() {
    const kat = document.getElementById('mg-kategori').value;
    const ting = document.getElementById('mg-tingkatan').value;
    // Jadwal tetap PJ, Admin & Keuangan, serta Pengganti adalah Sesi Sore (A Ikhwan / B Akhwat)
    if (['PJ', 'Admin & Keuangan', 'Pengganti'].includes(ting)) {
        document.getElementById('mg-sesi').value = kat === 'Ikhwan' ? 'A' : 'B';
    }
}

async function saveMasterGuru(e) {
    e.preventDefault();
    const id = document.getElementById('mg-id').value;
    const payload = {
        kode_guru: document.getElementById('mg-kode').value.trim(),
        kategori: document.getElementById('mg-kategori').value,
        nama_lengkap: document.getElementById('mg-nama').value.trim(),
        tingkatan: document.getElementById('mg-tingkatan').value,
        jabatan_detail: document.getElementById('mg-jabatan').value.trim(),
        halaqoh_1: document.getElementById('mg-h1').value.trim() || '-',
        halaqoh_2: document.getElementById('mg-h2').value.trim() || '-',
        sesi_wajib: document.getElementById('mg-sesi').value,
        is_online_malam: document.getElementById('mg-online').checked,
        nominal_mukafaah: Number(document.getElementById('mg-nominal').value || 50000),
        no_rekening: document.getElementById('mg-rek').value.trim() || '-',
        atas_nama_rekening: document.getElementById('mg-an').value.trim() || '-'
    };

    if (!isConfigured) {
        showToast('Perubahan master guru disimulasikan!', 'success');
        closeModal('modal-edit-guru');
        return;
    }

    if (id) {
        const { error } = await supabaseClient.from('profiles').update(payload).eq('id', id);
        if (error) { showToast(error.message, 'error'); return; }
        showToast('Data pengajar berhasil diperbarui!', 'success');
    } else {
        showToast('Untuk akun baru, buat user di Supabase Auth terlebih dahulu lalu lengkapi profilnya.', 'info');
    }
    closeModal('modal-edit-guru');
    await bootstrapAuthenticatedUser();
    renderMasterGuruList();
}

function populateSettingsForm() {
    Object.keys(appSettings).forEach(k => {
        const el = document.getElementById('set-' + k);
        if (el) el.value = appSettings[k];
    });
}

async function saveAppSettings(e) {
    e.preventDefault();
    const keys = [
        'tpq_lat', 'tpq_lng', 'max_radius_meter', 'tarif_gabung',
        'jam_pagi_buka', 'jam_pagi_telat', 'jam_pagi_tutup',
        'jam_sore_buka', 'jam_sore_telat_guru', 'jam_sore_telat_admin', 'jam_sore_tutup',
        'jam_malam_buka', 'jam_malam_telat', 'jam_malam_tutup'
    ];
    for (const k of keys) {
        const el = document.getElementById('set-' + k);
        if (el) {
            appSettings[k] = el.value;
            if (isConfigured) {
                await supabaseClient.from('app_settings').upsert({ key: k, value: String(el.value) });
            }
        }
    }
    showToast('Ketentuan jam sesi, radius & tarif berhasil diperbarui!', 'success');
}

async function loadAdminNotifications() {
    if (!isConfigured) return;
    const { data } = await supabaseClient
        .from('admin_notifications')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(30);

    const unread = (data || []).filter(n => !n.is_read).length;
    const badge = document.getElementById('notif-badge');
    badge.textContent = unread;
    badge.classList.toggle('hidden', unread === 0);

    const listEl = document.getElementById('admin-notif-list');
    listEl.innerHTML = (data || []).map(n =>
        '<div class="p-3 rounded-xl border ' + (n.is_read ? 'bg-slate-50 border-slate-100' : 'bg-rose-50 border-rose-200') + '">' +
        '<span class="text-[10px] font-extrabold uppercase text-rose-700">' + n.tipe + '</span>' +
        '<p class="text-slate-800 font-medium mt-0.5">' + n.pesan + '</p>' +
        '</div>'
    ).join('') || '<p class="text-center text-slate-400 py-4">Belum ada notifikasi.</p>';
}

async function markAllNotificationsRead() {
    if (isConfigured) {
        await supabaseClient.from('admin_notifications').update({ is_read: true }).eq('is_read', false);
        await loadAdminNotifications();
    }
    closeModal('modal-notif');
}

// ============================================================================
// SIMULASI PRATINJAU (AKTIF OTOMATIS JIKA SUPABASE URL BELUM DIISI)
// ============================================================================
function loginDemoRole(roleKey) {
    localStorage.setItem('tpq_demo_role', roleKey);
    const profiles = {
        pj_admin: {
            id: 'demo-1', kode_guru: 'PJ01', nama_lengkap: 'M. Adiputra W', kategori: 'Ikhwan',
            tingkatan: 'PJ', jabatan_detail: 'PJ Admin', halaqoh_1: 'PJ ADMIN', sesi_wajib: 'A',
            is_online_malam: false, nominal_mukafaah: 50000, no_rekening: '7196679949', atas_nama_rekening: 'M Adiputra W'
        },
        guru_ikhwan: {
            id: 'demo-2', kode_guru: 'GR01', nama_lengkap: 'Nasrullah Abdul Latif', kategori: 'Ikhwan',
            tingkatan: 'Guru', jabatan_detail: 'Pengajar Halaqoh', halaqoh_1: '1A', sesi_wajib: 'A',
            is_online_malam: false, nominal_mukafaah: 50000, no_rekening: '7241292593', atas_nama_rekening: 'Nasrullah Abdul Latif'
        },
        admin_keuangan: {
            id: 'demo-3', kode_guru: 'ADM01', nama_lengkap: 'Siti Aminah', kategori: 'Akhwat',
            tingkatan: 'Admin & Keuangan', jabatan_detail: 'Admin & Keuangan', halaqoh_1: 'Kantor', sesi_wajib: 'B',
            is_online_malam: false, nominal_mukafaah: 50000, no_rekening: '7123456789', atas_nama_rekening: 'Siti Aminah'
        },
        pengganti: {
            id: 'demo-4', kode_guru: 'BDL01', nama_lengkap: 'Tunas Ihsantoro', kategori: 'Ikhwan',
            tingkatan: 'Pengganti', jabatan_detail: 'Guru Pengganti', halaqoh_1: 'Pengganti', sesi_wajib: 'A',
            is_online_malam: false, nominal_mukafaah: 40000, no_rekening: '7355657455', atas_nama_rekening: 'Tunas Ihsantoro'
        }
    };

    currentProfile = profiles[roleKey] || profiles.pj_admin;
    allTeachersCache = Object.values(profiles);
    currentRecap = {
        periode_bulan: document.getElementById('guru-filter-bulan').value,
        total_hadir_murni: 20,
        total_badal: 1,
        total_gabung: 1,
        total_izin: 1,
        total_alpa: 0,
        total_telat: 1,
        jumlah_hadir_bersih: 21,
        nominal_mukafaah: currentProfile.nominal_mukafaah,
        jumlah_mukafaah: 21 * currentProfile.nominal_mukafaah,
        nominal_gabung: 20000,
        tunjangan_manual: roleKey === 'pj_admin' ? 400000 : 0,
        potongan_manual: 0,
        keterangan_tunjangan: roleKey === 'pj_admin' ? 'Tunjangan PJ Admin = 400.000' : '-',
        total_mukafaah: (21 * currentProfile.nominal_mukafaah) + 20000 + (roleKey === 'pj_admin' ? 400000 : 0),
        is_approved: true
    };
    currentHistory = [
        { tanggal: '2026-11-26', sesi: currentProfile.sesi_wajib, waktu_absen: '15:52:10', status: 'Hadir', jarak_meter: 42, keterangan: 'Hadir tepat waktu' },
        { tanggal: '2026-11-25', sesi: currentProfile.sesi_wajib, waktu_absen: '16:04:00', status: 'Telat', jarak_meter: 85, keterangan: 'Terlambat 3 menit' }
    ];

    renderAppShell();
    renderGuruStatsAndHistory();
    if (isUserPjAdmin()) setupAdminFeatures();
}

function recomputeDemoRecap() {
    const r = currentRecap;
    r.jumlah_hadir_bersih = Math.max(0, r.total_hadir_murni + r.total_badal - r.total_alpa);
    r.jumlah_mukafaah = r.jumlah_hadir_bersih * r.nominal_mukafaah;
    r.nominal_gabung = r.total_gabung * 20000;
    r.total_mukafaah = Math.max(0, r.jumlah_mukafaah + r.nominal_gabung + r.tunjangan_manual - r.potongan_manual);
}

// ============================================================================
// UTILITY MODAL & FORMAT RUPIAH
// ============================================================================
function openModal(id) {
    document.getElementById(id).classList.remove('hidden');
    lucide.createIcons();
}

function closeModal(id) {
    document.getElementById(id).classList.add('hidden');
}

function formatRupiah(num) {
    return 'Rp ' + Number(num || 0).toLocaleString('id-ID');
}