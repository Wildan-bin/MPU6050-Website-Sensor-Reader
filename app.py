"""
app.py — Gyro Data Server (Flask + SQLite + Serial + WebSocket)
Jalankan: python app.py
"""

import json
import time
import os
import threading
import sqlite3
from datetime import datetime

from flask import Flask, request, jsonify, send_from_directory
from flask_socketio import SocketIO, emit
import serial
import serial.tools.list_ports

# ─── Konfigurasi ───────────────────────────────────
PORT = 3000
DB_PATH = os.path.join(os.path.dirname(__file__), 'gyro2.db')
BAUD = 115200
BUFFER_SIZE = 10
FLUSH_INTERVAL = 1.0

# ─── Flask & SocketIO ──────────────────────────────
app = Flask(__name__, static_folder='public', static_url_path='')
app.config['SECRET_KEY'] = 'gyro-secret'
socketio = SocketIO(app, cors_allowed_origins="*")

# ─── SQLite (WAL mode) ─────────────────────────────
def get_db():
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    conn.execute('PRAGMA journal_mode=WAL')
    conn.execute('PRAGMA busy_timeout=15000')
    return conn

def init_db():
    conn = get_db()
    conn.executescript('''
        CREATE TABLE IF NOT EXISTS sensor_data (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            session INTEGER DEFAULT 1,
            device_id TEXT NOT NULL,
            timestamp INTEGER NOT NULL,
            data_count INTEGER,
            accel_x REAL, accel_y REAL, accel_z REAL,
            gyro_x REAL, gyro_y REAL, gyro_z REAL,
            temperature REAL,
            roll REAL, pitch REAL,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP
        );
        CREATE TABLE IF NOT EXISTS session_record (
            session INTEGER PRIMARY KEY,
            session_name TEXT NOT NULL,
            total_data INTEGER DEFAULT 0,
            nomor_rm TEXT DEFAULT 'N/A',
            nama_pasien TEXT DEFAULT 'Unknown',
            tempat_lahir TEXT DEFAULT 'Unknown',
            tanggal_lahir TEXT DEFAULT NULL,
            tinggi_badan REAL DEFAULT 0,
            berat_badan REAL DEFAULT 0,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP
        );
        CREATE INDEX IF NOT EXISTS idx_session ON sensor_data(session);
        CREATE INDEX IF NOT EXISTS idx_timestamp ON sensor_data(timestamp);
    ''')
    conn.commit()
    conn.close()
    print('✅ Database ready')

# ─── Serial State ──────────────────────────────────
serial_state = {
    'active': False,
    'session': 0,
    'info': None,
    'started_at': None
}

# ─── Serial Thread ─────────────────────────────────
class SerialReaderThread(threading.Thread):
    def __init__(self):
        super().__init__(daemon=True)
        self.ser = None
        self.port = None
        self.buffer = []
        self.last_flush = 0
        self.data_count = 0
        self.line_count = 0
        self.running = True

    def find_port(self):
        try:
            ports = serial.tools.list_ports.comports()
            for p in ports:
                if p.vid in [0x1A86, 0x10C4, 0x067B]:
                    return p.device
                if p.description and ('USB-SERIAL' in p.description.upper() or
                                      'CH340' in p.description.upper() or
                                      'CP210' in p.description.upper()):
                    return p.device
        except:
            pass
        return None

    def open_serial(self):
        port = self.port or self.find_port()
        if not port:
            return None
        try:
            ser = serial.Serial(port, BAUD, timeout=0.1)
            print(f'🔌 Serial {port} @ {BAUD} — ✅ TERBUKA')
            return ser
        except Exception as e:
            print(f'⚠️  Gagal buka {port}: {e}')
            return None

    def run(self):
        global serial_state
        last_status_check = 0
        last_port_retry = 0

        while self.running:
            now = time.time()

            # ─── Buka serial jika belum ───
            if self.ser is None:
                if now - last_port_retry >= 5:
                    last_port_retry = now
                    self.ser = self.open_serial()
                time.sleep(0.5)
                continue

            # ─── Baca data ───
            try:
                line = self.ser.readline()
            except:
                self.ser = None
                continue

            if not line:
                # Flush buffer berdasarkan waktu
                if serial_state['active'] and self.buffer and (now - self.last_flush >= FLUSH_INTERVAL):
                    self.flush_buffer()
                continue

            text = line.decode('utf-8', errors='ignore').strip()
            if not text or not text.startswith('SENSOR:'):
                continue

            self.line_count += 1

            if not serial_state['active']:
                continue  # discard data

            try:
                data = json.loads(text[7:])
                data['session'] = serial_state['session']
                self.buffer.append(data)
            except json.JSONDecodeError:
                continue

            if len(self.buffer) >= BUFFER_SIZE:
                self.flush_buffer()

        # Cleanup
        if self.ser:
            self.ser.close()

    def flush_buffer(self):
        if not self.buffer:
            return
        batch = self.buffer[:]
        self.buffer = []
        self.last_flush = time.time()

        try:
            conn = get_db()
            session = serial_state['session']
            params = []
            for item in batch:
                params.extend([
                    session, item.get('device_id', 'ESP8266_SERIAL'),
                    item.get('timestamp', int(time.time()*1000)),
                    item.get('data_count', 0),
                    item.get('accel', {}).get('x', 0),
                    item.get('accel', {}).get('y', 0),
                    item.get('accel', {}).get('z', 0),
                    item.get('gyro', {}).get('x', 0),
                    item.get('gyro', {}).get('y', 0),
                    item.get('gyro', {}).get('z', 0),
                    item.get('temperature', 0),
                    item.get('roll', 0),
                    item.get('pitch', 0)
                ])
            placeholders = ','.join(['(?,?,?,?,?,?,?,?,?,?,?,?,?)'] * len(batch))
            conn.execute(f'''
                INSERT INTO sensor_data 
                (session, device_id, timestamp, data_count,
                 accel_x, accel_y, accel_z,
                 gyro_x, gyro_y, gyro_z,
                 temperature, roll, pitch)
                VALUES {placeholders}
            ''', params)
            conn.commit()
            conn.close()
            self.data_count += len(batch)
            print(f'✅ Saved {len(batch)} data (session #{session}, total: {self.data_count})')

            # Broadcast ke browser via SocketIO
            socketio.emit('sensor_batch', {
                'count': len(batch),
                'session': session,
                'total': self.data_count
            })
        except Exception as e:
            print(f'⚠️  DB flush error: {e}')
            self.buffer = batch + self.buffer  # rollback

    def stop(self):
        self.running = False
        # Flush sisa buffer
        if self.buffer:
            self.flush_buffer()

serial_thread = None

# ─── REST API ───────────────────────────────────────

@app.route('/')
def index():
    return send_from_directory('public', 'index.html')

@app.route('/<path:path>')
def static_files(path):
    return send_from_directory('public', path)

@app.route('/api/health')
def api_health():
    return jsonify({'status': 'ok'})

@app.route('/api/serial/start', methods=['POST'])
def api_serial_start():
    global serial_state
    data = request.json or {}
    conn = get_db()
    row = conn.execute('SELECT COALESCE(MAX(session), 0) as max_s FROM session_record').fetchone()
    conn.close()
    new_session = (row['max_s'] if row else 0) + 1

    serial_state = {
        'active': True,
        'session': new_session,
        'info': {
            'session_name': data.get('session_name', f'Session {new_session}'),
            'nomor_rm': data.get('nomor_rm', 'N/A'),
            'nama_pasien': data.get('nama_pasien', 'Unknown'),
            'tempat_lahir': data.get('tempat_lahir', 'Unknown'),
            'tanggal_lahir': data.get('tanggal_lahir'),
            'tinggi_badan': float(data.get('tinggi_badan', 0)),
            'berat_badan': float(data.get('berat_badan', 0))
        },
        'started_at': datetime.now().isoformat()
    }
    socketio.emit('serial_status', {'status': 'started', 'session': new_session})
    print(f'📋 Serial STARTED: #{new_session}')
    return jsonify({'success': True, 'session': new_session})

@app.route('/api/serial/stop', methods=['POST'])
def api_serial_stop():
    global serial_state
    if not serial_state['active']:
        return jsonify({'success': True})

    session_id = serial_state['session']
    info = serial_state['info'] or {}
    serial_state['active'] = False

    # Tunggu 500ms untuk data in-flight
    time.sleep(0.5)

    conn = get_db()
    total = conn.execute('SELECT COUNT(*) as total FROM sensor_data WHERE session = ?',
                         [session_id]).fetchone()['total']

    conn.execute('''
        INSERT OR REPLACE INTO session_record
        (session, session_name, nomor_rm, nama_pasien, tempat_lahir,
         tanggal_lahir, tinggi_badan, berat_badan, total_data)
        VALUES (?,?,?,?,?,?,?,?,?)
    ''', [session_id,
          info.get('session_name', f'Session {session_id}'),
          info.get('nomor_rm', 'N/A'),
          info.get('nama_pasien', 'Unknown'),
          info.get('tempat_lahir', 'Unknown'),
          info.get('tanggal_lahir'),
          info.get('tinggi_badan', 0),
          info.get('berat_badan', 0),
          total])
    conn.commit()
    conn.close()

    serial_state['info'] = None
    socketio.emit('serial_status', {'status': 'stopped', 'session': session_id, 'total': total})
    print(f'⏹️  Session #{session_id} selesai — {total} data points')
    return jsonify({'success': True, 'session': session_id, 'total': total})

@app.route('/api/serial/status')
def api_serial_status():
    return jsonify({
        'active': serial_state['active'],
        'session': serial_state['session'],
        'info': serial_state['info']
    })

@app.route('/api/data-batch', methods=['POST'])
def api_data_batch():
    data = request.json or {}
    items = data.get('data', [])
    session = data.get('session', 1)

    if not items or not isinstance(items, list):
        return jsonify({'error': 'Invalid data'}), 400

    conn = get_db()
    params = []
    for item in items:
        params.extend([
            session, item.get('device_id', 'ESP8266'),
            item.get('timestamp', int(time.time()*1000)),
            item.get('data_count', 0),
            item.get('accel', {}).get('x', 0),
            item.get('accel', {}).get('y', 0),
            item.get('accel', {}).get('z', 0),
            item.get('gyro', {}).get('x', 0),
            item.get('gyro', {}).get('y', 0),
            item.get('gyro', {}).get('z', 0),
            item.get('temperature', 0),
            item.get('roll', 0),
            item.get('pitch', 0)
        ])
    placeholders = ','.join(['(?,?,?,?,?,?,?,?,?,?,?,?,?)'] * len(items))
    conn.execute(f'''
        INSERT INTO sensor_data 
        (session, device_id, timestamp, data_count,
         accel_x, accel_y, accel_z,
         gyro_x, gyro_y, gyro_z,
         temperature, roll, pitch)
        VALUES {placeholders}
    ''', params)
    conn.commit()
    conn.close()

    return jsonify({'success': True, 'count': len(items), 'session': session})

@app.route('/api/data')
def api_data():
    limit = request.args.get('limit', 5000, type=int)
    offset = request.args.get('offset', 0, type=int)
    session = request.args.get('session', type=int)

    conn = get_db()
    if session:
        rows = conn.execute(
            'SELECT * FROM sensor_data WHERE session = ? ORDER BY id DESC LIMIT ? OFFSET ?',
            [session, limit, offset]
        ).fetchall()
    else:
        rows = conn.execute(
            'SELECT * FROM sensor_data ORDER BY id DESC LIMIT ? OFFSET ?',
            [limit, offset]
        ).fetchall()
    conn.close()

    result = [dict(r) for r in reversed(rows)]
    return jsonify(result)

@app.route('/api/sessions')
def api_sessions():
    conn = get_db()
    rows = conn.execute('SELECT * FROM session_record ORDER BY session DESC').fetchall()
    conn.close()
    return jsonify([dict(r) for r in rows])

@app.route('/api/session/<int:session_id>')
def api_session(session_id):
    conn = get_db()
    rows = conn.execute(
        'SELECT * FROM sensor_data WHERE session = ? ORDER BY id ASC',
        [session_id]
    ).fetchall()
    conn.close()
    return jsonify([dict(r) for r in rows])

# ─── SocketIO Events ──────────────────────────────

@socketio.on('connect')
def handle_connect():
    print(f'🌐 Browser connected')

# ─── Start ─────────────────────────────────────────

if __name__ == '__main__':
    print(f'\n{"="*50}')
    print('  🚀 Gyro Data Server (Python Flask)')
    print(f'  🌐 http://localhost:{PORT}')
    print(f'{"="*50}\n')

    init_db()

    # Start serial reader thread
    serial_thread = SerialReaderThread()
    serial_thread.start()

    # Start Flask + SocketIO
    socketio.run(app, host='0.0.0.0', port=PORT, debug=False, allow_unsafe_werkzeug=True)