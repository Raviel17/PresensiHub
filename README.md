# PresensiHub — Sistem Presensi Multi-Kamera Berbasis Computer Vision

Sistem presensi perkuliahan cerdas berbasis visi komputer (*touchless walk-through*) dengan arsitektur **Fusi Asimetris *Spatio-Temporal* Multi-Kamera** untuk mengotentikasi identitas wajah sekaligus memvalidasi arah perlintasan fisik dua arah (*Masuk* dan *Keluar*) secara waktu nyata (*real-time*).

## Fitur Utama

- **Fusi Asimetris Multi-Kamera (`640×480` px):**
  - **Kamera *Ingress* (Luar Pintu):** Otentikasi wajah frontal menggunakan **Google MediaPipe *BlazeFace***, **Level 1 *Small-ROI Enhancement*** (`< 75 px` via bilateral filter + `INTER_CUBIC`), pra-pemrosesan adaptif 3-tahap (**AGC LUT *O*(1)**, *Bilateral Filtering*, **CLAHE**), serta klasifikasi **LBPH** dengan *Temporal Voting* 7 *frame* dan *Tracklet Memory Retention*.
  - **Kamera *Egress* (Dalam Pintu):** Validasi transit massa tubuh asimetris berbasis **MOG2 *Background Subtraction*** dan antrean **FIFO *Handover*** untuk mencegah *false crossing* akibat gerakan kepala stasioner, serta otentikator frontal saat mahasiswa keluar kelas.
  - **Kamera *Enrollment* (Registrasi):** **Perekaman Video Terpandu 5 Fase** (15 detik kontinu) dengan *quality check* waktu nyata (*Laplacian Variance Blur Score*, jarak antar-mata, luminansi), seleksi berstrata hingga 25 *keyframe*, 13× augmentasi (325 sampel per mahasiswa), dan *retraining* LBPH *in-memory* (mendukung *fallback* ke kamera *Ingress*/*Egress* serta *auto-discovery* / penukaran indeks kamera).
- **Antarmuka Web & Tata Kelola Akademik:**
  - *Dashboard* **React + Vite** bertema *Light Mode (Academic Indigo)* terhubung ke **FastAPI** dan **WebSocket (`/ws/live`)**.
  - Basis data **MySQL** (`skripsi_absensi`) 6 tabel: `users`, `attendance_logs`, `courses`, `course_enrollments`, `course_baps`, dan `attendance_audits`.
  - Dilengkapi bukti *snapshot* perlintasan (`/snapshots/`), filter kepesertaan KRS, Matriks Kehadiran 16 Pertemuan + *Early Warning* kelayakan UAS (`< 75%`), *Tutup Sesi* otomatis Alpa, Jurnal & Cetak BAP, jejak *Audit Trail*, serta jadwal Kuliah Pengganti (*Make-up Class*).

## Struktur Direktori

```text
├── backend/
│   ├── app/
│   │   ├── main.py          # FastAPI app, VisionEngine, WebSocket /ws/live
│   │   ├── models.py        # 6 model SQLAlchemy ORM (MySQL)
│   │   ├── schemas.py       # Skema validasi Pydantic
│   │   ├── crud.py          # Operasi CRUD, matriks 16P, BAP & audit trail
│   │   ├── database.py      # Koneksi SQLAlchemy MySQL
│   │   └── migrate.py       # Auto-migration skema saat startup
│   ├── init_db.sql          # Skrip inisialisasi database awal
│   ├── seed_courses.py      # Seeder jadwal 12 mata kuliah
│   └── requirements.txt     # Dependensi Python backend
├── frontend/
│   ├── src/
│   │   ├── App.jsx          # Antarmuka SPA Light Mode (3 tab utama)
│   │   └── main.jsx
│   ├── public/              # Aset ikon & logo aplikasi
│   └── package.json         # Dependensi Node.js / React + Vite
├── vision_ai/               # Skrip eksperimen, pengujian kamera & tracker
├── simulation/              # Pengirim simulasi data ke endpoint presensi
└── start_presensihub.bat    # Peluncur MySQL XAMPP, FastAPI & Vite (Windows)
```

## Prasyarat & Instalasi

1. **Perangkat Lunak:** Python 3.10+, Node.js 18+, dan MySQL Server (misalnya XAMPP pada port `3306`).
2. **Basis Data MySQL:**
   - Jalankan MySQL Server lalu impor `backend/init_db.sql` untuk membuat database `skripsi_absensi` (tabel tambahan otomatis termigrasi saat backend pertama kali dijalankan).
   - Sesuaikan kredensial pada `backend/app/database.py` bila konfigurasi MySQL berbeda.
3. **Instalasi Backend:**
   ```bash
   cd backend
   pip install -r requirements.txt
   uvicorn app.main:app --reload --port 8000
   ```
4. **Instalasi Frontend:**
   ```bash
   cd frontend
   npm install
   npm run dev
   ```
5. **Atau Jalankan Sekaligus (Windows):**
   Jalankan `start_presensihub.bat` dari direktori root proyek, lalu buka `http://localhost:5173`.
