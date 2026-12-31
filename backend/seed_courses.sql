-- Seeder Jadwal Perkuliahan S1 Teknik Komputer UPI (Kampus Cibiru)
-- Hari: Senin s.d. Jumat
-- Aturan Waktu: 1 SKS = 50 Menit
USE skripsi_absensi;

CREATE TABLE IF NOT EXISTS courses (
    id INT AUTO_INCREMENT PRIMARY KEY,
    kode_mk VARCHAR(50) NOT NULL UNIQUE,
    nama_mk VARCHAR(100) NOT NULL,
    dosen VARCHAR(100) NOT NULL,
    ruang VARCHAR(50) DEFAULT 'Lab Komputer',
    jam_mulai VARCHAR(10) DEFAULT '08:00',
    jam_selesai VARCHAR(10) DEFAULT '10:30',
    toleransi_menit INT DEFAULT 15,
    hari VARCHAR(20) DEFAULT 'Selasa'
);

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
