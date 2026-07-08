let accelChart = null;
let gyroChart = null;
let isReading = false;
let dataPoints = [];
let dataCount = 0;
let ws = null;
let currentSession = 0;
let currentSessionDatabase = 0;
const MAX_DATA_POINTS = 100;
const API_BASE = window.location.origin;
const WS_URL = `ws://${window.location.hostname}:3000`;

// ============ SIDEBAR TOGGLE (MOBILE) ============
function toggleSidebar() {
    const sidebar = document.getElementById('sidebar');
    const overlay = document.getElementById('sidebarOverlay');
    if (!sidebar) return;
    sidebar.classList.toggle('open');
    if (overlay) overlay.classList.toggle('open');
}

// Close sidebar on nav link click (mobile)
document.addEventListener('DOMContentLoaded', function() {
    document.querySelectorAll('.sidebar-link').forEach(link => {
        link.addEventListener('click', function() {
            const sidebar = document.getElementById('sidebar');
            const overlay = document.getElementById('sidebarOverlay');
            if (window.innerWidth <= 768) {
                sidebar?.classList.remove('open');
                overlay?.classList.remove('open');
            }
        });
    });
});

// ============ DARK MODE TOGGLE ============
function initThemeToggle() {
    const themeToggle = document.getElementById('themeToggle');
    if (!themeToggle) return;
    
    // Cek preferensi tersimpan atau sistem
    const savedTheme = localStorage.getItem('theme');
    const systemPrefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
    
    if (savedTheme === 'dark' || (!savedTheme && systemPrefersDark)) {
        document.documentElement.classList.add('dark');
        themeToggle.checked = true;
    }
    
    // Event listener untuk toggle
    themeToggle.addEventListener('change', function() {
        if (this.checked) {
            document.documentElement.classList.add('dark');
            localStorage.setItem('theme', 'dark');
            updateChartsTheme(true);
        } else {
            document.documentElement.classList.remove('dark');
            localStorage.setItem('theme', 'light');
            updateChartsTheme(false);
        }
    });
}

// ============ UPDATE TEMA CHART ============
function updateChartsTheme(isDark) {
    const textColor = isDark ? '#94a3b8' : '#64748b';
    const gridColor = isDark ? 'rgba(51, 65, 85, 0.6)' : 'rgba(226, 232, 240, 0.6)';
    const borderColor = isDark ? '#334155' : '#e2e8f0';
    const tooltipBg = isDark ? 'rgba(30, 41, 59, 0.95)' : 'rgba(255, 255, 255, 0.95)';
    const tooltipText = isDark ? '#f1f5f9' : '#1e293b';
    const tooltipSecondary = isDark ? '#94a3b8' : '#475569';
    
    const updateChart = (chart) => {
        if (!chart) return;
        chart.options.plugins.legend.labels.color = textColor;
        chart.options.plugins.tooltip.backgroundColor = tooltipBg;
        chart.options.plugins.tooltip.titleColor = tooltipText;
        chart.options.plugins.tooltip.bodyColor = tooltipSecondary;
        chart.options.plugins.tooltip.borderColor = borderColor;
        chart.options.scales.x.grid.color = gridColor;
        chart.options.scales.x.ticks.color = textColor;
        chart.options.scales.x.border.color = borderColor;
        chart.options.scales.y.grid.color = gridColor;
        chart.options.scales.y.ticks.color = textColor;
        chart.options.scales.y.border.color = borderColor;
        chart.update('none');
    };
    
    updateChart(accelChart);
    updateChart(gyroChart);
}

// ============ INISIALISASI CHART ============
function initCharts() {
    const isDark = document.documentElement.classList.contains('dark');
    const textColor = isDark ? '#94a3b8' : '#64748b';
    const gridColor = isDark ? 'rgba(51, 65, 85, 0.6)' : 'rgba(226, 232, 240, 0.6)';
    const borderColor = isDark ? '#334155' : '#e2e8f0';
    const tooltipBg = isDark ? 'rgba(30, 41, 59, 0.95)' : 'rgba(255, 255, 255, 0.95)';
    const tooltipText = isDark ? '#f1f5f9' : '#1e293b';
    const tooltipSecondary = isDark ? '#94a3b8' : '#475569';
    
    const commonOptions = {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
            legend: {
                position: 'top',
                labels: {
                    color: textColor,
                    font: { size: 11, family: 'Inter' },
                    padding: 15,
                    usePointStyle: true,
                    pointStyle: 'circle'
                }
            },
            tooltip: {
                backgroundColor: tooltipBg,
                titleColor: tooltipText,
                bodyColor: tooltipSecondary,
                borderColor: borderColor,
                borderWidth: 1,
                padding: 12,
                displayColors: true,
                titleFont: { size: 12, family: 'Inter' },
                bodyFont: { size: 11, family: 'JetBrains Mono' }
            }
        },
        scales: {
            x: {
                grid: { color: gridColor, drawBorder: false },
                ticks: {
                    color: textColor,
                    font: { size: 10, family: 'Inter' },
                    maxTicksLimit: 10
                },
                border: { color: borderColor }
            },
            y: {
                grid: { color: gridColor, drawBorder: false },
                ticks: {
                    color: textColor,
                    font: { size: 10, family: 'Inter' },
                    padding: 8
                },
                border: { color: borderColor }
            }
        },
        interaction: {
            intersect: false,
            mode: 'index'
        }
    };
    
    // Chart Accelerometer
    const accelCtx = document.getElementById('accelChart')?.getContext('2d');
    if (accelCtx) {
        accelChart = new Chart(accelCtx, {
            type: 'line',
            data: {
                labels: [],
                datasets: [
                    { label: 'X', data: [], borderColor: '#3b82f6', backgroundColor: 'rgba(59, 130, 246, 0.1)', borderWidth: 2, tension: 0.3, pointRadius: 0, pointHoverRadius: 4 },
                    { label: 'Y', data: [], borderColor: '#10b981', backgroundColor: 'rgba(16, 185, 129, 0.1)', borderWidth: 2, tension: 0.3, pointRadius: 0, pointHoverRadius: 4 },
                    { label: 'Z', data: [], borderColor: '#8b5cf6', backgroundColor: 'rgba(139, 92, 246, 0.1)', borderWidth: 2, tension: 0.3, pointRadius: 0, pointHoverRadius: 4 }
                ]
            },
            options: commonOptions
        });
    }
    
    // Chart Gyroscope
    const gyroCtx = document.getElementById('gyroChart')?.getContext('2d');
    if (gyroCtx) {
        gyroChart = new Chart(gyroCtx, {
            type: 'line',
            data: {
                labels: [],
                datasets: [
                    { label: 'X', data: [], borderColor: '#3b82f6', backgroundColor: 'rgba(59, 130, 246, 0.1)', borderWidth: 2, tension: 0.3, pointRadius: 0, pointHoverRadius: 4 },
                    { label: 'Y', data: [], borderColor: '#10b981', backgroundColor: 'rgba(16, 185, 129, 0.1)', borderWidth: 2, tension: 0.3, pointRadius: 0, pointHoverRadius: 4 },
                    { label: 'Z', data: [], borderColor: '#8b5cf6', backgroundColor: 'rgba(139, 92, 246, 0.1)', borderWidth: 2, tension: 0.3, pointRadius: 0, pointHoverRadius: 4 }
                ]
            },
            options: commonOptions
        });
    }
}

// ============ UPDATE GRAFIK ============
function updateCharts(data) {
    const timestamp = new Date().toLocaleTimeString('id-ID', {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hour12: false
    });
    
    dataPoints.push({ time: timestamp, ...data });
    if (dataPoints.length > MAX_DATA_POINTS) dataPoints.shift();
    
    const labels = dataPoints.map(d => d.time);
    
    if (accelChart) {
        accelChart.data.labels = labels;
        accelChart.data.datasets[0].data = dataPoints.map(d => d.accel.x);
        accelChart.data.datasets[1].data = dataPoints.map(d => d.accel.y);
        accelChart.data.datasets[2].data = dataPoints.map(d => d.accel.z);
        accelChart.update('none');
    }
    
    if (gyroChart) {
        gyroChart.data.labels = labels;
        gyroChart.data.datasets[0].data = dataPoints.map(d => d.gyro.x);
        gyroChart.data.datasets[1].data = dataPoints.map(d => d.gyro.y);
        gyroChart.data.datasets[2].data = dataPoints.map(d => d.gyro.z);
        gyroChart.update('none');
    }
    
    updateLiveData(data);
    addTableRow(data);
    
    // ✅ NEW: Store data locally for potential saving
    storeDataLocally(data, timestamp);
}

// ============ LOCAL STORAGE FOR DATA ============
let localDataBuffer = [];

function storeDataLocally(data, timestamp) {
    localDataBuffer.push({
        timestamp: new Date().getTime(),  // Use actual timestamp
        time: timestamp,
        ...data
    });
    
    // Limit buffer size to prevent memory issues
    if (localDataBuffer.length > 5000) { // Store max 5000 points
        localDataBuffer = localDataBuffer.slice(-5000);
    }
}

// ============ MODAL SESSION ============
function openSessionModal() {
    if (localDataBuffer.length === 0) {
        alert('Tidak ada data untuk disimpan!');
        return;
    }
    if (currentSession === 0) {
        alert('Belum ada sesi aktif. Mulai pembacaan data terlebih dahulu.');
        return;
    }

    // Isi info modal
    document.getElementById('modalSessionNumber').textContent = currentSession;
    document.getElementById('modalSessionNum').textContent = currentSession;
    document.getElementById('modalDataCount').textContent = localDataBuffer.length;
    document.getElementById('modalDate').textContent = new Date().toLocaleDateString('id-ID', {
        day: '2-digit', month: '2-digit', year: 'numeric'
    });

    // Kosongkan dan fokus input
    const input = document.getElementById('sessionNameInput');
    input.value = '';
    input.classList.remove('border-danger', 'dark:border-danger');
    input.focus();

    // Enter key to submit
    input.onkeydown = (e) => {
        if (e.key === 'Enter') confirmSaveSession();
    };

    // Clear error style on typing
    input.oninput = () => {
        input.classList.remove('border-danger', 'dark:border-danger');
    };

    // Tampilkan modal
    const modal = document.getElementById('sessionModal');
    modal.classList.remove('hidden');
}

function closeSessionModal() {
    const modal = document.getElementById('sessionModal');
    modal.classList.add('hidden');
}

// ============ KONFIRMASI SIMPAN SESSION ============
async function confirmSaveSession() {
    const sessionName = document.getElementById('sessionNameInput').value.trim();
    if (!sessionName) {
        document.getElementById('sessionNameInput').classList.add('border-danger', 'dark:border-danger');
        document.getElementById('sessionNameInput').focus();
        return;
    }
    document.getElementById('sessionNameInput').classList.remove('border-danger', 'dark:border-danger');

    const saveBtn = document.getElementById('confirmSaveBtn');
    saveBtn.disabled = true;
    saveBtn.innerHTML = '<i class="fas fa-spinner fa-spin text-xs"></i> Saving...';

    const totalData = localDataBuffer.length;

    try {
        // 1. Simpan data sensor ke sensor_data
        const dataToSend = localDataBuffer.map(item => ({
            device_id: "ESP8266_MPU6050_MANUAL",
            timestamp: item.timestamp,
            data_count: item.timestamp % 1000000,
            session: currentSession,
            accel: {
                x: item.accel.x,
                y: item.accel.y,
                z: item.accel.z
            },
            gyro: {
                x: item.gyro.x,
                y: item.gyro.y,
                z: item.gyro.z
            },
            temperature: item.temperature,
            roll: item.roll,
            pitch: item.pitch
        }));

        const sensorRes = await fetch(`${API_BASE}/api/data-batch`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ data: dataToSend, session: currentSession })
        });

        if (!sensorRes.ok) {
            throw new Error(`Sensor data save failed: HTTP ${sensorRes.status}`);
        }

        const sensorResult = await sensorRes.json();
        console.log(`✅ Saved ${sensorResult.count} data points to sensor_data`);

        // 2. Simpan session record ke session_record
        const sessionRes = await fetch(`${API_BASE}/api/session/save`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                session: currentSession,
                session_name: sessionName,
                total_data: totalData
            })
        });

        if (!sessionRes.ok) {
            throw new Error(`Session save failed: HTTP ${sessionRes.status}`);
        }

        const sessionResult = await sessionRes.json();
        console.log(`✅ Session #${currentSession} saved: "${sessionName}"`);

        // Bersihkan buffer
        localDataBuffer = [];

        // Tutup modal
        closeSessionModal();

        // Tampilkan sukses
        alert(`✅ Data saved successfully!\n\nSession: #${currentSession}\nName: ${sessionName}\nRecords: ${totalData}`);

    } catch (error) {
        console.error('❌ Save failed:', error);
        alert(`❌ Save failed: ${error.message}`);
    } finally {
        saveBtn.disabled = false;
        saveBtn.innerHTML = '<i class="fas fa-save text-xs"></i> Save';
    }
}

// ============ SAVE DATA TO BACKEND (untuk tombol "Simpan ke DB") ============
async function saveDataToSQLite() {
    if (localDataBuffer.length === 0) {
        alert('Tidak ada data untuk disimpan!');
        return;
    }
    
    // Show saving indicator
    const saveBtn = document.getElementById('saveToDBBtn');
    if (saveBtn) {
        saveBtn.disabled = true;
        saveBtn.innerHTML = '<i class="fas fa-spinner fa-spin text-xs"></i> Menyimpan...';
    }
    
    try {
        // Prepare data for backend
        const dataToSend = localDataBuffer.map(item => ({
            device_id: "ESP8266_MPU6050_MANUAL",
            timestamp: item.timestamp,
            data_count: item.timestamp % 1000000,
            accel: {
                x: item.accel.x,
                y: item.accel.y,
                z: item.accel.z
            },
            gyro: {
                x: item.gyro.x,
                y: item.gyro.y,
                z: item.gyro.z
            },
            temperature: item.temperature,
            roll: item.roll,
            pitch: item.pitch
        }));
        
        // Send batch to backend
        const response = await fetch(`${API_BASE}/api/data-batch`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({ data: dataToSend, session: currentSession || 1 })
        });
        
        if (!response.ok) {
            throw new Error(`HTTP ${response.status}: ${await response.text()}`);
        }
        
        const result = await response.json();
        console.log(`✅ Berhasil menyimpan ${result.count} data points`);
        alert(`Berhasil menyimpan ${result.count} data points ke database!`);
        
        // Clear local buffer after successful save
        localDataBuffer = [];
        
    } catch (error) {
        console.error('❌ Gagal menyimpan ke database:', error);
        alert(`Gagal menyimpan ke database: ${error.message}`);
    } finally {
        // Restore button
        if (saveBtn) {
            saveBtn.disabled = false;
            saveBtn.innerHTML = '<i class="fas fa-save text-xs"></i> Simpan ke DB';
        }
    }
}

// ============ CATATAN: AUTO-SAVE ============
// Auto-save ke DB sudah ditangani SEPENUHNYA oleh server:
// - Data ESP/simulasi via WebSocket → langsung disimpan server ke DB
// - Manual "Simpan ke DB" tetap tersedia untuk menyimpan session record
// Tidak perlu auto-save dari client untuk menghindari SQLITE_BUSY (double write)

// ============ UPDATE LIVE DATA ============
function updateLiveData(data) {
    // Helper untuk update element dengan unit
    const updateValue = (id, value, unit) => {
        const el = document.getElementById(id);
        if (el) {
            el.innerHTML = `${value.toFixed(2)} <span class="text-xs text-textSecondary dark:text-textSecondaryDark">${unit}</span>`;
        }
    };
    
    // Accelerometer (m/s²)
    updateValue('accelX', data.accel.x, 'm/s²');
    updateValue('accelY', data.accel.y, 'm/s²');
    updateValue('accelZ', data.accel.z, 'm/s²');
    
    // Gyroscope (rad/s)
    updateValue('gyroX', data.gyro.x, 'rad/s');
    updateValue('gyroY', data.gyro.y, 'rad/s');
    updateValue('gyroZ', data.gyro.z, 'rad/s');
    
    // Environment
    const tempEl = document.getElementById('temp');
    if (tempEl) tempEl.innerHTML = `${data.temperature.toFixed(1)} <span class="text-xs text-textSecondary dark:text-textSecondaryDark">°C</span>`;
    
    const rollEl = document.getElementById('roll');
    if (rollEl) rollEl.innerHTML = `${data.roll.toFixed(1)} <span class="text-xs text-textSecondary dark:text-textSecondaryDark">°</span>`;
    
    const pitchEl = document.getElementById('pitch');
    if (pitchEl) pitchEl.innerHTML = `${data.pitch.toFixed(1)} <span class="text-xs text-textSecondary dark:text-textSecondaryDark">°</span>`;
}

// ============ UPDATE TABEL ============
function addTableRow(data) {
    dataCount++;
    const dataCountEl = document.getElementById('dataCount');
    if (dataCountEl) {
        dataCountEl.innerHTML = `<i class="fas fa-database text-xs"></i> <span>Data: ${dataCount}</span>`;
    }
    
    const tbody = document.getElementById('tableBody');
    if (!tbody) return;
    
    const tr = document.createElement('tr');
    tr.className = "hover:bg-gray-50 dark:hover:bg-slate-800/50 transition-colors";
    tr.innerHTML = `
        <td class="px-4 py-3 text-sm text-textSecondary dark:text-textSecondaryDark">${dataCount}</td>
        <td class="px-4 py-3 text-sm font-mono">${new Date().toLocaleTimeString('id-ID')}</td>
        <td class="px-3 py-3 text-sm font-mono text-right text-text dark:text-textDark">${data.accel.x.toFixed(2)}</td>
        <td class="px-3 py-3 text-sm font-mono text-right text-text dark:text-textDark">${data.accel.y.toFixed(2)}</td>
        <td class="px-3 py-3 text-sm font-mono text-right text-text dark:text-textDark">${data.accel.z.toFixed(2)}</td>
        <td class="px-3 py-3 text-sm font-mono text-right text-text dark:text-textDark">${data.gyro.x.toFixed(2)}</td>
        <td class="px-3 py-3 text-sm font-mono text-right text-text dark:text-textDark">${data.gyro.y.toFixed(2)}</td>
        <td class="px-3 py-3 text-sm font-mono text-right text-text dark:text-textDark">${data.gyro.z.toFixed(2)}</td>
        <td class="px-3 py-3 text-sm font-mono text-right text-text dark:text-textDark">${data.temperature.toFixed(1)}</td>
        <td class="px-3 py-3 text-sm font-mono text-right text-text dark:text-textDark">${data.roll.toFixed(1)}</td>
        <td class="px-3 py-3 text-sm font-mono text-right text-text dark:text-textDark">${data.pitch.toFixed(1)}</td>
    `;
    tbody.appendChild(tr);
    
    // Batasi jumlah baris
    if (tbody.children.length > MAX_DATA_POINTS) {
        tbody.removeChild(tbody.firstChild);
    }
    
    // Scroll ke bawah
    const tableContainer = document.querySelector('.table-scroll');
    if (tableContainer) {
        tableContainer.scrollTop = tableContainer.scrollHeight;
    }
}

// ============ SESSION MANAGEMENT ============
async function fetchLatestSession() {
    try {
        const response = await fetch(`${API_BASE}/api/session/latest`);
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const result = await response.json();
        currentSessionDatabase = result.session || 0;
        console.log(`📋 Latest session from DB: ${currentSessionDatabase}`);
    } catch (error) {
        console.warn('⚠️ Could not fetch latest session:', error.message);
        currentSessionDatabase = 0;
    }
}

// ============ WEBSOCKET (via Backend) ============
function connectWebSocket() {
    if (window.wsReconnectTimeout) {
        clearTimeout(window.wsReconnectTimeout);
        window.wsReconnectTimeout = null;
    }
    
    try {
        console.log(`🔌 Connecting to ${WS_URL}...`);
        ws = new WebSocket(WS_URL);
        
        const timeout = setTimeout(() => {
            if (ws && ws.readyState === WebSocket.CONNECTING) {
                console.warn("⏱️ WS timeout");
                ws.close();
                scheduleReconnect();
            }
        }, 5000);
        
        ws.onopen = function() {
            clearTimeout(timeout);
            console.log("✅ Connected to server WebSocket!");
            
            // Register sebagai web client
            ws.send(JSON.stringify({ type: 'register_web' }));
            
            const statusEl = document.getElementById('connectionStatus');
            if (statusEl) {
                statusEl.innerHTML = `<i class="fas fa-circle text-success text-xs status-dot"></i> <span class="text-success">Terhubung ke server</span>`;
            }
            const startBtn = document.getElementById('startBtn');
            if (startBtn) startBtn.disabled = false;
        };
        
        ws.onmessage = function(event) {
            try {
                const data = JSON.parse(event.data);
                
                // Handle non-sensor messages
                if (data.type === 'registered' || data.type === 'register_web' || data.type === 'serial_status') return;
                
                // Serial sensor data broadcast dari server
                if (data.type === 'sensor_data' && data.payload) {
                    if (isReading) {
                        updateCharts(data.payload);
                    }
                    return;
                }
                
                // Sensor data dari ESP (via backend relay)
                const sensorData = {
                    accel: {
                        x: data.accel?.x ?? data.accel_x ?? 0,
                        y: data.accel?.y ?? data.accel_y ?? 0,
                        z: data.accel?.z ?? data.accel_z ?? 0
                    },
                    gyro: {
                        x: data.gyro?.x ?? data.gyro_x ?? 0,
                        y: data.gyro?.y ?? data.gyro_y ?? 0,
                        z: data.gyro?.z ?? data.gyro_z ?? 0
                    },
                    temperature: data.temperature ?? 0,
                    roll: data.roll ?? 0,
                    pitch: data.pitch ?? 0
                };
                
                if (isReading) {
                    updateCharts(sensorData);
                }
            } catch (e) {
                console.error("❌ Parse error:", e);
            }
        };
        
        ws.onclose = function() {
            clearTimeout(timeout);
            console.log("❌ WS disconnected!");
            const statusEl = document.getElementById('connectionStatus');
            if (statusEl) {
                statusEl.innerHTML = `<i class="fas fa-circle text-danger text-xs"></i> <span class="text-danger">Terputus</span>`;
            }
            const startBtn = document.getElementById('startBtn');
            const stopBtn = document.getElementById('stopBtn');
            if (startBtn) startBtn.disabled = true;
            if (stopBtn) stopBtn.disabled = true;
            scheduleReconnect();
        };
        
        ws.onerror = function() {
            clearTimeout(timeout);
            ws.close();
        };
        
    } catch(e) {
        console.error("❌ WS error:", e);
        scheduleReconnect();
    }
}

function scheduleReconnect() {
    if (window.wsReconnectTimeout) return;
    const delay = Math.min(10000, (window.wsReconnectDelay || 3000) * 1.5);
    window.wsReconnectDelay = delay;
    console.log(`🔄 Reconnect in ${delay}ms...`);
    window.wsReconnectTimeout = setTimeout(() => {
        window.wsReconnectTimeout = null;
        connectWebSocket();
    }, delay);
}

function scheduleReconnect() {
    if (window.wsReconnectTimeout) return;
    const delay = Math.min(10000, (window.wsReconnectDelay || 3000) * 1.5);
    window.wsReconnectDelay = delay;
    console.log(`🔄 Reconnect in ${delay}ms...`);
    window.wsReconnectTimeout = setTimeout(() => {
        window.wsReconnectTimeout = null;
        connectWebSocket();
    }, delay);
}

// ============ KONTROL: MULAI BACA (SERIAL via Web) ============
function startReading() {
    // Tampilkan modal untuk isi info session
    openStartSessionModal();
}

function openStartSessionModal() {
    const modal = document.getElementById('startSessionModal');
    if (!modal) return;
    
    document.getElementById('startSessionForm').reset();
    const today = new Date().toLocaleDateString('id-ID');
    document.getElementById('startSessionName').value = `Session ${today}`;
    
    modal.classList.remove('hidden');
}

function closeStartSessionModal() {
    document.getElementById('startSessionModal')?.classList.add('hidden');
}

async function confirmStartSession() {
    const data = {
        session_name: document.getElementById('startSessionName').value.trim(),
        nomor_rm: document.getElementById('startNomorRM').value.trim(),
        nama_pasien: document.getElementById('startNamaPasien').value.trim(),
        tempat_lahir: document.getElementById('startTempatLahir').value.trim(),
        tanggal_lahir: document.getElementById('startTanggalLahir').value,
        tinggi_badan: parseFloat(document.getElementById('startTinggiBadan').value) || 0,
        berat_badan: parseFloat(document.getElementById('startBeratBadan').value) || 0
    };
    
    if (!data.session_name) {
        alert('Nama session harus diisi!');
        return;
    }
    
    const btn = document.getElementById('confirmStartBtn');
    btn.disabled = true;
    btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Memulai...';
    
    try {
        const resp = await fetch(`${API_BASE}/api/serial/start`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(data)
        });
        if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
        const result = await resp.json();
        
        currentSession = result.session;
        isReading = true;
        
        document.getElementById('startBtn').disabled = true;
        document.getElementById('stopBtn').disabled = false;
        
        const statusEl = document.getElementById('connectionStatus');
        if (statusEl) {
            statusEl.innerHTML = `<i class="fas fa-circle text-success text-xs status-dot"></i> <span class="text-success">Membaca data (Sesi: ${currentSession})...</span>`;
        }
        const badge = document.getElementById('sessionBadge');
        if (badge) {
            badge.classList.remove('hidden');
            badge.querySelector('span').textContent = `Session: #${currentSession}`;
        }
        
        closeStartSessionModal();
        console.log(`📋 Session #${currentSession} started`);
        
    } catch (error) {
        console.error('❌ Gagal start:', error);
        alert('Gagal memulai session: ' + error.message);
    } finally {
        btn.disabled = false;
        btn.innerHTML = '<i class="fas fa-play"></i> Mulai';
    }
}

// ============ KONTROL: STOP BACA (SERIAL) ============
async function stopReading() {
    if (!isReading) return;
    
    const statusEl = document.getElementById('connectionStatus');
    if (statusEl) {
        statusEl.innerHTML = `<i class="fas fa-circle text-warning text-xs"></i> <span class="text-warning">Menghentikan...</span>`;
    }
    
    try {
        await fetch(`${API_BASE}/api/serial/stop`, { method: 'POST' });
    } catch (e) {
        console.warn('⚠️ Stop request failed:', e);
    }
    
    isReading = false;
    
    document.getElementById('startBtn').disabled = false;
    document.getElementById('stopBtn').disabled = true;
    
    if (statusEl) {
        statusEl.innerHTML = `<i class="fas fa-circle text-warning text-xs"></i> <span class="text-warning">Dihentikan (Sesi: ${currentSession})</span>`;
    }
    
    console.log(`📋 Session #${currentSession} stopped`);
}

// ============ SIMULASI DATA (Client-Side - langsung di browser) ============
let isSimulating = false;
let simulationClientInterval = null;
let simulationAutoSaveInterval = null;
let simCount = 0;

function toggleSimulation() {
    if (!ws || ws.readyState !== WebSocket.OPEN) {
        alert('Tidak terhubung ke server!');
        return;
    }
    
    isSimulating = !isSimulating;
    const btn = document.getElementById('simulateBtn');
    const btnText = document.getElementById('simulateBtnText');
    
    if (isSimulating) {
        // ✅ Start client-side simulation (data muncul langsung, tidak bergantung server)
        // Tidak kirim perintah ke server untuk menghindari duplikasi data
        startClientSimulation();
        
        if (btn) {
            btn.classList.remove('bg-amber-500', 'hover:bg-amber-600');
            btn.classList.add('bg-red-500', 'hover:bg-red-600');
        }
        if (btnText) btnText.textContent = 'Stop Simulasi';
        console.log('🎮 Client simulation started');
    } else {
        stopClientSimulation();
        
        if (btn) {
            btn.classList.remove('bg-red-500', 'hover:bg-red-600');
            btn.classList.add('bg-amber-500', 'hover:bg-amber-600');
        }
        if (btnText) btnText.textContent = 'Simulasi';
        console.log('🎮 Client simulation stopped');
    }
}

function startClientSimulation() {
    if (simulationClientInterval) return;
    simCount = 0;
    
    // Auto-start session jika belum ada
    if (currentSession === 0) {
        currentSession = 1;
    }
    // Update session badge
    const sessionBadge = document.getElementById('sessionBadge');
    if (sessionBadge) {
        sessionBadge.classList.remove('hidden');
        sessionBadge.querySelector('span').textContent = `Session: #${currentSession}`;
    }
    
    console.log('🎮 Starting CLIENT-SIDE simulation (bypass WS dependency)');
    
    // ✅ Auto-save simulation data ke DB setiap 1 detik
    startSimulationAutoSave();
    
    simulationClientInterval = setInterval(() => {
        simCount++;
        const t = Date.now() * 0.001;
        
        // Fake MPU6050 data with sine wave + random noise
        const fakeData = {
            accel: {
                x: Math.sin(t * 0.5) * 2 + (Math.random() - 0.5) * 0.3,
                y: Math.cos(t * 0.7) * 1.5 + (Math.random() - 0.5) * 0.3,
                z: 9.8 + Math.sin(t * 0.3) * 0.5 + (Math.random() - 0.5) * 0.2
            },
            gyro: {
                x: Math.sin(t * 1.1) * 30 + (Math.random() - 0.5) * 5,
                y: Math.cos(t * 0.9) * 25 + (Math.random() - 0.5) * 5,
                z: Math.sin(t * 0.8) * 20 + (Math.random() - 0.5) * 5
            },
            temperature: 28.5 + Math.sin(t * 0.1) * 2,
            roll: Math.sin(t * 0.6) * 45,
            pitch: Math.cos(t * 0.4) * 30
        };
        
        // Panggil langsung updateCharts — BYPASS isReading guard
        // Data tetap masuk ke localDataBuffer untuk bisa disimpan nanti
        updateCharts(fakeData);
    }, 100); // 10 Hz
}

function stopClientSimulation() {
    if (simulationClientInterval) {
        clearInterval(simulationClientInterval);
        simulationClientInterval = null;
    }
    stopSimulationAutoSave();
    console.log('🎮 Client simulation stopped');
}

// ============ AUTO-SAVE SIMULATION DATA TO DB ============
function startSimulationAutoSave() {
    if (simulationAutoSaveInterval) return;
    
    // Flush existing buffer first
    flushSimulationBuffer();
    
    simulationAutoSaveInterval = setInterval(() => {
        flushSimulationBuffer();
    }, 1000); // setiap 1 detik
}

function stopSimulationAutoSave() {
    if (simulationAutoSaveInterval) {
        // Flush remaining data before stopping
        flushSimulationBuffer();
        clearInterval(simulationAutoSaveInterval);
        simulationAutoSaveInterval = null;
        console.log('💾 Simulation auto-save stopped');
    }
}

async function flushSimulationBuffer() {
    if (localDataBuffer.length === 0) return;
    if (!ws || ws.readyState !== WebSocket.OPEN) return; // butuh koneksi server
    
    // Ambil & kosongkan buffer atomically
    const buffer = localDataBuffer.splice(0, localDataBuffer.length);
    if (buffer.length === 0) return;
    
    try {
        const dataToSend = buffer.map(item => ({
            device_id: "SIMULATOR_CLIENT",
            timestamp: item.timestamp,
            data_count: item.timestamp % 1000000,
            session: currentSession || 1,
            accel: {
                x: item.accel.x,
                y: item.accel.y,
                z: item.accel.z
            },
            gyro: {
                x: item.gyro.x,
                y: item.gyro.y,
                z: item.gyro.z
            },
            temperature: item.temperature,
            roll: item.roll,
            pitch: item.pitch
        }));
        
        const response = await fetch(`${API_BASE}/api/data-batch`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ data: dataToSend, session: currentSession || 1 })
        });
        
        if (!response.ok) {
            console.warn('⚠️ Auto-save flush failed:', response.status);
            // Kembalikan data ke buffer jika gagal
            localDataBuffer.unshift(...buffer);
            return;
        }
        
        const result = await response.json();
        console.log(`💾 Auto-saved ${result.count} data points to DB (session #${currentSession})`);
    } catch (error) {
        console.warn('⚠️ Auto-save error:', error.message);
        // Kembalikan data ke buffer jika gagal (network error dll)
        localDataBuffer.unshift(...buffer);
    }
}

// ============ KONTROL: HAPUS GRAFIK ============
function clearCharts() {
    // Stop simulation & reading if running
    if (isSimulating) {
        stopClientSimulation();  // juga stop auto-save
        stopSimulationAutoSave();
        isSimulating = false;
        // Reset button UI
        const btn = document.getElementById('simulateBtn');
        const btnText = document.getElementById('simulateBtnText');
        if (btn) {
            btn.classList.remove('bg-red-500', 'hover:bg-red-600');
            btn.classList.add('bg-amber-500', 'hover:bg-amber-600');
        }
        if (btnText) btnText.textContent = 'Simulasi';
    }
    if (isReading) {
        isReading = false;
    }
    
    // Reset data but keep session number
    dataPoints = [];
    localDataBuffer = []; // Clear the buffer
    dataCount = 0;
    const dataCountEl = document.getElementById('dataCount');
    if (dataCountEl) {
        dataCountEl.innerHTML = `<i class="fas fa-database text-xs"></i> <span>Data: 0</span>`;
    }
    
    // Reset charts
    if (accelChart) {
        accelChart.data.labels = [];
        accelChart.data.datasets.forEach(ds => ds.data = []);
        accelChart.update();
    }
    if (gyroChart) {
        gyroChart.data.labels = [];
        gyroChart.data.datasets.forEach(ds => ds.data = []);
        gyroChart.update();
    }
    
    // Clear table
    const tbody = document.getElementById('tableBody');
    if (tbody) tbody.innerHTML = '';
    
    // Reset live data displays
    const resetValue = (id, defaultValue, unitClass) => {
        const el = document.getElementById(id);
        if (el) {
            const unit = el.querySelector('span')?.outerHTML || `<span class="text-xs ${unitClass}">m/s²</span>`;
            el.innerHTML = `${defaultValue} ${unit}`;
        }
    };
    
    ['accelX','accelY','accelZ','gyroX','gyroY','gyroZ'].forEach(id => {
        resetValue(id, '0.00', 'text-textSecondary dark:text-textSecondaryDark');
    });
    ['temp','roll','pitch'].forEach(id => {
        resetValue(id, '0.0', 'text-textSecondary dark:text-textSecondaryDark');
    });
    
    // Update button states
    const startBtn = document.getElementById('startBtn');
    const stopBtn = document.getElementById('stopBtn');
    if (startBtn) startBtn.disabled = false;
    if (stopBtn) stopBtn.disabled = true;
    
    console.log(`🔄 Charts cleared, session preserved: ${currentSession}`);
}

// ============ KONTROL: EXPORT CSV ============
function exportCSV() {
    if (dataPoints.length === 0) {
        alert('Tidak ada data untuk di-export!');
        return;
    }
    
    let csv = 'No,Waktu,AccelX,AccelY,AccelZ,GyroX,GyroY,GyroZ,Temperature,Roll,Pitch\n';
    dataPoints.forEach((d, i) => {
        csv += `${i+1},${d.time},${d.accel.x.toFixed(2)},${d.accel.y.toFixed(2)},${d.accel.z.toFixed(2)},${d.gyro.x.toFixed(2)},${d.gyro.y.toFixed(2)},${d.gyro.z.toFixed(2)},${d.temperature.toFixed(1)},${d.roll.toFixed(1)},${d.pitch.toFixed(1)}\n`;
    });
    
    // Download file
    const blob = new Blob([csv], { type: 'text/csv' });
    const url = window.URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `mpu6050_data_${new Date().toISOString().slice(0,10)}.csv`;
    a.click();
    
    // Cleanup: revoke object URL untuk hindari memory leak
    try {
        window.URL.revokeObjectURL(url);
    } catch (e) {
        console.warn('⚠️ Could not revoke object URL:', e);
    }
}

// ============ [OPTIONAL] LOAD HISTORY FROM SQLITE BACKEND ============
// Uncomment and configure if you want to fetch historical data from your Node.js + SQLite backend
/*
async function loadHistory(limit = 100) {
    try {
        // Ganti dengan IP backend Anda
        const BACKEND_URL = "http://192.168.1.100:3000/api/data";
        
        const response = await fetch(`${BACKEND_URL}?limit=${limit}`);
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        
        const historicalData = await response.json();
        
        // Clear current data first
        clearCharts();
        
        // Replay historical data into charts
        for (const item of historicalData) {
            const sensorData = {
                accel: { x: item.accel_x, y: item.accel_y, z: item.accel_z },
                gyro: { x: item.gyro_x, y: item.gyro_y, z: item.gyro_z },
                temperature: item.temperature,
                roll: item.roll,
                pitch: item.pitch
            };
            // Use a formatted timestamp from the database if available
            const timestamp = item.created_at 
                ? new Date(item.created_at).toLocaleTimeString('id-ID')
                : new Date(item.timestamp).toLocaleTimeString('id-ID');
                
            dataPoints.push({ time: timestamp, ...sensorData });
        }
        
        // Update charts with all historical data at once
        if (accelChart && gyroChart) {
            const labels = dataPoints.map(d => d.time);
            accelChart.data.labels = labels;
            accelChart.data.datasets[0].data = dataPoints.map(d => d.accel.x);
            accelChart.data.datasets[1].data = dataPoints.map(d => d.accel.y);
            accelChart.data.datasets[2].data = dataPoints.map(d => d.accel.z);
            
            gyroChart.data.labels = labels;
            gyroChart.data.datasets[0].data = dataPoints.map(d => d.gyro.x);
            gyroChart.data.datasets[1].data = dataPoints.map(d => d.gyro.y);
            gyroChart.data.datasets[2].data = dataPoints.map(d => d.gyro.z);
            
            accelChart.update();
            gyroChart.update();
        }
        
        console.log(`✅ Loaded ${historicalData.length} historical data points`);
        return historicalData.length;
        
    } catch (err) {
        console.error('❌ Load history error:', err);
        alert('Failed to load history. Ensure backend is running and CORS is enabled.');
        return 0;
    }
}
*/

// ============ INISIALISASI UTAMA ============
document.addEventListener('DOMContentLoaded', function() {
    // Set tahun di footer
    const yearEl = document.getElementById('year');
    if (yearEl) yearEl.textContent = new Date().getFullYear();
    
    // Init theme toggle (harus sebelum initCharts agar chart pakai tema yang benar)
    initThemeToggle();
    
    // Init charts
    initCharts();
    
    // Fetch latest session from database
    fetchLatestSession();
    
    // Connect to backend WebSocket (relay dari ESP)
    connectWebSocket();
    
    // Event listeners untuk tombol kontrol
    const startBtn = document.getElementById('startBtn');
    const stopBtn = document.getElementById('stopBtn');
    const clearBtn = document.getElementById('clearBtn');
    const exportBtn = document.getElementById('exportBtn');
    const saveToDBBtn = document.getElementById('saveToDBBtn');
    const simulateBtn = document.getElementById('simulateBtn');
    
    if (startBtn) startBtn.addEventListener('click', startReading);
    if (stopBtn) stopBtn.addEventListener('click', stopReading);
    if (clearBtn) clearBtn.addEventListener('click', clearCharts);
    if (exportBtn) exportBtn.addEventListener('click', exportCSV);
    // Add after existing event listeners
    if (saveToDBBtn) {
        saveToDBBtn.addEventListener('click', saveDataToSQLite);
    }
    if (simulateBtn) {
        simulateBtn.addEventListener('click', toggleSimulation);
    }
    
    // [OPTIONAL] Add Load History button listener if you enable the feature above
    /*
    const loadHistoryBtn = document.getElementById('loadHistoryBtn');
    if (loadHistoryBtn) {
        loadHistoryBtn.addEventListener('click', async () => {
            loadHistoryBtn.disabled = true;
            loadHistoryBtn.innerHTML = '<i class="fas fa-spinner fa-spin text-xs"></i> Loading...';
            
            const count = await loadHistory(100);
            
            loadHistoryBtn.disabled = false;
            loadHistoryBtn.innerHTML = `<i class="fas fa-history text-xs"></i> Load History ${count > 0 ? `(${count})` : ''}`;
        });
    }
    */
});