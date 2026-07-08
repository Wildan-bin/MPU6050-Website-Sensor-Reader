import argparse
import json
import os
import socket
import sqlite3
import threading
import time
import urllib.request
from datetime import date, datetime
from functools import wraps

from flask import Flask, jsonify, redirect, render_template, request, session, url_for, flash
from werkzeug.security import check_password_hash, generate_password_hash

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
DB_PATH = os.path.join(BASE_DIR, "imu_patient.db")
DISCOVERY_PORT = 4210
DATA_PORT = 5055
DEVICE_TTL_SECONDS = 8

app = Flask(__name__)
app.secret_key = os.environ.get("SECRET_KEY", "ganti-secret-key-ini")

# device_uid -> device info
_discovered_devices = {}
_discovery_lock = threading.Lock()
_db_lock = threading.Lock()


def get_db():
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    return conn


def init_db():
    with open(os.path.join(BASE_DIR, "schema.sql"), "r", encoding="utf-8") as f:
        schema = f.read()
    with get_db() as conn:
        conn.executescript(schema)
        existing = conn.execute("SELECT id FROM operators WHERE username=?", ("operator",)).fetchone()
        if not existing:
            conn.execute(
                "INSERT INTO operators(username, password_hash, full_name) VALUES (?, ?, ?)",
                ("operator", generate_password_hash("operator123"), "Operator Demo"),
            )
            print("Akun demo dibuat: username=operator password=operator123")
    print(f"Database siap: {DB_PATH}")


def login_required(fn):
    @wraps(fn)
    def wrapper(*args, **kwargs):
        if "operator_id" not in session:
            return redirect(url_for("login"))
        return fn(*args, **kwargs)
    return wrapper


def calculate_age(birth_date_str: str):
    if not birth_date_str:
        return ""
    try:
        born = datetime.strptime(birth_date_str, "%Y-%m-%d").date()
        today = date.today()
        age = today.year - born.year - ((today.month, today.day) < (born.month, born.day))
        return age
    except ValueError:
        return ""


app.jinja_env.filters["age"] = calculate_age


def get_lan_ip():
    # Prioritas: env PC_IP agar stabil pada jaringan rumah sakit/lab
    env_ip = os.environ.get("PC_IP")
    if env_ip:
        return env_ip
    s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    try:
        s.connect(("8.8.8.8", 80))
        return s.getsockname()[0]
    except Exception:
        return socket.gethostbyname(socket.gethostname())
    finally:
        s.close()


def device_discovery_listener():
    sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
    sock.setsockopt(socket.SOL_SOCKET, socket.SO_BROADCAST, 1)
    sock.bind(("", DISCOVERY_PORT))
    print(f"Discovery listener aktif di UDP :{DISCOVERY_PORT}")

    while True:
        try:
            data, addr = sock.recvfrom(2048)
            payload = json.loads(data.decode("utf-8", errors="ignore"))
            if payload.get("type") != "imu_beacon":
                continue
            device_uid = payload.get("device_id")
            if not device_uid:
                continue
            info = {
                "device_uid": device_uid,
                "name": payload.get("name") or device_uid,
                "mode": payload.get("mode") or "Unknown",
                "ip": payload.get("ip") or addr[0],
                "streaming": bool(payload.get("streaming", False)),
                "last_seen_ts": time.time(),
                "last_seen": datetime.now().strftime("%Y-%m-%d %H:%M:%S"),
            }
            with _discovery_lock:
                _discovered_devices[device_uid] = info
            with get_db() as conn:
                conn.execute(
                    """
                    INSERT INTO devices(device_uid, name, last_ip, mode, streaming, last_seen)
                    VALUES (?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
                    ON CONFLICT(device_uid) DO UPDATE SET
                      name=excluded.name,
                      last_ip=excluded.last_ip,
                      mode=excluded.mode,
                      streaming=excluded.streaming,
                      last_seen=CURRENT_TIMESTAMP
                    """,
                    (device_uid, info["name"], info["ip"], info["mode"], int(info["streaming"])),
                )
        except Exception as exc:
            print("Discovery error:", exc)


def imu_data_listener():
    sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
    sock.bind(("", DATA_PORT))
    print(f"IMU data listener aktif di UDP :{DATA_PORT}")

    conn = sqlite3.connect(DB_PATH, check_same_thread=False)
    while True:
        try:
            data, addr = sock.recvfrom(4096)
            payload = json.loads(data.decode("utf-8", errors="ignore"))
            if payload.get("type") != "imu_sample":
                continue
            session_id = int(payload.get("session_id", 0))
            if session_id <= 0:
                continue
            with _db_lock:
                conn.execute(
                    """
                    INSERT INTO imu_samples(session_id, device_uid, t_ms, ax, ay, az, gx, gy, gz, temp)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        session_id,
                        payload.get("device_id", "unknown"),
                        payload.get("t_ms"),
                        payload.get("ax"), payload.get("ay"), payload.get("az"),
                        payload.get("gx"), payload.get("gy"), payload.get("gz"),
                        payload.get("temp"),
                    ),
                )
                conn.commit()
        except Exception as exc:
            print("IMU data error:", exc)


def start_background_threads():
    threading.Thread(target=device_discovery_listener, daemon=True).start()
    threading.Thread(target=imu_data_listener, daemon=True).start()


@app.route("/")
def index():
    if "operator_id" in session:
        return redirect(url_for("patient_form"))
    return redirect(url_for("login"))


@app.route("/login", methods=["GET", "POST"])
def login():
    if request.method == "POST":
        username = request.form.get("username", "").strip()
        password = request.form.get("password", "")
        with get_db() as conn:
            op = conn.execute("SELECT * FROM operators WHERE username=?", (username,)).fetchone()
        if op and check_password_hash(op["password_hash"], password):
            session.clear()
            session["operator_id"] = op["id"]
            session["operator_name"] = op["full_name"] or op["username"]
            return redirect(url_for("patient_form"))
        flash("Nama user atau password salah.", "error")
    return render_template("login.html")


@app.route("/logout")
def logout():
    session.clear()
    return redirect(url_for("login"))


@app.route("/patients", methods=["GET"])
@login_required
def patient_form():
    return render_template("patient_form.html")


@app.route("/patients/save", methods=["POST"])
@login_required
def save_patient():
    no_rm = request.form.get("no_rm", "").strip()
    nama_lengkap = request.form.get("nama_lengkap", "").strip()
    tgl_lahir = request.form.get("tgl_lahir", "").strip()
    tinggi = request.form.get("tinggi") or None
    berat = request.form.get("berat") or None
    nasabah = request.form.get("nasabah", "").strip()

    if not no_rm or not nama_lengkap or not tgl_lahir:
        flash("No RM, nama lengkap, dan tanggal lahir wajib diisi.", "error")
        return redirect(url_for("patient_form"))

    with get_db() as conn:
        existing = conn.execute("SELECT id FROM patients WHERE no_rm=?", (no_rm,)).fetchone()
        if existing:
            conn.execute(
                """
                UPDATE patients SET nama_lengkap=?, tgl_lahir=?, tinggi=?, berat=?, nasabah=?, updated_at=CURRENT_TIMESTAMP
                WHERE no_rm=?
                """,
                (nama_lengkap, tgl_lahir, tinggi, berat, nasabah, no_rm),
            )
            patient_id = existing["id"]
        else:
            cur = conn.execute(
                "INSERT INTO patients(no_rm, nama_lengkap, tgl_lahir, tinggi, berat, nasabah) VALUES (?, ?, ?, ?, ?, ?)",
                (no_rm, nama_lengkap, tgl_lahir, tinggi, berat, nasabah),
            )
            patient_id = cur.lastrowid
    return redirect(url_for("checklist", patient_id=patient_id))


@app.route("/api/patients")
@login_required
def api_patients():
    q = request.args.get("rm", "").strip()
    if not q:
        return jsonify([])
    with get_db() as conn:
        rows = conn.execute(
            """
            SELECT id, no_rm, nama_lengkap, tgl_lahir, tinggi, berat, nasabah
            FROM patients
            WHERE no_rm LIKE ? OR nama_lengkap LIKE ?
            ORDER BY updated_at DESC
            LIMIT 10
            """,
            (f"%{q}%", f"%{q}%"),
        ).fetchall()
    return jsonify([
        {
            "id": r["id"],
            "no_rm": r["no_rm"],
            "nama_lengkap": r["nama_lengkap"],
            "tgl_lahir": r["tgl_lahir"],
            "umur": calculate_age(r["tgl_lahir"]),
            "tinggi": r["tinggi"],
            "berat": r["berat"],
            "nasabah": r["nasabah"],
        }
        for r in rows
    ])


@app.route("/checklist/<int:patient_id>")
@login_required
def checklist(patient_id):
    with get_db() as conn:
        patient = conn.execute("SELECT * FROM patients WHERE id=?", (patient_id,)).fetchone()
    if not patient:
        flash("Data pasien tidak ditemukan.", "error")
        return redirect(url_for("patient_form"))
    return render_template("checklist.html", patient=patient)


@app.route("/devices")
@login_required
def devices():
    patient_id = request.args.get("patient_id", type=int)
    if not patient_id:
        return redirect(url_for("patient_form"))
    with get_db() as conn:
        patient = conn.execute("SELECT * FROM patients WHERE id=?", (patient_id,)).fetchone()
    return render_template("devices.html", patient=patient, pc_ip=get_lan_ip(), discovery_port=DISCOVERY_PORT)


@app.route("/api/devices")
@login_required
def api_devices():
    now = time.time()
    with _discovery_lock:
        devices = [
            d for d in _discovered_devices.values()
            if now - d.get("last_seen_ts", 0) <= DEVICE_TTL_SECONDS
        ]
    devices.sort(key=lambda x: (x["mode"] != "Siap", x["name"]))
    return jsonify(devices)


@app.route("/connect_device", methods=["POST"])
@login_required
def connect_device():
    patient_id = request.form.get("patient_id", type=int)
    device_uid = request.form.get("device_uid")
    ip = request.form.get("ip")
    mode = request.form.get("mode")

    if mode == "Config":
        flash("Device masih mode Config. Silakan konfigurasi WiFi dulu.", "error")
        return redirect(url_for("devices", patient_id=patient_id))
    if not device_uid or not ip:
        flash("Device belum dipilih.", "error")
        return redirect(url_for("devices", patient_id=patient_id))

    # Uji status device via HTTP. Jika gagal, tetap bisa lanjut setelah operator cek firewall/jaringan.
    try:
        with urllib.request.urlopen(f"http://{ip}/status", timeout=2) as resp:
            status = json.loads(resp.read().decode())
        if status.get("mode") != "Siap":
            flash("Device belum berada pada mode Siap.", "error")
            return redirect(url_for("devices", patient_id=patient_id))
    except Exception as exc:
        flash(f"Device terdeteksi tetapi belum bisa dihubungi via HTTP: {exc}", "error")
        return redirect(url_for("devices", patient_id=patient_id))

    return redirect(url_for("session_page", patient_id=patient_id, device_uid=device_uid, ip=ip))


@app.route("/session")
@login_required
def session_page():
    patient_id = request.args.get("patient_id", type=int)
    device_uid = request.args.get("device_uid")
    ip = request.args.get("ip")
    with get_db() as conn:
        patient = conn.execute("SELECT * FROM patients WHERE id=?", (patient_id,)).fetchone()
    if not patient or not device_uid or not ip:
        flash("Data sesi belum lengkap.", "error")
        return redirect(url_for("patient_form"))
    return render_template("session.html", patient=patient, device_uid=device_uid, device_ip=ip, pc_ip=get_lan_ip(), data_port=DATA_PORT)


@app.route("/api/start_session", methods=["POST"])
@login_required
def api_start_session():
    patient_id = request.form.get("patient_id", type=int)
    device_uid = request.form.get("device_uid")
    device_ip = request.form.get("device_ip")
    pc_ip = request.form.get("pc_ip") or get_lan_ip()

    if not patient_id or not device_uid or not device_ip:
        return jsonify({"ok": False, "error": "patient_id, device_uid, dan device_ip wajib"}), 400

    with get_db() as conn:
        cur = conn.execute(
            "INSERT INTO sessions(patient_id, operator_id, device_uid, status, start_time) VALUES (?, ?, ?, 'running', CURRENT_TIMESTAMP)",
            (patient_id, session["operator_id"], device_uid),
        )
        session_id = cur.lastrowid

    try:
        url = f"http://{device_ip}/start?server_ip={pc_ip}&port={DATA_PORT}&session_id={session_id}"
        with urllib.request.urlopen(url, timeout=3) as resp:
            device_resp = json.loads(resp.read().decode())
        if not device_resp.get("ok"):
            raise RuntimeError(device_resp)
    except Exception as exc:
        with get_db() as conn:
            conn.execute("UPDATE sessions SET status='failed', end_time=CURRENT_TIMESTAMP, notes=? WHERE id=?", (str(exc), session_id))
        return jsonify({"ok": False, "error": f"Gagal mengirim perintah start ke device: {exc}"}), 500

    return jsonify({"ok": True, "session_id": session_id})


@app.route("/api/stop_session", methods=["POST"])
@login_required
def api_stop_session():
    session_id = request.form.get("session_id", type=int)
    device_ip = request.form.get("device_ip")
    if not session_id:
        return jsonify({"ok": False, "error": "session_id wajib"}), 400

    if device_ip:
        try:
            urllib.request.urlopen(f"http://{device_ip}/stop", timeout=2).read()
        except Exception:
            pass
    with get_db() as conn:
        conn.execute("UPDATE sessions SET status='finished', end_time=CURRENT_TIMESTAMP WHERE id=?", (session_id,))
    return jsonify({"ok": True})


@app.route("/api/sessions/<int:session_id>/samples")
@login_required
def api_session_samples(session_id):
    after_id = request.args.get("after", 0, type=int)
    limit = min(request.args.get("limit", 300, type=int), 1000)
    with get_db() as conn:
        rows = conn.execute(
            """
            SELECT id, t_ms, ax, ay, az, gx, gy, gz, temp, created_at
            FROM imu_samples
            WHERE session_id=? AND id>?
            ORDER BY id ASC
            LIMIT ?
            """,
            (session_id, after_id, limit),
        ).fetchall()
    return jsonify([
        dict(r) for r in rows
    ])


@app.route("/sessions")
@login_required
def session_list():
    with get_db() as conn:
        rows = conn.execute(
            """
            SELECT s.*, p.no_rm, p.nama_lengkap
            FROM sessions s
            JOIN patients p ON p.id=s.patient_id
            ORDER BY s.id DESC
            LIMIT 100
            """
        ).fetchall()
    return render_template("session_list.html", rows=rows)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--init-db", action="store_true", help="inisialisasi database dan akun operator demo")
    parser.add_argument("--host", default="0.0.0.0")
    parser.add_argument("--port", default=5000, type=int)
    args = parser.parse_args()

    if args.init_db or not os.path.exists(DB_PATH):
        init_db()
    start_background_threads()
    print(f"Buka web di: http://{get_lan_ip()}:{args.port}")
    app.run(host=args.host, port=args.port, debug=False, threaded=True)
