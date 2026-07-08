## NOTE!!
### README MASIH DALAM PENYESUAIAN KARENA PERUBAHAN SKEMA

# MPU6050 Website Sensor Reader 📊

**Sistem monitoring data sensor MPU6050 (Accelerometer & Gyroscope) berbasis ESP8266** — Sebuah web application yang menampilkan data pembacaan sensor secara real-time melalui dashboard interaktif, menyimpan riwayat data ke database SQLite, dan menyediakan fitur analisis data historis.

Project ini terdiri dari **dua komponen utama**:
1. **ESP8266 (Hardware)** — Mikrokontroler yang terhubung dengan sensor MPU6050, mengirim data accelerometer, gyroscope, dan suhu ke server secara real-time via koneksi WebSocket maupun HTTP.
2. **Web Application (Backend + Frontend)** — Server Node.js/Express dengan database SQLite sebagai backend API, dilengkapi dashboard interaktif untuk visualisasi data dan halaman history untuk meninjau data sesi sebelumnya.

## ✨ Fitur

- 📡 **Real-time Dashboard** — Menampilkan data accelerometer dan gyroscope secara langsung dari ESP8266 via WebSocket
- 📊 **Visualisasi Chart** — Grafik interaktif menggunakan Chart.js
- 💾 **Penyimpanan SQLite** — Semua data sensor tersimpan rapi di database lokal
- 📜 **History Record** — Lihat dan analisis data dari sesi sebelumnya
- 🌙 **Dark Mode** — Tampilan dengan tema gelap/terang yang dapat diatur
- 📥 **CSV Export** — Ekspor data sensor ke file CSV
- 🔄 **Batch Data Insertion** — Mendukung pengiriman data dalam jumlah besar sekaligus dari ESP8266

## 🛠️ Prasyarat

Sebelum memulai, pastikan Anda telah menginstal:

- **Node.js** (versi 14 atau lebih baru) — [Download Node.js](https://nodejs.org/)
- **npm** (biasanya sudah termasuk dengan Node.js)
- **Git** (untuk clone repository) — [Download Git](https://git-scm.com/)

## 🚀 Cara Install & Menjalankan

Ikuti langkah-langkah berikut untuk menjalankan project ini di komputer Anda:

### 1. Clone Repository

```bash
git clone https://github.com/Wildan-bin/MPU6050-Website-Sensor-Reader.git
cd MPU6050-Website-Sensor-Reader
```

> Jika Anda mendownload file ZIP, ekstrak terlebih dahulu, lalu buka folder tersebut di terminal/command prompt.

### 2. Install Dependencies

```bash
npm install
```

Perintah ini akan menginstal semua package yang diperlukan, yaitu:
- `express` — Web server framework
- `sqlite3` — Database SQLite lokal
- `cors` — Middleware untuk mengizinkan akses dari domain lain
- `dotenv` — Manajemen konfigurasi via file `.env`

### 3. (Opsional) Konfigurasi Environment

Buat file `.env` di root folder project jika ingin mengubah pengaturan default:

```env
PORT=3000
DB_PATH=./gyro.db
```

| Variable | Default | Deskripsi |
|----------|---------|-----------|
| `PORT` | `3000` | Port untuk menjalankan server |
| `DB_PATH` | `./gyro.db` | Lokasi file database SQLite |

### 4. Jalankan Server

**Mode Production:**
```bash
npm start
```

**Mode Development (dengan auto-reload):**
```bash
npm run dev
```

Server akan berjalan di `http://localhost:3000`.

### 5. Buka Dashboard

Buka browser dan akses:

- **Dashboard Real-time:** `http://localhost:3000`
- **History Record:** `http://localhost:3000/history.html`

## 🔧 Konfigurasi ESP8266

### Untuk mengirim data dari ESP8266 ke server:

1. **Kirim data individual:**
   ```http
   POST http://YOUR_COMPUTER_IP:3000/api/data
   Content-Type: application/json

   {
     "device_id": "ESP8266_MPU6050",
     "timestamp": 1698000000000,
     "data_count": 1,
     "session": 1,
     "accel": { "x": 0.12, "y": -0.01, "z": 1.02 },
     "gyro": { "x": 0.5, "y": -0.2, "z": 0.1 },
     "temperature": 28.5,
     "roll": 1.5,
     "pitch": -2.3
   }
   ```

2. **Kirim data dalam batch (lebih efisien):**
   ```http
   POST http://YOUR_COMPUTER_IP:3000/api/data-batch
   Content-Type: application/json

   {
     "data": [
       {
         "device_id": "ESP8266_MPU6050_BATCH",
         "timestamp": 1698000000000,
         "data_count": 1,
         "session": 1,
         "accel": { "x": 0.12, "y": -0.01, "z": 1.02 },
         "gyro": { "x": 0.5, "y": -0.2, "z": 0.1 },
         "temperature": 28.5,
         "roll": 1.5,
         "pitch": -2.3
       }
     ]
   }
   ```

> **Catatan:** Ganti `YOUR_COMPUTER_IP` dengan IP address komputer Anda (misal: `192.168.1.10`). Pastikan ESP8266 dan komputer berada di jaringan yang sama.

### Untuk koneksi WebSocket (Dashboard Real-time):

Buka file `public/script.js` dan ubah nilai `WS_URL` dengan IP ESP8266 Anda:

```javascript
const WS_URL = "ws://192.168.1.17:81"; // GANTI DENGAN IP ESP8266 ANDA!
```

## 📡 API Endpoints

| Method | Endpoint | Deskripsi |
|--------|----------|-----------|
| `GET` | `/api/health` | Cek status server |
| `GET` | `/api/data?limit=5000&offset=0&session=1` | Ambil data sensor (bisa difilter per session) |
| `POST` | `/api/data` | Kirim satu data sensor |
| `POST` | `/api/data-batch` | Kirim banyak data sekaligus |
| `GET` | `/api/sessions` | Ambil daftar semua session |
| `GET` | `/api/session/latest` | Ambil session terbaru |
| `POST` | `/api/session/save` | Simpan/catat sebuah session |

## 📁 Struktur Project

```
MPU6050-Website-Sensor-Reader/
├── public/
│   ├── index.html          # Halaman dashboard real-time
│   ├── script.js           # Logika dashboard real-time
│   ├── history.html        # Halaman history record
│   └── history.js          # Logika history record
├── server.js               # Backend server (Express + SQLite)
├── firebase-config.js      # Konfigurasi Firebase (alternatif)
├── style.css               # Styling (legacy)
├── package.json            # Konfigurasi npm & dependencies
├── firebase-config.js      # Konfigurasi Firebase
└── *.csv                   # File data CSV (hasil ekspor)
```

## 📥 Import Data dari CSV

Project ini mendukung file CSV hasil ekspor data MPU6050. Letakkan file CSV di root folder, format nama file:

```
mpu6050_data_YYYY-MM-DD.csv
```

## 🐛 Troubleshooting

| Masalah | Solusi |
|---------|--------|
| `npm install` gagal | Pastikan Node.js terinstal dengan benar. Coba jalankan `node -v` untuk cek versi |
| Port 3000 sudah dipakai | Ubah PORT di file `.env` atau set environment variable `PORT=3001` |
| ESP8266 tidak bisa terhubung | Pastikan ESP8266 dan komputer berada di jaringan WiFi yang sama |
| Database tidak terbaca | Hapus file `gyro.db` lalu restart server (database akan dibuat ulang otomatis) |
| Dashboard tidak menampilkan data real-time | Periksa IP ESP8266 di `public/script.js` pada variabel `WS_URL` |

## 💻 Mode Development

Untuk pengembangan, gunakan `nodemon` yang akan otomatis merestart server saat ada perubahan kode:

```bash
npm run dev
```

## 📄 Lisensi

Project ini dibuat untuk keperluan monitoring data sensor MPU6050 berbasis ESP8266.
