CREATE DATABASE IF NOT EXISTS skripsi_absensi;
USE skripsi_absensi;

CREATE TABLE IF NOT EXISTS users (
    id INT AUTO_INCREMENT PRIMARY KEY,
    nim_nip VARCHAR(50) NOT NULL UNIQUE,
    name VARCHAR(100) NOT NULL,
    role VARCHAR(50) DEFAULT 'Mahasiswa',
    prodi VARCHAR(100) DEFAULT 'S1 Teknik Komputer',
    status VARCHAR(20) DEFAULT 'Aktif',
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS attendance_logs (
    id INT AUTO_INCREMENT PRIMARY KEY,
    user_id INT NULL,
    nim_nip VARCHAR(50) NOT NULL,
    name VARCHAR(100) NOT NULL,
    prodi VARCHAR(100) DEFAULT 'S1 Teknik Komputer',
    course_name VARCHAR(100) DEFAULT 'Pengolahan Citra Digital',
    pertemuan INT DEFAULT 1,
    status_kehadiran VARCHAR(50) DEFAULT 'Tepat Waktu',
    direction VARCHAR(20) NOT NULL,
    durasi_menit INT DEFAULT 0,
    keterangan VARCHAR(255) DEFAULT 'Otomatis Kamera',
    is_manual INT DEFAULT 0,
    camera_id VARCHAR(50) DEFAULT 'KAMERA 1: INGRESS (PINTU MASUK)',
    confidence FLOAT DEFAULT 0.95,
    snapshot_url VARCHAR(255) NULL,
    timestamp DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS courses (
    id INT AUTO_INCREMENT PRIMARY KEY,
    kode_mk VARCHAR(50) NOT NULL UNIQUE,
    nama_mk VARCHAR(100) NOT NULL,
    dosen VARCHAR(100) NOT NULL,
    ruang VARCHAR(50) DEFAULT 'Lab Komputer',
    jam_mulai VARCHAR(10) DEFAULT '08:00',
    jam_selesai VARCHAR(10) DEFAULT '10:30',
    toleransi_menit INT DEFAULT 15,
    hari VARCHAR(20) DEFAULT 'Selasa',
    pertemuan_aktif INT DEFAULT 1,
    total_pertemuan INT DEFAULT 16,
    krs_configured INT DEFAULT 0,
    is_makeup_class INT DEFAULT 0,
    makeup_date VARCHAR(20) NULL,
    makeup_start VARCHAR(10) NULL,
    makeup_end VARCHAR(10) NULL
);

INSERT INTO users (nim_nip, name, role) VALUES 
('2203556', 'Ray Gavriel Buulolo', 'Mahasiswa'),
('2201001', 'Ahmad Fauzi', 'Mahasiswa'),
('2201002', 'Siti Nurhaliza', 'Mahasiswa'),
('19850101', 'Dr. Dosen Pembimbing, M.T.', 'Dosen')
ON DUPLICATE KEY UPDATE name=name;

INSERT INTO courses (kode_mk, nama_mk, dosen, ruang, jam_mulai, jam_selesai, toleransi_menit, hari) VALUES
-- SENIN (3 Mata Kuliah)
('CM102', 'Sistem Digital', 'Ir. Didin Wahyudin, M.T., Ph.D.', 'Lab. Perangkat Keras & Logika', '07:30', '10:00', 15, 'Senin'),
('CM201', 'Jaringan Komputer', 'Dr. Asep Sutisna, M.Kom.', 'Lab. Jaringan Komputer & Cyber Security', '10:15', '12:45', 15, 'Senin'),
('CM101', 'Pengantar Teknik Komputer', 'Hendriyana, M.T.', 'Ruang Kuliah Teori B-201', '13:30', '15:10', 15, 'Senin'),

-- SELASA (2 Mata Kuliah)
('CM315', 'Pengolahan Citra Digital dan Visi Komputer', 'Dr. Eng. Dedi Suryadi, M.T.', 'Lab. Kecerdasan Buatan & Computer Vision', '08:00', '10:30', 15, 'Selasa'),
('CM311', 'Sistem Tertanam (Embedded System)', 'Muhammad Ridwan, M.T.', 'Lab. Sistem Tertanam & IoT', '11:00', '13:30', 15, 'Selasa'),

-- RABU (3 Mata Kuliah)
('CM203', 'Struktur Data dan Algoritma', 'Yaya Wihardi, S.Kom., M.Kom.', 'Lab. Rekayasa Perangkat Lunak', '07:30', '10:00', 15, 'Rabu'),
('CM202', 'Basis Data', 'Novi Sofia Fitriasari, M.T.', 'Lab. Basis Data & Komputasi Awan', '10:15', '12:45', 15, 'Rabu'),
('CM302', 'Sistem Operasi', 'Dr. Rani Megasari, M.T.', 'Ruang Kuliah Teori B-203', '13:30', '16:00', 15, 'Rabu'),

-- KAMIS (2 Mata Kuliah)
('CM307', 'Sistem Cerdas dan Automasi', 'Dr. Eng. Feri Prasetyo, M.T.', 'Lab. Robotika & Sistem Automasi', '08:00', '10:30', 15, 'Kamis'),
('CM313', 'Keamanan Jaringan Komputer', 'Wildan Budiawan Zulfikar, M.Kom.', 'Lab. Jaringan Komputer & Cyber Security', '13:00', '15:30', 15, 'Kamis'),

-- JUMAT (2 Mata Kuliah)
('CM310', 'Pemrograman Web', 'Alifia Puspa, M.T.', 'Lab. Rekayasa Perangkat Lunak', '07:30', '10:00', 15, 'Jumat'),
('CM314', 'Pemrograman Aplikasi Bergerak', 'Rian Ferdian, M.Kom.', 'Lab. Komputer Multimedia', '13:30', '16:00', 15, 'Jumat')

ON DUPLICATE KEY UPDATE 
    nama_mk=VALUES(nama_mk),
    dosen=VALUES(dosen),
    ruang=VALUES(ruang),
    jam_mulai=VALUES(jam_mulai),
    jam_selesai=VALUES(jam_selesai),
    toleransi_menit=VALUES(toleransi_menit),
    hari=VALUES(hari);
