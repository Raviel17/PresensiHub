"""
Script Seeder untuk Mengisi Jadwal Perkuliahan Senin - Jumat
Program Studi: S1 Teknik Komputer UPI (Kampus Cibiru)
Referensi: https://tekkom.upi.edu/kurikulum/
Aturan: 1 SKS = 50 Menit (2 SKS = 100 menit, 3 SKS = 150 menit)
"""

import sys
import os

# Tambahkan direktori root backend ke sys.path
sys.path.append(os.path.dirname(os.path.abspath(__file__)))

from app.database import SessionLocal, engine
from app import models

# Buat tabel jika belum ada
models.Base.metadata.create_all(bind=engine)

COURSES_DATA = [
    # ==========================
    # SENIN (3 Mata Kuliah)
    # ==========================
    {
        "kode_mk": "CM102",
        "nama_mk": "Sistem Digital",
        "dosen": "Ir. Didin Wahyudin, M.T., Ph.D.",
        "ruang": "Lab. Perangkat Keras & Logika",
        "jam_mulai": "07:30",
        "jam_selesai": "10:00",  # 3 SKS = 150 menit
        "toleransi_menit": 15,
        "hari": "Senin"
    },
    {
        "kode_mk": "CM201",
        "nama_mk": "Jaringan Komputer",
        "dosen": "Dr. Asep Sutisna, M.Kom.",
        "ruang": "Lab. Jaringan Komputer & Cyber Security",
        "jam_mulai": "10:15",
        "jam_selesai": "12:45",  # 3 SKS = 150 menit
        "toleransi_menit": 15,
        "hari": "Senin"
    },
    {
        "kode_mk": "CM101",
        "nama_mk": "Pengantar Teknik Komputer",
        "dosen": "Hendriyana, M.T.",
        "ruang": "Ruang Kuliah Teori B-201",
        "jam_mulai": "13:30",
        "jam_selesai": "15:10",  # 2 SKS = 100 menit
        "toleransi_menit": 15,
        "hari": "Senin"
    },

    # ==========================
    # SELASA (2 Mata Kuliah)
    # ==========================
    {
        "kode_mk": "CM315",
        "nama_mk": "Pengolahan Citra Digital dan Visi Komputer",
        "dosen": "Dr. Eng. Dedi Suryadi, M.T.",
        "ruang": "Lab. Kecerdasan Buatan & Computer Vision",
        "jam_mulai": "08:00",
        "jam_selesai": "10:30",  # 3 SKS = 150 menit
        "toleransi_menit": 15,
        "hari": "Selasa"
    },
    {
        "kode_mk": "CM311",
        "nama_mk": "Sistem Tertanam (Embedded System)",
        "dosen": "Muhammad Ridwan, M.T.",
        "ruang": "Lab. Sistem Tertanam & IoT",
        "jam_mulai": "11:00",
        "jam_selesai": "13:30",  # 3 SKS = 150 menit
        "toleransi_menit": 15,
        "hari": "Selasa"
    },

    # ==========================
    # RABU (3 Mata Kuliah)
    # ==========================
    {
        "kode_mk": "CM203",
        "nama_mk": "Struktur Data dan Algoritma",
        "dosen": "Yaya Wihardi, S.Kom., M.Kom.",
        "ruang": "Lab. Rekayasa Perangkat Lunak",
        "jam_mulai": "07:30",
        "jam_selesai": "10:00",  # 3 SKS = 150 menit
        "toleransi_menit": 15,
        "hari": "Rabu"
    },
    {
        "kode_mk": "CM202",
        "nama_mk": "Basis Data",
        "dosen": "Novi Sofia Fitriasari, M.T.",
        "ruang": "Lab. Basis Data & Komputasi Awan",
        "jam_mulai": "10:15",
        "jam_selesai": "12:45",  # 3 SKS = 150 menit
        "toleransi_menit": 15,
        "hari": "Rabu"
    },
    {
        "kode_mk": "CM302",
        "nama_mk": "Sistem Operasi",
        "dosen": "Dr. Rani Megasari, M.T.",
        "ruang": "Ruang Kuliah Teori B-203",
        "jam_mulai": "13:30",
        "jam_selesai": "16:00",  # 3 SKS = 150 menit
        "toleransi_menit": 15,
        "hari": "Rabu"
    },

    # ==========================
    # KAMIS (2 Mata Kuliah)
    # ==========================
    {
        "kode_mk": "CM307",
        "nama_mk": "Sistem Cerdas dan Automasi",
        "dosen": "Dr. Eng. Feri Prasetyo, M.T.",
        "ruang": "Lab. Robotika & Sistem Automasi",
        "jam_mulai": "08:00",
        "jam_selesai": "10:30",  # 3 SKS = 150 menit
        "toleransi_menit": 15,
        "hari": "Kamis"
    },
    {
        "kode_mk": "CM313",
        "nama_mk": "Keamanan Jaringan Komputer",
        "dosen": "Wildan Budiawan Zulfikar, M.Kom.",
        "ruang": "Lab. Jaringan Komputer & Cyber Security",
        "jam_mulai": "13:00",
        "jam_selesai": "15:30",  # 3 SKS = 150 menit
        "toleransi_menit": 15,
        "hari": "Kamis"
    },

    # ==========================
    # JUMAT (2 Mata Kuliah)
    # ==========================
    {
        "kode_mk": "CM310",
        "nama_mk": "Pemrograman Web",
        "dosen": "Alifia Puspa, M.T.",
        "ruang": "Lab. Rekayasa Perangkat Lunak",
        "jam_mulai": "07:30",
        "jam_selesai": "10:00",  # 3 SKS = 150 menit
        "toleransi_menit": 15,
        "hari": "Jumat"
    },
    {
        "kode_mk": "CM314",
        "nama_mk": "Pemrograman Aplikasi Bergerak",
        "dosen": "Rian Ferdian, M.Kom.",
        "ruang": "Lab. Komputer Multimedia",
        "jam_mulai": "13:30",
        "jam_selesai": "16:00",  # 3 SKS = 150 menit
        "toleransi_menit": 15,
        "hari": "Jumat"
    }
]

def seed_courses():
    db = SessionLocal()
    try:
        inserted = 0
        updated = 0
        for data in COURSES_DATA:
            existing = db.query(models.Course).filter(models.Course.kode_mk == data["kode_mk"]).first()
            if existing:
                for key, val in data.items():
                    setattr(existing, key, val)
                updated += 1
            else:
                new_course = models.Course(**data)
                db.add(new_course)
                inserted += 1
        db.commit()
        print(f"[SEEK/UPDATE SUKSES] {inserted} mata kuliah ditambahkan, {updated} mata kuliah diperbarui.")
    except Exception as e:
        db.rollback()
        print(f"[ERROR SEEDING] {e}")
    finally:
        db.close()

if __name__ == "__main__":
    seed_courses()
