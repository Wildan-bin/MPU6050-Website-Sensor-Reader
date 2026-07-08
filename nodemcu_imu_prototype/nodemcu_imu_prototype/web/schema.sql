CREATE TABLE IF NOT EXISTS operators (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  full_name TEXT,
  created_at TEXT DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS patients (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  no_rm TEXT UNIQUE NOT NULL,
  nama_lengkap TEXT NOT NULL,
  tgl_lahir TEXT NOT NULL,
  tinggi REAL,
  berat REAL,
  nasabah TEXT,
  created_at TEXT DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS devices (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  device_uid TEXT UNIQUE NOT NULL,
  name TEXT,
  last_ip TEXT,
  mode TEXT,
  streaming INTEGER DEFAULT 0,
  last_seen TEXT DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS sessions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  patient_id INTEGER NOT NULL,
  operator_id INTEGER NOT NULL,
  device_uid TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'created',
  start_time TEXT,
  end_time TEXT,
  notes TEXT,
  created_at TEXT DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY(patient_id) REFERENCES patients(id),
  FOREIGN KEY(operator_id) REFERENCES operators(id)
);

CREATE TABLE IF NOT EXISTS imu_samples (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  session_id INTEGER NOT NULL,
  device_uid TEXT NOT NULL,
  t_ms INTEGER,
  ax REAL, ay REAL, az REAL,
  gx REAL, gy REAL, gz REAL,
  temp REAL,
  created_at TEXT DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY(session_id) REFERENCES sessions(id)
);

CREATE INDEX IF NOT EXISTS idx_patients_rm ON patients(no_rm);
CREATE INDEX IF NOT EXISTS idx_samples_session_id ON imu_samples(session_id, id);
CREATE INDEX IF NOT EXISTS idx_sessions_patient_id ON sessions(patient_id);
