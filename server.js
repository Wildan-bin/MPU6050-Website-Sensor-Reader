require('dotenv').config();
const express = require('express');
const sqlite3 = require('sqlite3').verbose();
const cors = require('cors');
const path = require('path');
const fs = require('fs');
const http = require('http');
const { WebSocketServer } = require('ws');
const bonjour = require('bonjour')();
const os = require('os');

const app = express();
const PORT = process.env.PORT || 3000;
const DB_PATH = path.join(__dirname, process.env.DB_PATH || './gyro2.db');
const DB_LOCK_RETRY = 5; // max retries for DB lock

// ============ MIDDLEWARE ============
app.use(cors());
app.use(express.json({ limit: '5mb' }));
app.use(express.urlencoded({ extended: true }));

// ============ SQLITE SETUP (WAL mode, single exec) ============
let db;
let dbReady = false;

function initDatabase(retry = 0) {
  return new Promise((resolve, reject) => {
    // Jangan buat file manual — biarkan sqlite3 yang buat via OPEN_CREATE
    try {
      db = new sqlite3.Database(DB_PATH, sqlite3.OPEN_READWRITE | sqlite3.OPEN_CREATE);
    } catch (e) {
      if (retry < DB_LOCK_RETRY) {
        console.warn(`⚠️ DB locked, retry ${retry + 1}/${DB_LOCK_RETRY}...`);
        return setTimeout(() => resolve(initDatabase(retry + 1)), 1000);
      }
      return reject(e);
    }
    
    db.configure('busyTimeout', 15000);
    
    // Run init sequentially via serialize to avoid SQLITE_BUSY
    db.serialize(() => {
      db.run('PRAGMA journal_mode=WAL');
      db.run('PRAGMA synchronous=NORMAL');
      db.run('PRAGMA busy_timeout=15000');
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
      )`);
      db.run(`CREATE TABLE IF NOT EXISTS session_record (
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
      )`);
      db.run(`CREATE INDEX IF NOT EXISTS idx_session ON sensor_data(session)`);
      db.run(`CREATE INDEX IF NOT EXISTS idx_timestamp ON sensor_data(timestamp)`, () => {
        console.log('✅ Connected to SQLite (WAL mode)');
        console.log('✅ Tables & indexes ready');
        dbReady = true;
        resolve();
      });
    });
  });
}

// ============ WEBSOCKET SERVER ============
let wss;
let espClients = new Set();
let webClients = new Set();
let latestSensorData = null;

// Reading-active tracking & simulation
let activeReadingSessions = new Set(); // web clients in reading mode
let serialBridgeProcess = null;
let simulationInterval = null;
let simDataCount = 0;

function initWebSocket(server) {
  wss = new WebSocketServer({ server });
  
  wss.on('connection', (ws, req) => {
    const ip = req.socket.remoteAddress;
    let isEsp = false;
    
    ws.on('message', (raw) => {
      let msg;
      try { msg = JSON.parse(raw.toString()); } catch (e) { return; }
      
      if (msg.type === 'register_esp') {
        isEsp = true;
        espClients.add(ws);
        console.log(`✅ ESP8266 registered: ${msg.device_id || 'unknown'} (${ip})`);
        ws.send(JSON.stringify({ type: 'registered', status: 'ok' }));
        return;
      }
      
      if (msg.type === 'register_web') {
        webClients.add(ws);
        if (latestSensorData) ws.send(JSON.stringify(latestSensorData));
        return;
      }
      
      // === HANDLE COMMAND MESSAGES (from web clients) ===
      if (msg.type === 'command') {
        if (msg.cmd === 'start' && !isEsp) {
          activeReadingSessions.add(ws);
          console.log(`▶️ Web client started reading (active sessions: ${activeReadingSessions.size})`);
          return;
        }
        if (msg.cmd === 'stop' && !isEsp) {
          activeReadingSessions.delete(ws);
          console.log(`⏹️ Web client stopped reading (active sessions: ${activeReadingSessions.size})`);
          return;
        }
        if (msg.cmd === 'simulate' && !isEsp) {
          startSimulation();
          return;
        }
        if (msg.cmd === 'stop_simulate' && !isEsp) {
          stopSimulation();
          return;
        }
        return;
      }
      
      // Sensor data from ESP — broadcast & queue DB write
      if (isEsp && msg.accel) {
        latestSensorData = { ...msg, _from: 'esp' };
        
        // Broadcast to all web clients
        webClients.forEach((client) => {
          if (client.readyState === 1) client.send(JSON.stringify(msg));
        });
        
        // Queue DB write (batch insert via flushDbQueue tiap 1 detik)
        if (activeReadingSessions.size > 0 && dbReady) {
          pushDbWrite({
            session: msg.session || 1,
            device_id: msg.device_id || 'ESP8266',
            timestamp: msg.timestamp || Date.now(),
            data_count: msg.data_count || 0,
            accel_x: msg.accel?.x||0, accel_y: msg.accel?.y||0, accel_z: msg.accel?.z||0,
            gyro_x: msg.gyro?.x||0, gyro_y: msg.gyro?.y||0, gyro_z: msg.gyro?.z||0,
            temperature: msg.temperature||0, roll: msg.roll||0, pitch: msg.pitch||0
          });
        }
      }
    });
    
    ws.on('close', () => {
      isEsp ? espClients.delete(ws) : webClients.delete(ws);
      activeReadingSessions.delete(ws);
      if (isEsp) console.log(`❌ ESP8266 disconnected (${ip})`);
    });
    ws.on('error', () => { espClients.delete(ws); webClients.delete(ws); activeReadingSessions.delete(ws); });
  });
  console.log('✅ WebSocket Server ready');
}

// ============ mDNS ============
function initMdns() {
  try {
    const hostname = os.hostname().toLowerCase().replace(/[^a-z0-9-]/g, '');
    bonjour.publish({ name: 'gyro-server', type: 'http', port: PORT });
    console.log(`✅ mDNS: http://${hostname}.local:${PORT}`);
  } catch (e) {
    console.warn('⚠️ mDNS unavailable:', e.message);
  }
}

// ============ DB WRITE QUEUE (batch insert, cegah SQLITE_BUSY) ============
const dbWriteQueue = [];
let dbFlushTimer = null;

function pushDbWrite(params) {
  dbWriteQueue.push(params);
  if (!dbFlushTimer) {
    dbFlushTimer = setInterval(flushDbQueue, 1000); // flush setiap 1 detik
  }
}

function flushDbQueue() {
  if (dbWriteQueue.length === 0) return;
  
  // Ambil max 200 data per batch
  const batch = dbWriteQueue.splice(0, 200);
  if (!dbReady) return;
  
  const ph = batch.map(() => `(?,?,?,?,?,?,?,?,?,?,?,?,?)`).join(', ');
  const allParams = [];
  for (const p of batch) {
    allParams.push(p.session, p.device_id, p.timestamp, p.data_count,
      p.accel_x, p.accel_y, p.accel_z,
      p.gyro_x, p.gyro_y, p.gyro_z,
      p.temperature, p.roll, p.pitch);
  }
  
  db.run(`INSERT INTO sensor_data (session, device_id, timestamp, data_count, accel_x, accel_y, accel_z, gyro_x, gyro_y, gyro_z, temperature, roll, pitch) VALUES ${ph}`,
    allParams,
    function(err) {
      if (err) {
        // If batch fails, push back for retry
        if (err.code === 'SQLITE_BUSY') {
          dbWriteQueue.unshift(...batch); // retry next cycle
        } else {
          console.warn('⚠️ DB flush err:', err.message);
        }
      }
    }
  );
}

function stopDbFlush() {
  if (dbFlushTimer) {
    // Flush remaining data before stopping
    flushDbQueue();
    clearInterval(dbFlushTimer);
    dbFlushTimer = null;
  }
}

// ============ SIMULASI DATA SENSOR (tanpa ESP) ============
function startSimulation() {
  if (simulationInterval) return;
  console.log('🎮 Simulation mode STARTED — generating fake sensor data');
  simDataCount = 0;
  
  simulationInterval = setInterval(() => {
    if (webClients.size === 0) return;
    simDataCount++;
    
    // Fake MPU6050 data with slight variation
    const t = Date.now() * 0.001;
    const fakeData = {
      data_count: simDataCount,
      timestamp: Date.now(),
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
    
    latestSensorData = { ...fakeData, _from: 'simulation' };
    
    // Broadcast to all web clients (REALTIME)
    webClients.forEach((client) => {
      if (client.readyState === 1) client.send(JSON.stringify(fakeData));
    });
    
    // Queue DB write (batch insert via flushDbQueue tiap 1 detik)
    if (activeReadingSessions.size > 0 && dbReady) {
      pushDbWrite({
        session: 1, device_id: 'SIMULATOR',
        timestamp: fakeData.timestamp, data_count: simDataCount,
        accel_x: fakeData.accel.x, accel_y: fakeData.accel.y, accel_z: fakeData.accel.z,
        gyro_x: fakeData.gyro.x, gyro_y: fakeData.gyro.y, gyro_z: fakeData.gyro.z,
        temperature: fakeData.temperature, roll: fakeData.roll, pitch: fakeData.pitch
      });
    }
  }, 100); // 10 Hz (sama seperti ESP)
}

function stopSimulation() {
  if (!simulationInterval) return;
  clearInterval(simulationInterval);
  simulationInterval = null;
  console.log('🎮 Simulation mode STOPPED');
}

// ============ API ROUTES ============
app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', uptime: process.uptime(), espConnected: espClients.size, webConnected: webClients.size });
});

app.get('/api/current-session', (req, res) => {
  db.get(`SELECT MAX(session) as s FROM session_record`, (err, row) => {
    if (err) return res.status(500).json({ error: 'Query failed' });
    res.json({ current_session: row?.s || 0 });
  });
});

app.get('/api/session/latest', (req, res) => {
  db.get(`SELECT session, session_name, total_data, created_at FROM session_record ORDER BY session DESC LIMIT 1`, (err, row) => {
    if (err) return res.status(500).json({ error: 'Query failed' });
    res.json(row || { session: 0 });
  });
});

app.get('/api/sessions', (req, res) => {
  db.all(`SELECT session, session_name, total_data, created_at FROM session_record ORDER BY session DESC`, (err, rows) => {
    if (err) return res.status(500).json({ error: 'Query failed' });
    res.json(rows);
  });
});

app.get('/api/session/:sessionId', (req, res) => {
  const sid = parseInt(req.params.sessionId);
  if (isNaN(sid)) return res.status(400).json({ error: 'Invalid ID' });
  db.all(`SELECT * FROM sensor_data WHERE session = ? ORDER BY id ASC`, [sid], (err, rows) => {
    if (err) return res.status(500).json({ error: 'Query failed' });
    res.json(rows);
  });
});

app.post('/api/data-batch', (req, res) => {
  const { data, session, session_name } = req.body;
  if (!Array.isArray(data) || !data.length) return res.status(400).json({ error: 'Invalid data' });
  if (typeof session !== 'number' || session <= 0) return res.status(400).json({ error: 'Invalid session' });
  
  const name = session_name || `Session ${session}`;
  const count = data.length;
  const ph = data.map(() => `(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).join(', ');
  const allParams = [];
  for (const item of data) {
    allParams.push(session, item.device_id || 'ESP8266', item.timestamp, item.data_count || 0,
      item.accel.x, item.accel.y, item.accel.z,
      item.gyro.x, item.gyro.y, item.gyro.z,
      item.temperature, item.roll, item.pitch);
  }
  
  // Queue ke write buffer (sama seperti data dari WebSocket/simulasi)
  for (let i = 0; i < data.length; i++) {
    const item = data[i];
    pushDbWrite({
      session,
      device_id: item.device_id || 'ESP8266',
      timestamp: item.timestamp,
      data_count: item.data_count || 0,
      accel_x: item.accel.x, accel_y: item.accel.y, accel_z: item.accel.z,
      gyro_x: item.gyro.x, gyro_y: item.gyro.y, gyro_z: item.gyro.z,
      temperature: item.temperature, roll: item.roll, pitch: item.pitch
    });
  }
  
  // Broadcast data pertama ke web clients untuk update dashboard realtime
  const firstItem = data[0];
  if (firstItem) {
    broadcastToWeb({
      type: 'sensor_data',
      payload: {
        accel: { x: firstItem.accel.x, y: firstItem.accel.y, z: firstItem.accel.z },
        gyro: { x: firstItem.gyro.x, y: firstItem.gyro.y, z: firstItem.gyro.z },
        temperature: firstItem.temperature,
        roll: firstItem.roll,
        pitch: firstItem.pitch
      }
    });
  }
  
  // Session record hanya di-update oleh /api/serial/stop (dengan form data lengkap)
  // Jangan INSERT dari sini karena akan overwrite data form dengan nilai default
  res.json({ success: true, count, session, session_name: name });
});

app.post('/api/data', (req, res) => {
  const d = req.body;
  if (!d.accel) return res.status(400).json({ error: 'Invalid payload' });
  db.run(`INSERT INTO sensor_data (device_id, timestamp, data_count, session, accel_x, accel_y, accel_z, gyro_x, gyro_y, gyro_z, temperature, roll, pitch) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`, [
    d.device_id || 'ESP8266', d.timestamp || Date.now(), d.data_count || 0, d.session || 1,
    d.accel.x, d.accel.y, d.accel.z, d.gyro?.x||0, d.gyro?.y||0, d.gyro?.z||0, d.temperature, d.roll, d.pitch
  ], function(err) {
    if (err) return res.status(500).json({ error: 'Insert failed' });
    res.json({ success: true, id: this.lastID });
  });
});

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
  db.all(sql, params, (err, rows) => {
    if (err) return res.status(500).json({ error: 'Query failed' });
    res.json(rows.reverse());
  });
});

app.post('/api/session/save', (req, res) => {
  const { session, session_name, total_data } = req.body;
  if (!session || !session_name) return res.status(400).json({ error: 'Missing fields' });
  db.run(`INSERT OR REPLACE INTO session_record (session, session_name, total_data) VALUES (?,?,?)`,
    [session, session_name, total_data || 0], function(err) {
      if (err) return res.status(500).json({ error: 'Save failed' });
      res.json({ success: true, session });
    });
});

// ============ SERIAL BRIDGE CONTROL ============
const { spawn } = require('child_process');
let serialState = { active: false, session: 0, info: null };

function broadcastToWeb(msg) {
    const json = JSON.stringify(msg);
    webClients.forEach(client => {
        if (client.readyState === 1) client.send(json);
    });
}

app.post('/api/serial/start', (req, res) => {
    const { session_name, nomor_rm, nama_pasien, tempat_lahir, tanggal_lahir, tinggi_badan, berat_badan } = req.body;
    
    db.get(`SELECT COALESCE(MAX(session), 0) as max_s FROM session_record`, (err, row) => {
        const newSession = (row?.max_s || 0) + 1;
        
        serialState = {
            active: true,
            session: newSession,
            info: {
                session_name: session_name || `Session ${newSession}`,
                nomor_rm: nomor_rm || 'N/A',
                nama_pasien: nama_pasien || 'Unknown',
                tempat_lahir: tempat_lahir || 'Unknown',
                tanggal_lahir: tanggal_lahir || null,
                tinggi_badan: parseFloat(tinggi_badan) || 0,
                berat_badan: parseFloat(berat_badan) || 0
            },
            startedAt: new Date().toISOString()
        };
        
        console.log(`📋 Serial STARTED: #${newSession} - ${serialState.info.session_name}`);
        broadcastToWeb({ type: 'serial_status', status: 'started', session: newSession });
        res.json({ success: true, session: newSession });
    });
});

app.post('/api/serial/stop', (req, res) => {
    if (!serialState.active) return res.json({ success: true });
    
    const sessionId = serialState.session;
    serialState.active = false;
    
    // Tunggu 500ms biar data in-flight dari Python masuk
    setTimeout(() => {
        db.get(`SELECT COUNT(*) as total FROM sensor_data WHERE session = ?`, [sessionId], (err, row) => {
            const total = row?.total || 0;
            
            db.run(`INSERT OR REPLACE INTO session_record 
                (session, session_name, nomor_rm, nama_pasien, tempat_lahir, tanggal_lahir, tinggi_badan, berat_badan, total_data)
                VALUES (?,?,?,?,?,?,?,?,?)`,
                [sessionId,
                 serialState.info?.session_name || `Session ${sessionId}`,
                 serialState.info?.nomor_rm || 'N/A',
                 serialState.info?.nama_pasien || 'Unknown',
                 serialState.info?.tempat_lahir || 'Unknown',
                 serialState.info?.tanggal_lahir || null,
                 serialState.info?.tinggi_badan || 0,
                 serialState.info?.berat_badan || 0,
                 total]);
            
            console.log(`⏹️  Session #${sessionId} selesai — ${total} data points`);
            serialState.info = null;
            broadcastToWeb({ type: 'serial_status', status: 'stopped', session: sessionId, total });
        });
    }, 500);
    
    res.json({ success: true, session: sessionId });
});

app.get('/api/serial/status', (req, res) => {
    res.json({
        active: serialState.active,
        session: serialState.session,
        info: serialState.info
    });
});

function startSerialBridge() {
    const bridgePath = path.join(__dirname, 'serial_bridge.py');
    if (!fs.existsSync(bridgePath)) {
        console.log('⚠️  serial_bridge.py not found, skip auto-start');
        return;
    }
    const pythonCmd = process.platform === 'win32' ? 'python' : 'python3';
    serialBridgeProcess = spawn(pythonCmd, [bridgePath], {
        stdio: 'inherit',
        detached: false
    });
    serialBridgeProcess.on('exit', (code) => {
        console.log(`⚠️  serial_bridge.py exited (code ${code}), restart in 5s...`);
        setTimeout(startSerialBridge, 5000);
    });
    console.log(`🐍 serial_bridge.py auto-started (${pythonCmd})`);
}

// ============ API: GET SERVER INFO ============
app.get('/api/server-info', (req, res) => {
  const ifaces = os.networkInterfaces();
  const ips = [];
  for (const name of Object.keys(ifaces)) {
    for (const iface of ifaces[name]) {
      if (iface.family === 'IPv4' && !iface.internal) {
        ips.push({ interface: name, address: iface.address });
      }
    }
  }
  res.json({
    hostname: os.hostname(),
    port: PORT,
    ips,
    wsUrl: ips.length > 0 ? `ws://${ips[0].address}:${PORT}` : `ws://localhost:${PORT}`
  });
});

// ============ STATIC FILES ============
const publicDir = path.join(__dirname, 'public');
if (fs.existsSync(publicDir)) app.use(express.static(publicDir));

// ============ START ============
async function main() {
  await initDatabase();
  const server = http.createServer(app);
  initWebSocket(server);
  server.listen(PORT, '0.0.0.0', () => {
    const hostname = os.hostname().toLowerCase().replace(/[^a-z0-9-]/g, '');
    
    // Dapatkan semua IP address
    const ifaces = os.networkInterfaces();
    const ips = [];
    for (const name of Object.keys(ifaces)) {
      for (const iface of ifaces[name]) {
        if (iface.family === 'IPv4' && !iface.internal) {
          ips.push({ name, address: iface.address });
        }
      }
    }
    
    console.log('\n🚀 Gyro Data Server Started');
    console.log(`📡 HTTP+WS: http://0.0.0.0:${PORT}`);
    console.log(`🌐 Local:   http://localhost:${PORT}`);
    console.log(`🌐 mDNS:    http://${hostname}.local:${PORT}`);
    console.log('─────────────────────────────────────');
    console.log('📡 IP Addresses for ESP config:');
    ips.forEach(ip => console.log(`   ${ip.name.padEnd(15)} http://${ip.address}:${PORT}`));
    console.log('─────────────────────────────────────');
    console.log('📥 ESP WS config:');
    ips.forEach(ip => console.log(`   ${ip.name.padEnd(15)} ws://${ip.address}:${PORT}`));
    console.log('─────────────────────────────────────\n');
  });
  initMdns();
  startSerialBridge();
}

main().catch(e => { console.error('💥 Fatal:', e.message); process.exit(1); });

// ============ ERROR HANDLING ============
process.on('uncaughtException', (err) => {
  if (err.code === 'SQLITE_BUSY' || err.code === 'SQLITE_ERROR') {
    // SQLITE_BUSY sudah di-handle oleh busyTimeout & write queue, abaikan saja
    return;
  }
  if (err.code === 'EADDRINUSE') {
    console.error('💥 Port 3000 sudah digunakan! Matikan proses node lain lalu coba lagi.');
    return;
  }
  console.error('💥 Uncaught:', err.message, err.stack);
});
process.on('unhandledRejection', (r) => { if (r?.code !== 'SQLITE_BUSY') console.warn('⚠️ Rejection:', r?.message); });

// ============ GRACEFUL SHUTDOWN ============
function shutdown() {
  console.log('\n🛑 Shutting down...');
  try { bonjour.unpublishAll(() => bonjour.destroy()); } catch(e) {}
  wss?.close();
  db?.close(() => process.exit(0));
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);