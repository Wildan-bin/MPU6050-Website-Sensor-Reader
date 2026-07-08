"""
serial_bridge.py — Jembatan Serial → HTTP

Membaca data dari ESP8266 via kabel USB (Serial) dan mengirimkannya
ke server Node.js lokal via HTTP POST.

Cara pakai:
  1. Pastikan server jalan:  node server.js
  2. Colok ESP via kabel USB
  3. Jalankan:  python serial_bridge.py
  4. Atau tentukan COM port:  python serial_bridge.py --port COM5

Data dari ESP difilter: hanya baris dengan prefix "SENSOR:" yang diproses.
Format: SENSOR:{"data_count":..., "accel":{...}, "gyro":{...}, ...}
"""

import sys
import json
import time
import argparse
import requests

# ─── Konfigurasi ─────────────────────────────────────────────
ESP_BAUD = 115200
API_BASE = "http://localhost:3000"
BUFFER_SIZE = 10       # kirim batch setiap N data
FLUSH_INTERVAL = 1.0   # atau setiap N detik (mana lebih dulu)

def parse_args():
    parser = argparse.ArgumentParser(description="Serial bridge ESP8266 → HTTP")
    parser.add_argument("--port", "-p", default=None,
                        help="COM port (contoh: COM3). Jika tidak diberikan, auto-detect.")
    parser.add_argument("--baud", "-b", type=int, default=ESP_BAUD,
                        help=f"Baud rate (default: {ESP_BAUD})")
    parser.add_argument("--api", "-a", default=API_BASE,
                        help=f"API base URL (default: {API_BASE})")
    return parser.parse_args()

def find_esp_port():
    """Cari port ESP8266 secara otomatis."""
    try:
        import serial.tools.list_ports
        ports = serial.tools.list_ports.comports()
        esp_vids = [0x1A86, 0x10C4, 0x067B]  # CH340, CP210x, PL2303
        for p in ports:
            if p.vid and p.vid in esp_vids:
                print(f"🔌 Ditemukan ESP di: {p.device} ({p.description})")
                return p.device
            if p.description and ("USB-SERIAL" in p.description.upper()
                                  or "CH340" in p.description.upper()
                                  or "CP210" in p.description.upper()):
                print(f"🔌 Ditemukan ESP di: {p.device} ({p.description})")
                return p.device
        # Fallback: ambil port USB pertama
        usb_ports = [p for p in ports if "USB" in p.description.upper()]
        if usb_ports:
            print(f"🔌 Menggunakan port USB: {usb_ports[0].device}")
            return usb_ports[0].device
    except ImportError:
        print("⚠️  pyserial tidak terinstall. Install: pip install pyserial")
    except Exception as e:
        print(f"⚠️  Gagal auto-detect port: {e}")
    return None

def send_batch(data_batch, api_url, session_id=1):
    """Kirim batch data ke server dengan session yang benar."""
    if not data_batch:
        return []
    try:
        resp = requests.post(
            f"{api_url}/api/data-batch",
            json={"data": data_batch, "session": session_id},
            timeout=3,
            headers={"Content-Type": "application/json"}
        )
        if resp.status_code == 200:
            result = resp.json()
            print(f"✅ Terkirim {result.get('count', len(data_batch))} data (session #{session_id})")
            return []
        else:
            print(f"⚠️  Server error: HTTP {resp.status_code} — {resp.text[:80]}")
            return data_batch  # retry nanti
    except requests.exceptions.ConnectionError:
        print(f"⚠️  Server tidak merespon, data di-buffer")
        return data_batch
    except Exception as e:
        print(f"⚠️  Gagal kirim: {e}")
        return data_batch  # retry nanti

def main():
    args = parse_args()
    port = args.port

    try:
        import serial
    except ImportError:
        print("❌ Library 'pyserial' tidak terinstall. Install: pip install pyserial")
        sys.exit(1)

    if not port:
        port = find_esp_port()

    if not port:
        print("❌ Tidak ditemukan port ESP. Coba setiap 10 detik...")
    
    buffer = []
    last_flush = time.time()
    last_status_check = 0
    last_port_retry = 0
    serial_active = False
    current_session = 1
    total_sent = 0
    total_lines = 0
    ser = None

    print(f"\n{'='*50}")
    print(f"  🔌 Serial Bridge — ESP8266 → HTTP")
    print(f"  🖥️  API: {args.api}")
    print(f"  ⏸️  Mode: MENUNGGU perintah START dari web...")
    print(f"{'='*50}\n")

    try:
        while True:
            now = time.time()

            # ─── Polling status dari server tiap 1 detik (SELALU jalan) ───
            if now - last_status_check >= 1.0:
                last_status_check = now
                try:
                    resp = requests.get(f"{args.api}/api/serial/status", timeout=2)
                    status = resp.json()
                    active = status.get('active', False)
                    session = status.get('session', 0)

                    if active and not serial_active:
                        print(f"▶️  START: Session #{session} — mengirim data...")
                    elif not active and serial_active:
                        if buffer:
                            send_batch(buffer, args.api, current_session)
                            buffer = []
                        print(f"⏹️  STOPPED — menunggu perintah lagi...")

                    serial_active = active
                    current_session = session
                except Exception as e:
                    if serial_active:
                        print(f"⚠️  Server unreachable ({e}), pause...")
                    serial_active = False

            # ─── Coba buka serial jika belum ───
            if ser is None:
                if not port:
                    if now - last_port_retry >= 10:
                        last_port_retry = now
                        port = find_esp_port()
                    time.sleep(0.5)
                    continue
                try:
                    ser = serial.Serial(port, args.baud, timeout=0.1)
                    print(f"🔌 Serial {port} @ {args.baud} — ✅ TERBUKA")
                except serial.SerialException as e:
                    print(f"⚠️  Gagal buka {port}: {e}, coba 10 detik...")
                    port = None
                    time.sleep(1)
                    continue
                if ser is None:
                    time.sleep(0.5)
                    continue

            # ─── Jika tidak aktif, discard serial ───
            if not serial_active:
                ser.reset_input_buffer()
                time.sleep(0.01)
                continue

            # ─── Baca SEMUA data serial yang tersedia (drain buffer) ───
            while ser.in_waiting > 0:
                line = ser.readline()
                if not line:
                    break

                text = line.decode("utf-8", errors="ignore").strip()
                if not text:
                    continue

                total_lines += 1
                if total_lines <= 3:
                    print(f"  📄 RAW: {text[:100]}")

                if not text.startswith("SENSOR:"):
                    continue

                json_str = text[7:].strip()
                if not json_str.endswith('}'):
                    continue

                try:
                    raw = json.loads(json_str)
                    data = {
                        'data_count': raw.get('n', 0),
                        'timestamp': raw.get('t', int(time.time()*1000)),
                        'device_id': 'ESP8266_SERIAL',
                        'accel': {'x': raw.get('ax',0), 'y': raw.get('ay',0), 'z': raw.get('az',0)},
                        'gyro': {'x': raw.get('gx',0), 'y': raw.get('gy',0), 'z': raw.get('gz',0)},
                        'temperature': raw.get('tmp', 0),
                        'roll': raw.get('r', 0),
                        'pitch': raw.get('p', 0),
                        'session': current_session
                    }
                    buffer.append(data)
                except json.JSONDecodeError:
                    continue

                if len(buffer) >= BUFFER_SIZE:
                    remaining = send_batch(buffer, args.api, current_session)
                    buffer = remaining if remaining else []
                    total_sent += BUFFER_SIZE
                    last_flush = now

            # Flush berdasarkan waktu
            if buffer and (now - last_flush >= FLUSH_INTERVAL):
                remaining = send_batch(buffer, args.api, current_session)
                buffer = remaining if remaining else []
                last_flush = now

            time.sleep(0.01)  # yield CPU

    except KeyboardInterrupt:
        print("\n⏹️  Dihentikan user.")
    finally:
        if buffer:
            print(f"💾 Flushing {len(buffer)} data tersisa...")
            send_batch(buffer, args.api, current_session)
        if ser:
            ser.close()
        print(f"\n{'='*50}")
        print(f"  📊 Statistik:")
        print(f"     Total baris dibaca: {total_lines}")
        print(f"     Data terkirim:      {total_sent} points")
        print(f"{'='*50}")

if __name__ == "__main__":
    main()
