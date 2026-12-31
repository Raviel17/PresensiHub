import pymysql
try:
    from .database import engine
except ImportError:
    from app.database import engine
from sqlalchemy import text

def run_migration():
    print("[MIGRATION] Checking MySQL database schema...")
    with engine.connect() as conn:
        # 1. Update table 'users'
        user_cols = [r[0] for r in conn.execute(text("DESCRIBE users;"))]
        if "prodi" not in user_cols:
            conn.execute(text("ALTER TABLE users ADD COLUMN prodi VARCHAR(100) DEFAULT 'S1 Teknik Komputer';"))
            print("  [+] Added column 'prodi' to users")

        # 2. Update table 'attendance_logs'
        log_cols = [r[0] for r in conn.execute(text("DESCRIBE attendance_logs;"))]
        if "prodi" not in log_cols:
            conn.execute(text("ALTER TABLE attendance_logs ADD COLUMN prodi VARCHAR(100) DEFAULT 'S1 Teknik Komputer';"))
            print("  [+] Added column 'prodi' to attendance_logs")
        if "course_name" not in log_cols:
            conn.execute(text("ALTER TABLE attendance_logs ADD COLUMN course_name VARCHAR(100) DEFAULT 'Pengolahan Citra Digital';"))
            print("  [+] Added column 'course_name' to attendance_logs")
        if "status_kehadiran" not in log_cols:
            conn.execute(text("ALTER TABLE attendance_logs ADD COLUMN status_kehadiran VARCHAR(50) DEFAULT 'Tepat Waktu';"))
            print("  [+] Added column 'status_kehadiran' to attendance_logs")
        if "pertemuan" not in log_cols:
            conn.execute(text("ALTER TABLE attendance_logs ADD COLUMN pertemuan INT DEFAULT 1;"))
            print("  [+] Added column 'pertemuan' to attendance_logs")
        if "durasi_menit" not in log_cols:
            conn.execute(text("ALTER TABLE attendance_logs ADD COLUMN durasi_menit INT DEFAULT 0;"))
            print("  [+] Added column 'durasi_menit' to attendance_logs")
        if "keterangan" not in log_cols:
            conn.execute(text("ALTER TABLE attendance_logs ADD COLUMN keterangan VARCHAR(255) DEFAULT 'Otomatis Kamera';"))
            print("  [+] Added column 'keterangan' to attendance_logs")
        if "is_manual" not in log_cols:
            conn.execute(text("ALTER TABLE attendance_logs ADD COLUMN is_manual INT DEFAULT 0;"))
            print("  [+] Added column 'is_manual' to attendance_logs")
        if "snapshot_url" not in log_cols:
            conn.execute(text("ALTER TABLE attendance_logs ADD COLUMN snapshot_url VARCHAR(255) NULL;"))
            print("  [+] Added column 'snapshot_url' to attendance_logs")

        # Pastikan kolom direction bertipe VARCHAR(20), bukan ENUM('Masuk','Keluar') lama dari init_db.sql
        dir_row = conn.execute(text("SHOW COLUMNS FROM attendance_logs LIKE 'direction';")).fetchone()
        if dir_row and "enum" in str(dir_row[1]).lower():
            conn.execute(text("ALTER TABLE attendance_logs MODIFY COLUMN direction VARCHAR(20) NOT NULL;"))
            print("  [+] Converted 'attendance_logs.direction' from ENUM to VARCHAR(20)")

        # 3. Create table 'courses' if not exists
        conn.execute(text("""
            CREATE TABLE IF NOT EXISTS courses (
                id INT AUTO_INCREMENT PRIMARY KEY,
                kode_mk VARCHAR(50) UNIQUE NOT NULL,
                nama_mk VARCHAR(100) NOT NULL,
                dosen VARCHAR(100) NOT NULL,
                ruang VARCHAR(50) DEFAULT 'Lab Komputer',
                jam_mulai VARCHAR(10) DEFAULT '08:00',
                jam_selesai VARCHAR(10) DEFAULT '10:30',
                toleransi_menit INT DEFAULT 15,
                hari VARCHAR(20) DEFAULT 'Selasa',
                pertemuan_aktif INT DEFAULT 1,
                total_pertemuan INT DEFAULT 16,
                is_makeup_class INT DEFAULT 0,
                makeup_date VARCHAR(20) NULL,
                makeup_start VARCHAR(10) NULL,
                makeup_end VARCHAR(10) NULL
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
        """))
        print("  [+] Table 'courses' ready")

        course_cols = [r[0] for r in conn.execute(text("DESCRIBE courses;"))]
        if "pertemuan_aktif" not in course_cols:
            conn.execute(text("ALTER TABLE courses ADD COLUMN pertemuan_aktif INT DEFAULT 1;"))
            print("  [+] Added column 'pertemuan_aktif' to courses")
        if "total_pertemuan" not in course_cols:
            conn.execute(text("ALTER TABLE courses ADD COLUMN total_pertemuan INT DEFAULT 16;"))
            print("  [+] Added column 'total_pertemuan' to courses")
        if "is_makeup_class" not in course_cols:
            conn.execute(text("ALTER TABLE courses ADD COLUMN is_makeup_class INT DEFAULT 0;"))
            print("  [+] Added column 'is_makeup_class' to courses")
        if "makeup_date" not in course_cols:
            conn.execute(text("ALTER TABLE courses ADD COLUMN makeup_date VARCHAR(20) NULL;"))
            print("  [+] Added column 'makeup_date' to courses")
        if "makeup_start" not in course_cols:
            conn.execute(text("ALTER TABLE courses ADD COLUMN makeup_start VARCHAR(10) NULL;"))
            print("  [+] Added column 'makeup_start' to courses")
        if "makeup_end" not in course_cols:
            conn.execute(text("ALTER TABLE courses ADD COLUMN makeup_end VARCHAR(10) NULL;"))
            print("  [+] Added column 'makeup_end' to courses")
        if "krs_configured" not in course_cols:
            conn.execute(text("ALTER TABLE courses ADD COLUMN krs_configured INT DEFAULT 0;"))
            print("  [+] Added column 'krs_configured' to courses")

        # 4. Create table 'course_enrollments' (KRS)
        conn.execute(text("""
            CREATE TABLE IF NOT EXISTS course_enrollments (
                id INT AUTO_INCREMENT PRIMARY KEY,
                course_id INT NOT NULL,
                user_id INT NOT NULL,
                created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
                FOREIGN KEY (course_id) REFERENCES courses(id) ON DELETE CASCADE,
                FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
        """))
        conn.execute(text("UPDATE courses SET krs_configured = 1 WHERE krs_configured = 0 AND id IN (SELECT DISTINCT course_id FROM course_enrollments);"))
        print("  [+] Table 'course_enrollments' ready")

        # 5. Create table 'course_baps' (BAP Perkuliahan)
        conn.execute(text("""
            CREATE TABLE IF NOT EXISTS course_baps (
                id INT AUTO_INCREMENT PRIMARY KEY,
                course_id INT NOT NULL,
                pertemuan INT NOT NULL,
                materi_pokok VARCHAR(255) DEFAULT 'Pengantar Materi dan Diskusi Perkuliahan',
                sub_materi VARCHAR(255) DEFAULT '',
                metode VARCHAR(50) DEFAULT 'Teori & Praktikum Lab',
                catatan VARCHAR(255) DEFAULT '',
                tanggal DATETIME DEFAULT CURRENT_TIMESTAMP,
                updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
                FOREIGN KEY (course_id) REFERENCES courses(id) ON DELETE CASCADE
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
        """))
        print("  [+] Table 'course_baps' ready")

        # 6. Create table 'attendance_audits' (Audit Trail)
        conn.execute(text("""
            CREATE TABLE IF NOT EXISTS attendance_audits (
                id INT AUTO_INCREMENT PRIMARY KEY,
                log_id INT NOT NULL,
                changed_by VARCHAR(100) DEFAULT 'Dosen Pengampu',
                status_sebelum VARCHAR(50) NULL,
                status_baru VARCHAR(50) NOT NULL,
                alasan VARCHAR(255) DEFAULT 'Koreksi Manual Dosen',
                timestamp DATETIME DEFAULT CURRENT_TIMESTAMP,
                FOREIGN KEY (log_id) REFERENCES attendance_logs(id) ON DELETE CASCADE
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
        """))
        print("  [+] Table 'attendance_audits' ready")

        # 7. Seed default courses if empty
        count_courses = conn.execute(text("SELECT COUNT(*) FROM courses;")).scalar()
        if count_courses == 0:
            default_courses = [
                ("TK302", "Pengolahan Citra Digital", "Dr. Asep Supriatna, M.T.", "Lab Komputer & IoT", "08:00", "10:30", 15, "Selasa"),
                ("TK304", "Sistem Tertanam & IoT", "Rizal Maulana, S.T., M.T.", "Lab Robotika & Hardware", "10:30", "13:00", 15, "Selasa"),
                ("TK401", "Kecerdasan Buatan (AI)", "Prof. Dr. Ir. Wahyudi, M.Kom.", "Ruang Kuliah 304", "13:30", "16:00", 15, "Rabu"),
                ("TK205", "Jaringan Komputer", "Deni Triyanto, S.Pd., M.T.", "Lab Jaringan Komputer", "08:00", "10:30", 15, "Kamis"),
            ]
            for c in default_courses:
                conn.execute(text("""
                    INSERT INTO courses (kode_mk, nama_mk, dosen, ruang, jam_mulai, jam_selesai, toleransi_menit, hari)
                    VALUES (:kode_mk, :nama_mk, :dosen, :ruang, :jam_mulai, :jam_selesai, :toleransi_menit, :hari)
                """), {
                    "kode_mk": c[0], "nama_mk": c[1], "dosen": c[2], "ruang": c[3],
                    "jam_mulai": c[4], "jam_selesai": c[5], "toleransi_menit": c[6], "hari": c[7]
                })
            print(f"  [+] Seeded {len(default_courses)} default courses.")

        conn.commit()
    print("[MIGRATION] Migration finished successfully!")

if __name__ == "__main__":
    run_migration()
