# Prototipe Web Perekam Gerak Pasien: NodeMCU + IMU + Flask + SQLite

Prototipe ini berisi dua bagian:

1. **Firmware NodeMCU ESP8266 + MPU6050**
   - Mode **Config**: NodeMCU menjadi Access Point dan menyediakan halaman konfigurasi WiFi.
   - Mode **Siap**: NodeMCU terhubung ke WiFi yang sama dengan PC, mengirim beacon discovery, menerima perintah start/stop, lalu mengirim data IMU JSON melalui UDP setiap 10 ms.

2. **Web PC Operator**
   - Login operator.
   - Entri identitas pasien berdasarkan No. RM.
   - Checklist prosedur.
   - Pencarian device mode Config/Siap.
   - Start/stop sesi perekaman.
   - Penyimpanan data ke SQLite.
   - Grafik realtime akselerasi IMU.

> Catatan penting: IMU menghasilkan akselerasi dan kecepatan sudut. Translasi posisi x/y/z dalam mm tidak bisa langsung diperoleh secara akurat hanya dari IMU karena double integration mudah drift. Untuk kebutuhan klinis/terapi, gunakan kalibrasi, sensor referensi, validasi metrologi, dan jangan menjadikan prototipe ini sebagai kontrol terapi otomatis.

---

## 1. Wiring NodeMCU - MPU6050

| NodeMCU | MPU6050 |
|---|---|
| 3V3 | VCC |
| GND | GND |
| D1 / GPIO5 | SCL |
| D2 / GPIO4 | SDA |

---

## 2. Upload Firmware NodeMCU

Buka file:

`arduino/NodeMCU_IMU_UDP/NodeMCU_IMU_UDP.ino`

Pengaturan Arduino IDE:

- Board: NodeMCU 1.0 (ESP-12E Module)
- Upload Speed: 115200 atau 921600
- Library yang dipakai: bawaan ESP8266 core, Wire, EEPROM, Ticker. Tidak perlu library MPU6050 eksternal.

Mode Config dapat dipicu dengan:

- Tekan tombol **RST 2 kali dalam 3 detik**, atau
- Tahan tombol **FLASH** saat menekan RST.

Pada mode Config:

- SSID AP: `IMU-CONFIG-xxxx`
- Password AP: `12345678`
- Halaman konfigurasi: `http://192.168.4.1/config`

---

## 3. Menjalankan Web PC Operator

Masuk folder web:

```bash
cd web
python -m venv .venv
.venv\Scripts\activate      # Windows
# source .venv/bin/activate  # Linux/Mac
pip install -r requirements.txt
python app.py --init-db
python app.py
```

Buka browser:

`http://IP-PC:5000`

Akun demo:

- Username: `operator`
- Password: `operator123`

Jika browser dibuka dari `localhost`, NodeMCU tidak bisa mengirim data ke `127.0.0.1`. Jalankan dengan IP LAN PC, atau set IP PC secara eksplisit:

```bash
set PC_IP=192.168.1.10     # Windows CMD
# export PC_IP=192.168.1.10 # Linux/Mac
python app.py
```

---

## 4. Alur Operasional

1. Operator login.
2. Operator memasukkan No. RM.
3. Jika pasien sudah ada, data otomatis terisi dari database.
4. Jika pasien belum ada, operator melengkapi data lalu submit.
5. Operator mencentang checklist persiapan device dan pemasangan sensor.
6. Operator membuka halaman pencarian device.
7. Jika device mode Config, hubungkan PC ke AP device dan isi konfigurasi WiFi.
8. Jika device mode Siap, klik Hubungkan.
9. Klik Mulai pada halaman sesi.
10. NodeMCU mengirim data IMU JSON ke PC melalui UDP port 5055 tiap 10 ms.
11. Web menyimpan data ke SQLite dan menampilkan grafik realtime.
12. Klik Stop untuk menghentikan sesi.

---

## 5. Struktur Database

- `operators`: akun operator.
- `patients`: identitas pasien.
- `devices`: device yang terdeteksi.
- `sessions`: sesi perekaman.
- `imu_samples`: data IMU per sampel.

---

## 6. Format JSON IMU

Contoh payload yang dikirim NodeMCU:

```json
{
  "type": "imu_sample",
  "device_id": "ESP8266-ABC123",
  "session_id": 1,
  "t_ms": 123456,
  "ax": 0.0123,
  "ay": -0.0456,
  "az": 1.0031,
  "gx": 0.12,
  "gy": -0.08,
  "gz": 0.02,
  "temp": 31.25
}
```

---

## 7. Catatan Pengembangan Berikutnya

Untuk versi produksi, pertimbangkan:

- Autentikasi lebih kuat dan role-based access.
- HTTPS/TLS bila jaringan tidak tertutup.
- Audit log untuk akses data pasien.
- Database PostgreSQL/MySQL bila data besar.
- Timestamp sinkron dari PC, bukan hanya `millis()` dari NodeMCU.
- Kalibrasi IMU, filter sensor fusion, dan validasi terhadap alat ukur referensi.
- Anonimisasi data untuk riset.
- Export CSV/Excel per sesi.
- Pemisahan jaringan device dari jaringan publik rumah sakit.
