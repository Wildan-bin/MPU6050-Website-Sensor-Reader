const sqlite3 = require('sqlite3').verbose();
const path = require('path');

// Koneksi ke database
const dbPath = path.join(__dirname, 'gyro.db');
const db = new sqlite3.Database(dbPath);

// Fungsi migrasi dengan error handling
async function migrateSessionRecord() {
    return new Promise((resolve, reject) => {
        db.serialize(() => {
            // Mulai transaksi
            db.run("BEGIN TRANSACTION;");
            
            // Step 1: Cek apakah tabel ada
            db.get(
                "SELECT name FROM sqlite_master WHERE type='table' AND name='session_record'",
                (err, row) => {
                    if (err) {
                        console.error('❌ Gagal cek tabel:', err.message);
                        db.run("ROLLBACK;");
                        reject(err);
                        return;
                    }
                    
                    if (!row) {
                        console.log('⚠️ Tabel session_record tidak ditemukan!');
                        db.run("ROLLBACK;");
                        reject(new Error('Table not found'));
                        return;
                    }
                    
                    console.log('✅ Tabel session_record ditemukan');
                    console.log('📊 Jumlah data:', '? (akan dihitung)');
                }
            );
            
            // Step 2: Backup data
            db.run(
                "DROP TABLE IF EXISTS session_record_backup",
                (err) => {
                    if (err) {
                        console.error('❌ Gagal hapus backup:', err.message);
                        db.run("ROLLBACK;");
                        reject(err);
                        return;
                    }
                    console.log('✅ Backup old table cleared');
                }
            );
            
            db.run(
                "CREATE TABLE session_record_backup AS SELECT * FROM session_record",
                (err) => {
                    if (err) {
                        console.error('❌ Gagal backup data:', err.message);
                        db.run("ROLLBACK;");
                        reject(err);
                        return;
                    }
                    console.log('✅ Data berhasil di-backup');
                }
            );
            
            // Step 3: Hitung jumlah data yang di-backup
            db.get(
                "SELECT COUNT(*) as total FROM session_record_backup",
                (err, row) => {
                    if (err) {
                        console.error('❌ Gagal hitung data:', err.message);
                    } else {
                        console.log(`📊 Total data di-backup: ${row.total} rows`);
                    }
                }
            );
            
            // Step 4: Buat tabel baru
            db.run(
                `DROP TABLE IF EXISTS session_record`,
                (err) => {
                    if (err) {
                        console.error('❌ Gagal drop tabel:', err.message);
                        db.run("ROLLBACK;");
                        reject(err);
                        return;
                    }
                    console.log('✅ Old table dropped');
                }
            );
            
            db.run(
                `CREATE TABLE session_record (
                    session INT PRIMARY KEY,
                    session_name VARCHAR(100),
                    total_data INT,
                    nomor_rm VARCHAR(50) DEFAULT 'N/A',
                    nama_pasien VARCHAR(100) DEFAULT 'Unknown',
                    tempat_lahir VARCHAR(100) DEFAULT 'Unknown',
                    tanggal_lahir DATE DEFAULT NULL,
                    tinggi_badan DECIMAL(5,2) DEFAULT 0,
                    berat_badan DECIMAL(5,2) DEFAULT 0,
                    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
                )`,
                (err) => {
                    if (err) {
                        console.error('❌ Gagal buat tabel baru:', err.message);
                        db.run("ROLLBACK;");
                        reject(err);
                        return;
                    }
                    console.log('✅ Tabel baru berhasil dibuat');
                    console.log('📋 Kolom baru: nomor_rm, nama_pasien, tempat_lahir, tanggal_lahir, tinggi_badan, berat_badan');
                }
            );
            
            // Step 5: Restore data
            db.run(
                `INSERT INTO session_record (
                    session, session_name, total_data, created_at
                )
                SELECT session, session_name, total_data, created_at
                FROM session_record_backup`,
                (err) => {
                    if (err) {
                        console.error('❌ Gagal restore data:', err.message);
                        db.run("ROLLBACK;");
                        reject(err);
                        return;
                    }
                    console.log('✅ Data berhasil di-restore');
                }
            );
            
            // Step 6: Verifikasi jumlah data setelah restore
            db.get(
                "SELECT COUNT(*) as total FROM session_record",
                (err, row) => {
                    if (err) {
                        console.error('❌ Gagal verifikasi:', err.message);
                    } else {
                        console.log(`📊 Total data setelah restore: ${row.total} rows`);
                    }
                }
            );
            
            // Step 7: Cleanup backup
            db.run(
                "DROP TABLE IF EXISTS session_record_backup",
                (err) => {
                    if (err) {
                        console.error('❌ Gagal hapus backup:', err.message);
                        db.run("ROLLBACK;");
                        reject(err);
                        return;
                    }
                    console.log('✅ Backup table cleaned up');
                }
            );
            
            // Step 8: Commit transaksi
            db.run("COMMIT;", (err) => {
                if (err) {
                    console.error('❌ Gagal commit:', err.message);
                    db.run("ROLLBACK;");
                    reject(err);
                    return;
                }
                console.log('✅ ✅ ✅ MIGRASI BERHASIL! ✅ ✅ ✅');
                
                // Tampilkan sample data
                db.all(
                    `SELECT session, session_name, total_data, nomor_rm, nama_pasien 
                     FROM session_record LIMIT 5`,
                    (err, rows) => {
                        if (!err && rows) {
                            console.log('\n📋 Sample data:');
                            console.table(rows);
                        }
                        resolve();
                    }
                );
            });
        });
    });
}

// Jalankan migrasi
console.log('🚀 Memulai migrasi database...\n');
migrateSessionRecord()
    .then(() => {
        console.log('\n🎉 Selesai!');
        db.close();
    })
    .catch((err) => {
        console.error('\n💥 Migrasi gagal:', err.message);
        db.close();
    });