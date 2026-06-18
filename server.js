require('dotenv').config();
const express = require('express');
const sqlite3 = require('sqlite3').verbose();
const cors = require('cors');
const path = require('path');
const fs = require('fs');

const app = express();
const PORT = process.env.PORT || 3000;
const DB_PATH = path.join(__dirname, process.env.DB_PATH || './gyro.db');

// ============ MIDDLEWARE ============
app.use(cors());
app.use(express.json());

// ============ SQLITE SETUP ============
// Ensure database file exists
if (!fs.existsSync(DB_PATH)) {
  fs.writeFileSync(DB_PATH, '');
}

const db = new sqlite3.Database(DB_PATH, sqlite3.OPEN_READWRITE | sqlite3.OPEN_CREATE, (err) => {
  if (err) {
    console.error('❌ SQLite connection error:', err.message);
    process.exit(1);
  }
  console.log('✅ Connected to SQLite database');
  
  // Create table if not exists
  db.run(`CREATE TABLE IF NOT EXISTS sensor_data (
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
  )`, (err) => {
    if (err) console.error('❌ Table creation error:', err.message);
    else console.log('✅ sensor_data table ready');
  });

  // Create session_record table
  db.run(`CREATE TABLE IF NOT EXISTS session_record (
    session INTEGER PRIMARY KEY,
    session_name TEXT NOT NULL,
    total_data INTEGER DEFAULT 0,
    date TEXT NOT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  )`, (err) => {
    if (err) console.error('❌ session_record table creation error:', err.message);
    else console.log('✅ session_record table ready');
  });

  // Create index for faster session queries
  db.run(`CREATE INDEX IF NOT EXISTS idx_session ON sensor_data(session)`, (err) => {
    if (err) console.error('❌ session index creation error:', err.message);
    else console.log('✅ session index ready');
  });

  // Create index for faster timestamp queries
  db.run(`CREATE INDEX IF NOT EXISTS idx_timestamp ON sensor_data(timestamp)`, (err) => {
    if (err) console.error('❌ timestamp index creation error:', err.message);
    else console.log('✅ timestamp index ready');
  });
});

// ============ API ROUTES ============

// ============ NEW: BATCH DATA INSERTION ============
app.post('/api/data-batch', (req, res) => {
    const { data } = req.body;
    
    if (!Array.isArray(data) || data.length === 0) {
        return res.status(400).json({ error: 'Invalid data format. Expected array of data points.' });
    }
    
    // Validate data structure
    for (const item of data) {
        if (!item.accel || !item.gyro || typeof item.accel.x !== 'number') {
            return res.status(400).json({ error: 'Invalid data point structure' });
        }
    }
    
    // Insert all data points in a transaction for performance
    const stmt = db.prepare(`
        INSERT INTO sensor_data (
            device_id, timestamp, data_count, session,
            accel_x, accel_y, accel_z,
            gyro_x, gyro_y, gyro_z,
            temperature, roll, pitch
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    
    let insertedCount = 0;
    
    db.serialize(() => {
        db.run("BEGIN TRANSACTION");
        
        for (const item of data) {
            stmt.run([
                item.device_id || 'ESP8266_MPU6050_BATCH',
                item.timestamp,
                item.data_count || 0,
                item.session || 1,
                item.accel.x, item.accel.y, item.accel.z,
                item.gyro.x, item.gyro.y, item.gyro.z,
                item.temperature, item.roll, item.pitch
            ]);
            insertedCount++;
        }
        
        db.run("COMMIT", (err) => {
            if (err) {
                console.error('❌ Batch insert error:', err.message);
                return res.status(500).json({ error: 'Database transaction failed' });
            }
            console.log(`✅ Batch inserted ${insertedCount} records`);
            res.json({ success: true, count: insertedCount });
        });
    });
});

// ============ KEEP EXISTING SINGLE DATA ENDPOINT FOR OTHER USES ============
app.post('/api/data', (req, res) => {
    // Keep your existing single data insertion code here
    // (for any other data sources that might need it)
    const d = req.body;
    
    if (!d.accel || !d.gyro || typeof d.accel.x !== 'number') {
        return res.status(400).json({ error: 'Invalid payload. Expected JSON with accel & gyro objects.' });
    }

    const sql = `INSERT INTO sensor_data (
        device_id, timestamp, data_count, session,
        accel_x, accel_y, accel_z,
        gyro_x, gyro_y, gyro_z,
        temperature, roll, pitch
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`;

    const params = [
        d.device_id || 'ESP8266_MPU6050',
        d.timestamp || Date.now(),
        d.data_count || 0,
        d.session || 1,
        d.accel.x, d.accel.y, d.accel.z,
        d.gyro.x, d.gyro.y, d.gyro.z,
        d.temperature, d.roll, d.pitch
    ];

    db.run(sql, params, function(err) {
        if (err) {
            console.error('❌ DB Insert Error:', err.message);
            return res.status(500).json({ error: 'Database insert failed' });
        }
        res.status(200).json({ success: true, id: this.lastID });
    });
});

// GET: Fetch data with optional session filter
app.get('/api/data', (req, res) => {
  const limit = parseInt(req.query.limit) || 5000;
  const offset = parseInt(req.query.offset) || 0;
  const session = parseInt(req.query.session);

  let sql, params;

  if (!isNaN(session) && session > 0) {
    sql = `SELECT * FROM sensor_data WHERE session = ? ORDER BY id DESC LIMIT ? OFFSET ?`;
    params = [session, limit, offset];
  } else {
    sql = `SELECT * FROM sensor_data ORDER BY id DESC LIMIT ? OFFSET ?`;
    params = [limit, offset];
  }

  console.log(`📊 DB query: session=${req.query.session || 'all'}, limit=${limit}`);
  db.all(sql, params, (err, rows) => {
    if (err) {
      console.error('❌ Query Error:', err.message);
      return res.status(500).json({ error: 'Database query failed' });
    }
    console.log(`📊 DB result: ${rows.length} rows (session=${req.query.session || 'all'})`);
    // Reverse to return chronological order
    res.json(rows.reverse());
  });
});

// POST: Save a session record to session_record table
app.post('/api/session/save', (req, res) => {
    const { session, session_name, total_data, date } = req.body;

    if (!session || !session_name) {
        return res.status(400).json({ error: 'session and session_name are required' });
    }

    const today = date || new Date().toISOString().slice(0, 10).replace(/-/g, '-');

    db.run(
        `INSERT OR REPLACE INTO session_record (session, session_name, total_data, date)
         VALUES (?, ?, ?, ?)`,
        [session, session_name, total_data || 0, today],
        function(err) {
            if (err) {
                console.error('❌ Session save error:', err.message);
                return res.status(500).json({ error: 'Failed to save session record' });
            }
            console.log(`✅ Session #${session} saved: "${session_name}" (${total_data} data points)`);
            res.json({ success: true, session: session });
        }
    );
});

// GET: Fetch all session records from session_record table
app.get('/api/sessions', (req, res) => {
  db.all(
    `SELECT * FROM session_record ORDER BY session ASC`,
    [],
    (err, rows) => {
      if (err) {
        console.error('❌ Sessions query error:', err.message);
        return res.status(500).json({ error: 'Sessions query failed' });
      }
      res.json(rows || []);
    }
  );
});

// GET: Health check
app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', uptime: process.uptime(), db: DB_PATH });
});

// ============ GET LATEST SESSION ============
app.get('/api/session/latest', (req, res) => {
  db.get(
    `SELECT MAX(session) as max_session FROM sensor_data`,
    (err, row) => {
      if (err) {
        console.error('❌ Session query error:', err.message);
        return res.status(500).json({ error: 'Session query failed' });
      }
      res.json({ session: row?.max_session || 0 });
    }
  );
});

// ============ STATIC FILES (OPTIONAL) ============
// Place index.html & script.js in ./public/ to serve them automatically
const publicDir = path.join(__dirname, 'public');
if (fs.existsSync(publicDir)) {
  app.use(express.static(publicDir));
  console.log('🌐 Serving frontend from /public');
}

// ============ START SERVER ============
app.listen(PORT, '0.0.0.0', () => {
  console.log('\n🚀 MPU6050 Backend Server Started');
  console.log(`📡 Listening on: http://0.0.0.0:${PORT}`);
  console.log(`📥 ESP8266 POST to: http://YOUR_IP:${PORT}/api/data`);
  console.log(`📊 Frontend dashboard: http://localhost:${PORT}`);
  console.log('─────────────────────────────────────\n');
});

// ============ GRACEFUL SHUTDOWN ============
process.on('SIGINT', () => {
  console.log('\n🛑 Shutting down gracefully...');
  db.close((err) => {
    if (err) console.error('❌ DB close error:', err.message);
    console.log('✅ Database connection closed');
    process.exit(0);
  });
});

process.on('SIGTERM', () => {
  db.close(() => process.exit(0));
});