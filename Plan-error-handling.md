# 🧾 Plan & Error Handling — MPU6050 Dashboard

> Dokumentasi semua kendala, solusi yang sudah dicoba (gagal), dan rencana solusi alternatif.

---

## 📋 Masalah Utama Saat Ini

**Tombol "Simulasi" tidak menghasilkan output apapun di dashboard** — walau WebSocket terhubung, grafik, tabel, dan live data tidak berubah.

---

## 🔁 Recap Semua Solusi yang Sudah Dicoba (Gagal)

### 1. ✅ Solusi: Server-side Simulation via WebSocket
| Aspek | Detail |
|-------|--------|
| **Cara** | `toggleSimulation()` di `script.js` kirim `{ type: 'command', cmd: 'simulate' }` via WS. Server panggil `startSimulation()` → `setInterval` generate fake data 10Hz → broadcast ke semua web clients |
| **Status** | ❌ **GAGAL** — Tombol berubah jadi "Stop Simulasi" (UI berubah) tapi data tidak tampil |
| **Penyebab** | Client di `ws.onmessage` hanya proses data jika `isReading === true`. Simulasi **tidak** mengubah `isReading`. Default `false`. Data datang dari server tapi diabaikan. |

### 2. ✅ Solusi: Auto-start Reading saat Simulasi
| Aspek | Detail |
|-------|--------|
| **Cara** | Memanggil `startReading()` sebelum/bersamaan dengan aktivasi simulasi |
| **Status** | ❌ **GAGAL** — Di kode sebelumnya, `startReading()` increment `currentSession` setiap dipanggil, menyebabkan session loncat. |
| **Penyebab** | `startReading()` tidak idempotent — setiap panggil naikkan session. Simulasi + reading menjadi kacau. |

### 3. ✅ Solusi: Auto-save ke SQLite via WebSocket Relay
| Aspek | Detail |
|-------|--------|
| **Cara** | Server langsung insert data ESP/simulasi ke DB via `pushDbWrite()` + `flushDbQueue()` setiap 1 detik |
| **Status** | ❌ **GAGAL** — Terjadi SQLITE_BUSY karena write bersamaan dari WebSocket + HTTP |
| **Penyebab** | WAL mode + busy_timeout sudah di-set, tapi write queue tetap tabrakan. |

### 4. ✅ Solusi: DB Write Queue (Batch Insert)
| Aspek | Detail |
|-------|--------|
| **Cara** | Semua write melalui queue, batch 200 data per flush, retry jika BUSY |
| **Status** | ⚠️ **SEBAGIAN BERHASIL** — SQLITE_BUSY berkurang tapi tidak hilang total |
| **Penyebab** | `session_record` write masih langsung (tidak di-queue) dan bisa collide dengan `flushDbQueue`. |

### 5. ✅ Solusi: Session Management dengan `currentSessionDatabase`
| Aspek | Detail |
|-------|--------|
| **Cara** | Fetch `latest session` dari DB saat startup, `currentSession` di-set ke `currentSessionDatabase + 1` |
| **Status** | ❌ **GAGAL** — Session increment logic tidak konsisten antara `fetchLatestSession()` dan `/api/current-session` |
| **Penyebab** | Ada 2 endpoint berbeda (`/api/session/latest` dan `/api/current-session`) dengan query berbeda, kadang return beda nilai. |

### 6. ✅ Solusi: mDNS untuk ESP Discovery
| Aspek | Detail |
|-------|--------|
| **Cara** | Server publish mDNS sebagai `gyro-server.local`. ESP coba resolve via `MDNS.queryHost()` |
| **Status** | ❌ **GAGAL** — mDNS tidak reliable di banyak jaringan Windows |
| **Penyebab** | Windows mDNS resolver tidak konsisten. Solusi: WiFiManager portal manual entry IP. |

### 7. ❌ Bug Teridentifikasi: Fungsi `saveDataToSQLite` Hilang
| Aspek | Detail |
|-------|--------|
| **Cara** | `script.js` baris ~842: `saveToDBBtn.addEventListener('click', saveDataToSQLite)` |
| **Status** | ❌ **RUSAK** — Fungsi `saveDataToSQLite` tidak ada di `public/script.js`, hanya ada di `script-backup.js` |
| **Dampak** | Tombol "Simpan ke DB" akan throw `ReferenceError` saat diklik (tapi tidak pengaruh ke tombol Simulasi secara langsung) |
| **Fix** | Salin fungsi `saveDataToSQLite` dari `script-backup.js` ke `public/script.js` |

---

## 🔬 Analisis Akar Masalah: Simulasi Tidak Tampil

### Diagram Alur Data Saat Ini (Broken)

```
┌──────────────┐    WS: simulate     ┌──────────────────┐
│  Browser     │ ──────────────────►  │  Node Server     │
│  script.js   │                      │  server.js       │
└──────┬───────┘                      └────────┬─────────┘
       │                                      │
       │  toggleSimulation()                   │  startSimulation()
       │  - ubah UI button                     │  - setInterval 100ms
       │  - kirim WS command                   │  - generate fakeData
       │                                      │  - broadcast ke webClients
       │                                      │
       │  ◄───── WS: fakeData (broadcast) ────┘
       │
       ▼
  ws.onmessage:
  ┌─────────────────────────────────────┐
  │  if (isReading) {                   │  ← isReading = false!
  │      updateCharts(data);            │  ← **TIDAK PERNAH DIPANGGIL**
  │  }                                  │
  └─────────────────────────────────────┘
         ↓
  ❌ Grafik tidak update
  ❌ Tabel tidak bertambah
  ❌ Live data tidak berubah
```

### Root Cause #1: `isReading` Guard
File: `public/script.js` — di `ws.onmessage`:
```javascript
if (isReading) {
    updateCharts(sensorData);
}
```
`isReading` hanya di-set `true` oleh `startReading()` (tombol "Mulai Baca"). Simulasi tidak pernah menyentuh variable ini.

### Root Cause #2: Server Tidak Tahu Client Sedang "Reading"
`startSimulation()` di server cek `activeReadingSessions.size > 0` sebelum queue DB write. Jika client belum kirim `{ cmd: 'start' }`, data simulasi tidak disimpan ke DB.

### Root Cause #3: Dua Endpoint Session Berbeda
- `/api/session/latest` — query `session_record`
- `/api/current-session` — query `MAX(session)` dari `session_record`
Keduanya bisa return nilai berbeda jika ada session tanpa record.

---

## 💡 Alternatif & Solusi yang Dijamin Berhasil

### Opsi A: [✅ PALING RECOMMENDED] Client-Side Simulation (Langsung di Browser)

**Konsep**: Generate fake data **langsung di browser** tanpa perlu WebSocket server. Bypass semua masalah koneksi.

**Cara Kerja**:
1. `toggleSimulation()` → mulai `setInterval` di `script.js`
2. Setiap interval: generate `fakeData`, panggil `updateCharts(fakeData)` langsung
3. Data juga masuk ke `localDataBuffer` untuk bisa disimpan
4. Tidak perlu server sama sekali untuk tampilan
5. Server-side simulation tetap bisa jalan untuk testing DB

**Kelebihan**:
- ✅ Tidak bergantung WebSocket
- ✅ Tidak perlu `isReading = true`
- ✅ Instant response — data langsung muncul
- ✅ Bisa testing UI tanpa ESP dan tanpa server
- ✅ Data bisa disimpan ke DB via "Simpan ke DB"
- ✅ Paling sederhana dan paling reliable

**Kekurangan**:
- Data tidak otomatis ke DB (harus klik "Simpan ke DB")
- Tidak menguji server WebSocket

### Opsi B: Auto-set `isReading = true` saat Simulasi

**Konsep**: Di `toggleSimulation()`, jika `isSimulating` menjadi true, set `isReading = true` dan kirim `{ cmd: 'start' }` ke server.

**Cara Kerja**:
```javascript
function toggleSimulation() {
    isSimulating = !isSimulating;
    if (isSimulating) {
        isReading = true;  // ← TAMBAHKAN INI
        ws.send(JSON.stringify({ type: 'command', cmd: 'start' }));
        ws.send(JSON.stringify({ type: 'command', cmd: 'simulate' }));
        // update UI...
    } else {
        isReading = false;
        ws.send(JSON.stringify({ type: 'command', cmd: 'stop_simulate' }));
        ws.send(JSON.stringify({ type: 'command', cmd: 'stop' }));
        // update UI...
    }
}
```

**Kelebihan**: Tetap gunakan server simulation, data bisa auto-save ke DB.
**Kekurangan**: Masih butuh WebSocket — jika WS disconnect, simulasi mati. Session increment `startReading()` mesti di-handle.

### Opsi C: Hapus Guard `isReading` dari `ws.onmessage`

**Konsep**: Proses SEMUA data yang datang dari WebSocket, tanpa guard `isReading`.

**Kelebihan**: Semua data otomatis tampil (ESP, simulasi, dll).
**Kekurangan**: Bisa menampilkan data dari ESP padahal user belum klik "Mulai Baca". Tapi ini sebenarnya wajar karena data memang datang.

### Opsi D: Hybrid — Client Simulasi + Opsional Server Broadcast

**Konsep**: Gabungan Opsi A + B.
1. Client-side `setInterval` untuk generate & tampilkan data (pasti berhasil)
2. Jika WebSocket connected, kirim juga ke server untuk disimpan di DB
3. Jika WebSocket disconnect, simulasi tetap jalan di client

**Kelebihan**: Paling fault-tolerant. Simulasi tetap jalan meski server mati.
**Kekurangan**: Sedikit lebih kompleks.

---

## 🎯 Rekomendasi Final

### Pilih **Opsi A (Client-Side Simulation)** karena:
1. ✅ **Paling sederhana** — ±20 baris kode
2. ✅ **Paling reliable** — tidak butuh server/WS sama sekali
3. ✅ **Instant feedback** — user lihat data langsung
4. ✅ **Data bisa disimpan** — masuk ke `localDataBuffer` → simpan ke DB via "Simpan ke DB"
5. ✅ **Tidak mengganggu flow ESP** — simulation mode terpisah dari real data

### Implementasi:

```javascript
// DI script.js — Client-Side Simulation

let simulationClientInterval = null;

function toggleSimulation() {
    if (!ws || ws.readyState !== WebSocket.OPEN) {
        alert('Tidak terhubung ke server!');
        return;
    }
    
    isSimulating = !isSimulating;
    const btn = document.getElementById('simulateBtn');
    const btnText = document.getElementById('simulateBtnText');
    
    if (isSimulating) {
        // Pastikan isReading = true agar data diproses
        // (tapi kita akan bypass guard dengan langsung panggil updateCharts)
        
        // Mulai client-side simulation
        startClientSimulation();
        
        // Juga kirim perintah ke server untuk simpan ke DB (opsional)
        ws.send(JSON.stringify({ type: 'command', cmd: 'simulate' }));
        
        if (btn) {
            btn.classList.remove('bg-amber-500', 'hover:bg-amber-600');
            btn.classList.add('bg-red-500', 'hover:bg-red-600');
        }
        if (btnText) btnText.textContent = 'Stop Simulasi';
    } else {
        stopClientSimulation();
        ws.send(JSON.stringify({ type: 'command', cmd: 'stop_simulate' }));
        
        if (btn) {
            btn.classList.remove('bg-red-500', 'hover:bg-red-600');
            btn.classList.add('bg-amber-500', 'hover:bg-amber-600');
        }
        if (btnText) btnText.textContent = 'Simulasi';
    }
}

let simCount = 0;

function startClientSimulation() {
    if (simulationClientInterval) return;
    simCount = 0;
    
    simulationClientInterval = setInterval(() => {
        simCount++;
        const t = Date.now() * 0.001;
        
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
        
        // Panggil langsung — bypass guard isReading
        updateCharts(fakeData);
    }, 100); // 10 Hz
}

function stopClientSimulation() {
    if (simulationClientInterval) {
        clearInterval(simulationClientInterval);
        simulationClientInterval = null;
    }
}
```

### ⚠️ Catatan Penting Lain:
1. **Fungsi `saveDataToSQLite`** harus ditambahkan ke `public/script.js` (dari backup)
2. **Dua endpoint session** (`/api/current-session` vs `/api/session/latest`) harus disatukan
3. **CSS class `text-warning`** mungkin tidak ada — gunakan `text-amber-500` saja

---

## 📌 Checklist Perbaikan

- [ ] Implementasi Client-Side Simulation (Opsi A)
- [ ] Tambahkan fungsi `saveDataToSQLite`
- [ ] Perbaiki `sessionBadge` untuk menunjukkan session aktif
- [ ] Test simulasi tanpa WebSocket server
- [ ] Test simulasi + simpan ke DB

---

## 🔬 Analisis Masalah ESP mDNS

### Output Serial Monitor ESP
```
Resolving gyro-server.local... GAGAL (coba lagi 30s)
```
ESP mencoba 5 metode resolusi server — semuanya gagal:

| Step | Metode | Hasil |
|------|--------|-------|
| 1 | `IPAddress.fromString(serverHostname)` | ❌ Gagal (hostname bukan IP) |
| 2 | `MDNS.queryHost("gyro-server")` — mDNS query | ❌ Gagal |
| 3 | `WiFi.hostByName("gyro-server.local")` — DNS mDNS | ❌ Gagal |
| 4 | `WiFi.hostByName("gyro-server")` — DNS fallback | ❌ Gagal |
| 5 | Retry 30 detik | 🔄 Loop |

### Penyebab
- mDNS (Bonjour/Avahi) **tidak reliable** di banyak jaringan Windows
- Windows tidak secara default merespon query mDNS `.local` dari ESP
- Firewall Windows bisa memblokir port mDNS (5353 UDP)

### Solusi yang Tersedia

#### Solusi 1: [✅ PALING MUDAH] Manual IP via WiFiManager (sudah ada)
1. Reset ESP → connect ke WiFi `MPU6050-Setup`
2. Buka `192.168.4.1` di browser
3. Isi **"Server address"** dengan IP komputer (contoh: `192.168.1.9`)
4. ESP akan langsung connect via IP (Step 1 berhasil parse sebagai IP)

Di serial akan muncul:
```
Resolving 192.168.1.9... OK (IP) -> 192.168.1.9
🔌 WS 192.168.1.9:3000...
✅ WS terhubung!
```

#### Solusi 2: Perbaiki mDNS di Windows
Install Bonjour (Apple) atau enable mDNS responder:
```powershell
# Install Bonjour Print Services for Windows (gratis dari Apple)
# Atau enable LLMNR sebagai fallback
```

#### Solusi 3: [KODE] Tambahkan Broadcast Discovery di Server
Server kirim UDP broadcast, ESP dengarkan. Tapi kompleks.

#### Solusi 4: [KODE] Server Tampilkan QR Code IP
Di halaman utama server, tampilkan QR code berisi `ws://IP:3000` untuk discan ESP.

---

## 🚧 Rencana Kerja Selanjutnya

### Prioritas 1: Fix ESP Connection
- [ ] Test manual IP entry via WiFiManager portal (paling mudah)
- [ ] Jika berhasil, dokumentasikan langkah-langkahnya
- [ ] Alternatif: tambahkan UDP broadcast discovery di server

### Prioritas 2: Perbaikan Auto-Save Simulation
- [x] `flushSimulationBuffer()` — kirim data tiap 1 detik
- [x] `stopSimulationAutoSave()` — flush sisa data saat stop
- [x] Buffer rollback jika fetch gagal

### Prioritas 3: Perbaikan Kode Server
- [ ] Satukan endpoint `/api/current-session` dan `/api/session/latest`
- [ ] Queue `session_record` write juga (cegah SQLITE_BUSY)
- [ ] Ganti `text-warning` CSS class dengan `text-amber-500`

---

## 📌 Checklist Perbaikan

- [x] Implementasi Client-Side Simulation (Opsi A)
- [x] Tambahkan fungsi `saveDataToSQLite`
- [x] Auto-save simulation data ke DB tiap 1 detik
- [x] Perbaiki `sessionBadge` untuk menunjukkan session aktif
- [x] Hapus `stopAutoSave()` yang tidak ada
- [x] ESP: Serial data output (prefix `SENSOR:`) — selalu kirim via USB
- [x] `serial_bridge.py` — Python bridge Serial → HTTP
- [x] `requirements.txt` — dependencies Python
- [x] Dokumentasi cara pakai kabel USB di plan doc
- [ ] Test ESP via kabel USB + serial_bridge.py

---

## 🔌 Solusi Alternatif: Offline via Kabel USB (Serial Bridge)

### Konsep
Gunakan kabel USB untuk komunikasi ESP → komputer. **100% offline, tidak perlu WiFi/WebSocket/mDNS.**

```
ESP ──USB Cable──► serial_bridge.py ──HTTP──► Node.js Server ──► Browser
                      (Python)           localhost:3000
```

### Komponen Baru

| File | Fungsi |
|------|--------|
| `sketch_jul1a/sketch_jul1a.ino` | `sendSensorData()` sekarang **selalu kirim via Serial** dengan prefix `SENSOR:` — tidak butuh WS |
| `serial_bridge.py` | Baca Serial dari ESP, kirim batch ke `/api/data-batch` via HTTP |

### Cara Pakai

```bash
# Terminal 1: Jalankan server
cd d:\MyProject\gyro-data-web
node server.js

# Terminal 2: Jalankan serial bridge (colok ESP dulu via USB)
python serial_bridge.py

# Atau tentukan COM port manual:
python serial_bridge.py --port COM3
```

### Keuntungan vs WiFi/WS

| Aspek | WiFi + WS (Sebelum) | Kabel USB (Sekarang) |
|-------|---------------------|----------------------|
| Koneksi | ❌ mDNS gagal, WS putus | ✅ Stabil — kabel fisik |
| Kecepatan | ❌ Ada delay/resolusi | ✅ Real-time 10Hz |
| Setup ESP | ❌ WiFiManager + config | ✅ Colok USB, selesai |
| Daya | ❌ Baterai/adaptor | ✅ Listrik dari USB |
| Debugging | ❌ Susah lihat error | ✅ Serial monitor langsung |
| Kompleksitas | ❌ Banyak library | ✅ `Serial.println()` saja |

### Data Flow Detail

```
ESP (setiap 100ms):
  sendSensorData()
    ├── buildJsonPayload() → JSON string
    ├── if wsConnected → webSocket.sendTXT(j)    ← WiFi tetap dicoba
    └── Serial.println("SENSOR:" + j)             ← ALWAYS via USB

serial_bridge.py (setiap 1 detik / 10 data):
  Baca baris → filter "SENSOR:" → parse JSON → buffer
  ↓ setiap 1 detik
  POST /api/data-batch (batch 10 data)
  ↓
  Server simpan ke SQLite
```

### Instalasi Dependencies

```bash
pip install pyserial requests
```

Atau lewat `requirements.txt`:
```txt
pyserial>=3.5
requests>=2.28
```

---

## Note Progress Tes dari Developer (Jangan diubah, harus di bagian paling bawah file ini, hanya boleh ditambahkan oleh developer, anda sebagai agent AI hanya boleh membaca bagian ini)

**Tes 1 - 6 Juli 2026 :**
1. ✅ Dalam mode simulasi, data berhasil disimpan ke database tapi hanya jika user menekan tombol "Simpan ke DB", harusnya simpan otomatis tiap 1 detik
2. ✅ Hal ini juga mengindikasikan bahwa database SQLite bisa ditulis atau artinya tidak sibuk/busy.
3. ❌ Untuk pengetesan asli data dari sensor tidak bisa/tidak ada data yang masuk
4. ❌ Output di serial monitor arduino menunjukkan sensor berhasil membaca tapi tertulis WS: OFF dan "Resolving gyro-server.local... GAGAL (coba lagi 30s)"

**Tes 2 - 6 Juli 2026 (Setelah Fix Auto-Save):**
| Item | Status | Detail |
|------|--------|--------|
| Client-Side Simulation | ✅ FIXED | Data tampil langsung di grafik/tabel tanpa perlu `isReading` |
| Auto-Save Simulasi ke DB | ✅ FIXED | `flushSimulationBuffer()` kirim data ke `/api/data-batch` tiap 1 detik |
| stopAutoSave() hilang | ✅ FIXED | Diganti `stopClientSimulation()` di `clearCharts()` |
| saveDataToSQLite() hilang | ✅ FIXED | Ditambahkan dari backup, pakai `API_BASE` biar dinamis |
| ESP mDNS: gyro-server.local | ❌ BELUM | ESP tidak bisa resolve mDNS, WS selalu OFF |

contoh output di serial monitor :

18:10:58.873 -> --- DATA ---
18:10:58.873 -> Accel: 0.92 -0.55 8.87 | Gyro: -0.01 -0.00 0.01 | Temp: 29.8 | #0 | WS:OFF
18:11:03.897 -> ❌ WS putus
18:11:03.897 -> 🔌 WS 192.168.1.14:3000...