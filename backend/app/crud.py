from datetime import datetime, date
from typing import Optional
from sqlalchemy.orm import Session, joinedload
from . import models, schemas

DAY_NAME_ID = {
    0: "Senin",
    1: "Selasa",
    2: "Rabu",
    3: "Kamis",
    4: "Jumat",
    5: "Sabtu",
    6: "Minggu"
}

# Mode aktif:
# None = Mode Otomatis (mencocokkan hari & jam riil saat ini)
# integer ID = Mode Override Manual (dipaksa aktif untuk simulasi/pengujian)
CURRENT_OVERRIDE_COURSE_ID: Optional[int] = None

def set_active_course_override(course_id: Optional[int]):
    global CURRENT_OVERRIDE_COURSE_ID
    if course_id is None or course_id == 0:
        CURRENT_OVERRIDE_COURSE_ID = None
    else:
        CURRENT_OVERRIDE_COURSE_ID = course_id

def get_active_course_override() -> Optional[int]:
    return CURRENT_OVERRIDE_COURSE_ID

set_active_course_id = set_active_course_override
get_active_course_id = get_active_course_override

def get_current_realtime_course(db: Session, now: datetime = None) -> Optional[models.Course]:
    """
    Mencari mata kuliah yang sedang berlangsung sesuai hari dan jam saat ini.
    Jika ada jadwal Kuliah Pengganti (Make-up Class) hari ini, dahulukan.
    """
    if now is None:
        now = datetime.now()
    
    current_day = DAY_NAME_ID.get(now.weekday(), "Senin")
    current_minutes = now.hour * 60 + now.minute
    today_str = now.strftime("%Y-%m-%d")

    courses = db.query(models.Course).all()
    
    # Prioritas 1: Cek apakah ada Kuliah Pengganti (Make-up Class) hari ini
    for c in courses:
        if getattr(c, "is_makeup_class", 0) and getattr(c, "makeup_date", None) == today_str and c.makeup_start and c.makeup_end:
            try:
                start_parts = [int(p) for p in c.makeup_start.strip().split(":")]
                end_parts = [int(p) for p in c.makeup_end.strip().split(":")]
                start_min = start_parts[0] * 60 + (start_parts[1] if len(start_parts) > 1 else 0)
                end_min = end_parts[0] * 60 + (end_parts[1] if len(end_parts) > 1 else 0)
                if start_min <= current_minutes <= end_min:
                    return c
            except Exception:
                continue

    # Prioritas 2: Jadwal Reguler Mingguan
    for c in courses:
        if c.hari and c.hari.strip().lower() == current_day.lower() and c.jam_mulai and c.jam_selesai:
            try:
                start_parts = [int(p) for p in c.jam_mulai.strip().split(":")]
                end_parts = [int(p) for p in c.jam_selesai.strip().split(":")]
                start_min = start_parts[0] * 60 + (start_parts[1] if len(start_parts) > 1 else 0)
                end_min = end_parts[0] * 60 + (end_parts[1] if len(end_parts) > 1 else 0)

                # Sesi aktif jika jam saat ini berada di antara jam mulai dan selesai
                if start_min <= current_minutes <= end_min:
                    return c
            except Exception:
                continue
    return None

def get_active_course(db: Session) -> Optional[models.Course]:
    """
    Mengembalikan mata kuliah aktif:
    - Jika ada override manual untuk pengujian, gunakan course terpilih.
    - Jika mode otomatis, sesuaikan secara ketat dengan jam dan hari riil.
      Jika tidak ada perkuliahan saat ini, mengembalikan None.
    """
    if CURRENT_OVERRIDE_COURSE_ID is not None:
        return get_course_by_id(db, CURRENT_OVERRIDE_COURSE_ID)
    return get_current_realtime_course(db)

def get_courses(db: Session):
    return db.query(models.Course).all()

def get_course_by_id(db: Session, course_id: int):
    return db.query(models.Course).filter(models.Course.id == course_id).first()

def create_course(db: Session, course: schemas.CourseCreate):
    kode = (course.kode_mk or "").strip()
    existing = db.query(models.Course).filter(models.Course.kode_mk == kode).first()
    if existing:
        raise ValueError(f"Kode Mata Kuliah '{kode}' sudah terdaftar.")
    data = course.model_dump()
    data["kode_mk"] = kode
    db_course = models.Course(**data)
    db.add(db_course)
    db.commit()
    db.refresh(db_course)
    return db_course

def update_course(db: Session, course_id: int, course_data: schemas.CourseUpdate):
    db_course = db.query(models.Course).filter(models.Course.id == course_id).first()
    if not db_course:
        return None
    update_dict = course_data.model_dump(exclude_unset=True)
    if "kode_mk" in update_dict and update_dict["kode_mk"] is not None:
        new_kode = update_dict["kode_mk"].strip()
        dup = db.query(models.Course).filter(models.Course.kode_mk == new_kode, models.Course.id != course_id).first()
        if dup:
            raise ValueError(f"Kode Mata Kuliah '{new_kode}' sudah digunakan mata kuliah lain.")
        update_dict["kode_mk"] = new_kode
    for key, value in update_dict.items():
        if value is not None:
            setattr(db_course, key, value)
    db.commit()
    db.refresh(db_course)
    return db_course

def get_users(db: Session, skip: int = 0, limit: int = 100):
    return (
        db.query(models.User)
        .options(joinedload(models.User.enrollments))
        .order_by(models.User.created_at.desc())
        .offset(skip)
        .limit(limit)
        .all()
    )

def get_user_by_nim(db: Session, nim_nip: str):
    return db.query(models.User).filter(models.User.nim_nip == nim_nip).first()

def create_user(db: Session, user: schemas.UserCreate):
    nim = (user.nim_nip or "").strip()
    existing = get_user_by_nim(db, nim)
    if existing:
        raise ValueError(f"NIM/NIP '{nim}' sudah terdaftar.")
    db_user = models.User(
        nim_nip=nim,
        name=(user.name or "").strip(),
        role=user.role or "Mahasiswa",
        prodi=user.prodi or "S1 Teknik Komputer"
    )
    db.add(db_user)
    db.commit()
    db.refresh(db_user)
    return db_user

def delete_user(db: Session, nim_nip: str):
    user = db.query(models.User).filter(models.User.nim_nip == nim_nip).first()
    if user:
        db.query(models.AttendanceLog).filter(models.AttendanceLog.nim_nip == nim_nip).delete()
        db.delete(user)
        db.commit()
        return True
    return False

def normalize_direction(direction: Optional[str]) -> str:
    """Normalisasi nilai arah: 'in'/'Masuk' -> 'Masuk', 'out'/'Keluar' -> 'Keluar'."""
    if not direction:
        return "Masuk"
    d = direction.strip().lower()
    if d in ["masuk", "in"]:
        return "Masuk"
    if d in ["keluar", "out"]:
        return "Keluar"
    return direction

def determine_attendance_status(direction: str, course: Optional[models.Course] = None, current_dt: datetime = None) -> str:
    """
    Menentukan status kehadiran:
    - Jika arah 'Keluar' / 'out': 'Selesai / Keluar'
    - Jika arah 'Masuk' / 'in':
        - Jika ada mata kuliah aktif (termasuk kuliah pengganti hari ini):
            - Sebelum cutoff (jam_mulai + toleransi): 'Tepat Waktu'
            - Melewati cutoff: 'Terlambat'
        - Jika tidak ada mata kuliah saat ini: 'Masuk (Luar Sesi)'
    """
    norm_dir = normalize_direction(direction)
    if norm_dir == "Keluar":
        return "Selesai / Keluar"

    if not current_dt:
        current_dt = datetime.now()

    if not course:
        return "Masuk (Luar Sesi)"

    today_str = current_dt.strftime("%Y-%m-%d")
    is_makeup_today = (
        bool(getattr(course, "is_makeup_class", 0))
        and getattr(course, "makeup_date", None) == today_str
        and bool(getattr(course, "makeup_start", None))
    )
    start_time_str = course.makeup_start if is_makeup_today else course.jam_mulai
    if not start_time_str:
        return "Masuk (Luar Sesi)"

    try:
        parts = start_time_str.strip().split(":")
        start_h = int(parts[0])
        start_m = int(parts[1]) if len(parts) > 1 else 0
        tolerance = course.toleransi_menit if course.toleransi_menit is not None else 15

        cur_minutes = current_dt.hour * 60 + current_dt.minute
        cutoff_minutes = start_h * 60 + start_m + tolerance

        if cur_minutes <= cutoff_minutes:
            return "Tepat Waktu"
        else:
            return "Terlambat"
    except Exception:
        return "Tepat Waktu"

def get_student_current_presence(db: Session, nim: str, course_name: Optional[str] = None, pertemuan: Optional[int] = None) -> str:
    """
    Mengambil status kehadiran fisik terakhir mahasiswa hari ini (pada mata kuliah & pertemuan terkait):
    - 'Masuk'  : jika log fisik terakhir hari ini adalah 'Masuk' atau 'in' (mahasiswa berada di dalam kelas).
    - 'Keluar' : jika log fisik terakhir hari ini adalah 'Keluar' atau 'out' atau belum ada log sama sekali.
    """
    today_start = datetime.combine(date.today(), datetime.min.time())
    query = db.query(models.AttendanceLog).filter(
        models.AttendanceLog.nim_nip == nim,
        models.AttendanceLog.timestamp >= today_start,
        models.AttendanceLog.direction.in_(["Masuk", "in", "Keluar", "out"])
    )
    if course_name:
        query = query.filter(models.AttendanceLog.course_name == course_name)
    if pertemuan is not None:
        query = query.filter(models.AttendanceLog.pertemuan == pertemuan)
    last_log = (
        query
        .order_by(models.AttendanceLog.timestamp.desc(), models.AttendanceLog.id.desc())
        .first()
    )
    if last_log and last_log.direction:
        norm = normalize_direction(last_log.direction)
        if norm in ["Masuk", "Keluar"]:
            return norm
    return "Keluar"

def create_attendance(db: Session, attendance: schemas.AttendanceCreate):
    active_course = get_active_course(db)

    # 1. Validasi: Jangan catat jika tidak ada sesi perkuliahan yang sedang aktif
    if not active_course and not attendance.course_name:
        return None

    # Normalisasi arah input ("in" -> "Masuk", "out" -> "Keluar")
    norm_direction = normalize_direction(attendance.direction)

    user = get_user_by_nim(db, attendance.nim_nip)
    user_id = user.id if user else None
    user_name = attendance.name if attendance.name else (user.name if user else "Unknown")
    user_prodi = user.prodi if (user and user.prodi) else (attendance.prodi or "S1 Teknik Komputer")

    target_course = active_course
    if attendance.course_name:
        matched_course = db.query(models.Course).filter(models.Course.nama_mk == attendance.course_name).first()
        if matched_course:
            target_course = matched_course

    # 2. Validasi KRS: Periksa apakah mahasiswa resmi mengontrak mata kuliah ini
    if target_course and user_id:
        if not check_student_krs_enrollment(db, target_course.id, user_id):
            print(f"🚫 [KRS FILTER] Mahasiswa {user_name} ({attendance.nim_nip}) TIDAK mengontrak mata kuliah '{target_course.nama_mk}'. Presensi diabaikan.")
            return None

    course_title = attendance.course_name or (target_course.nama_mk if target_course else "-")
    pertemuan_no = attendance.pertemuan if attendance.pertemuan is not None else (target_course.pertemuan_aktif if target_course and target_course.pertemuan_aktif else 1)

    # 3. Validasi: Anti-duplikasi arah pada mata kuliah & pertemuan ini (Masuk berulang tanpa Keluar, atau Keluar berulang tanpa Masuk)
    current_presence = get_student_current_presence(db, attendance.nim_nip, course_name=course_title, pertemuan=pertemuan_no)
    if current_presence == norm_direction:
        return None

    status_hadir = attendance.status_kehadiran or determine_attendance_status(norm_direction, target_course)

    # Hitung durasi berada di dalam kelas jika arah Keluar (Egress)
    durasi_menit = attendance.durasi_menit or 0
    keterangan = attendance.keterangan or ("Otomatis Kamera Ingress" if norm_direction == "Masuk" else "Otomatis Kamera Egress")

    if norm_direction == "Keluar":
        today_start = datetime.combine(date.today(), datetime.min.time())
        last_in = (
            db.query(models.AttendanceLog)
            .filter(
                models.AttendanceLog.nim_nip == attendance.nim_nip,
                models.AttendanceLog.course_name == course_title,
                models.AttendanceLog.pertemuan == pertemuan_no,
                models.AttendanceLog.direction.in_(["Masuk", "in"]),
                models.AttendanceLog.timestamp >= today_start
            )
            .order_by(models.AttendanceLog.timestamp.desc(), models.AttendanceLog.id.desc())
            .first()
        )
        if last_in and last_in.timestamp:
            durasi_menit = max(0, int((datetime.now() - last_in.timestamp).total_seconds() / 60))
            keterangan = f"Durasi di Kelas: {durasi_menit} Menit"
            if durasi_menit >= 60:
                status_hadir = "Hadir Penuh (Keluar Selesai)"
            elif durasi_menit > 0:
                status_hadir = f"Keluar ({durasi_menit} Mnt)"

    db_log = models.AttendanceLog(
        user_id=user_id,
        nim_nip=attendance.nim_nip,
        name=user_name,
        prodi=user_prodi,
        course_name=course_title,
        pertemuan=pertemuan_no,
        status_kehadiran=status_hadir,
        direction=norm_direction,
        durasi_menit=durasi_menit,
        keterangan=keterangan,
        is_manual=0,
        camera_id=attendance.camera_id or "KAMERA 1: INGRESS (PINTU MASUK)",
        confidence=attendance.confidence or 0.95,
        snapshot_url=getattr(attendance, "snapshot_url", None),
        timestamp=datetime.now()
    )
    db.add(db_log)
    db.commit()
    db.refresh(db_log)
    return db_log

def get_today_logs(db: Session, limit: int = 100):
    today_start = datetime.combine(date.today(), datetime.min.time())
    return (
        db.query(models.AttendanceLog)
        .filter(models.AttendanceLog.timestamp >= today_start)
        .order_by(models.AttendanceLog.timestamp.desc(), models.AttendanceLog.id.desc())
        .limit(limit)
        .all()
    )

def get_all_attendance_logs(db: Session, limit: int = 1500, date_filter: Optional[str] = None):
    """
    Kembalikan seluruh riwayat log presensi yang tersimpan akumulatif.
    Mendukung filter: None/'all' (seluruhnya), 'today' (hari ini), atau 'YYYY-MM-DD' (tanggal spesifik).
    """
    query = db.query(models.AttendanceLog)
    if date_filter and date_filter != "all":
        if date_filter == "today":
            today_start = datetime.combine(date.today(), datetime.min.time())
            query = query.filter(models.AttendanceLog.timestamp >= today_start)
        else:
            try:
                target_date = datetime.strptime(date_filter, "%Y-%m-%d").date()
                day_start = datetime.combine(target_date, datetime.min.time())
                day_end = datetime.combine(target_date, datetime.max.time())
                query = query.filter(models.AttendanceLog.timestamp >= day_start, models.AttendanceLog.timestamp <= day_end)
            except Exception:
                pass
    return (
        query
        .order_by(models.AttendanceLog.timestamp.desc(), models.AttendanceLog.id.desc())
        .limit(limit)
        .all()
    )

def delete_all_attendance_logs(db: Session) -> int:
    """Hapus seluruh log riwayat presensi dari database (untuk pengujian ulang dari awal)."""
    deleted_count = db.query(models.AttendanceLog).delete()
    db.commit()
    return deleted_count

def delete_attendance_log_by_id(db: Session, log_id: int) -> bool:
    """Hapus satu log presensi spesifik berdasarkan ID."""
    log = db.query(models.AttendanceLog).filter(models.AttendanceLog.id == log_id).first()
    if log:
        db.delete(log)
        db.commit()
        return True
    return False

def get_dashboard_stats(db: Session):
    today_start = datetime.combine(date.today(), datetime.min.time())
    
    total_users = db.query(models.User).count()
    total_all_logs = db.query(models.AttendanceLog).count()
    today_query = db.query(models.AttendanceLog).filter(models.AttendanceLog.timestamp >= today_start)
    total_today = today_query.count()
    total_masuk = today_query.filter(
        (models.AttendanceLog.direction == "Masuk") | (models.AttendanceLog.direction == "in")
    ).count()
    total_keluar = today_query.filter(
        (models.AttendanceLog.direction == "Keluar") | (models.AttendanceLog.direction == "out")
    ).count()
    total_tepat_waktu = today_query.filter(models.AttendanceLog.status_kehadiran.in_(["Tepat Waktu", "Hadir"])).count()
    total_terlambat = today_query.filter(models.AttendanceLog.status_kehadiran == "Terlambat").count()
    total_sakit = today_query.filter(models.AttendanceLog.status_kehadiran == "Sakit").count()
    total_izin = today_query.filter(models.AttendanceLog.status_kehadiran == "Izin").count()
    total_alpa = today_query.filter(models.AttendanceLog.status_kehadiran == "Alpa").count()

    latest = db.query(models.AttendanceLog).order_by(models.AttendanceLog.timestamp.desc(), models.AttendanceLog.id.desc()).first()
    active_course = get_active_course(db)
    is_simulation = get_active_course_override() is not None

    total_critical_students = 0
    if active_course:
        mat = get_course_attendance_matrix(db, active_course.id)
        if mat and mat.total_critical is not None:
            total_critical_students = mat.total_critical

    return {
        "total_users": total_users,
        "total_today": total_today,
        "total_all_logs": total_all_logs,
        "total_masuk": total_masuk,
        "total_keluar": total_keluar,
        "total_tepat_waktu": total_tepat_waktu,
        "total_terlambat": total_terlambat,
        "total_sakit": total_sakit,
        "total_izin": total_izin,
        "total_alpa": total_alpa,
        "total_critical_students": total_critical_students,
        "active_course": active_course,
        "is_simulation": is_simulation,
        "latest_activity": latest
    }


def update_or_create_manual_attendance(db: Session, req: schemas.ManualAttendanceRequest):
    """Koreksi manual presensi oleh dosen (Sakit, Izin, Hadir, Alpa) dengan pencatatan Audit Trail."""
    course = None
    if req.course_id:
        course = db.query(models.Course).filter(models.Course.id == req.course_id).first()
    if not course:
        course = get_active_course(db)
    
    course_name = course.nama_mk if course else "Mata Kuliah Umum"
    pertemuan_no = req.pertemuan or (course.pertemuan_aktif if course else 1)
    
    user = get_user_by_nim(db, req.nim_nip)
    user_id = user.id if user else None
    user_name = user.name if user else req.nim_nip
    user_prodi = user.prodi if user else "S1 Teknik Komputer"

    # Cek apakah sudah ada log kehadiran mahasiswa pada MK dan pertemuan ini (prioritaskan log non-Keluar)
    existing_logs = (
        db.query(models.AttendanceLog)
        .filter(
            models.AttendanceLog.nim_nip == req.nim_nip,
            models.AttendanceLog.course_name == course_name,
            models.AttendanceLog.pertemuan == pertemuan_no
        )
        .order_by(models.AttendanceLog.id.asc())
        .all()
    )
    existing_log = next((l for l in existing_logs if normalize_direction(l.direction) != "Keluar"), existing_logs[0] if existing_logs else None)

    new_direction = "Masuk" if req.status_kehadiran in ["Hadir", "Tepat Waktu", "Terlambat"] else "Absen"
    alasan_txt = req.keterangan or "Koreksi Manual Dosen"
    changer = req.changed_by or "Dosen Pengampu"

    if existing_log:
        old_status = existing_log.status_kehadiran
        existing_log.status_kehadiran = req.status_kehadiran
        existing_log.direction = new_direction
        existing_log.keterangan = alasan_txt
        existing_log.is_manual = 1
        db.flush()

        audit = models.AttendanceAudit(
            log_id=existing_log.id,
            changed_by=changer,
            status_sebelum=old_status,
            status_baru=req.status_kehadiran,
            alasan=alasan_txt,
            timestamp=datetime.now()
        )
        db.add(audit)
        db.commit()
        db.refresh(existing_log)
        return existing_log
    else:
        new_log = models.AttendanceLog(
            user_id=user_id,
            nim_nip=req.nim_nip,
            name=user_name,
            prodi=user_prodi,
            course_name=course_name,
            pertemuan=pertemuan_no,
            status_kehadiran=req.status_kehadiran,
            direction=new_direction,
            durasi_menit=0,
            keterangan=alasan_txt,
            is_manual=1,
            camera_id="PANEL DOSEN (MANUAL)",
            confidence=1.0,
            timestamp=datetime.now()
        )
        db.add(new_log)
        db.flush()

        audit = models.AttendanceAudit(
            log_id=new_log.id,
            changed_by=changer,
            status_sebelum=None,
            status_baru=req.status_kehadiran,
            alasan=alasan_txt,
            timestamp=datetime.now()
        )
        db.add(audit)
        db.commit()
        db.refresh(new_log)
        return new_log


def close_session_and_mark_alpa(db: Session, course_id: Optional[int] = None, pertemuan: Optional[int] = None):
    """
    Menutup sesi perkuliahan dan otomatis menandai Alpa bagi mahasiswa terdaftar di KRS
    yang tidak melintas di kamera hingga jam kelas berakhir.
    """
    course = None
    if course_id:
        course = db.query(models.Course).filter(models.Course.id == course_id).first()
    if not course:
        course = get_active_course(db)
    
    if not course:
        return 0, []

    course_name = course.nama_mk
    meeting_num = pertemuan or course.pertemuan_aktif or 1

    # Ambil hanya mahasiswa peserta KRS mata kuliah ini
    enrolled_ids = get_course_enrollments(db, course.id)
    students = (
        db.query(models.User)
        .filter(models.User.id.in_(enrolled_ids), models.User.role == "Mahasiswa")
        .all()
        if enrolled_ids else []
    )
    
    # Ambil NIM mahasiswa yang sudah punya log presensi pada pertemuan ini
    attended_nims = set(
        r[0] for r in db.query(models.AttendanceLog.nim_nip)
        .filter(
            models.AttendanceLog.course_name == course_name,
            models.AttendanceLog.pertemuan == meeting_num
        )
        .all()
    )

    created_alpa_logs = []
    for s in students:
        if s.nim_nip not in attended_nims:
            alpa_log = models.AttendanceLog(
                user_id=s.id,
                nim_nip=s.nim_nip,
                name=s.name,
                prodi=s.prodi or "S1 Teknik Komputer",
                course_name=course_name,
                pertemuan=meeting_num,
                status_kehadiran="Alpa",
                direction="Absen",
                durasi_menit=0,
                keterangan=f"Alpa / Tidak Hadir (Sesi Pertemuan #{meeting_num} Ditutup)",
                is_manual=0,
                camera_id="SISTEM PENUTUPAN SESI",
                confidence=1.0,
                timestamp=datetime.now()
            )
            db.add(alpa_log)
            created_alpa_logs.append(alpa_log)
    
    db.commit()
    return len(created_alpa_logs), created_alpa_logs


def get_course_attendance_matrix(db: Session, course_id: int):
    """
    Menghasilkan Matriks Rekapitulasi 16 Pertemuan per Mata Kuliah,
    termasuk persentase kumulatif dan status kelayakan UAS (>= 75%).
    """
    course = db.query(models.Course).filter(models.Course.id == course_id).first()
    if not course:
        return None

    # Ambil mahasiswa peserta kelas berdasarkan KRS (CourseEnrollment)
    enrolled_ids = get_course_enrollments(db, course_id)
    students = (
        db.query(models.User)
        .filter(models.User.id.in_(enrolled_ids), models.User.role == "Mahasiswa")
        .order_by(models.User.nim_nip)
        .all()
        if enrolled_ids else []
    )
    total_meetings = course.total_pertemuan or 16
    current_meeting = course.pertemuan_aktif or 1

    # Ambil seluruh log presensi untuk mata kuliah ini terurut kronologis
    logs = (
        db.query(models.AttendanceLog)
        .filter(models.AttendanceLog.course_name == course.nama_mk)
        .order_by(models.AttendanceLog.timestamp.asc(), models.AttendanceLog.id.asc())
        .all()
    )

    def _status_priority(log_obj) -> int:
        st = log_obj.status_kehadiran or ""
        if getattr(log_obj, "is_manual", 0):
            return 3
        if st in ["Tepat Waktu", "Terlambat", "Hadir"]:
            return 2
        if st in ["Alpa", "Sakit", "Izin", "Masuk (Luar Sesi)"]:
            return 1
        return 0

    # Buat peta: (nim, pertemuan) -> (priority, status_kehadiran)
    student_meeting_best = {}
    distinct_meetings_in_logs = set()
    for l in logs:
        p = l.pertemuan or 1
        distinct_meetings_in_logs.add(p)
        key = (l.nim_nip, p)
        prio = _status_priority(l)
        if key not in student_meeting_best or prio >= student_meeting_best[key][0]:
            student_meeting_best[key] = (prio, l.status_kehadiran)

    student_meeting_status = {k: v[1] for k, v in student_meeting_best.items()}

    matrix_rows = []
    total_eligible = 0
    total_ineligible = 0
    
    # Pertemuan berjalan dihitung secara cerdas:
    # Mengambil nilai terbesar antara pertemuan aktif dan jumlah pertemuan unik yang telah memiliki rekaman presensi
    meetings_conducted = max(current_meeting, len(distinct_meetings_in_logs), 1)

    for s in students:
        meeting_dict = {}
        total_hadir = 0
        total_sakit = 0
        total_izin = 0
        total_alpa = 0

        for m in range(1, total_meetings + 1):
            st = student_meeting_status.get((s.nim_nip, m), None)
            meeting_dict[m] = st
            if st in ["Tepat Waktu", "Hadir", "Terlambat", "Masuk (Luar Sesi)", "Hadir Penuh (Keluar Selesai)", "Selesai / Keluar"] or (isinstance(st, str) and st.startswith("Keluar")):
                total_hadir += 1
            elif st == "Sakit":
                total_sakit += 1
            elif st == "Izin":
                total_izin += 1
            elif st == "Alpa":
                total_alpa += 1

        # Pembagi efektif: Tidak boleh lebih kecil dari total sesi yang dihadiri mahasiswa
        effective_meetings = max(meetings_conducted, total_hadir + total_sakit + total_izin + total_alpa, 1)

        # Hitung persentase kehadiran: Dibatasi maksimal 100%
        pct = min(100.0, round((total_hadir / effective_meetings) * 100, 1))
        
        # Kehadiran sah di perguruan tinggi mencakup Hadir + Sakit (surat dokter) + Izin (dispensasi)
        total_sah = total_hadir + total_sakit + total_izin
        pct_sah = min(100.0, round((total_sah / effective_meetings) * 100, 1))

        # Batas Alpa maksimal di perguruan tinggi adalah 25% dari total 16 pertemuan (maksimal 4x alpa)
        sisa_kuota_alpa = max(0, 4 - total_alpa)

        # Status Peringatan Dini (Early Warning System)
        if total_alpa > 4:
            warning_level = "barred"
        elif total_alpa == 4:
            warning_level = "critical"
        elif total_alpa == 3:
            warning_level = "warning"
        else:
            warning_level = "safe"

        # Syarat kelayakan UAS: Kehadiran sah >= 75% DAN Alpa <= 4
        uas_eligible = (pct_sah >= 75.0) and (total_alpa <= 4)
        if uas_eligible:
            total_eligible += 1
            uas_status = "Memenuhi Syarat (Eligible)"
        else:
            total_ineligible += 1
            if total_alpa > 4:
                uas_status = f"Dicekal (Alpa {total_alpa}x > 4x)"
            else:
                uas_status = f"Dicekal ({pct_sah}% < 75%)"

        matrix_rows.append(schemas.StudentMatrixRow(
            nim=s.nim_nip,
            name=s.name,
            prodi=s.prodi or "S1 Teknik Komputer",
            meetings=meeting_dict,
            total_hadir=total_hadir,
            total_sakit=total_sakit,
            total_izin=total_izin,
            total_alpa=total_alpa,
            attendance_percentage=pct,
            sisa_kuota_alpa=sisa_kuota_alpa,
            warning_level=warning_level,
            uas_eligible=uas_eligible,
            uas_status=uas_status
        ))

    # Ambil BAP aktif pada pertemuan_aktif saat ini
    active_bap_model = (
        db.query(models.CourseBAP)
        .filter(models.CourseBAP.course_id == course_id, models.CourseBAP.pertemuan == current_meeting)
        .first()
    )
    active_bap = schemas.CourseBAPResponse.model_validate(active_bap_model) if active_bap_model else None

    total_critical = sum(1 for r in matrix_rows if r.warning_level in ["warning", "critical", "barred"])

    return schemas.AttendanceMatrixResponse(
        course=schemas.CourseResponse.model_validate(course),
        meetings_conducted=meetings_conducted,
        total_students=len(students),
        total_eligible=total_eligible,
        total_ineligible=total_ineligible,
        total_critical=total_critical,
        active_bap=active_bap,
        matrix=matrix_rows
    )

def bulk_mark_meeting_attendance(db: Session, course_id: int, pertemuan: Optional[int] = None, status_kehadiran: str = "Hadir", keterangan: str = "Hadir Bersama (Dosen)"):
    """Tandai hadir seluruh mahasiswa peserta KRS mata kuliah ini untuk pertemuan tertentu."""
    course = db.query(models.Course).filter(models.Course.id == course_id).first()
    if not course:
        return 0, []
    
    p = pertemuan or course.pertemuan_aktif or 1
    enrolled_ids = get_course_enrollments(db, course_id)
    students = (
        db.query(models.User)
        .filter(models.User.id.in_(enrolled_ids), models.User.role == "Mahasiswa")
        .all()
        if enrolled_ids else []
    )
    new_dir = "Masuk" if status_kehadiran in ["Hadir", "Tepat Waktu", "Terlambat"] else "Absen"
    
    updated_logs = []
    for s in students:
        existing_list = (
            db.query(models.AttendanceLog)
            .filter(
                models.AttendanceLog.nim_nip == s.nim_nip,
                models.AttendanceLog.course_name == course.nama_mk,
                models.AttendanceLog.pertemuan == p
            )
            .order_by(models.AttendanceLog.id.asc())
            .all()
        )
        existing = next((l for l in existing_list if normalize_direction(l.direction) != "Keluar"), existing_list[0] if existing_list else None)
        if existing:
            old_st = existing.status_kehadiran
            existing.status_kehadiran = status_kehadiran
            existing.direction = new_dir
            existing.keterangan = keterangan
            existing.is_manual = 1
            db.flush()
            if old_st != status_kehadiran:
                db.add(models.AttendanceAudit(
                    log_id=existing.id,
                    changed_by="Dosen Pengampu (Bulk)",
                    status_sebelum=old_st,
                    status_baru=status_kehadiran,
                    alasan=keterangan,
                    timestamp=datetime.now()
                ))
            updated_logs.append(existing)
        else:
            new_log = models.AttendanceLog(
                user_id=s.id,
                nim_nip=s.nim_nip,
                name=s.name,
                prodi=s.prodi or "S1 Teknik Komputer",
                course_name=course.nama_mk,
                pertemuan=p,
                status_kehadiran=status_kehadiran,
                direction=new_dir,
                durasi_menit=course.toleransi_menit or 0,
                keterangan=keterangan,
                is_manual=1,
                camera_id="SISTEM: KOREKSI DOSEN",
                confidence=1.0,
                timestamp=datetime.now()
            )
            db.add(new_log)
            updated_logs.append(new_log)
            
    db.commit()
    return len(updated_logs), updated_logs

def reset_meeting_attendance(db: Session, course_id: int, pertemuan: int):
    """Hapus seluruh log presensi hanya untuk mata kuliah dan pertemuan tertentu."""
    course = db.query(models.Course).filter(models.Course.id == course_id).first()
    if not course:
        return 0
    deleted = (
        db.query(models.AttendanceLog)
        .filter(
            models.AttendanceLog.course_name == course.nama_mk,
            models.AttendanceLog.pertemuan == pertemuan
        )
        .delete(synchronize_session=False)
    )
    db.commit()
    return deleted


# =========================================================================
# PILAR AKADEMIK: BAP, KRS (ENROLLMENT), DAN KULIAH PENGGANTI (MAKE-UP)
# =========================================================================

def get_or_create_bap(db: Session, course_id: int, pertemuan: int):
    """Ambil atau buat default Berita Acara Perkuliahan (BAP) untuk pertemuan tertentu."""
    course = db.query(models.Course).filter(models.Course.id == course_id).first()
    if not course:
        return None
    bap = (
        db.query(models.CourseBAP)
        .filter(models.CourseBAP.course_id == course_id, models.CourseBAP.pertemuan == pertemuan)
        .first()
    )
    if not bap:
        now = datetime.now()
        bap = models.CourseBAP(
            course_id=course_id,
            pertemuan=pertemuan,
            materi_pokok=f"Materi Perkuliahan Pertemuan #{pertemuan}",
            sub_materi="Diskusi Teori, Praktik, dan Studi Kasus",
            metode="Teori & Praktikum Lab",
            catatan="Perkuliahan berlangsung tertib sesuai jadwal akademik.",
            tanggal=now,
            updated_at=now
        )
        db.add(bap)
        db.commit()
        db.refresh(bap)
    return bap

def save_course_bap(db: Session, course_id: int, req: schemas.CourseBAPCreate):
    """Simpan atau perbarui data Berita Acara Perkuliahan (BAP)."""
    course = db.query(models.Course).filter(models.Course.id == course_id).first()
    if not course:
        return None
    bap = (
        db.query(models.CourseBAP)
        .filter(models.CourseBAP.course_id == course_id, models.CourseBAP.pertemuan == req.pertemuan)
        .first()
    )
    if bap:
        bap.materi_pokok = req.materi_pokok
        bap.sub_materi = req.sub_materi or ""
        bap.metode = req.metode or "Teori & Praktikum Lab"
        bap.catatan = req.catatan or ""
        bap.updated_at = datetime.now()
    else:
        now = datetime.now()
        bap = models.CourseBAP(
            course_id=course_id,
            pertemuan=req.pertemuan,
            materi_pokok=req.materi_pokok,
            sub_materi=req.sub_materi or "",
            metode=req.metode or "Teori & Praktikum Lab",
            catatan=req.catatan or "",
            tanggal=now,
            updated_at=now
        )
        db.add(bap)
    db.commit()
    db.refresh(bap)
    return bap

def get_all_baps(db: Session, course_id: int):
    """Ambil seluruh rekapitulasi BAP 16 pertemuan mata kuliah."""
    return (
        db.query(models.CourseBAP)
        .filter(models.CourseBAP.course_id == course_id)
        .order_by(models.CourseBAP.pertemuan.asc())
        .all()
    )

def set_course_makeup(db: Session, course_id: int, req: schemas.CourseMakeupRequest):
    """Atur jadwal kuliah pengganti (make-up class) atau kembalikan ke reguler."""
    course = db.query(models.Course).filter(models.Course.id == course_id).first()
    if not course:
        return None
    course.is_makeup_class = 1 if req.is_makeup_class else 0
    course.makeup_date = req.makeup_date if course.is_makeup_class else None
    course.makeup_start = req.makeup_start if course.is_makeup_class else None
    course.makeup_end = req.makeup_end if course.is_makeup_class else None
    db.commit()
    db.refresh(course)
    return course

def get_course_enrollments(db: Session, course_id: int):
    """Ambil daftar ID mahasiswa yang mengontrak mata kuliah (KRS).
    Jika belum pernah dikonfigurasi (krs_configured == 0), otomatis inisialisasi default seluruh mahasiswa aktif sekali.
    """
    course = db.query(models.Course).filter(models.Course.id == course_id).first()
    if not course:
        return []

    enrollments = db.query(models.CourseEnrollment).filter(models.CourseEnrollment.course_id == course_id).all()
    if enrollments:
        if not getattr(course, "krs_configured", 0):
            course.krs_configured = 1
            db.commit()
        return [e.user_id for e in enrollments]

    if getattr(course, "krs_configured", 0):
        return []

    # Inisialisasi default seluruh mahasiswa aktif (hanya sekali saat belum pernah dikonfigurasi)
    students = db.query(models.User).filter(models.User.role == "Mahasiswa").all()
    default_ids = [s.id for s in students]
    for uid in default_ids:
        db.add(models.CourseEnrollment(course_id=course_id, user_id=uid))
    course.krs_configured = 1
    db.commit()
    return default_ids

def check_student_krs_enrollment(db: Session, course_id: int, user_id: int) -> bool:
    """Periksa apakah mahasiswa terdaftar di KRS mata kuliah ini."""
    if not course_id or not user_id:
        return True
    course = db.query(models.Course).filter(models.Course.id == course_id).first()
    if not course:
        return True
    if not getattr(course, "krs_configured", 0):
        get_course_enrollments(db, course_id)

    return db.query(models.CourseEnrollment).filter(
        models.CourseEnrollment.course_id == course_id,
        models.CourseEnrollment.user_id == user_id
    ).first() is not None

def set_course_enrollments(db: Session, course_id: int, user_ids: list):
    """Perbarui daftar mahasiswa peserta mata kuliah (KRS). Mendukung multi-matkul per mahasiswa."""
    course = db.query(models.Course).filter(models.Course.id == course_id).first()
    if not course:
        raise ValueError("Mata kuliah tidak ditemukan.")

    unique_ids = list(dict.fromkeys(int(uid) for uid in user_ids if uid is not None))
    valid_ids = []
    if unique_ids:
        valid_ids = [
            r[0] for r in db.query(models.User.id).filter(models.User.id.in_(unique_ids)).all()
        ]

    db.query(models.CourseEnrollment).filter(models.CourseEnrollment.course_id == course_id).delete(synchronize_session=False)
    for uid in valid_ids:
        db.add(models.CourseEnrollment(course_id=course_id, user_id=uid))
    course.krs_configured = 1
    db.commit()
    return len(valid_ids)
