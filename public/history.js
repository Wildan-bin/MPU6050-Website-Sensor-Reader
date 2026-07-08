/**
 * MPU6050 History Record - Modular Script
 *
 * Features:
 * - Session-based data browsing from SQLite backend
 * - Chart.js visualization with theme-aware styling
 * - CSV export for historical data
 * - Light/Dark theme toggle with persistence
 */

// ============ VARIABEL GLOBAL ============
let historyAccelChart = null;
let historyGyroChart = null;
let historyData = [];
let sessionList = [];
let selectedSession = 0; // 0 = All Sessions
// Use the same host that serves the page (auto-detects IP/port)
const BACKEND_URL = window.location.origin;

// ============ SIDEBAR TOGGLE (MOBILE) ============
function toggleSidebar() {
    const sidebar = document.getElementById('sidebar');
    const overlay = document.getElementById('sidebarOverlay');
    if (!sidebar) return;
    sidebar.classList.toggle('open');
    if (overlay) overlay.classList.toggle('open');
}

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

    const savedTheme = localStorage.getItem('theme');
    const systemPrefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;

    if (savedTheme === 'dark' || (!savedTheme && systemPrefersDark)) {
        document.documentElement.classList.add('dark');
        themeToggle.checked = true;
    }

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

    updateChart(historyAccelChart);
    updateChart(historyGyroChart);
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
        animation: { duration: 300 },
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
                    maxTicksLimit: 15,
                    maxRotation: 45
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

    // Chart Accelerometer History
    const accelCtx = document.getElementById('historyAccelChart')?.getContext('2d');
    if (accelCtx) {
        historyAccelChart = new Chart(accelCtx, {
            type: 'line',
            data: {
                labels: [],
                datasets: [
                    { label: 'X', data: [], borderColor: '#3b82f6', backgroundColor: 'rgba(59, 130, 246, 0.1)', borderWidth: 1.5, tension: 0.3, pointRadius: 0, pointHoverRadius: 4 },
                    { label: 'Y', data: [], borderColor: '#10b981', backgroundColor: 'rgba(16, 185, 129, 0.1)', borderWidth: 1.5, tension: 0.3, pointRadius: 0, pointHoverRadius: 4 },
                    { label: 'Z', data: [], borderColor: '#8b5cf6', backgroundColor: 'rgba(139, 92, 246, 0.1)', borderWidth: 1.5, tension: 0.3, pointRadius: 0, pointHoverRadius: 4 }
                ]
            },
            options: commonOptions
        });
    }

    // Chart Gyroscope History
    const gyroCtx = document.getElementById('historyGyroChart')?.getContext('2d');
    if (gyroCtx) {
        historyGyroChart = new Chart(gyroCtx, {
            type: 'line',
            data: {
                labels: [],
                datasets: [
                    { label: 'X', data: [], borderColor: '#3b82f6', backgroundColor: 'rgba(59, 130, 246, 0.1)', borderWidth: 1.5, tension: 0.3, pointRadius: 0, pointHoverRadius: 4 },
                    { label: 'Y', data: [], borderColor: '#10b981', backgroundColor: 'rgba(16, 185, 129, 0.1)', borderWidth: 1.5, tension: 0.3, pointRadius: 0, pointHoverRadius: 4 },
                    { label: 'Z', data: [], borderColor: '#8b5cf6', backgroundColor: 'rgba(139, 92, 246, 0.1)', borderWidth: 1.5, tension: 0.3, pointRadius: 0, pointHoverRadius: 4 }
                ]
            },
            options: commonOptions
        });
    }
}

// ============ FETCH SESSION LIST FROM BACKEND ============
async function fetchSessions() {
    try {
        const response = await fetch(`${BACKEND_URL}/api/sessions`);
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        sessionList = await response.json();
        populateSessionDropdown();
        console.log(`📋 Loaded ${sessionList.length} sessions`);
    } catch (error) {
        console.warn('⚠️ Could not fetch sessions:', error.message);
        sessionList = [];
    }
}

// ============ POPULATE SESSION DROPDOWN ============
function populateSessionDropdown() {
    const container = document.getElementById('sessionOptionsContainer');
    if (!container) return;

    container.innerHTML = '';

    if (sessionList.length === 0) {
        container.innerHTML = `
            <div class="px-4 py-3 text-sm text-textSecondary dark:text-textSecondaryDark text-center">
                <i class="fas fa-inbox mr-1"></i> No sessions found
            </div>
        `;
        return;
    }

    sessionList.forEach(session => {
        const div = document.createElement('div');
        div.className = 'session-option px-4 py-2.5 text-sm text-text dark:text-textDark hover:bg-gray-50 dark:hover:bg-slate-800 cursor-pointer transition-colors flex items-center gap-3 border-b border-border/50 dark:border-borderDark/50';
        div.dataset.session = session.session;
        div.onclick = () => selectSession(session.session, div);

        // Format date
        const dateStr = session.date || (session.created_at
            ? new Date(session.created_at).toLocaleDateString('id-ID')
            : '-');

        div.innerHTML = `
            <div class="w-7 h-7 rounded-full bg-primary/10 dark:bg-primaryDark/10 flex items-center justify-center text-xs font-bold text-primary dark:text-primaryDark flex-shrink-0">
                ${session.session}
            </div>
            <div class="flex-1 min-w-0">
                <div class="font-medium truncate">${session.session_name || `Session ${session.session}`}</div>
                <div class="text-xs text-textSecondary dark:text-textSecondaryDark truncate">
                    ${session.total_data || 0} data points &middot; ${dateStr}
                </div>
            </div>
            <span class="text-xs font-mono text-textSecondary dark:text-textSecondaryDark bg-gray-100 dark:bg-slate-800 px-2 py-0.5 rounded-full">
                #${session.session}
            </span>
        `;
        container.appendChild(div);
    });
}

// ============ SELECT SESSION ============
function selectSession(session, element) {
    console.log(`📋 selectSession(${session}) called — previous selectedSession was ${selectedSession}`);

    selectedSession = Number(session);

    // Update label
    const label = document.getElementById('sessionDropdownLabel');
    const chevron = document.getElementById('sessionChevron');
    const dropdown = document.getElementById('sessionSelect');

    if (selectedSession === 0) {
        label.innerHTML = '<i class="fas fa-globe text-primary dark:text-primaryDark text-xs mr-2"></i>All Sessions';
    } else {
        const found = sessionList.find(s => Number(s.session) === selectedSession);
        if (found) {
            const name = found.session_name || `Session ${selectedSession}`;
            label.innerHTML = `<i class="fas fa-tag text-primary dark:text-primaryDark text-xs mr-2"></i>${name}`;
        } else {
            label.innerHTML = `<i class="fas fa-tag text-primary dark:text-primaryDark text-xs mr-2"></i>Session #${selectedSession}`;
        }
    }

    // Close dropdown
    dropdown?.classList.add('hidden');
    if (chevron) {
        chevron.classList.remove('fa-chevron-up');
        chevron.classList.add('fa-chevron-down');
    }

    // Highlight selected in dropdown list
    document.querySelectorAll('.session-option').forEach(el => {
        el.classList.remove('bg-primary/5', 'dark:bg-primaryDark/10', 'font-semibold');
        if (parseInt(el.dataset.session) === selectedSession) {
            el.classList.add('bg-primary/5', 'dark:bg-primaryDark/10', 'font-semibold');
        }
    });

    // Update stats card immediately
    const activeEl = document.getElementById('activeSession');
    if (activeEl) {
        if (selectedSession === 0) {
            activeEl.textContent = 'All Sessions';
        } else {
            const found = sessionList.find(s => Number(s.session) === selectedSession);
            activeEl.textContent = found ? found.session_name : `Session #${selectedSession}`;
        }
    }

    // Load data for selected session
    console.log(`📋 Calling loadHistory() with selectedSession = ${selectedSession}`);
    loadHistory();
}

// ============ LOAD DATA FROM BACKEND ============
async function loadHistory() {
    const refreshBtn = document.getElementById('refreshBtn');

    console.log(`📋 loadHistory() called — selectedSession = ${selectedSession}`);

    if (refreshBtn) {
        refreshBtn.disabled = true;
        refreshBtn.innerHTML = '<i class="fas fa-spinner fa-spin text-xs"></i> Loading...';
    }

    try {
        // Build URL with session filter + cache-busting
        const cacheBuster = Date.now();
        let url = `${BACKEND_URL}/api/data?limit=10000&_=${cacheBuster}`;
        const sessionNum = Number(selectedSession);
        if (sessionNum > 0) {
            url += `&session=${sessionNum}`;
        }

        console.log(`🔍 Fetching: ${url}`);

        const response = await fetch(url);
        if (!response.ok) throw new Error(`HTTP ${response.status}: ${await response.text()}`);

        const data = await response.json();
        const records = Array.isArray(data) ? data : (data.data || []);

        console.log(`🔍 Server returned ${records.length} records`);
        if (records.length > 0) {
            console.log(`🔍 First record session:`, records[0].session, `| Last record session:`, records[records.length-1].session);
        }

        if (records.length === 0) {
            historyData = [];
            updateDisplay();
            console.log(`ℹ️ No data found for session #${sessionNum > 0 ? sessionNum : 'all'}`);
            return;
        }

        // Transform data — preserve session field from DB
        historyData = records.map((item, index) => ({
            id: index + 1,
            session: item.session != null ? Number(item.session) : 0,
            timestamp: item.created_at || item.timestamp,
            time: item.created_at
                ? new Date(item.created_at).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false })
                : new Date(item.timestamp).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false }),
            date: item.created_at
                ? new Date(item.created_at).toLocaleDateString('id-ID')
                : new Date(item.timestamp).toLocaleDateString('id-ID'),
            accel: {
                x: parseFloat(item.accel_x || item.accel?.x || 0),
                y: parseFloat(item.accel_y || item.accel?.y || 0),
                z: parseFloat(item.accel_z || item.accel?.z || 0)
            },
            gyro: {
                x: parseFloat(item.gyro_x || item.gyro?.x || 0),
                y: parseFloat(item.gyro_y || item.gyro?.y || 0),
                z: parseFloat(item.gyro_z || item.gyro?.z || 0)
            },
            temperature: parseFloat(item.temperature || 0),
            roll: parseFloat(item.roll || 0),
            pitch: parseFloat(item.pitch || 0)
        }));

        // Log session distribution
        const sessions = [...new Set(historyData.map(r => r.session))].sort();
        console.log(`🔍 Sessions found in data: [${sessions.join(', ')}]`);

        // Verify filter correctness
        if (sessionNum > 0) {
            const mismatched = historyData.filter(r => r.session !== sessionNum);
            if (mismatched.length > 0) {
                console.warn(`⚠️ ${mismatched.length} records have session != ${sessionNum}`);
            } else {
                console.log(`✅ All ${historyData.length} records = session #${sessionNum}`);
            }
        }

        updateDisplay();
        console.log(`✅ Done — ${historyData.length} records displayed`);

    } catch (error) {
        console.error('❌ Failed to load history:', error);
        historyData = [];
        updateDisplay();
    } finally {
        if (refreshBtn) {
            refreshBtn.disabled = false;
            refreshBtn.innerHTML = '<i class="fas fa-rotate text-xs"></i> Refresh';
        }
    }
}

// ============ UPDATE DISPLAY ============
function updateDisplay() {
    const count = historyData.length;

    // Helper: safe textContent setter
    const setText = (id, val) => {
        const el = document.getElementById(id);
        if (el) el.textContent = val;
    };

    // Update stats
    setText('totalRecords', count);
    const recordEl = document.getElementById('recordCount');
    if (recordEl) recordEl.innerHTML = `<i class="fas fa-database text-xs"></i> Records: <strong class="text-text dark:text-textDark">${count}</strong>`;

    // Active session
    const activeEl = document.getElementById('activeSession');
    if (activeEl) {
        if (selectedSession === 0) {
            activeEl.textContent = 'All Sessions';
        } else {
            const found = sessionList.find(s => Number(s.session) === Number(selectedSession));
            activeEl.textContent = found ? found.session_name : `Session #${selectedSession}`;
        }
    }

    if (count === 0) {
        setText('dateRange', '-');
        setText('avgTemp', '-');

        // Clear charts
        if (historyAccelChart) {
            historyAccelChart.data.labels = [];
            historyAccelChart.data.datasets.forEach(ds => ds.data = []);
            historyAccelChart.update('none');
        }
        if (historyGyroChart) {
            historyGyroChart.data.labels = [];
            historyGyroChart.data.datasets.forEach(ds => ds.data = []);
            historyGyroChart.update('none');
        }

        // Clear table
        const tbody = document.getElementById('historyTableBody');
        if (tbody) tbody.innerHTML = '';
        return;
    }

    // Date range
    const dates = [...new Set(historyData.map(d => d.date))].sort();
    setText('dateRange', dates.length > 0 ? `${dates[0]} - ${dates[dates.length - 1]}` : '-');

    // Avg temperature
    const avgTemp = historyData.reduce((sum, d) => sum + d.temperature, 0) / historyData.length;
    setText('avgTemp', `${avgTemp.toFixed(1)} °C`);

    // Update charts
    const labels = historyData.map(d => d.time);
    const chartStep = Math.max(1, Math.floor(historyData.length / 50));

    const sampledLabels = labels.filter((_, i) => i % chartStep === 0);
    const sampledAccelX = historyData.filter((_, i) => i % chartStep === 0).map(d => d.accel.x);
    const sampledAccelY = historyData.filter((_, i) => i % chartStep === 0).map(d => d.accel.y);
    const sampledAccelZ = historyData.filter((_, i) => i % chartStep === 0).map(d => d.accel.z);
    const sampledGyroX = historyData.filter((_, i) => i % chartStep === 0).map(d => d.gyro.x);
    const sampledGyroY = historyData.filter((_, i) => i % chartStep === 0).map(d => d.gyro.y);
    const sampledGyroZ = historyData.filter((_, i) => i % chartStep === 0).map(d => d.gyro.z);

    if (historyAccelChart) {
        historyAccelChart.data.labels = sampledLabels;
        historyAccelChart.data.datasets[0].data = sampledAccelX;
        historyAccelChart.data.datasets[1].data = sampledAccelY;
        historyAccelChart.data.datasets[2].data = sampledAccelZ;
        historyAccelChart.update('none');
    }

    if (historyGyroChart) {
        historyGyroChart.data.labels = sampledLabels;
        historyGyroChart.data.datasets[0].data = sampledGyroX;
        historyGyroChart.data.datasets[1].data = sampledGyroY;
        historyGyroChart.data.datasets[2].data = sampledGyroZ;
        historyGyroChart.update('none');
    }

    // Update table
    renderTable();
}

// ============ RENDER TABLE ============
function renderTable() {
    const tbody = document.getElementById('historyTableBody');
    if (!tbody) return;

    tbody.innerHTML = '';

    historyData.forEach((d, i) => {
        const tr = document.createElement('tr');
        tr.className = "hover:bg-gray-50 dark:hover:bg-slate-800/50 transition-colors";
        const sessColor = d.session > 0 ? 'text-primary dark:text-primaryDark' : 'text-textSecondary dark:text-textSecondaryDark';
        tr.innerHTML = `
            <td class="px-3 py-2.5 text-sm text-textSecondary dark:text-textSecondaryDark">${d.id}</td>
            <td class="px-3 py-2.5 text-sm font-mono font-medium ${sessColor}">${d.session || '-'}</td>
            <td class="px-4 py-2.5 text-sm font-mono text-text dark:text-textDark">${d.time}</td>
            <td class="px-4 py-2.5 text-sm text-textSecondary dark:text-textSecondaryDark">${d.date}</td>
            <td class="px-3 py-2.5 text-sm font-mono text-right text-text dark:text-textDark">${d.accel.x.toFixed(2)}</td>
            <td class="px-3 py-2.5 text-sm font-mono text-right text-text dark:text-textDark">${d.accel.y.toFixed(2)}</td>
            <td class="px-3 py-2.5 text-sm font-mono text-right text-text dark:text-textDark">${d.accel.z.toFixed(2)}</td>
            <td class="px-3 py-2.5 text-sm font-mono text-right text-text dark:text-textDark">${d.gyro.x.toFixed(2)}</td>
            <td class="px-3 py-2.5 text-sm font-mono text-right text-text dark:text-textDark">${d.gyro.y.toFixed(2)}</td>
            <td class="px-3 py-2.5 text-sm font-mono text-right text-text dark:text-textDark">${d.gyro.z.toFixed(2)}</td>
            <td class="px-3 py-2.5 text-sm font-mono text-right text-text dark:text-textDark">${d.temperature.toFixed(1)}</td>
            <td class="px-3 py-2.5 text-sm font-mono text-right text-text dark:text-textDark">${d.roll.toFixed(1)}</td>
            <td class="px-3 py-2.5 text-sm font-mono text-right text-text dark:text-textDark">${d.pitch.toFixed(1)}</td>
        `;
        tbody.appendChild(tr);
    });
}

// ============ LOAD FROM CSV FILE ============
function loadFromCSV() {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.csv';

    input.addEventListener('change', function(e) {
        const file = e.target.files[0];
        if (!file) return;

        const reader = new FileReader();
        reader.onload = function(event) {
            try {
                const text = event.target.result;
                const lines = text.trim().split('\n');

                if (lines.length < 2) {
                    alert('CSV file is empty or has no data rows.');
                    return;
                }

                // Parse header to determine format
                const header = lines[0].toLowerCase();
                const isMpuFormat = header.includes('accel') || header.includes('gyro');

                let records = [];

                if (isMpuFormat) {
                    // Format: No,Waktu,AccelX,AccelY,AccelZ,GyroX,GyroY,GyroZ,Temperature,Roll,Pitch
                    for (let i = 1; i < lines.length; i++) {
                        const cols = lines[i].split(',');
                        if (cols.length < 11) continue;

                        records.push({
                            id: i,
                            time: cols[1]?.trim() || '',
                            date: '',
                            accel: {
                                x: parseFloat(cols[2]) || 0,
                                y: parseFloat(cols[3]) || 0,
                                z: parseFloat(cols[4]) || 0
                            },
                            gyro: {
                                x: parseFloat(cols[5]) || 0,
                                y: parseFloat(cols[6]) || 0,
                                z: parseFloat(cols[7]) || 0
                            },
                            temperature: parseFloat(cols[8]) || 0,
                            roll: parseFloat(cols[9]) || 0,
                            pitch: parseFloat(cols[10]) || 0
                        });
                    }
                } else {
                    // Try to detect columns by position
                    for (let i = 1; i < lines.length; i++) {
                        const cols = lines[i].split(',');
                        if (cols.length < 7) continue;

                        records.push({
                            id: i,
                            time: cols[1] || '',
                            date: cols[2] || '',
                            accel: {
                                x: parseFloat(cols[3]) || 0,
                                y: parseFloat(cols[4]) || 0,
                                z: parseFloat(cols[5]) || 0
                            },
                            gyro: {
                                x: parseFloat(cols[6]) || 0,
                                y: parseFloat(cols[7]) || 0,
                                z: parseFloat(cols[8]) || 0
                            },
                            temperature: parseFloat(cols[9]) || 0,
                            roll: parseFloat(cols[10]) || 0,
                            pitch: parseFloat(cols[11]) || 0
                        });
                    }
                }

                if (records.length === 0) {
                    alert('No valid data found in the CSV file.');
                    return;
                }

                historyData = records;
                updateDisplay();
                console.log(`✅ Loaded ${historyData.length} records from CSV`);

            } catch (err) {
                console.error('❌ CSV parse error:', err);
                alert('Failed to parse CSV file. Please check the format.');
            }
        };
        reader.readAsText(file);
    });

    input.click();
}

// ============ EXPORT HISTORY TO CSV ============
function exportHistoryCSV() {
    if (historyData.length === 0) {
        alert('No data to export! Load data first.');
        return;
    }

    let csv = 'No,Waktu,AccelX,AccelY,AccelZ,GyroX,GyroY,GyroZ,Temperature,Roll,Pitch\n';
    historyData.forEach((d, i) => {
        csv += `${i+1},${d.time},${d.accel.x.toFixed(2)},${d.accel.y.toFixed(2)},${d.accel.z.toFixed(2)},${d.gyro.x.toFixed(2)},${d.gyro.y.toFixed(2)},${d.gyro.z.toFixed(2)},${d.temperature.toFixed(1)},${d.roll.toFixed(1)},${d.pitch.toFixed(1)}\n`;
    });

    const blob = new Blob([csv], { type: 'text/csv' });
    const url = window.URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `mpu6050_history_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();

    try {
        window.URL.revokeObjectURL(url);
    } catch (e) {
        console.warn('⚠️ Could not revoke object URL:', e);
    }
}

// ============ INISIALISASI UTAMA ============
document.addEventListener('DOMContentLoaded', function() {
    // Set year in footer
    const yearEl = document.getElementById('year');
    if (yearEl) yearEl.textContent = new Date().getFullYear();

    // Init theme toggle
    initThemeToggle();

    // Init charts
    initCharts();

    // Fetch session list then load data
    fetchSessions().then(() => {
        // Auto-load data on page load (All Sessions by default)
        loadHistory();
    });

    // Event listeners
    const refreshBtn = document.getElementById('refreshBtn');
    if (refreshBtn) refreshBtn.addEventListener('click', loadHistory);

    const loadFileBtn = document.getElementById('loadFromFileBtn');
    if (loadFileBtn) loadFileBtn.addEventListener('click', loadFromCSV);

    const exportBtn = document.getElementById('exportHistoryBtn');
    if (exportBtn) exportBtn.addEventListener('click', exportHistoryCSV);

    // Close session dropdown when clicking outside
    document.addEventListener('click', function(e) {
        const dropdown = document.getElementById('sessionSelect');
        const trigger = dropdown?.previousElementSibling;
        if (dropdown && !dropdown.classList.contains('hidden') && !e.target.closest('.relative')) {
            dropdown.classList.add('hidden');
            const chevron = document.getElementById('sessionChevron');
            if (chevron) {
                chevron.classList.remove('fa-chevron-up');
                chevron.classList.add('fa-chevron-down');
            }
        }
    });
});
