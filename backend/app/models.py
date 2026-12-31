from datetime import datetime
from sqlalchemy import Column, Integer, String, Float, DateTime, ForeignKey, Text
from sqlalchemy.orm import relationship
from .database import Base

class User(Base):
    __tablename__ = "users"

    id = Column(Integer, primary_key=True, index=True, autoincrement=True)
    nim_nip = Column(String(50), unique=True, index=True, nullable=False)
    name = Column(String(100), nullable=False)
    role = Column(String(50), default="Mahasiswa")
    prodi = Column(String(100), default="S1 Teknik Komputer")
    status = Column(String(20), default="Aktif")
    created_at = Column(DateTime, default=datetime.now)

    attendances = relationship("AttendanceLog", back_populates="user")
    enrollments = relationship("CourseEnrollment", back_populates="user", cascade="all, delete-orphan")

    @property
    def enrolled_courses(self):
        return [e.course_id for e in (self.enrollments or [])]

class Course(Base):
    __tablename__ = "courses"

    id = Column(Integer, primary_key=True, index=True, autoincrement=True)
    kode_mk = Column(String(50), unique=True, index=True, nullable=False)
    nama_mk = Column(String(100), nullable=False)
    dosen = Column(String(100), nullable=False)
    ruang = Column(String(50), default="Lab Komputer")
    jam_mulai = Column(String(10), default="08:00")
    jam_selesai = Column(String(10), default="10:30")
    toleransi_menit = Column(Integer, default=15)
    hari = Column(String(20), default="Selasa")
    pertemuan_aktif = Column(Integer, default=1)
    total_pertemuan = Column(Integer, default=16)
    krs_configured = Column(Integer, default=0)  # 0 = belum pernah dikonfigurasi, 1 = sudah dikonfigurasi manual

    # Kuliah Pengganti (Make-up Class)
    is_makeup_class = Column(Integer, default=0) # 0 = Reguler, 1 = Make-up Class
    makeup_date = Column(String(20), nullable=True) # "YYYY-MM-DD"
    makeup_start = Column(String(10), nullable=True) # "HH:MM"
    makeup_end = Column(String(10), nullable=True) # "HH:MM"

    enrollments = relationship("CourseEnrollment", back_populates="course", cascade="all, delete-orphan")
    baps = relationship("CourseBAP", back_populates="course", cascade="all, delete-orphan")

class CourseEnrollment(Base):
    __tablename__ = "course_enrollments"

    id = Column(Integer, primary_key=True, index=True, autoincrement=True)
    course_id = Column(Integer, ForeignKey("courses.id", ondelete="CASCADE"), nullable=False)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    created_at = Column(DateTime, default=datetime.now)

    course = relationship("Course", back_populates="enrollments")
    user = relationship("User", back_populates="enrollments")

class CourseBAP(Base):
    __tablename__ = "course_baps"

    id = Column(Integer, primary_key=True, index=True, autoincrement=True)
    course_id = Column(Integer, ForeignKey("courses.id", ondelete="CASCADE"), nullable=False)
    pertemuan = Column(Integer, nullable=False)
    materi_pokok = Column(String(255), default="Pengantar Materi dan Diskusi Perkuliahan")
    sub_materi = Column(String(255), default="")
    metode = Column(String(50), default="Teori & Praktikum Lab") # "Teori", "Praktikum Lab", "Presentasi", "Ujian"
    catatan = Column(String(255), default="")
    tanggal = Column(DateTime, default=datetime.now)
    updated_at = Column(DateTime, default=datetime.now, onupdate=datetime.now)

    course = relationship("Course", back_populates="baps")

class AttendanceLog(Base):
    __tablename__ = "attendance_logs"

    id = Column(Integer, primary_key=True, index=True, autoincrement=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    nim_nip = Column(String(50), nullable=False)
    name = Column(String(100), nullable=False)
    prodi = Column(String(100), default="S1 Teknik Komputer")
    course_name = Column(String(100), default="Pengolahan Citra Digital")
    pertemuan = Column(Integer, default=1)
    status_kehadiran = Column(String(50), default="Tepat Waktu")  # "Tepat Waktu", "Terlambat", "Sakit", "Izin", "Alpa", "Selesai / Keluar"
    direction = Column(String(20), nullable=False)  # "Masuk", "Keluar", atau "Absen"
    durasi_menit = Column(Integer, default=0)
    keterangan = Column(String(255), default="Otomatis Kamera")
    is_manual = Column(Integer, default=0)
    camera_id = Column(String(50), default="KAMERA 1: INGRESS (PINTU MASUK)")
    confidence = Column(Float, default=0.95)
    snapshot_url = Column(String(255), nullable=True) # URL foto crop bukti melintas
    timestamp = Column(DateTime, default=datetime.now)

    user = relationship("User", back_populates="attendances")
    audits = relationship("AttendanceAudit", back_populates="log", cascade="all, delete-orphan")

class AttendanceAudit(Base):
    __tablename__ = "attendance_audits"

    id = Column(Integer, primary_key=True, index=True, autoincrement=True)
    log_id = Column(Integer, ForeignKey("attendance_logs.id", ondelete="CASCADE"), nullable=False)
    changed_by = Column(String(100), default="Dosen Pengampu")
    status_sebelum = Column(String(50), nullable=True)
    status_baru = Column(String(50), nullable=False)
    alasan = Column(String(255), default="Koreksi Manual Dosen")
    timestamp = Column(DateTime, default=datetime.now)

    log = relationship("AttendanceLog", back_populates="audits")
