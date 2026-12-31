from datetime import datetime
from typing import Optional, List, Dict, Any
from pydantic import BaseModel

class CourseBase(BaseModel):
    kode_mk: str
    nama_mk: str
    dosen: str
    ruang: Optional[str] = "Lab Komputer"
    jam_mulai: Optional[str] = "08:00"
    jam_selesai: Optional[str] = "10:30"
    toleransi_menit: Optional[int] = 15
    hari: Optional[str] = "Selasa"
    pertemuan_aktif: Optional[int] = 1
    total_pertemuan: Optional[int] = 16
    is_makeup_class: Optional[int] = 0
    makeup_date: Optional[str] = None
    makeup_start: Optional[str] = None
    makeup_end: Optional[str] = None

class CourseCreate(CourseBase):
    pass

class CourseUpdate(BaseModel):
    kode_mk: Optional[str] = None
    nama_mk: Optional[str] = None
    dosen: Optional[str] = None
    ruang: Optional[str] = None
    jam_mulai: Optional[str] = None
    jam_selesai: Optional[str] = None
    toleransi_menit: Optional[int] = None
    hari: Optional[str] = None
    pertemuan_aktif: Optional[int] = None
    total_pertemuan: Optional[int] = None
    is_makeup_class: Optional[int] = None
    makeup_date: Optional[str] = None
    makeup_start: Optional[str] = None
    makeup_end: Optional[str] = None

class CourseResponse(CourseBase):
    id: int

    class Config:
        from_attributes = True

class AttendanceCreate(BaseModel):
    nim_nip: str
    name: Optional[str] = None
    prodi: Optional[str] = "S1 Teknik Komputer"
    course_name: Optional[str] = None
    pertemuan: Optional[int] = None
    status_kehadiran: Optional[str] = None
    direction: str
    durasi_menit: Optional[int] = 0
    keterangan: Optional[str] = "Otomatis Kamera"
    camera_id: Optional[str] = "KAMERA 1: INGRESS (PINTU MASUK)"
    confidence: Optional[float] = 0.95
    snapshot_url: Optional[str] = None

class AttendanceAuditResponse(BaseModel):
    id: int
    log_id: int
    changed_by: str
    status_sebelum: Optional[str] = None
    status_baru: str
    alasan: str
    timestamp: datetime

    class Config:
        from_attributes = True

class AttendanceResponse(BaseModel):
    id: int
    user_id: Optional[int] = None
    nim_nip: str
    name: str
    prodi: Optional[str] = "S1 Teknik Komputer"
    course_name: Optional[str] = None
    pertemuan: Optional[int] = 1
    status_kehadiran: Optional[str] = "Tepat Waktu"
    direction: str
    durasi_menit: Optional[int] = 0
    keterangan: Optional[str] = "Otomatis Kamera"
    is_manual: Optional[int] = 0
    camera_id: str
    confidence: float
    snapshot_url: Optional[str] = None
    timestamp: datetime
    audits: Optional[List[AttendanceAuditResponse]] = []

    class Config:
        from_attributes = True

class ManualAttendanceRequest(BaseModel):
    nim_nip: str
    course_id: Optional[int] = None
    pertemuan: Optional[int] = 1
    status_kehadiran: str  # "Hadir", "Tepat Waktu", "Terlambat", "Sakit", "Izin", "Alpa"
    keterangan: Optional[str] = "Koreksi Manual Dosen"
    changed_by: Optional[str] = "Dosen Pengampu"

class CloseSessionRequest(BaseModel):
    course_id: Optional[int] = None
    pertemuan: Optional[int] = None

class BulkMarkAttendanceRequest(BaseModel):
    course_id: int
    pertemuan: Optional[int] = None
    status_kehadiran: Optional[str] = "Hadir"
    keterangan: Optional[str] = "Hadir Bersama (Dosen)"

class CourseBAPCreate(BaseModel):
    course_id: Optional[int] = None
    pertemuan: int
    materi_pokok: str
    sub_materi: Optional[str] = ""
    metode: Optional[str] = "Teori & Praktikum Lab"
    catatan: Optional[str] = ""

class CourseBAPResponse(BaseModel):
    id: int
    course_id: int
    pertemuan: int
    materi_pokok: str
    sub_materi: Optional[str] = ""
    metode: Optional[str] = "Teori & Praktikum Lab"
    catatan: Optional[str] = ""
    tanggal: datetime
    updated_at: Optional[datetime] = None

    class Config:
        from_attributes = True

class CourseEnrollmentRequest(BaseModel):
    course_id: Optional[int] = None
    user_ids: List[int]

class CourseMakeupRequest(BaseModel):
    course_id: Optional[int] = None
    is_makeup_class: int
    makeup_date: Optional[str] = None
    makeup_start: Optional[str] = None
    makeup_end: Optional[str] = None

class StudentMatrixRow(BaseModel):
    nim: str
    name: str
    prodi: str
    meetings: Dict[int, Optional[str]] = {}  # {1: "Tepat Waktu", 2: "Sakit", ...}
    total_hadir: int = 0
    total_sakit: int = 0
    total_izin: int = 0
    total_alpa: int = 0
    attendance_percentage: float = 0.0
    sisa_kuota_alpa: Optional[int] = 4
    warning_level: Optional[str] = "safe"  # "safe" (alpa<=2), "warning" (alpa=3), "critical" (alpa=4), "barred" (alpa>4)
    uas_eligible: bool = True
    uas_status: str = "Memenuhi Syarat (Eligible)"

class AttendanceMatrixResponse(BaseModel):
    course: CourseResponse
    meetings_conducted: Optional[int] = 1
    total_students: int
    total_eligible: int
    total_ineligible: int
    total_critical: Optional[int] = 0
    active_bap: Optional[CourseBAPResponse] = None
    matrix: List[StudentMatrixRow]

class UserCreate(BaseModel):
    nim_nip: str
    name: str
    role: Optional[str] = "Mahasiswa"
    prodi: Optional[str] = "S1 Teknik Komputer"

class UserResponse(BaseModel):
    id: int
    nim_nip: str
    name: str
    role: str
    prodi: Optional[str] = "S1 Teknik Komputer"
    status: str
    created_at: datetime
    enrolled_courses: Optional[List[int]] = []

    class Config:
        from_attributes = True

class DashboardStats(BaseModel):
    total_users: int
    total_today: int
    total_all_logs: Optional[int] = 0
    total_masuk: int
    total_keluar: int
    total_tepat_waktu: Optional[int] = 0
    total_terlambat: Optional[int] = 0
    total_sakit: Optional[int] = 0
    total_izin: Optional[int] = 0
    total_alpa: Optional[int] = 0
    total_critical_students: Optional[int] = 0
    active_course: Optional[CourseResponse] = None
    is_simulation: Optional[bool] = False
    latest_activity: Optional[AttendanceResponse] = None
