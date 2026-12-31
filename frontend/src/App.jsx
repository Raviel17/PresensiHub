import React, { useState, useEffect, useRef } from 'react';
import { 
  Users, ArrowDownRight, ArrowUpRight, Activity, 
  CheckCircle2, Camera, UserPlus, 
  Search, X, ShieldCheck, Trash2, Clock, 
  BookOpen, AlertTriangle, Calendar, RefreshCw, 
  UserCheck, Settings, Monitor, GraduationCap, Edit3, PlusCircle,
  Check, ChevronRight, Layers, AlertCircle,
  Download, FileSpreadsheet, Laptop, Sliders,
  FileText, Printer, Video, ArrowLeftRight, Info
} from 'lucide-react';
import { 
  BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid, Cell 
} from 'recharts';

// Konfigurasi endpoint cerdas: Menggunakan 127.0.0.1 jika frontend dibuka di localhost
// untuk menghindari isu resolusi IPv6 (::1) vs IPv4 pada Uvicorn di Windows
const BACKEND_HOST = (typeof window !== 'undefined' && window.location.hostname && window.location.hostname !== 'localhost')
  ? window.location.hostname
  : '127.0.0.1';
const API_BASE = `http://${BACKEND_HOST}:8000`;
const WS_BASE = `ws://${BACKEND_HOST}:8000`;

const DAY_NAMES_ID = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];

const getLocalDateStr = (d = new Date()) => {
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};

export default function App() {
  // === STATE DASHBOARD DATA ===
  const [stats, setStats] = useState({
    total_users: 0,
    total_today: 0,
    total_masuk: 0,
    total_keluar: 0,
    total_tepat_waktu: 0,
    total_terlambat: 0,
    total_sakit: 0,
    total_izin: 0,
    total_alpa: 0,
    active_course: null,
    is_simulation: false
  });
  const [logs, setLogs] = useState([]);
  const [courses, setCourses] = useState([]);
  const [selectedCourseId, setSelectedCourseId] = useState(0); // 0 = Mode Otomatis (Jam Riil)
  const [usersList, setUsersList] = useState([]);
  const [camerasStatus, setCamerasStatus] = useState(null);
  const [showCamSettings, setShowCamSettings] = useState(false);
  const [detectedCameras, setDetectedCameras] = useState(null);
  const [selectedAssignments, setSelectedAssignments] = useState({ enrollment: -1, ingress: -1, egress: -1 });
  const [camAssigning, setCamAssigning] = useState({}); // role -> loading bool
  const [camSettingNotice, setCamSettingNotice] = useState(null);
  const [streamKey, setStreamKey] = useState(Date.now());
  const [isApplyingBatchCam, setIsApplyingBatchCam] = useState(false);
  const [isSwappingCam, setIsSwappingCam] = useState(false);
  const [isRescanningCam, setIsRescanningCam] = useState(false);

  // === TAB NAVIGASI DASHBOARD ===
  // 'monitoring' = Live Dual-Camera & Real-time Stream
  // 'attendance' = Riwayat Presensi Lengkap, Filter & Export CSV
  // 'management' = Kelola Data Mahasiswa, Jadwal & Hardware
  const [activeTab, setActiveTab] = useState('monitoring');

  // Live Clock
  const [currentTime, setCurrentTime] = useState(new Date());

  // Connection & Logo
  const [wsConnected, setWsConnected] = useState(false);
  const [logoError, setLogoError] = useState(false);
  
  // Filter & Search Log Kehadiran (Akumulatif & Tanggal)
  const [searchTerm, setSearchTerm] = useState('');
  const [directionFilter, setDirectionFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [dateFilterMode, setDateFilterMode] = useState('all'); // 'all' | 'today' | 'custom'
  const [customDate, setCustomDate] = useState('');
  const [showResetAttendanceModal, setShowResetAttendanceModal] = useState(false);
  const [isResettingAttendance, setIsResettingAttendance] = useState(false);
  const [deletingLogId, setDeletingLogId] = useState(null);
  const [attendanceNotice, setAttendanceNotice] = useState(null);

  // === FITUR PRESENSI AKADEMIK (PAKET A & PAKET B) ===
  const [attendanceViewMode, setAttendanceViewMode] = useState('log'); // 'log' | 'matrix'
  const [matrixData, setMatrixData] = useState(null);
  const [matrixCourseId, setMatrixCourseId] = useState(null);
  const [isLoadingMatrix, setIsLoadingMatrix] = useState(false);
  
  // Modal Input / Koreksi Manual Dosen (H-S-I-A)
  const [showManualModal, setShowManualModal] = useState(false);
  const [manualNim, setManualNim] = useState('');
  const [manualCourseId, setManualCourseId] = useState('');
  const [manualMeeting, setManualMeeting] = useState(1);
  const [manualStatus, setManualStatus] = useState('Hadir');
  const [manualNote, setManualNote] = useState('');
  const [isSubmittingManual, setIsSubmittingManual] = useState(false);

  // Modal Tutup Sesi & Catat Alpa
  const [showCloseSessionModal, setShowCloseSessionModal] = useState(false);
  const [closeCourseId, setCloseCourseId] = useState(null);
  const [closeMeeting, setCloseMeeting] = useState(1);
  const [isClosingSession, setIsClosingSession] = useState(false);

  // === STATE 4 PILAR TATA KELOLA AKADEMIK ===
  // 1. Snapshot Bukti Visual Melintas Kamera
  const [selectedSnapshotLog, setSelectedSnapshotLog] = useState(null);

  // 2. Audit Trail Koreksi Presensi
  const [selectedAuditLog, setSelectedAuditLog] = useState(null);
  const [auditTrailList, setAuditTrailList] = useState([]);
  const [isLoadingAudits, setIsLoadingAudits] = useState(false);

  // 3. Jurnal & Berita Acara Perkuliahan (BAP)
  const [bapCourseId, setBapCourseId] = useState(null);
  const [bapMeeting, setBapMeeting] = useState(1);
  const [bapTopic, setBapTopic] = useState('');
  const [bapSubTopic, setBapSubTopic] = useState('');
  const [bapMethod, setBapMethod] = useState('Teori & Praktikum Lab');
  const [bapNotes, setBapNotes] = useState('');
  const [isSavingBAP, setIsSavingBAP] = useState(false);
  const [showPrintBAPModal, setShowPrintBAPModal] = useState(false);

  // Refs untuk mencegah stale closure pada interval polling & WebSocket callback
  const dateFilterModeRef = useRef(dateFilterMode);
  const customDateRef = useRef(customDate);
  const attendanceViewModeRef = useRef(attendanceViewMode);
  const matrixCourseIdRef = useRef(matrixCourseId);
  const bapCourseIdRef = useRef(bapCourseId);
  const bapMeetingRef = useRef(bapMeeting);
  const noticeTimerRef = useRef(null);
  const enrollAutoCloseRef = useRef(null);

  useEffect(() => { dateFilterModeRef.current = dateFilterMode; }, [dateFilterMode]);
  useEffect(() => { customDateRef.current = customDate; }, [customDate]);
  useEffect(() => { attendanceViewModeRef.current = attendanceViewMode; }, [attendanceViewMode]);
  useEffect(() => { matrixCourseIdRef.current = matrixCourseId; }, [matrixCourseId]);
  useEffect(() => { bapCourseIdRef.current = bapCourseId; }, [bapCourseId]);
  useEffect(() => { bapMeetingRef.current = bapMeeting; }, [bapMeeting]);

  const showNotice = (type, text, duration = 5000) => {
    if (noticeTimerRef.current) clearTimeout(noticeTimerRef.current);
    setAttendanceNotice({ type, text });
    if (duration > 0) {
      noticeTimerRef.current = setTimeout(() => setAttendanceNotice(null), duration);
    }
  };

  // 4. Kartu Rencana Studi (KRS) & Peserta Kelas
  const [krsCourseId, setKrsCourseId] = useState(null);
  const [enrolledUserIds, setEnrolledUserIds] = useState([]);
  const [isSavingEnrollments, setIsSavingEnrollments] = useState(false);

  // 5. Kuliah Pengganti (Make-up Class)
  const [showMakeupModal, setShowMakeupModal] = useState(false);
  const [makeupCourseId, setMakeupCourseId] = useState(null);
  const [makeupDate, setMakeupDate] = useState('');
  const [makeupStart, setMakeupStart] = useState('08:00');
  const [makeupEnd, setMakeupEnd] = useState('10:30');
  const [isSavingMakeup, setIsSavingMakeup] = useState(false);

  // 6. Early Warning Filter (Kritis < 75%)
  const [matrixCriticalFilter, setMatrixCriticalFilter] = useState(false);

  // Modal State Tambah Pengguna
  const [showAddModal, setShowAddModal] = useState(false);
  const [newNim, setNewNim] = useState('');
  const [newName, setNewName] = useState('');
  const [newProdi, setNewProdi] = useState('S1 Teknik Komputer');
  const [newRole, setNewRole] = useState('Mahasiswa');

  // Modal State Kelola / Hapus Pengguna
  const [showManageModal, setShowManageModal] = useState(false);
  const [userSearchTerm, setUserSearchTerm] = useState('');

  // Modal State Edit / Tambah Mata Kuliah & Jadwal
  const [showEditCourseModal, setShowEditCourseModal] = useState(false);
  const [editCourseId, setEditCourseId] = useState(null);
  const [editCourseCode, setEditCourseCode] = useState('');
  const [editCourseName, setEditCourseName] = useState('');
  const [editCourseLecturer, setEditCourseLecturer] = useState('');
  const [editCourseRoom, setEditCourseRoom] = useState('');
  const [editCourseStart, setEditCourseStart] = useState('08:00');
  const [editCourseEnd, setEditCourseEnd] = useState('10:30');
  const [editCourseTolerance, setEditCourseTolerance] = useState(15);
  const [editCourseDay, setEditCourseDay] = useState('Selasa');
  const [isNewCourseMode, setIsNewCourseMode] = useState(false);

  // Enrollment State (Pendaftaran Wajah Berbasis Video Terpandu 5 Fase / ±15 Detik)
  const [enrolling, setEnrolling] = useState(false);
  const [enrollSuccess, setEnrollSuccess] = useState(false);
  const [enrollError, setEnrollError] = useState('');
  const [enrollSamples, setEnrollSamples] = useState(0);
  const [enrollCountdown, setEnrollCountdown] = useState(2);
  const [enrollCameraUsed, setEnrollCameraUsed] = useState('enrollment');
  const enrollPollRef = useRef(null);
  const [enrollStepInfo, setEnrollStepInfo] = useState({
    status: "idle",
    current_phase: 1,
    total_phases: 5,
    elapsed_seconds: 0,
    total_seconds: 15,
    recorded_frames: 0,
    valid_face_frames: 0,
    samples: 0,
    max_samples: 25,
    avg_blur_score: 0,
    video_filename: "",
    prompt: "Hadap Lurus & Ekspresi Alami",
    icon: "01",
    hint: "Tatap lurus ke kamera, tersenyum ringan, lalu berkedip alami",
    pose_valid: false,
    sharp_valid: false,
    blur_score: 0,
    feedback_msg: "Menunggu wajah...",
  });

  const enrollVideoPhases = [
    { phase: 1, timeLabel: "0–3s",  label: "Frontal & Ekspresi", icon: "01", desc: "Lurus, senyum, kedip" },
    { phase: 2, timeLabel: "3–6s",  label: "Toleh Kanan–Kiri",   icon: "↔",  desc: "Toleh kanan lalu kiri" },
    { phase: 3, timeLabel: "6–9s",  label: "Dongak & Tunduk",    icon: "↕",  desc: "Angkat dagu & tunduk" },
    { phase: 4, timeLabel: "9–12s", label: "Miring & Diagonal",  icon: "↗",  desc: "Miring bahu & serong" },
    { phase: 5, timeLabel: "12–15s", label: "Variasi Jarak",     icon: "⊕",  desc: "Maju sedikit lalu mundur" },
  ];

  // Update Live Clock setiap detik
  useEffect(() => {
    const timer = setInterval(() => setCurrentTime(new Date()), 1000);
    return () => clearInterval(timer);
  }, []);

  // Deteksi konflik index kamera fisik ganda
  const cameraConflicts = (() => {
    const list = [
      { role: 'Registrasi (Laptop)', idx: selectedAssignments.enrollment },
      { role: 'Ingress (Pintu Masuk)', idx: selectedAssignments.ingress },
      { role: 'Egress (Pintu Keluar)', idx: selectedAssignments.egress },
    ].filter(a => a.idx !== undefined && a.idx !== -1);

    const conflicts = [];
    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length; j++) {
        if (list[i].idx === list[j].idx) {
          conflicts.push(`Index ${list[i].idx} dipilih bersamaan untuk "${list[i].role}" dan "${list[j].role}".`);
        }
      }
    }
    return conflicts;
  })();

  // Buka modal settings dan fetch data kamera terdeteksi
  const openCameraSettings = async () => {
    setShowCamSettings(true);
    setCamSettingNotice(null);
    try {
      const res = await fetch(`${API_BASE}/api/cameras/detected`);
      if (res.ok) {
        const data = await res.json();
        setDetectedCameras(data);
        if (data.current_assignment) {
          setSelectedAssignments(data.current_assignment);
        }
      }
    } catch (e) {
      console.error('Detected error:', e);
    }
  };

  // Safe swap kamera ingress <-> egress (tanpa tabrakan DirectShow)
  const handleSafeSwapCameras = async () => {
    setIsSwappingCam(true);
    setCamSettingNotice(null);
    try {
      const res = await fetch(`${API_BASE}/api/cameras/swap`, { method: 'POST' });
      if (res.ok) {
        const data = await res.json();
        await fetchData();
        setStreamKey(Date.now());
        const r2 = await fetch(`${API_BASE}/api/cameras/detected`);
        if (r2.ok) {
          const d = await r2.json();
          setDetectedCameras(d);
          if (d.current_assignment) setSelectedAssignments(d.current_assignment);
        }
        setCamSettingNotice({
          type: 'success',
          text: `Kamera Masuk & Keluar berhasil ditukar secara aman! (Ingress: Idx ${data.ingress_index}, Egress: Idx ${data.egress_index})`
        });
      } else {
        const err = await res.json().catch(() => ({}));
        setCamSettingNotice({ type: 'error', text: 'Gagal menukar posisi kamera: ' + (err.detail || res.statusText || 'Kesalahan backend') });
      }
    } catch (err) {
      setCamSettingNotice({ type: 'error', text: 'Koneksi ke backend gagal saat menukar kamera: ' + (err.message || '') });
    } finally {
      setIsSwappingCam(false);
    }
  };

  // Safe rescan hardware kamera
  const handleSafeRescanCameras = async () => {
    setIsRescanningCam(true);
    setCamSettingNotice(null);
    try {
      const r = await fetch(`${API_BASE}/api/cameras/rescan`);
      if (r.ok) {
        await fetchData();
        setStreamKey(Date.now());
        const r2 = await fetch(`${API_BASE}/api/cameras/detected`);
        if (r2.ok) {
          const d = await r2.json();
          setDetectedCameras(d);
          if (d.current_assignment) setSelectedAssignments(d.current_assignment);
        }
        setCamSettingNotice({ type: 'success', text: 'Hardware webcam berhasil di-rescan ulang!' });
      } else {
        const err = await r.json().catch(() => ({}));
        setCamSettingNotice({ type: 'error', text: 'Gagal melakukan rescan hardware: ' + (err.detail || r.statusText || 'Kesalahan backend') });
      }
    } catch (err) {
      setCamSettingNotice({ type: 'error', text: 'Koneksi ke server gagal saat rescan: ' + (err.message || '') });
    } finally {
      setIsRescanningCam(false);
    }
  };

  // Safe batch apply semua kamera sekaligus
  const handleBatchApplyCameras = async () => {
    if (cameraConflicts.length > 0) {
      setCamSettingNotice({
        type: 'error',
        text: 'Tidak dapat menerapkan: Terdapat konflik index kamera fisik yang sama!'
      });
      return;
    }
    setIsApplyingBatchCam(true);
    setCamSettingNotice(null);
    try {
      const res = await fetch(`${API_BASE}/api/cameras/batch_assign`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          assignments: {
            enrollment: parseInt(selectedAssignments.enrollment ?? -1, 10),
            ingress: parseInt(selectedAssignments.ingress ?? -1, 10),
            egress: parseInt(selectedAssignments.egress ?? -1, 10),
          }
        }),
      });
      if (res.ok) {
        const data = await res.json().catch(() => ({}));
        await fetchData();
        setStreamKey(Date.now());
        const r2 = await fetch(`${API_BASE}/api/cameras/detected`);
        if (r2.ok) {
          const d = await r2.json();
          setDetectedCameras(d);
          if (d.current_assignment) setSelectedAssignments(d.current_assignment);
        }
        setCamSettingNotice({
          type: 'success',
          text: data.message || 'Konfigurasi semua kamera berhasil diterapkan serentak tanpa kendala!'
        });
      } else {
        const err = await res.json().catch(() => ({}));
        setCamSettingNotice({ type: 'error', text: 'Gagal menerapkan: ' + (err.detail || res.statusText || 'Kesalahan backend') });
      }
    } catch (err) {
      console.error('Batch apply error:', err);
      setCamSettingNotice({ type: 'error', text: 'Koneksi ke backend gagal saat menerapkan kamera: ' + (err.message || '') });
    } finally {
      setIsApplyingBatchCam(false);
    }
  };

  // Fetch Data Awal & Polling Berkala
  const fetchData = async () => {
    try {
      const resStats = await fetch(`${API_BASE}/api/stats`);
      if (resStats.ok) {
        const statsData = await resStats.json();
        setStats(statsData);
        if (statsData.is_simulation && statsData.active_course) {
          setSelectedCourseId(statsData.active_course.id);
        } else if (!statsData.is_simulation) {
          setSelectedCourseId(0);
        }
      }

      // Tarik riwayat presensi akumulatif (dengan opsi filter waktu terbaru dari ref)
      const activeDateMode = dateFilterModeRef.current;
      const activeCustomDate = customDateRef.current;
      let logUrl = `${API_BASE}/api/attendance/all`;
      if (activeDateMode === 'today') {
        logUrl += '?date=today';
      } else if (activeDateMode === 'custom' && activeCustomDate) {
        logUrl += `?date=${encodeURIComponent(activeCustomDate)}`;
      }
      const resLogs = await fetch(logUrl);
      if (resLogs.ok) setLogs(await resLogs.json());

      const resCourses = await fetch(`${API_BASE}/api/courses`);
      if (resCourses.ok) setCourses(await resCourses.json());

      const resCams = await fetch(`${API_BASE}/api/cameras/status`);
      if (resCams.ok) setCamerasStatus(await resCams.json());

      const resUsers = await fetch(`${API_BASE}/api/users`);
      if (resUsers.ok) setUsersList(await resUsers.json());
    } catch (err) {
      console.error("Fetch error:", err);
    }
  };

  const fetchUsers = async () => {
    try {
      const resUsers = await fetch(`${API_BASE}/api/users`);
      if (resUsers.ok) setUsersList(await resUsers.json());
    } catch (err) {
      console.error("Fetch users error:", err);
    }
  };

  useEffect(() => {
    fetchData();
    const interval = setInterval(fetchData, 3000);

    let ws = null;
    let reconnectTimer = null;
    let isMounted = true;

    const connectWebSocket = () => {
      if (!isMounted) return;

      if (ws) {
        try {
          ws.onopen = null;
          ws.onclose = null;
          ws.onerror = null;
          ws.onmessage = null;
          ws.close();
        } catch (_) {}
      }

      const wsUrl = `${WS_BASE}/ws/live`;
      try {
        ws = new WebSocket(wsUrl);

        ws.onopen = () => {
          if (!isMounted) return;
          console.log('[WebSocket] Terhubung ke server live presensi:', wsUrl);
          setWsConnected(true);
        };

        ws.onclose = () => {
          if (!isMounted) return;
          setWsConnected(false);
          clearTimeout(reconnectTimer);
          reconnectTimer = setTimeout(connectWebSocket, 2500);
        };

        ws.onerror = () => {
          if (!isMounted) return;
          setWsConnected(false);
          try { ws.close(); } catch (_) {}
        };

        ws.onmessage = (event) => {
          try {
            const msg = JSON.parse(event.data);
            if (msg.event === 'HANDOVER_STATUS') {
              showNotice('warning', `[Fusi Lintas Kamera] ${msg.data.message}`, 5000);
            }
            if (msg.event === 'NON_ENROLLED_STUDENT_DETECTED') {
              showNotice(
                'warning',
                `[KRS] Mahasiswa ${msg.data.name} (${msg.data.nim_nip}) melintas di kelas, namun tidak mengontrak ${msg.data.course_name}. Presensi diabaikan.`,
                7000
              );
            }
            if (msg.event === 'BAP_UPDATED') {
              fetchData();
              const curBapCid = bapCourseIdRef.current || matrixCourseIdRef.current;
              if (attendanceViewModeRef.current === 'bap' && msg.data?.course_id === curBapCid && msg.data?.pertemuan === bapMeetingRef.current) {
                fetchBAP(msg.data.course_id, msg.data.pertemuan);
              }
              if (attendanceViewModeRef.current === 'matrix' && matrixCourseIdRef.current) {
                fetchMatrixData(matrixCourseIdRef.current);
              }
            }
            if (msg.event === 'MAKEUP_UPDATED') {
              fetchData();
            }
            if (msg.event === 'NEW_ATTENDANCE' || msg.event === 'SESSION_CLOSED') {
              if (msg.event === 'NEW_ATTENDANCE' && msg.data) {
                setLogs(prev => {
                  const exists = prev.some(l => l.id === msg.data.id);
                  return exists
                    ? prev.map(l => (l.id === msg.data.id ? msg.data : l))
                    : [msg.data, ...prev];
                });
                const statusLabel = msg.data.is_manual
                  ? `Koreksi presensi ${msg.data.name} (${msg.data.nim_nip}) -> ${msg.data.status_kehadiran}`
                  : `[Fusi Kamera Sah] Presensi ${msg.data.direction} berhasil diverifikasi untuk ${msg.data.name} (${msg.data.nim_nip})!`;
                showNotice('success', `✅ ${statusLabel}`, 5000);
              }
              fetchData();
              if (attendanceViewModeRef.current === 'matrix' || matrixCourseIdRef.current) {
                fetchMatrixData(matrixCourseIdRef.current);
              }
            }
          } catch (e) {
            console.error('[WebSocket] Parsing message error:', e);
          }
        };
      } catch (err) {
        console.error('[WebSocket] Init connection failed, retrying in 3s:', err);
        setWsConnected(false);
        clearTimeout(reconnectTimer);
        reconnectTimer = setTimeout(connectWebSocket, 3000);
      }
    };

    connectWebSocket();

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible' && (!ws || ws.readyState !== WebSocket.OPEN)) {
        connectWebSocket();
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      isMounted = false;
      clearInterval(interval);
      clearTimeout(reconnectTimer);
      if (noticeTimerRef.current) clearTimeout(noticeTimerRef.current);
      if (enrollPollRef.current) clearInterval(enrollPollRef.current);
      if (enrollAutoCloseRef.current) clearTimeout(enrollAutoCloseRef.current);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      if (ws) {
        try {
          ws.onopen = null;
          ws.onclose = null;
          ws.onerror = null;
          ws.onmessage = null;
          ws.close();
        } catch (_) {}
      }
    };
  }, []);

  // Ganti Mode Operasional / Mata Kuliah Aktif
  const handleCourseChange = async (courseId) => {
    try {
      setSelectedCourseId(courseId);
      const res = await fetch(`${API_BASE}/api/courses/active/${courseId}`, {
        method: 'POST'
      });
      if (res.ok) {
        fetchData();
      }
    } catch (e) {
      console.error("Gagal ganti mode mata kuliah:", e);
    }
  };

  // Buka Modal Edit Mata Kuliah (opsional terima objek mata kuliah spesifik)
  const openEditCourseModal = (targetCourse = null) => {
    const cur = (targetCourse && targetCourse.id ? targetCourse : null)
      || (selectedCourseId !== 0 ? courses.find(c => c.id === selectedCourseId) : null)
      || stats.active_course 
      || courses[0];
    if (cur) {
      setEditCourseId(cur.id);
      setEditCourseCode(cur.kode_mk || '');
      setEditCourseName(cur.nama_mk || '');
      setEditCourseLecturer(cur.dosen || '');
      setEditCourseRoom(cur.ruang || '');
      setEditCourseStart(cur.jam_mulai || '08:00');
      setEditCourseEnd(cur.jam_selesai || '10:30');
      setEditCourseTolerance(cur.toleransi_menit !== undefined ? cur.toleransi_menit : 15);
      setEditCourseDay(cur.hari || 'Selasa');
      setIsNewCourseMode(false);
      setShowEditCourseModal(true);
    }
  };

  // Buka Modal Tambah Mata Kuliah Baru
  const openAddCourseModal = () => {
    setEditCourseId(null);
    setEditCourseCode('');
    setEditCourseName('');
    setEditCourseLecturer('');
    setEditCourseRoom('Lab Komputer & IoT');
    setEditCourseStart('08:00');
    setEditCourseEnd('10:30');
    setEditCourseTolerance(15);
    setEditCourseDay('Selasa');
    setIsNewCourseMode(true);
    setShowEditCourseModal(true);
  };

  // Simpan / Update Mata Kuliah
  const handleSaveCourse = async (e) => {
    e.preventDefault();
    if (!editCourseName || !editCourseCode) {
      return alert("Kode MK dan Nama Mata Kuliah tidak boleh kosong!");
    }

    const payload = {
      kode_mk: editCourseCode,
      nama_mk: editCourseName,
      dosen: editCourseLecturer,
      ruang: editCourseRoom,
      jam_mulai: editCourseStart,
      jam_selesai: editCourseEnd,
      toleransi_menit: Number(editCourseTolerance),
      hari: editCourseDay
    };

    try {
      if (isNewCourseMode) {
        const res = await fetch(`${API_BASE}/api/courses`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload)
        });
        if (res.ok) {
          const newCourse = await res.json();
          alert(`Mata Kuliah baru "${newCourse.nama_mk} (${newCourse.kode_mk})" berhasil ditambahkan!`);
          await handleCourseChange(newCourse.id);
          setShowEditCourseModal(false);
          fetchData();
        } else {
          const err = await res.json().catch(() => ({}));
          alert("Gagal menambahkan mata kuliah: " + (err.detail || "Pastikan Kode MK belum pernah digunakan."));
        }
      } else {
        const res = await fetch(`${API_BASE}/api/courses/${editCourseId}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload)
        });
        if (res.ok) {
          alert(`Data Mata Kuliah "${editCourseName}" berhasil diperbarui!`);
          setShowEditCourseModal(false);
          fetchData();
        } else {
          const err = await res.json().catch(() => ({}));
          alert("Gagal memperbarui data mata kuliah: " + (err.detail || "Kesalahan server"));
        }
      }
    } catch (err) {
      alert("Error: " + err.message);
    }
  };

  // Hapus Pengguna
  const handleDeleteUser = async (nim, name) => {
    if (!window.confirm(`KONFIRMASI PENGHAPUSAN\n\nApakah Anda yakin ingin menghapus data Mahasiswa:\nNama: ${name}\nNIM: ${nim}\n\nDataset sampel wajah akan dihapus dan model AI akan dilatih ulang otomatis.`)) {
      return;
    }

    try {
      const res = await fetch(`${API_BASE}/api/users/${nim}`, {
        method: 'DELETE'
      });
      if (res.ok) {
        alert(`Mahasiswa ${name} (${nim}) berhasil dihapus dan model AI telah diperbarui.`);
        fetchUsers();
        fetchData();
      } else {
        alert("Gagal menghapus pengguna.");
      }
    } catch (e) {
      alert("Error: " + e.message);
    }
  };

  // Selesaikan Perekaman Video Lebih Awal & Batal
  const handleFinishVideoNow = async () => {
    try {
      await fetch(`${API_BASE}/api/users/enroll_finish`, { method: 'POST' });
    } catch (e) {
      console.error(e);
    }
  };

  const handleCancelEnroll = async () => {
    try {
      if (enrollPollRef.current) {
        clearInterval(enrollPollRef.current);
        enrollPollRef.current = null;
      }
      await fetch(`${API_BASE}/api/users/enroll_cancel`, { method: 'POST' });
    } catch (e) {
      console.error(e);
    } finally {
      setEnrolling(false);
      setEnrollSuccess(false);
      setEnrollError('');
      setEnrollSamples(0);
      setEnrollStepInfo(prev => ({ ...prev, status: 'idle', elapsed_seconds: 0, recorded_frames: 0, valid_face_frames: 0 }));
    }
  };

  // Pendaftaran Wajah Berbasis Video Terpandu (5 Fase Kontinu -> Ekstraksi Frame Tajam -> LBPH)
  const handleEnrollWithFace = async (e) => {
    e.preventDefault();
    if (!newNim || !newName) return alert("NIM dan Nama tidak boleh kosong!");

    if (enrollPollRef.current) {
      clearInterval(enrollPollRef.current);
      enrollPollRef.current = null;
    }
    if (enrollAutoCloseRef.current) {
      clearTimeout(enrollAutoCloseRef.current);
      enrollAutoCloseRef.current = null;
    }

    setEnrolling(true);
    setEnrollSuccess(false);
    setEnrollError('');
    setEnrollSamples(0);
    setEnrollCountdown(2);
    setEnrollStepInfo({
      status: "preparing",
      current_phase: 1,
      total_phases: 5,
      elapsed_seconds: 0,
      total_seconds: 15,
      recorded_frames: 0,
      valid_face_frames: 0,
      samples: 0,
      max_samples: 25,
      avg_blur_score: 0,
      video_filename: "",
      prompt: "Hadap Lurus & Ekspresi Alami",
      icon: "01",
      hint: "Posisikan wajah di tengah oval, perekaman video segera dimulai...",
      pose_valid: false,
      sharp_valid: false,
      blur_score: 0,
      feedback_msg: "Bersiap di depan kamera...",
    });

    try {
      const res = await fetch(`${API_BASE}/api/users/enroll`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          nim_nip: newNim,
          name: newName,
          role: newRole,
          prodi: newProdi
        })
      });

      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.detail || "Gagal memulai pendaftaran pengguna.");
      }

      const enrollStartData = await res.json();
      if (enrollStartData.camera_used) {
        setEnrollCameraUsed(enrollStartData.camera_used);
      }

      enrollPollRef.current = setInterval(async () => {
        try {
          const statusRes = await fetch(`${API_BASE}/api/users/enroll_status`);
          if (!statusRes.ok) return;
          const statusData = await statusRes.json();

          if (statusData.camera_used) {
            setEnrollCameraUsed(statusData.camera_used);
          }

          if (statusData.status === 'done') {
            if (enrollPollRef.current) {
              clearInterval(enrollPollRef.current);
              enrollPollRef.current = null;
            }
            const extractedCount = statusData.samples || 25;
            setEnrolling(false);
            setEnrollSamples(extractedCount);
            setEnrollStepInfo(prev => ({
              ...prev,
              status: 'done',
              samples: extractedCount,
              max_samples: statusData.max_samples || extractedCount,
              elapsed_seconds: statusData.elapsed_seconds ?? prev.elapsed_seconds,
              recorded_frames: statusData.recorded_frames ?? prev.recorded_frames,
              valid_face_frames: statusData.valid_face_frames ?? prev.valid_face_frames,
              avg_blur_score: statusData.avg_blur_score ?? 0,
              video_filename: statusData.video_filename || '',
              feedback_msg: statusData.feedback_msg || 'Ekstraksi frame video selesai!',
            }));
            setEnrollSuccess(true);
            fetchData();

            if (enrollAutoCloseRef.current) clearTimeout(enrollAutoCloseRef.current);
            enrollAutoCloseRef.current = setTimeout(() => {
              setShowAddModal(false);
              setEnrollSuccess(false);
              setNewNim('');
              setNewName('');
              enrollAutoCloseRef.current = null;
            }, 3500);
          } else if (statusData.status === 'error') {
            if (enrollPollRef.current) {
              clearInterval(enrollPollRef.current);
              enrollPollRef.current = null;
            }
            setEnrolling(false);
            setEnrollError(statusData.error_msg || statusData.feedback_msg || "Gagal mengekstrak wajah dari video.");
            setEnrollStepInfo(prev => ({
              ...prev,
              status: 'error',
              feedback_msg: statusData.error_msg || statusData.feedback_msg || 'Gagal',
            }));
          } else if (['preparing', 'recording', 'processing'].includes(statusData.status)) {
            setEnrollSamples(statusData.samples || 0);
            setEnrollCountdown(statusData.countdown !== undefined ? statusData.countdown : 0);
            setEnrollStepInfo(prev => ({
              ...prev,
              status: statusData.status,
              current_phase: statusData.current_phase || 1,
              total_phases: statusData.total_phases || 5,
              elapsed_seconds: statusData.elapsed_seconds ?? 0,
              total_seconds: statusData.total_seconds ?? 15,
              recorded_frames: statusData.recorded_frames ?? 0,
              valid_face_frames: statusData.valid_face_frames ?? 0,
              samples: statusData.samples ?? 0,
              max_samples: statusData.max_samples ?? 25,
              prompt: statusData.prompt || prev.prompt,
              icon: statusData.icon || prev.icon,
              hint: statusData.hint || prev.hint,
              pose_valid: statusData.pose_valid || false,
              sharp_valid: statusData.sharp_valid || false,
              blur_score: statusData.blur_score || 0,
              feedback_msg: statusData.feedback_msg || "Menunggu...",
            }));
          }
        } catch (pollErr) {
          console.error("Polling error:", pollErr);
        }
      }, 250);

    } catch (err) {
      alert("Error: " + err.message);
      setEnrolling(false);
    }
  };

  const handleAddUserOnly = async () => {
    if (!newNim || !newName) return alert("NIM dan Nama tidak boleh kosong!");
    try {
      const res = await fetch(`${API_BASE}/api/users`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          nim_nip: newNim,
          name: newName,
          role: newRole,
          prodi: newProdi
        })
      });

      if (res.ok) {
        alert(`Mahasiswa ${newName} (${newNim}) berhasil didaftarkan (Metadata).`);
        setShowAddModal(false);
        setNewNim('');
        setNewName('');
        fetchData();
      } else {
        const err = await res.json().catch(() => ({}));
        alert("Gagal menambahkan pengguna: " + (err.detail || "Pastikan NIM belum terdaftar."));
      }
    } catch (err) {
      alert("Error: " + err.message);
    }
  };

  // Filter Log Kehadiran
  const filteredLogs = logs.filter(log => {
    const q = searchTerm.toLowerCase();
    const matchSearch = (log.name || '').toLowerCase().includes(q) || 
                        (log.nim_nip || '').toLowerCase().includes(q) ||
                        (log.prodi && log.prodi.toLowerCase().includes(q));
    const isMasuk = log.direction === 'Masuk' || log.direction === 'in';
    const isKeluar = log.direction === 'Keluar' || log.direction === 'out';
    const matchDir = directionFilter === 'ALL' || 
                     (directionFilter === 'Masuk' && isMasuk) ||
                     (directionFilter === 'Keluar' && isKeluar) ||
                     log.direction === directionFilter;
    const st = log.status_kehadiran || '';
    const matchStatus = statusFilter === 'ALL' ||
                        st === statusFilter ||
                        (statusFilter === 'Selesai / Keluar' && (st === 'Selesai / Keluar' || st.startsWith('Keluar') || st.startsWith('Hadir Penuh')));
    return matchSearch && matchDir && matchStatus;
  });

  // Filter Users di Modal Kelola
  const filteredUsers = usersList.filter(u => 
    (u.name || '').toLowerCase().includes(userSearchTerm.toLowerCase()) ||
    (u.nim_nip || '').toLowerCase().includes(userSearchTerm.toLowerCase()) ||
    (u.prodi && u.prodi.toLowerCase().includes(userSearchTerm.toLowerCase()))
  );

  const chartData = [
    { name: 'Tepat Waktu', value: stats.total_tepat_waktu || 0, fill: '#10b981' },
    { name: 'Terlambat', value: stats.total_terlambat || 0, fill: '#f59e0b' },
    { name: 'Sakit', value: stats.total_sakit ?? logs.filter(l => l.status_kehadiran === 'Sakit').length, fill: '#0ea5e9' },
    { name: 'Izin', value: stats.total_izin ?? logs.filter(l => l.status_kehadiran === 'Izin').length, fill: '#a855f7' },
    { name: 'Alpa', value: stats.total_alpa ?? logs.filter(l => l.status_kehadiran === 'Alpa').length, fill: '#f43f5e' },
    { name: 'Keluar', value: stats.total_keluar || 0, fill: '#64748b' },
  ];

  // Ekspor Rekap Presensi ke file CSV (Kompatibel Excel)
  
  // Trigger fetch ulang saat filter tanggal berubah
  useEffect(() => {
    fetchData();
  }, [dateFilterMode, customDate]);

  // Hapus seluruh riwayat presensi (reset bersih untuk pengujian ulang dari awal)
  const handleResetAllAttendance = async () => {
    setIsResettingAttendance(true);
    setAttendanceNotice(null);
    try {
      const res = await fetch(`${API_BASE}/api/attendance/all`, { method: 'DELETE' });
      if (res.ok) {
        const data = await res.json();
        await fetchData();
        setShowResetAttendanceModal(false);
        setAttendanceNotice({
          type: 'success',
          text: `Seluruh riwayat presensi (${data.deleted_count} rekaman) berhasil dikosongkan. Pengujian baru dapat dimulai!`
        });
        setTimeout(() => setAttendanceNotice(null), 5000);
      } else {
        const err = await res.json().catch(() => ({}));
        setAttendanceNotice({ type: 'error', text: 'Gagal mengosongkan riwayat: ' + (err.detail || 'Kesalahan server') });
      }
    } catch (e) {
      setAttendanceNotice({ type: 'error', text: 'Koneksi ke backend gagal: ' + e.message });
    } finally {
      setIsResettingAttendance(false);
    }
  };

  // Hapus satu log presensi spesifik berdasarkan ID
  const handleDeleteSingleLog = async (logId) => {
    if (!window.confirm(`Hapus baris rekaman presensi #${logId}?`)) return;
    setDeletingLogId(logId);
    try {
      const res = await fetch(`${API_BASE}/api/attendance/${logId}`, { method: 'DELETE' });
      if (res.ok) {
        setLogs(prev => prev.filter(l => l.id !== logId));
        fetchData();
      } else {
        alert('Gagal menghapus log presensi.');
      }
    } catch (e) {
      alert('Koneksi gagal: ' + e.message);
    } finally {
      setDeletingLogId(null);
    }
  };

  // === HANDLERS 4 PILAR TATA KELOLA AKADEMIK ===
  // Tarik data Berita Acara Perkuliahan (BAP)
  const fetchBAP = async (courseId, meetingNum = 1) => {
    try {
      const cId = courseId || bapCourseId || matrixCourseId || (selectedCourseId !== 0 ? selectedCourseId : (stats.active_course?.id || courses[0]?.id));
      if (!cId) return;
      setBapCourseId(cId);
      setBapMeeting(meetingNum);
      const res = await fetch(`${API_BASE}/api/courses/${cId}/bap/${meetingNum}`);
      if (res.ok) {
        const data = await res.json();
        setBapTopic(data.materi_pokok || '');
        setBapSubTopic(data.sub_materi || '');
        setBapMethod(data.metode || 'Teori & Praktikum Lab');
        setBapNotes(data.catatan || '');
      } else {
        setBapTopic('');
        setBapSubTopic('');
        setBapNotes('');
      }
    } catch (e) {
      console.error('Fetch BAP error:', e);
    }
  };

  // Simpan Berita Acara Perkuliahan (BAP)
  const handleSaveBAP = async (e) => {
    if (e && e.preventDefault) e.preventDefault();
    const cId = bapCourseId || matrixCourseId || (selectedCourseId !== 0 ? selectedCourseId : (stats.active_course?.id || courses[0]?.id));
    if (!cId) return;
    setIsSavingBAP(true);
    try {
      const res = await fetch(`${API_BASE}/api/courses/${cId}/bap`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          course_id: cId,
          pertemuan: bapMeeting,
          materi_pokok: bapTopic,
          sub_materi: bapSubTopic,
          metode: bapMethod,
          catatan: bapNotes
        })
      });
      if (res.ok) {
        await fetchMatrixData(cId);
        showNotice('success', `Berita Acara Perkuliahan (BAP) Pertemuan #${bapMeeting} berhasil disimpan!`, 4000);
      } else {
        const err = await res.json().catch(() => ({}));
        alert('Gagal menyimpan BAP: ' + (err.detail || 'Kesalahan server'));
      }
    } catch (e) {
      alert('Koneksi gagal: ' + e.message);
    } finally {
      setIsSavingBAP(false);
    }
  };

  // Tarik data Peserta Kelas Terdaftar (KRS)
  const fetchEnrollments = async (courseId) => {
    try {
      const cId = courseId || krsCourseId || matrixCourseId || (selectedCourseId !== 0 ? selectedCourseId : (stats.active_course?.id || courses[0]?.id));
      if (!cId) return;
      setKrsCourseId(cId);
      const res = await fetch(`${API_BASE}/api/courses/${cId}/enrollments`);
      if (res.ok) {
        const data = await res.json();
        setEnrolledUserIds(data.enrolled_user_ids || []);
      }
    } catch (e) {
      console.error('Fetch enrollments error:', e);
    }
  };

  // Simpan Daftar Peserta Kelas (KRS)
  const handleSaveEnrollments = async () => {
    const cId = krsCourseId || matrixCourseId || (selectedCourseId !== 0 ? selectedCourseId : (stats.active_course?.id || courses[0]?.id));
    if (!cId) return;
    setIsSavingEnrollments(true);
    try {
      const uniqueIds = Array.from(new Set(enrolledUserIds.map(id => Number(id)).filter(n => !Number.isNaN(n))));
      const res = await fetch(`${API_BASE}/api/courses/${cId}/enrollments`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ course_id: cId, user_ids: uniqueIds })
      });
      if (res.ok) {
        const data = await res.json().catch(() => ({}));
        const targetCourse = courses.find(c => c.id === cId);
        await fetchEnrollments(cId);
        await fetchMatrixData(cId);
        await fetchData();
        showNotice(
          'success',
          `Daftar peserta kelas (KRS) untuk mata kuliah '${targetCourse?.nama_mk || 'Terpilih'}' berhasil diperbarui! (${data.enrolled_count ?? uniqueIds.length} Mahasiswa Terdaftar)`,
          5000
        );
      } else {
        const err = await res.json().catch(() => ({}));
        alert('Gagal menyimpan peserta kelas: ' + (err.detail || 'Kesalahan validasi server'));
      }
    } catch (e) {
      alert('Koneksi gagal: ' + e.message);
    } finally {
      setIsSavingEnrollments(false);
    }
  };

  // Buka Modal Audit Trail Koreksi Presensi
  const openAuditModal = async (log) => {
    setSelectedAuditLog(log);
    setAuditTrailList([]);
    setIsLoadingAudits(true);
    try {
      const res = await fetch(`${API_BASE}/api/attendance/${log.id}/audits`);
      if (res.ok) {
        const data = await res.json();
        setAuditTrailList(data);
      }
    } catch (e) {
      console.error('Fetch audit error:', e);
    } finally {
      setIsLoadingAudits(false);
    }
  };

  // Simpan atau Nonaktifkan Jadwal Kuliah Pengganti
  const handleSaveMakeupClass = async (e, disable = false) => {
    if (e && e.preventDefault) e.preventDefault();
    const cId = makeupCourseId || stats.active_course?.id || courses[0]?.id;
    if (!cId) return;
    const isActiveMakeup = !disable && !!makeupDate;
    setIsSavingMakeup(true);
    try {
      const res = await fetch(`${API_BASE}/api/courses/${cId}/makeup`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          course_id: cId,
          is_makeup_class: isActiveMakeup ? 1 : 0,
          makeup_date: isActiveMakeup ? makeupDate : null,
          makeup_start: isActiveMakeup ? (makeupStart || '08:00') : null,
          makeup_end: isActiveMakeup ? (makeupEnd || '10:30') : null
        })
      });
      if (res.ok) {
        if (disable) setMakeupDate('');
        setShowMakeupModal(false);
        await fetchData();
        const targetedCourse = courses.find(c => c.id === cId);
        showNotice(
          'success',
          isActiveMakeup
            ? `Kuliah Pengganti untuk ${targetedCourse?.nama_mk || 'Mata Kuliah'} aktif dijadwalkan pada ${makeupDate} (${makeupStart} - ${makeupEnd})!`
            : `Status Kuliah Pengganti untuk ${targetedCourse?.nama_mk || 'Mata Kuliah'} dinonaktifkan.`,
          5000
        );
      } else {
        const err = await res.json().catch(() => ({}));
        alert('Gagal mengatur jadwal kuliah pengganti: ' + (err.detail || 'Kesalahan server'));
      }
    } catch (e) {
      alert('Koneksi gagal: ' + e.message);
    } finally {
      setIsSavingMakeup(false);
    }
  };

  // === FITUR PRESENSI AKADEMIK (PAKET A & B) HANDLERS ===
  // Tandai hadir seluruh kelas untuk pertemuan tertentu
  const handleBulkMarkAllPresent = async () => {
    const cId = matrixCourseId || (selectedCourseId !== 0 ? selectedCourseId : (stats.active_course?.id || courses[0]?.id));
    const p = matrixData?.course?.pertemuan_aktif || 1;
    if (!cId) return;
    if (!window.confirm(`Tandai HADIR seluruh mahasiswa aktif untuk Pertemuan #${p}?`)) return;
    try {
      const res = await fetch(`${API_BASE}/api/attendance/bulk_mark`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          course_id: cId,
          pertemuan: p,
          status_kehadiran: 'Hadir',
          keterangan: 'Hadir Bersama (Dosen)'
        })
      });
      if (res.ok) {
        const data = await res.json();
        await fetchMatrixData(cId);
        await fetchData();
        setAttendanceNotice({ type: 'success', text: data.message || `Seluruh mahasiswa berhasil ditandai Hadir pada P#${p}.` });
        setTimeout(() => setAttendanceNotice(null), 5000);
      }
    } catch (e) {
      alert('Gagal: ' + e.message);
    }
  };

  // Reset log presensi khusus pertemuan tertentu
  const handleResetMeetingAttendance = async () => {
    const cId = matrixCourseId || (selectedCourseId !== 0 ? selectedCourseId : (stats.active_course?.id || courses[0]?.id));
    const p = matrixData?.course?.pertemuan_aktif || 1;
    if (!cId) return;
    if (!window.confirm(`Reset seluruh presensi hanya untuk Pertemuan #${p}? Data pertemuan lain tetap aman.`)) return;
    try {
      const res = await fetch(`${API_BASE}/api/attendance/meeting/${cId}/${p}`, {
        method: 'DELETE'
      });
      if (res.ok) {
        const data = await res.json();
        await fetchMatrixData(cId);
        await fetchData();
        setAttendanceNotice({ type: 'success', text: data.message || `Presensi Pertemuan #${p} berhasil direset.` });
        setTimeout(() => setAttendanceNotice(null), 5000);
      }
    } catch (e) {
      alert('Gagal: ' + e.message);
    }
  };

  // Tarik data Matriks 16 Pertemuan
  const fetchMatrixData = async (courseId) => {
    try {
      const cId = courseId || matrixCourseId || (selectedCourseId !== 0 ? selectedCourseId : (stats.active_course?.id || courses[0]?.id));
      if (!cId) return;
      setIsLoadingMatrix(true);
      const res = await fetch(`${API_BASE}/api/attendance/matrix/${cId}`);
      if (res.ok) {
        const data = await res.json();
        setMatrixData(data);
        setMatrixCourseId(cId);
      }
    } catch (e) {
      console.error('Fetch matrix error:', e);
    } finally {
      setIsLoadingMatrix(false);
    }
  };

  // Efek ganti tab / view mode ke matriks
  useEffect(() => {
    if (activeTab === 'attendance' && attendanceViewMode === 'matrix') {
      const targetCid = matrixCourseId || (selectedCourseId !== 0 ? selectedCourseId : (stats.active_course?.id || courses[0]?.id));
      if (targetCid) fetchMatrixData(targetCid);
    }
  }, [activeTab, attendanceViewMode, selectedCourseId, courses]);

  // Ubah Pertemuan Aktif (1 s/d 16)
  const handleUpdateMeeting = async (courseId, newMeeting) => {
    if (newMeeting < 1 || newMeeting > 16) return;
    try {
      const res = await fetch(`${API_BASE}/api/courses/${courseId}/meeting?pertemuan=${newMeeting}`, {
        method: 'PUT'
      });
      if (res.ok) {
        await fetchMatrixData(courseId);
        await fetchData();
        setAttendanceNotice({
          type: 'success',
          text: `Pertemuan aktif berhasil dialihkan ke Pertemuan #${newMeeting}!`
        });
        setTimeout(() => setAttendanceNotice(null), 5000);
      }
    } catch (e) {
      console.error(e);
    }
  };

  // Gabungkan daftar mahasiswa dari usersList, matrixData & logs secara aman & komprehensif
  const availableStudents = React.useMemo(() => {
    const map = new Map();
    if (Array.isArray(usersList)) {
      usersList.forEach(u => {
        const nim = u.nim_nip || u.nim;
        if (!nim) return;
        const roleStr = (u.role || '').toLowerCase().trim();
        if (!roleStr || roleStr === 'mahasiswa') {
          map.set(String(nim), { nim: String(nim), name: u.name, prodi: u.prodi || 'S1 Teknik Komputer' });
        }
      });
    }
    if (matrixData && Array.isArray(matrixData.matrix)) {
      matrixData.matrix.forEach(m => {
        const nim = m.nim || m.nim_nip;
        if (nim && !map.has(String(nim))) {
          map.set(String(nim), { nim: String(nim), name: m.name, prodi: m.prodi || 'S1 Teknik Komputer' });
        }
      });
    }
    if (Array.isArray(logs)) {
      logs.forEach(l => {
        const nim = l.nim_nip || l.nim;
        if (nim && !map.has(String(nim))) {
          map.set(String(nim), { nim: String(nim), name: l.name, prodi: l.prodi || 'S1 Teknik Komputer' });
        }
      });
    }
    return Array.from(map.values());
  }, [usersList, matrixData, logs]);

  // Buka Modal Input Manual
  const openManualAttendanceModal = (prefillNim = '', prefillStatus = 'Hadir', prefillMeeting = null, prefillCourseId = null) => {
    fetchUsers();
    const students = availableStudents;
    const defaultNim = prefillNim || (students[0]?.nim || usersList[0]?.nim_nip || usersList[0]?.nim || '');
    const defaultCourseId = prefillCourseId || matrixCourseId || stats.active_course?.id || courses[0]?.id || '';
    const defaultMeeting = prefillMeeting || (matrixData?.course?.pertemuan_aktif || stats.active_course?.pertemuan_aktif || 1);

    let normalizedStatus = 'Hadir';
    if (prefillStatus === 'Terlambat') normalizedStatus = 'Terlambat';
    else if (prefillStatus === 'Sakit') normalizedStatus = 'Sakit';
    else if (prefillStatus === 'Izin') normalizedStatus = 'Izin';
    else if (prefillStatus === 'Alpa') normalizedStatus = 'Alpa';

    setManualNim(defaultNim);
    setManualCourseId(defaultCourseId);
    setManualMeeting(defaultMeeting);
    setManualStatus(normalizedStatus);
    setManualNote(
      normalizedStatus === 'Sakit' ? 'Surat Keterangan Dokter' : 
      normalizedStatus === 'Izin' ? 'Dispensasi Kegiatan Akademik' : 
      normalizedStatus === 'Alpa' ? 'Tidak Hadir Tanpa Keterangan' : 
      normalizedStatus === 'Terlambat' ? 'Terlambat (Koreksi Manual Dosen)' :
      'Hadir (Koreksi Manual Dosen)'
    );
    setShowManualModal(true);
  };

  // Simpan Input Manual Dosen
  const handleSaveManualAttendance = async (e) => {
    e.preventDefault();
    if (!manualNim) return alert("Pilih mahasiswa terlebih dahulu!");
    setIsSubmittingManual(true);
    try {
      const targetCourseId = manualCourseId ? parseInt(manualCourseId) : (stats.active_course?.id || courses[0]?.id);
      const res = await fetch(`${API_BASE}/api/attendance/manual`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          nim_nip: manualNim,
          course_id: targetCourseId,
          pertemuan: parseInt(manualMeeting),
          status_kehadiran: manualStatus,
          keterangan: manualNote || "Koreksi Manual Dosen"
        })
      });
      if (res.ok) {
        setShowManualModal(false);
        await fetchData();
        if (targetCourseId) fetchMatrixData(targetCourseId);
        showNotice('success', `Presensi manual mahasiswa [${manualNim}] berhasil disimpan sebagai [${manualStatus}] pada P#${manualMeeting}!`, 5000);
      } else {
        const err = await res.json().catch(() => ({}));
        alert('Gagal simpan presensi manual: ' + (err.detail || 'Kesalahan server'));
      }
    } catch (e) {
      alert('Koneksi gagal: ' + e.message);
    } finally {
      setIsSubmittingManual(false);
    }
  };

  // Tutup Sesi Kuliah & Catat Alpa Otomatis
  const openCloseSessionModal = () => {
    const defaultCid = attendanceViewMode === 'matrix'
      ? (matrixCourseId || stats.active_course?.id || courses[0]?.id)
      : (stats.active_course?.id || matrixCourseId || courses[0]?.id);
    const courseObj = courses.find(c => c.id === defaultCid) || stats.active_course;
    setCloseCourseId(defaultCid || null);
    setCloseMeeting(courseObj?.pertemuan_aktif || 1);
    setShowCloseSessionModal(true);
  };

  const handleCloseSession = async () => {
    const cId = closeCourseId || matrixCourseId || stats.active_course?.id || courses[0]?.id;
    if (!cId) return alert("Pilih mata kuliah yang akan ditutup sesinya.");
    setIsClosingSession(true);
    try {
      const res = await fetch(`${API_BASE}/api/attendance/close_session`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ course_id: parseInt(cId), pertemuan: parseInt(closeMeeting || 1) })
      });
      if (res.ok) {
        const data = await res.json();
        setShowCloseSessionModal(false);
        await fetchData();
        fetchMatrixData(cId);
        showNotice('success', data.message || `Sesi berhasil ditutup. Mahasiswa yang tidak hadir otomatis ditandai Alpa.`, 5000);
      } else {
        const err = await res.json().catch(() => ({}));
        alert('Gagal menutup sesi: ' + (err.detail || 'Kesalahan server'));
      }
    } catch (e) {
      alert('Koneksi gagal: ' + e.message);
    } finally {
      setIsClosingSession(false);
    }
  };

  // Export Matriks 16 Pertemuan ke format CSV Excel
  const exportMatrixToCSV = () => {
    if (!matrixData || !matrixData.matrix || matrixData.matrix.length === 0) {
      return alert("Belum ada data matriks untuk diekspor.");
    }
    const qCsv = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const totalP = matrixData.course?.total_pertemuan || 16;
    const meetingHeaders = Array.from({ length: totalP }, (_, i) => `P${i + 1}`);
    const headers = [
      "No", "NIM", "Nama Mahasiswa", "Program Studi",
      ...meetingHeaders,
      "Total Hadir", "Total Sakit", "Total Izin", "Total Alpa", "Sisa Kuota Alpa",
      "Persentase Kehadiran (%)", "Status Kelayakan UAS"
    ];
    const rows = matrixData.matrix.map((row, idx) => {
      const meetingCols = Array.from({ length: totalP }, (_, i) => {
        const st = row.meetings[i + 1];
        return qCsv(st || '-');
      });
      return [
        idx + 1,
        qCsv(row.nim),
        qCsv(row.name),
        qCsv(row.prodi),
        ...meetingCols,
        row.total_hadir,
        row.total_sakit,
        row.total_izin,
        row.total_alpa,
        row.sisa_kuota_alpa ?? 4,
        qCsv(`${row.attendance_percentage}%`),
        qCsv(row.uas_status)
      ];
    });
    const csvText = "\uFEFF" + [headers.map(qCsv).join(","), ...rows.map(e => e.join(","))].join("\n");
    const blob = new Blob([csvText], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `Matriks_Presensi_${matrixData.course?.kode_mk || 'MK'}_16_Pertemuan.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const exportToCSV = () => {
    const targetExportLogs = filteredLogs;
    if (targetExportLogs.length === 0) {
      alert("Belum ada data presensi yang sesuai filter untuk diekspor.");
      return;
    }
    const qCsv = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const headers = [
      "Waktu Presensi", 
      "Pertemuan",
      "NIM", 
      "Nama Mahasiswa", 
      "Program Studi", 
      "Mata Kuliah", 
      "Arah Melintas", 
      "Node Kamera", 
      "Status Kehadiran",
      "Durasi (Menit)",
      "Keterangan",
      "Confidence Skor (%)"
    ];
    const rows = targetExportLogs.map(l => [
      qCsv(new Date(l.timestamp).toLocaleString('id-ID')),
      qCsv(`P#${l.pertemuan || 1}`),
      qCsv(l.nim_nip),
      qCsv(l.name),
      qCsv(l.prodi || 'S1 Teknik Komputer'),
      qCsv(l.course_name || '-'),
      qCsv(l.direction),
      qCsv(l.camera_id || '-'),
      qCsv(l.status_kehadiran || 'Tepat Waktu'),
      l.durasi_menit || 0,
      qCsv(l.keterangan || '-'),
      qCsv(`${((l.confidence ?? 1) * 100).toFixed(0)}%`)
    ]);
    const csvText = "\uFEFF" + [headers.map(qCsv).join(","), ...rows.map(e => e.join(","))].join("\n");
    const blob = new Blob([csvText], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `Rekap_Presensi_${getLocalDateStr()}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const activeCourse = stats.active_course;
  const isSimulation = stats.is_simulation;
  const currentDayName = DAY_NAMES_ID[currentTime.getDay()];
  const todayLocalStr = getLocalDateStr(currentTime);
  const todayCourses = courses.filter(c =>
    c.hari?.toLowerCase() === currentDayName.toLowerCase() ||
    (c.is_makeup_class && c.makeup_date === todayLocalStr)
  );

  return (
    <div className="min-h-screen bg-slate-100 text-slate-900 p-4 sm:p-6 lg:p-8 font-sans selection:bg-indigo-100 selection:text-indigo-900">
      <div className="max-w-7xl mx-auto space-y-6 no-print">
        
        {/* ======================================================== */}
        {/* HEADER: BRANDING, JAM DIGITAL, AKSI KELOLA & STATUS     */}
        {/* ======================================================== */}
        <header className="flex flex-col md:flex-row items-start md:items-center justify-between pb-5 border-b border-slate-200 gap-4">
          <div className="flex items-center gap-3.5">
            <div className="w-11 h-11 rounded-xl bg-white border border-slate-200 flex items-center justify-center p-1.5 shadow-sm">
              {!logoError ? (
                <img 
                  src="/logo.png" 
                  alt="Logo PresensiHub" 
                  className="w-full h-full object-contain"
                  onError={() => setLogoError(true)}
                />
              ) : (
                <ShieldCheck className="w-6 h-6 text-indigo-600" />
              )}
            </div>

            <div>
              <h1 className="text-xl font-bold tracking-tight text-slate-900">
                Presensi<span className="text-indigo-600">Hub</span>
              </h1>
              <p className="text-slate-500 text-xs mt-0.5">
                Sistem Presensi Multi-Kamera Mahasiswa Berbasis Computer Vision
              </p>
            </div>
          </div>
          
          {/* Header Kanan: Jam Digital & Aksi Cepat */}
          <div className="flex flex-wrap items-center gap-2.5 w-full md:w-auto justify-between md:justify-end">
            
            {/* Live Clock Digital */}
            <div className="flex items-center gap-2.5 bg-white border border-slate-200 px-3.5 py-1.5 rounded-xl shadow-sm">
              <Clock className="w-4 h-4 text-slate-500" />
              <div className="text-right">
                <div className="text-xs font-mono font-semibold text-slate-900">
                  {currentTime.toLocaleTimeString('id-ID', { hour12: false })} <span className="text-[10px] text-slate-500 font-sans">WIB</span>
                </div>
                <div className="text-[10px] text-slate-500">
                  {currentTime.toLocaleDateString('id-ID', { weekday: 'short', day: 'numeric', month: 'short' })}
                </div>
              </div>
            </div>

            {/* Tombol Kelola Mahasiswa */}
            <button 
              onClick={() => { fetchUsers(); setShowManageModal(true); }}
              className="flex items-center gap-1.5 bg-white hover:bg-slate-50 text-slate-700 hover:text-slate-900 border border-slate-200 hover:border-slate-300 font-medium px-3.5 py-2 rounded-xl text-xs transition shadow-sm"
            >
              <Users className="w-3.5 h-3.5 text-slate-500" />
              <span>Mahasiswa ({stats.total_users})</span>
            </button>

            {/* Tombol Tambah Mahasiswa */}
            <button 
              onClick={() => setShowAddModal(true)}
              className="flex items-center gap-1.5 bg-indigo-600 hover:bg-indigo-700 text-white font-medium px-3.5 py-2 rounded-xl text-xs transition shadow-sm"
            >
              <UserPlus className="w-3.5 h-3.5" />
              <span>Tambah Mahasiswa</span>
            </button>

            {/* Status Koneksi WebSocket */}
            <div className="flex items-center gap-1.5 bg-white border border-slate-200 px-3 py-2 rounded-xl text-xs shadow-sm" title={wsConnected ? 'WebSocket Terhubung Real-Time' : 'WebSocket Terputus'}>
              <span className={`w-2 h-2 rounded-full ${wsConnected ? 'bg-emerald-500' : 'bg-rose-500'}`} />
              <span className="text-[11px] text-slate-600 font-medium">
                {wsConnected ? 'Aktif' : 'Offline'}
              </span>
            </div>
          </div>
        </header>

        {/* ======================================================== */}
        {/* NAVIGASI TAB UTAMA DASHBOARD                             */}
        {/* ======================================================== */}
        <div className="flex flex-wrap items-center justify-between gap-3 bg-white border border-slate-200 p-1.5 rounded-2xl shadow-sm">
          <div className="flex items-center gap-1.5 w-full sm:w-auto">
            <button
              onClick={() => setActiveTab('monitoring')}
              className={`flex-1 sm:flex-none flex items-center justify-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold transition ${
                activeTab === 'monitoring'
                  ? 'bg-indigo-50 text-indigo-700 border border-indigo-200 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50 border border-transparent'
              }`}
            >
              <Monitor className={`w-4 h-4 ${activeTab === 'monitoring' ? 'text-indigo-600' : 'text-slate-400'}`} />
              <span>Live Monitoring</span>
            </button>

            <button
              onClick={() => setActiveTab('attendance')}
              className={`flex-1 sm:flex-none flex items-center justify-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold transition ${
                activeTab === 'attendance'
                  ? 'bg-indigo-50 text-indigo-700 border border-indigo-200 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50 border border-transparent'
              }`}
            >
              <Activity className={`w-4 h-4 ${activeTab === 'attendance' ? 'text-indigo-600' : 'text-slate-400'}`} />
              <span>Riwayat & Rekapitulasi</span>
              <span className={`text-[11px] font-mono ${activeTab === 'attendance' ? 'text-indigo-600' : 'text-slate-400'}`}>
                ({logs.length})
              </span>
            </button>

            <button
              onClick={() => setActiveTab('management')}
              className={`flex-1 sm:flex-none flex items-center justify-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold transition ${
                activeTab === 'management'
                  ? 'bg-indigo-50 text-indigo-700 border border-indigo-200 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50 border border-transparent'
              }`}
            >
              <Layers className={`w-4 h-4 ${activeTab === 'management' ? 'text-indigo-600' : 'text-slate-400'}`} />
              <span>Manajemen & Sistem</span>
              <span className={`text-[11px] font-mono ${activeTab === 'management' ? 'text-indigo-600' : 'text-slate-400'}`}>
                ({usersList.length})
              </span>
            </button>
          </div>

          <div className="hidden md:flex items-center gap-3 pr-2 text-xs text-slate-600">
            <span className="flex items-center gap-1.5 bg-slate-50 border border-slate-200 px-3 py-1.5 rounded-xl">
              <span className={`w-2 h-2 rounded-full ${wsConnected ? 'bg-emerald-500' : 'bg-rose-500'}`} />
              <span className="text-[11px] font-mono text-slate-600">{wsConnected ? 'Sinkronisasi Real-Time Aktif' : 'Menghubungkan Ulang...'}</span>
            </span>
          </div>
        </div>

        {/* TAB 1: LIVE MONITORING (DUAL CAMERA & REAL-TIME STREAM)  */}
        {/* ======================================================== */}
        {activeTab === 'monitoring' && (
          <div className="space-y-6 animate-in fade-in duration-150">
        {/* ======================================================== */}
        <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-sm">
          <div className="flex flex-col lg:flex-row items-start lg:items-center justify-between gap-5">
            
            {/* Sisi Kiri: Status & Informasi Detail Sesi */}
            <div className="space-y-2 flex-1">
              
              {/* Badge Status */}
              <div className="flex flex-wrap items-center gap-2">
                {activeCourse ? (
                  <>
                    <span className="bg-emerald-50 text-emerald-700 border border-emerald-200 text-[11px] font-semibold px-2.5 py-1 rounded-full flex items-center gap-1.5">
                      <span className="w-2 h-2 rounded-full bg-emerald-500" />
                      Sesi Perkuliahan Berlangsung
                    </span>
                    {isSimulation && (
                      <span className="bg-indigo-50 text-indigo-700 border border-indigo-200 text-[11px] font-medium px-2.5 py-0.5 rounded-full">
                        Mode Simulasi
                      </span>
                    )}
                  </>
                ) : (
                  <span className="bg-slate-100 text-slate-600 border border-slate-200 text-[11px] font-medium px-2.5 py-1 rounded-full flex items-center gap-1.5">
                    <span className="w-2 h-2 rounded-full bg-slate-400" />
                    Standby · Luar Jam Perkuliahan
                  </span>
                )}
                <span className="text-slate-500 text-xs">
                  {currentDayName}, {currentTime.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })} WIB
                </span>
              </div>

              {/* Judul Mata Kuliah / Status Standby */}
              {activeCourse ? (
                <div>
                  <h2 className="text-xl font-bold text-slate-900 tracking-tight">
                    {activeCourse.nama_mk} <span className="text-slate-500 font-mono text-base font-normal">({activeCourse.kode_mk})</span>
                  </h2>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2 text-xs">
                    <div className="bg-slate-50 border border-slate-200 px-3 py-2 rounded-xl">
                      <span className="text-slate-500 text-[10px] block uppercase font-medium">Dosen Pengampu</span>
                      <strong className="text-slate-800 font-medium truncate block">{activeCourse.dosen || '-'}</strong>
                    </div>
                    <div className="bg-slate-50 border border-slate-200 px-3 py-2 rounded-xl">
                      <span className="text-slate-500 text-[10px] block uppercase font-medium">Ruang Kelas</span>
                      <strong className="text-slate-800 font-medium truncate block">{activeCourse.ruang || '-'}</strong>
                    </div>
                    <div className="bg-slate-50 border border-slate-200 px-3 py-2 rounded-xl">
                      <span className="text-slate-500 text-[10px] block uppercase font-medium">Jam Perkuliahan</span>
                      <strong className="text-slate-800 font-mono block">
                        {(activeCourse.is_makeup_class && activeCourse.makeup_date === todayLocalStr && activeCourse.makeup_start)
                          ? `${activeCourse.makeup_start} - ${activeCourse.makeup_end} WIB (Pengganti)`
                          : `${activeCourse.jam_mulai} - ${activeCourse.jam_selesai} WIB`}
                      </strong>
                    </div>
                    <div className="bg-slate-50 border border-slate-200 px-3 py-2 rounded-xl">
                      <span className="text-slate-500 text-[10px] block uppercase font-medium">Toleransi Masuk</span>
                      <strong className="text-amber-700 font-semibold block">{activeCourse.toleransi_menit ?? 15} Menit</strong>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="space-y-1.5 py-1">
                  <h2 className="text-lg font-bold text-slate-900">
                    Tidak Ada Sesi Perkuliahan Berlangsung
                  </h2>
                  <p className="text-xs text-slate-600 max-w-2xl leading-relaxed">
                    Sistem dalam mode siaga otomatis mengikuti jadwal kuliah riil. Presensi mahasiswa yang melintas tetap terekam. Gunakan kontrol di kanan untuk mengaktifkan mode simulasi saat pengujian di luar jam kuliah.
                  </p>
                  
                  {/* Info Jadwal Kuliah Hari Ini */}
                  <div className="pt-2 flex flex-wrap items-center gap-2 text-xs">
                    <span className="text-slate-500 text-[11px] font-medium">Jadwal Kuliah Hari Ini ({currentDayName}):</span>
                    {todayCourses.length > 0 ? (
                      todayCourses.map(c => (
                        <span key={c.id} className="bg-slate-50 border border-slate-200 px-2 py-0.5 rounded text-[11px] text-slate-700 font-mono">
                          {c.kode_mk}: {c.jam_mulai}-{c.jam_selesai}
                        </span>
                      ))
                    ) : (
                      <span className="text-slate-500 text-[11px] italic">Tidak ada jadwal kuliah terdaftar hari ini.</span>
                    )}
                  </div>
                </div>
              )}

            </div>

            {/* Sisi Kanan: Kontrol Sesi & Dropdown Mode Simulasi */}
            <div className="bg-slate-50 border border-slate-200 p-3.5 rounded-xl space-y-2.5 w-full lg:w-80">
              <div className="flex items-center justify-between">
                <label className="text-[10px] font-semibold uppercase tracking-wider text-slate-600">
                  Mode Sesi & Pengujian
                </label>
                <span className="text-[10px] text-slate-500 font-mono">
                  {selectedCourseId === 0 ? 'Waktu Nyata' : 'Override Aktif'}
                </span>
              </div>

              <select
                value={selectedCourseId}
                onChange={e => handleCourseChange(Number(e.target.value))}
                className="w-full bg-white border border-slate-300 px-3 py-2 rounded-lg text-xs font-medium text-slate-900 focus:outline-none focus:border-indigo-600"
              >
                <option value={0}>
                  Mode Otomatis (Sesuai Jam Riil)
                </option>
                {courses.map(c => (
                  <option key={c.id} value={c.id}>
                    Simulasi: {c.kode_mk} - {c.nama_mk} ({c.ruang})
                  </option>
                ))}
              </select>

              <div className="flex items-center gap-2 pt-0.5">
                <button
                  type="button"
                  onClick={openEditCourseModal}
                  className="flex-1 flex items-center justify-center gap-1.5 bg-white hover:bg-slate-100 text-slate-700 border border-slate-300 font-medium py-1.5 px-2.5 rounded-lg text-xs transition shadow-sm"
                  title="Edit data dosen, jam, ruang, dan toleransi"
                >
                  <Edit3 className="w-3.5 h-3.5 text-slate-500" />
                  <span>Edit Jadwal</span>
                </button>
                <button
                  type="button"
                  onClick={openAddCourseModal}
                  className="flex items-center justify-center gap-1 bg-white hover:bg-slate-100 text-slate-700 border border-slate-300 font-medium py-1.5 px-2.5 rounded-lg text-xs transition shadow-sm"
                  title="Tambah mata kuliah baru"
                >
                  <PlusCircle className="w-3.5 h-3.5 text-indigo-600" />
                  <span>Matkul</span>
                </button>
              </div>
            </div>

          </div>
        </div>


        {/* ======================================================== */}
        {/* STATS METRICS (5 CARDS FLAT MINIMALIST)                  */}
        {/* ======================================================== */}
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-3.5">
          
          <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-sm">
            <div className="flex justify-between items-start">
              <div>
                <p className="text-slate-500 text-[11px] font-medium">Mahasiswa Terdaftar</p>
                <h3 className="text-2xl font-bold text-slate-900 mt-1">{stats.total_users}</h3>
              </div>
              <div className="p-2 bg-slate-100 text-slate-600 rounded-lg border border-slate-200">
                <Users className="w-4 h-4" />
              </div>
            </div>
            <p className="text-[10px] text-slate-500 mt-2">Dalam Basis Data</p>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-sm">
            <div className="flex justify-between items-start">
              <div>
                <p className="text-slate-500 text-[11px] font-medium">Presensi Hari Ini</p>
                <h3 className="text-2xl font-bold text-slate-900 mt-1">{stats.total_today}</h3>
              </div>
              <div className="p-2 bg-indigo-50 text-indigo-600 rounded-lg border border-indigo-200">
                <CheckCircle2 className="w-4 h-4" />
              </div>
            </div>
            <p className="text-[10px] text-slate-500 mt-2">Total Rekaman Melintas</p>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-sm">
            <div className="flex justify-between items-start">
              <div>
                <p className="text-slate-500 text-[11px] font-medium">Tepat Waktu</p>
                <h3 className="text-2xl font-bold text-emerald-700 mt-1">{stats.total_tepat_waktu || 0}</h3>
              </div>
              <div className="p-2 bg-emerald-50 text-emerald-700 rounded-lg border border-emerald-200">
                <UserCheck className="w-4 h-4" />
              </div>
            </div>
            <p className="text-[10px] text-slate-500 mt-2">Sebelum Batas Toleransi</p>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-sm">
            <div className="flex justify-between items-start">
              <div>
                <p className="text-slate-500 text-[11px] font-medium">Terlambat</p>
                <h3 className="text-2xl font-bold text-amber-700 mt-1">{stats.total_terlambat || 0}</h3>
              </div>
              <div className="p-2 bg-amber-50 text-amber-700 rounded-lg border border-amber-200">
                <AlertTriangle className="w-4 h-4" />
              </div>
            </div>
            <p className="text-[10px] text-slate-500 mt-2">Lewat Batas Toleransi</p>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-sm col-span-2 lg:col-span-1">
            <div className="flex justify-between items-start">
              <div>
                <p className="text-slate-500 text-[11px] font-medium">Keluar Kelas</p>
                <h3 className="text-2xl font-bold text-sky-700 mt-1">{stats.total_keluar}</h3>
              </div>
              <div className="p-2 bg-sky-50 text-sky-700 rounded-lg border border-sky-200">
                <ArrowUpRight className="w-4 h-4" />
              </div>
            </div>
            <p className="text-[10px] text-slate-500 mt-2">Terdeteksi Cam 2 (Egress)</p>
          </div>

        </div>


        {/* ======================================================== */}
        {/* MULTI-WEBCAM FEEDS: 2 KAMERA UTAMA (INGRESS & EGRESS)   */}
        {/* Kamera 3 (Enrollment) hanya aktif saat modal tambah     */}
        {/* ======================================================== */}
        <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-3.5 shadow-sm">
          <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
                <Camera className="w-4 h-4 text-indigo-600" />
                Live Monitoring Kamera Presensi
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Status kamera dideteksi otomatis. Jika kamera tidak muncul, coba Rescan atau sambungkan ulang webcam.
              </p>
            </div>
            <div className="flex items-center gap-2 flex-wrap">
              <span className={`text-[11px] font-mono px-2.5 py-1.5 rounded-lg border whitespace-nowrap ${
                (camerasStatus?.total_detected ?? 0) > 0
                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                  : 'bg-rose-50 text-rose-700 border-rose-200'
              }`}>
                {camerasStatus?.total_detected ?? '—'} Kamera Terdeteksi
              </span>
              <button
                onClick={handleSafeRescanCameras}
                disabled={isRescanningCam}
                className="flex items-center gap-1.5 bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 hover:border-slate-300 font-medium px-3 py-1.5 rounded-lg text-xs transition whitespace-nowrap shadow-sm disabled:opacity-50"
                title="Scan ulang hardware webcam yang terpasang"
              >
                <RefreshCw className={`w-3.5 h-3.5 text-slate-500 ${isRescanningCam ? 'animate-spin' : ''}`} />
                <span>Rescan Hardware</span>
              </button>
              <button
                onClick={handleSafeSwapCameras}
                disabled={isSwappingCam}
                className="flex items-center gap-1.5 bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 hover:border-slate-300 font-medium px-3 py-1.5 rounded-lg text-xs transition whitespace-nowrap shadow-sm disabled:opacity-50"
                title="Tukar posisi Kamera Masuk dan Kamera Keluar secara aman tanpa crash"
              >
                {isSwappingCam ? <RefreshCw className="w-3.5 h-3.5 text-slate-500 animate-spin" /> : <ArrowLeftRight className="w-3.5 h-3.5 text-slate-500" />}
                <span>Tukar Masuk & Keluar</span>
              </button>
              <button
                onClick={openCameraSettings}
                className="flex items-center gap-1.5 bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 hover:border-slate-300 font-medium px-3 py-1.5 rounded-lg text-xs transition whitespace-nowrap shadow-sm"
                title="Atur alokasi kamera untuk Registrasi, Masuk, dan Keluar"
              >
                <Sliders className="w-3.5 h-3.5 text-indigo-600" />
                <span>Setting Kamera</span>
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-1">
            
            {/* KAMERA 1: INGRESS */}
            {(() => {
              const camInfo = camerasStatus?.cameras?.ingress;
              const isActive = camInfo?.active ?? false;
              const isAvailable = camInfo?.available ?? false;
              return (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs px-0.5">
                    <span className={`font-semibold flex items-center gap-1.5 ${isActive ? 'text-emerald-700' : isAvailable ? 'text-amber-700' : 'text-slate-500'}`}>
                      <span className={`w-2 h-2 rounded-full ${isActive ? 'bg-emerald-500' : isAvailable ? 'bg-amber-500' : 'bg-slate-400'}`} />
                      Kamera 1: Ingress (Masuk)
                    </span>
                    <span className="text-[10px] text-slate-500 font-mono">
                      {isActive ? `Idx ${camInfo?.index} · LIVE` : isAvailable ? 'Connecting...' : 'Tidak Terdeteksi'}
                    </span>
                  </div>
                  <div className={`relative aspect-video bg-slate-950 rounded-xl overflow-hidden border ${isActive ? 'border-emerald-300' : 'border-slate-200'}`}>
                    <img
                      src={`${API_BASE}/api/video_feed?role=ingress&t=${streamKey}`}
                      alt="Kamera 1 Ingress"
                      className="w-full h-full object-cover"
                    />
                    <div className={`absolute top-2 left-2 bg-slate-950/85 border text-[9px] font-mono px-2 py-0.5 rounded font-semibold uppercase ${isActive ? 'text-emerald-300 border-emerald-400/40' : 'text-slate-300 border-slate-600/50'}`}>
                      CAM 1 - MASUK {!isAvailable && '· OFFLINE'}
                    </div>
                  </div>
                  <p className="text-[11px] text-slate-500">
                    {isAvailable ? 'Menghadap pintu luar untuk mencatat presensi mahasiswa masuk kelas.' : 'Webcam belum terpasang. Colokkan USB webcam ke laptop lalu klik Rescan.'}
                  </p>
                </div>
              );
            })()}

            {/* KAMERA 2: EGRESS */}
            {(() => {
              const camInfo = camerasStatus?.cameras?.egress;
              const isActive = camInfo?.active ?? false;
              const isAvailable = camInfo?.available ?? false;
              return (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs px-0.5">
                    <span className={`font-semibold flex items-center gap-1.5 ${isActive ? 'text-sky-700' : isAvailable ? 'text-amber-700' : 'text-slate-500'}`}>
                      <span className={`w-2 h-2 rounded-full ${isActive ? 'bg-sky-500' : isAvailable ? 'bg-amber-500' : 'bg-slate-400'}`} />
                      Kamera 2: Egress (Keluar)
                    </span>
                    <span className="text-[10px] text-slate-500 font-mono">
                      {isActive ? `Idx ${camInfo?.index} · LIVE` : isAvailable ? 'Connecting...' : 'Tidak Terdeteksi'}
                    </span>
                  </div>
                  <div className={`relative aspect-video bg-slate-950 rounded-xl overflow-hidden border ${isActive ? 'border-sky-300' : 'border-slate-200'}`}>
                    <img
                      src={`${API_BASE}/api/video_feed?role=egress&t=${streamKey}`}
                      alt="Kamera 2 Egress"
                      className="w-full h-full object-cover"
                    />
                    <div className={`absolute top-2 left-2 bg-slate-950/85 border text-[9px] font-mono px-2 py-0.5 rounded font-semibold uppercase ${isActive ? 'text-sky-300 border-sky-400/40' : 'text-slate-300 border-slate-600/50'}`}>
                      CAM 2 - KELUAR {!isAvailable && '· OFFLINE'}
                    </div>
                  </div>
                  <p className="text-[11px] text-slate-500">
                    {isAvailable ? 'Menghadap dari dalam kelas untuk mencatat waktu mahasiswa meninggalkan sesi.' : 'Webcam kedua belum terpasang. Colokkan USB webcam ke laptop lalu klik Rescan.'}
                  </p>
                </div>
              );
            })()}

          </div>

          {/* Info Kamera 3: Enrollment */}
          {(() => {
            const camInfo = camerasStatus?.cameras?.enrollment;
            const isActive = camInfo?.active ?? false;
            const isAvailable = camInfo?.available ?? false;
            return (
              <div className={`flex items-center gap-3 mt-1 p-3 border rounded-xl ${isActive ? 'bg-indigo-50 border-indigo-200' : 'bg-slate-50 border-slate-200'}`}>
                <div className={`p-1.5 rounded-lg border ${isActive ? 'bg-indigo-100 border-indigo-200' : 'bg-white border-slate-200'}`}>
                  <Camera className="w-3.5 h-3.5 text-indigo-600" />
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-xs font-medium text-slate-900">
                    Kamera 3: Registrasi Wajah
                    {isAvailable && <span className="ml-1.5 text-[10px] font-mono text-slate-500">(Idx {camInfo?.index})</span>}
                  </p>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    {isActive
                      ? 'Aktif — Sedang merekam biometrik wajah mahasiswa.'
                      : isAvailable
                        ? 'Standby — Kamera terdeteksi, otomatis aktif saat modal tambah mahasiswa dibuka.'
                        : 'Tidak terdeteksi — Pastikan kamera laptop tidak dipakai aplikasi lain (Zoom, Teams, dll).'}
                  </p>
                </div>
                <span className={`text-[10px] font-mono border px-2 py-0.5 rounded whitespace-nowrap ${
                  isActive
                    ? 'text-indigo-700 bg-indigo-100 border-indigo-200'
                    : isAvailable
                      ? 'text-amber-700 bg-amber-50 border-amber-200'
                      : 'text-slate-600 bg-white border-slate-200'
                }`}>
                  {isActive ? 'CAM 3 · AKTIF' : isAvailable ? 'CAM 3 · STANDBY' : 'CAM 3 · OFFLINE'}
                </span>
              </div>
            );
          })()}
        </div>

            {/* MINI TICKER: AKTIVITAS TERKINI (REAL-TIME STREAM FEEDBACK) */}
            <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-3 shadow-sm">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <span className="w-2 h-2 rounded-full bg-emerald-500" />
                  <h3 className="text-xs font-bold text-slate-900 uppercase tracking-wider flex items-center gap-2">
                    <span>Aktivitas Presensi Terkini</span>
                    <span className="text-[10px] font-normal text-slate-500 font-mono">({logs.slice(0, 5).length} teranyar)</span>
                  </h3>
                </div>
                <button 
                  onClick={() => setActiveTab('attendance')}
                  className="text-[11px] text-indigo-600 hover:text-indigo-700 font-medium flex items-center gap-1 transition"
                >
                  Buka Rekapitulasi Lengkap ({logs.length}) <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>

              {logs.length === 0 ? (
                <div className="text-center py-6 text-slate-500 text-xs bg-slate-50 border border-slate-200 rounded-xl">
                  Belum ada aktivitas presensi yang tercatat hari ini. Kedua kamera aktif bersiap mendeteksi crossing.
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
                  {logs.slice(0, 5).map((log, idx) => {
                    const isMasuk = log.direction === 'Masuk' || log.direction === 'in';
                    const isAbsen = log.direction === 'Absen';
                    return (
                      <div key={log.id || idx} className="bg-slate-50 border border-slate-200 p-2.5 rounded-xl space-y-1.5 transition hover:border-slate-300">
                        <div className="flex items-center justify-between text-[10px]">
                          <span className={`px-1.5 py-0.5 rounded font-medium flex items-center gap-0.5 ${
                            isMasuk
                              ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                              : isAbsen
                                ? 'bg-amber-50 text-amber-700 border border-amber-200'
                                : 'bg-sky-50 text-sky-700 border border-sky-200'
                          }`}>
                            {isMasuk ? <ArrowDownRight className="w-2.5 h-2.5" /> : isAbsen ? <Clock className="w-2.5 h-2.5" /> : <ArrowUpRight className="w-2.5 h-2.5" />}
                            {isMasuk ? 'Masuk' : isAbsen ? 'Absen' : 'Keluar'}
                          </span>
                          <span className="font-mono text-slate-500 text-[10px]">
                            {new Date(log.timestamp).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
                          </span>
                        </div>
                        <div className="font-semibold text-slate-900 text-xs truncate" title={log.name}>{log.name}</div>
                        <div className="flex items-center justify-between text-[10px] text-slate-500 pt-0.5">
                          <span className="font-mono text-indigo-700 font-medium">{log.nim_nip}</span>
                          <span className="font-mono text-emerald-700 font-semibold">{(log.confidence * 100).toFixed(0)}%</span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

          </div>
        )}

        {/* ======================================================== */}
        {/* TAB 2: RIWAYAT & REKAPITULASI PRESENSI                   */}
        {/* ======================================================== */}
        {activeTab === 'attendance' && (
          <div className="space-y-6 animate-in fade-in duration-150">
            
            {/* Header Rekapitulasi & Navigasi 4 Pilar Akademik */}
            <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-sm space-y-4">
              <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
                <div>
                  <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
                    <Activity className="w-5 h-5 text-indigo-600" />
                    Pusat Presensi & Tata Kelola Akademik Terpadu
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Mendukung audit durasi waktu, bukti snapshot foto melintas, BAP perkuliahan resmi, audit trail dosen, dan matriks kelayakan UAS (minimal 75%).
                  </p>
                </div>

                <div className="flex flex-wrap items-center justify-start md:justify-end gap-2 shrink-0">
                  <button
                    onClick={() => {
                      const c = (makeupCourseId ? courses.find(x => x.id === makeupCourseId) : null) || stats.active_course || courses[0];
                      if (c) {
                        setMakeupCourseId(c.id);
                        setMakeupDate(c.makeup_date || getLocalDateStr());
                        setMakeupStart(c.makeup_start || '08:00');
                        setMakeupEnd(c.makeup_end || '10:30');
                      }
                      setShowMakeupModal(true);
                    }}
                    className={`flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium border transition shadow-sm ${
                      stats.active_course?.is_makeup_class
                        ? 'bg-indigo-50 border-indigo-200 text-indigo-700 font-semibold'
                        : 'bg-white hover:bg-slate-50 border-slate-200 hover:border-slate-300 text-slate-700 hover:text-slate-900'
                    }`}
                    title="Jadwalkan atau kelola sesi Kuliah Pengganti (Make-up Class) darurat"
                  >
                    <Calendar className={`w-3.5 h-3.5 ${stats.active_course?.is_makeup_class ? 'text-indigo-600' : 'text-slate-500'}`} />
                    <span>{stats.active_course?.is_makeup_class ? 'Kuliah Pengganti Aktif' : 'Kuliah Pengganti'}</span>
                  </button>

                  <button
                    onClick={() => openManualAttendanceModal()}
                    className="flex items-center gap-1.5 bg-indigo-600 hover:bg-indigo-700 text-white font-semibold px-3 py-2 rounded-xl text-xs transition shadow-sm"
                    title="Input atau koreksi presensi manual oleh dosen (Sakit, Izin, Hadir, Alpa)"
                  >
                    <PlusCircle className="w-3.5 h-3.5" />
                    <span>Input Manual Dosen</span>
                  </button>

                  <button
                    onClick={openCloseSessionModal}
                    className="flex items-center gap-1.5 bg-white hover:bg-slate-50 border border-slate-200 hover:border-slate-300 text-slate-700 hover:text-slate-900 font-medium px-3 py-2 rounded-xl text-xs transition shadow-sm"
                    title="Tutup sesi kelas hari ini dan tandai Alpa otomatis bagi mahasiswa yang tidak melintas di kamera"
                  >
                    <Clock className="w-3.5 h-3.5 text-slate-500" />
                    <span>Tutup Sesi & Catat Alpa</span>
                  </button>
                </div>
              </div>

              {/* Sub-Navigasi 4 Pilar Akademik */}
              <div className="flex flex-wrap items-center gap-1.5 border-t border-slate-200 pt-3">
                <button
                  onClick={() => setAttendanceViewMode('log')}
                  className={`flex items-center gap-2 px-3.5 py-1.5 rounded-lg text-xs transition ${
                    attendanceViewMode === 'log'
                      ? 'bg-indigo-50 text-indigo-700 border border-indigo-200 shadow-sm font-semibold'
                      : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50 border border-transparent font-medium'
                  }`}
                >
                  <Activity className={`w-3.5 h-3.5 ${attendanceViewMode === 'log' ? 'text-indigo-600' : 'text-slate-400'}`} />
                  <span>Log Aktivitas Real-Time</span>
                  <span className={`font-mono text-[10px] px-1.5 py-0.2 rounded-full border ${
                    attendanceViewMode === 'log'
                      ? 'bg-white text-indigo-700 border-indigo-200'
                      : 'bg-slate-100 text-slate-600 border-slate-200'
                  }`}>
                    {filteredLogs.length}
                  </span>
                </button>

                <button
                  onClick={() => {
                    setAttendanceViewMode('matrix');
                    const cId = matrixCourseId || (selectedCourseId !== 0 ? selectedCourseId : (stats.active_course?.id || courses[0]?.id));
                    if (cId) fetchMatrixData(cId);
                  }}
                  className={`flex items-center gap-2 px-3.5 py-1.5 rounded-lg text-xs transition ${
                    attendanceViewMode === 'matrix'
                      ? 'bg-indigo-50 text-indigo-700 border border-indigo-200 shadow-sm font-semibold'
                      : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50 border border-transparent font-medium'
                  }`}
                >
                  <GraduationCap className={`w-3.5 h-3.5 ${attendanceViewMode === 'matrix' ? 'text-indigo-600' : 'text-slate-400'}`} />
                  <span>Matriks 16 Pertemuan & Kelayakan UAS</span>
                  <span className={`font-mono text-[10px] px-1.5 py-0.2 rounded-full border ${
                    attendanceViewMode === 'matrix'
                      ? 'bg-white text-indigo-700 border-indigo-200'
                      : 'bg-slate-100 text-slate-600 border-slate-200'
                  }`}>
                    16 Pertemuan
                  </span>
                </button>

                <button
                  onClick={() => {
                    setAttendanceViewMode('bap');
                    const cId = bapCourseId || matrixCourseId || (selectedCourseId !== 0 ? selectedCourseId : (stats.active_course?.id || courses[0]?.id));
                    const targetC = courses.find(c => c.id === cId);
                    const targetP = (matrixData?.course?.id === cId ? matrixData?.course?.pertemuan_aktif : null) || targetC?.pertemuan_aktif || 1;
                    if (cId) {
                      fetchBAP(cId, targetP);
                      fetchMatrixData(cId);
                    }
                  }}
                  className={`flex items-center gap-2 px-3.5 py-1.5 rounded-lg text-xs transition ${
                    attendanceViewMode === 'bap'
                      ? 'bg-indigo-50 text-indigo-700 border border-indigo-200 shadow-sm font-semibold'
                      : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50 border border-transparent font-medium'
                  }`}
                >
                  <FileText className={`w-3.5 h-3.5 ${attendanceViewMode === 'bap' ? 'text-indigo-600' : 'text-slate-400'}`} />
                  <span>Jurnal & Berita Acara (BAP)</span>
                </button>

                <button
                  onClick={() => {
                    setAttendanceViewMode('krs');
                    const cId = matrixCourseId || (selectedCourseId !== 0 ? selectedCourseId : (stats.active_course?.id || courses[0]?.id));
                    if (cId) fetchEnrollments(cId);
                  }}
                  className={`flex items-center gap-2 px-3.5 py-1.5 rounded-lg text-xs transition ${
                    attendanceViewMode === 'krs'
                      ? 'bg-indigo-50 text-indigo-700 border border-indigo-200 shadow-sm font-semibold'
                      : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50 border border-transparent font-medium'
                  }`}
                >
                  <Users className={`w-3.5 h-3.5 ${attendanceViewMode === 'krs' ? 'text-indigo-600' : 'text-slate-400'}`} />
                  <span>Peserta Kelas (KRS)</span>
                </button>
              </div>
            </div>

            {/* Banner Notifikasi Aksi Presensi */}
            {attendanceNotice && (
              <div className={`p-3 rounded-xl border text-xs flex items-center justify-between shadow-sm animate-in fade-in duration-150 ${
                attendanceNotice.type === 'success' 
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-800' 
                  : attendanceNotice.type === 'warning'
                    ? 'bg-amber-50 border-amber-200 text-amber-800'
                    : 'bg-rose-50 border-rose-200 text-rose-800'
              }`}>
                <span>{attendanceNotice.text}</span>
                <button onClick={() => setAttendanceNotice(null)} className="text-slate-500 hover:text-slate-900 ml-2 font-bold">×</button>
              </div>
            )}

            {/* ========================================================== */}
            {/* VIEW 1: LOG AKTIVITAS REAL-TIME DENGAN BUKTI SNAPSHOT FOTO */}
            {/* ========================================================== */}
            {attendanceViewMode === 'log' && (
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                
                {/* Kolom Kiri: Tabel Log */}
                <div className="lg:col-span-2 bg-white border border-slate-200 rounded-2xl p-5 space-y-4 shadow-sm">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div>
                      <h3 className="text-sm font-semibold text-slate-900">Log Aktivitas & Audit Visual Melintas</h3>
                      <p className="text-xs text-slate-500">Pencatatan real-time waktu melintas, durasi di kelas, bukti foto kamera, dan jejak audit dosen</p>
                    </div>

                    {/* Filter Bar */}
                    <div className="flex flex-wrap items-center gap-2">
                      <select 
                        value={dateFilterMode} 
                        onChange={e => setDateFilterMode(e.target.value)}
                        className="bg-white border border-slate-300 px-2.5 py-1.5 rounded-lg text-xs text-slate-800 focus:outline-none focus:border-indigo-600 font-medium"
                      >
                        <option value="all">Semua Riwayat</option>
                        <option value="today">Hari Ini Saja</option>
                        <option value="custom">Pilih Tanggal...</option>
                      </select>

                      {dateFilterMode === 'custom' && (
                        <input 
                          type="date" 
                          value={customDate}
                          onChange={e => setCustomDate(e.target.value)}
                          className="bg-white border border-indigo-400 px-2.5 py-1 rounded-lg text-xs text-slate-900 focus:outline-none focus:border-indigo-600"
                        />
                      )}

                      <div className="relative flex-1 sm:w-40">
                        <Search className="w-3.5 h-3.5 absolute left-3 top-2.5 text-slate-400" />
                        <input 
                          type="text" 
                          placeholder="Cari NIM/Nama..." 
                          value={searchTerm}
                          onChange={e => setSearchTerm(e.target.value)}
                          className="w-full bg-white border border-slate-300 pl-8 pr-3 py-1.5 rounded-lg text-xs text-slate-900 placeholder-slate-400 focus:outline-none focus:border-indigo-600"
                        />
                      </div>

                      <select 
                        value={statusFilter} 
                        onChange={e => setStatusFilter(e.target.value)}
                        className="bg-white border border-slate-300 px-2.5 py-1.5 rounded-lg text-xs text-slate-800 focus:outline-none focus:border-indigo-600"
                      >
                        <option value="ALL">Semua Status</option>
                        <option value="Tepat Waktu">Tepat Waktu</option>
                        <option value="Hadir">Hadir</option>
                        <option value="Terlambat">Terlambat</option>
                        <option value="Sakit">Sakit</option>
                        <option value="Izin">Izin</option>
                        <option value="Alpa">Alpa</option>
                        <option value="Selesai / Keluar">Selesai / Keluar</option>
                      </select>

                      <div className="flex items-center gap-1.5 ml-auto">
                        <button
                          onClick={exportToCSV}
                          className="flex items-center gap-1.5 bg-white hover:bg-slate-50 border border-slate-200 hover:border-slate-300 text-slate-700 hover:text-slate-900 font-medium px-2.5 py-1.5 rounded-lg text-xs transition shadow-sm"
                          title="Unduh log rekaman presensi ke format CSV yang kompatibel dengan Microsoft Excel"
                        >
                          <Download className="w-3.5 h-3.5 text-slate-500" />
                          <span>Export CSV</span>
                        </button>
                        <button
                          onClick={() => setShowResetAttendanceModal(true)}
                          className="flex items-center gap-1.5 bg-white hover:bg-rose-50 border border-slate-200 hover:border-rose-300 text-slate-600 hover:text-rose-700 font-medium px-2.5 py-1.5 rounded-lg text-xs transition shadow-sm"
                          title="Kosongkan seluruh riwayat presensi untuk memulai pengujian dari awal"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>Kosongkan</span>
                        </button>
                      </div>
                    </div>
                  </div>

                  {/* Tabel Log dengan Kolom Bukti Foto & Audit Trail */}
                  <div className="overflow-x-auto max-h-[500px] border border-slate-200 rounded-xl bg-white">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead className="bg-slate-50 sticky top-0 z-10">
                        <tr className="border-b border-slate-200 text-slate-600 text-[11px]">
                          <th className="py-2.5 px-3 font-semibold">Waktu</th>
                          <th className="py-2.5 px-2 font-semibold">P#</th>
                          <th className="py-2.5 px-3 font-semibold">NIM & Mahasiswa</th>
                          <th className="py-2.5 px-3 font-semibold">Mata Kuliah</th>
                          <th className="py-2.5 px-3 font-semibold">Arah</th>
                          <th className="py-2.5 px-3 font-semibold">Status</th>
                          <th className="py-2.5 px-3 font-semibold">Durasi</th>
                          <th className="py-2.5 px-3 font-semibold">Bukti Foto</th>
                          <th className="py-2.5 px-3 font-semibold">Keterangan / Audit</th>
                          <th className="py-2.5 px-3 font-semibold text-right">Aksi</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200">
                        {filteredLogs.length === 0 ? (
                          <tr>
                            <td colSpan="10" className="text-center py-12 text-slate-500">
                              Belum ada aktivitas presensi yang sesuai dengan pencarian / filter
                            </td>
                          </tr>
                        ) : (
                          filteredLogs.map((log) => (
                            <tr key={log.id} className="hover:bg-slate-50 transition">
                              <td className="py-2.5 px-3 text-slate-600 font-mono text-[11px] whitespace-nowrap">
                                {new Date(log.timestamp).toLocaleTimeString('id-ID')}
                              </td>
                              <td className="py-2.5 px-2">
                                <span className="px-1.5 py-0.5 rounded font-mono text-[10px] font-bold bg-indigo-50 text-indigo-700 border border-indigo-200">
                                  P#{log.pertemuan || 1}
                                </span>
                              </td>
                              <td className="py-2.5 px-3">
                                <div className="font-mono font-medium text-indigo-700">{log.nim_nip}</div>
                                <div className="font-semibold text-slate-900">{log.name}</div>
                              </td>
                              <td className="py-2.5 px-3 text-slate-600 truncate max-w-[110px]" title={log.course_name}>
                                {log.course_name || '-'}
                              </td>
                              <td className="py-2.5 px-3">
                                <span className={`px-2 py-0.5 rounded text-[10px] font-medium flex items-center gap-1 w-fit ${
                                  (log.direction === 'Masuk' || log.direction === 'in')
                                    ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                    : log.direction === 'Absen'
                                      ? 'bg-amber-50 text-amber-700 border border-amber-200'
                                      : 'bg-sky-50 text-sky-700 border border-sky-200'
                                }`}>
                                  {(log.direction === 'Masuk' || log.direction === 'in') ? <ArrowDownRight className="w-3 h-3" /> : log.direction === 'Absen' ? <Clock className="w-3 h-3" /> : <ArrowUpRight className="w-3 h-3" />}
                                  {(log.direction === 'Masuk' || log.direction === 'in') ? 'Masuk' : log.direction === 'Absen' ? 'Absen' : 'Keluar'}
                                </span>
                              </td>
                              <td className="py-2.5 px-3">
                                <span className={`px-2 py-0.5 rounded text-[10px] font-medium ${
                                  log.status_kehadiran === 'Tepat Waktu' || log.status_kehadiran === 'Hadir'
                                    ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                    : log.status_kehadiran === 'Terlambat'
                                      ? 'bg-amber-50 text-amber-700 border border-amber-200'
                                      : log.status_kehadiran === 'Sakit'
                                        ? 'bg-sky-50 text-sky-700 border border-sky-200'
                                        : log.status_kehadiran === 'Izin'
                                          ? 'bg-purple-50 text-purple-700 border border-purple-200'
                                          : log.status_kehadiran === 'Alpa'
                                            ? 'bg-rose-50 text-rose-700 border border-rose-200'
                                            : 'bg-slate-100 text-slate-700 border border-slate-200'
                                }`}>
                                  {log.status_kehadiran || 'Tepat Waktu'}
                                </span>
                              </td>
                              <td className="py-2.5 px-3 font-mono text-[11px]">
                                {log.durasi_menit && log.durasi_menit > 0 ? (
                                  <span className={`font-semibold ${log.durasi_menit >= 45 ? 'text-emerald-700' : 'text-amber-700'}`}>
                                    {log.durasi_menit}m
                                  </span>
                                ) : (log.direction === 'Masuk' || log.direction === 'in') ? (
                                  <span className="text-slate-500 italic text-[10px]">Aktif</span>
                                ) : (
                                  <span className="text-slate-400">-</span>
                                )}
                              </td>
                              {/* Kolom Bukti Foto Snapshot */}
                              <td className="py-2.5 px-3">
                                <button
                                  type="button"
                                  onClick={() => setSelectedSnapshotLog(log)}
                                  className="px-2.5 py-1 rounded-lg bg-white hover:bg-slate-50 border border-slate-200 hover:border-slate-300 text-slate-700 hover:text-slate-900 text-[11px] font-medium flex items-center gap-1.5 transition shadow-sm"
                                  title={log.snapshot_url ? "Buka bukti foto asli hasil tangkapan kamera saat melintas" : "Buka informasi verifikasi foto presensi"}
                                >
                                  <Camera className="w-3.5 h-3.5 text-slate-500" />
                                  <span>Lihat Foto</span>
                                  {log.snapshot_url ? (
                                    <span className="w-2 h-2 rounded-full bg-emerald-500 ml-0.5" title="Foto Asli Real-Time Tersedia" />
                                  ) : (
                                    <span className="text-[9px] text-slate-400 font-mono">(Arsip)</span>
                                  )}
                                </button>
                              </td>
                              {/* Kolom Keterangan & Audit Trail */}
                              <td className="py-2.5 px-3 text-[11px]">
                                {log.is_manual ? (
                                  <button
                                    type="button"
                                    onClick={() => openAuditModal(log)}
                                    className="text-indigo-600 hover:text-indigo-700 font-mono text-[10px] flex items-center gap-1 underline transition"
                                    title="Presensi ini diubah manual oleh dosen. Klik untuk melihat riwayat audit."
                                  >
                                    <ShieldCheck className="w-3 h-3 text-indigo-600" />
                                    <span>Manual Dosen</span>
                                  </button>
                                ) : (
                                  <span className="text-slate-500 truncate block max-w-[110px]" title={log.keterangan || 'Otomatis Kamera'}>
                                    {log.keterangan || 'Otomatis Kamera'}
                                  </span>
                                )}
                              </td>
                              <td className="py-2.5 px-3 text-right">
                                <div className="flex items-center justify-end gap-1">
                                  <button
                                    onClick={() => {
                                      const matchedCourse = courses.find(c => c.nama_mk === log.course_name);
                                      openManualAttendanceModal(log.nim_nip, log.status_kehadiran, log.pertemuan, matchedCourse?.id || null);
                                    }}
                                    className="p-1.5 text-slate-500 hover:text-indigo-600 hover:bg-indigo-50 rounded-lg transition"
                                    title="Koreksi presensi mahasiswa ini"
                                  >
                                    <Edit3 className="w-3.5 h-3.5" />
                                  </button>
                                  <button
                                    onClick={() => handleDeleteSingleLog(log.id)}
                                    disabled={deletingLogId === log.id}
                                    className="p-1.5 text-slate-500 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition"
                                    title={`Hapus rekaman presensi #${log.id}`}
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>

                </div>

                {/* Kolom Kanan: Chart & Kedisiplinan */}
                <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4 shadow-sm">
                  <div>
                    <h3 className="text-sm font-semibold text-slate-900">Distribusi Kehadiran Sesi</h3>
                    <p className="text-xs text-slate-500">Komparasi Tepat Waktu, Terlambat, Sakit, Izin, Alpa, dan Keluar</p>
                  </div>
                  
                  <div className="h-60">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={chartData} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                        <XAxis dataKey="name" stroke="#64748b" fontSize={11} tickLine={false} axisLine={false} />
                        <YAxis stroke="#64748b" fontSize={11} allowDecimals={false} tickLine={false} axisLine={false} />
                        <Tooltip 
                          contentStyle={{ backgroundColor: '#ffffff', borderColor: '#e2e8f0', color: '#0f172a', borderRadius: '8px', fontSize: '12px', boxShadow: '0 4px 6px -1px rgb(0 0 0 / 0.08)' }} 
                        />
                        <Bar dataKey="value" radius={[4, 4, 0, 0]}>
                          {chartData.map((entry, index) => (
                            <Cell key={`cell-${index}`} fill={entry.fill} />
                          ))}
                        </Bar>
                      </BarChart>
                    </ResponsiveContainer>
                  </div>

                  <div className="bg-slate-50 p-3 rounded-xl border border-slate-200 space-y-2 text-xs">
                    <div className="flex justify-between items-center text-slate-700">
                      <span className="text-slate-500">Tingkat Disiplin Mahasiswa:</span>
                      <span className="text-emerald-700 font-semibold font-mono">
                        {stats.total_masuk > 0 
                          ? `${((stats.total_tepat_waktu / stats.total_masuk) * 100).toFixed(1)}%` 
                          : '100%'}
                      </span>
                    </div>
                    <div className="flex justify-between items-center text-slate-500 text-[11px] pt-1 border-t border-slate-200">
                      <span>Mata Kuliah:</span>
                      <span className="text-slate-800 font-medium truncate max-w-[140px]">{stats.active_course?.nama_mk || 'Belum Ada Jadwal'}</span>
                    </div>
                    <div className="flex justify-between items-center text-slate-500 text-[11px] pt-1 border-t border-slate-200">
                      <span>Toleransi Keterlambatan:</span>
                      <span className="font-mono text-slate-700">{activeCourse?.toleransi_menit ?? 15} Menit dari Jam Mulai</span>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2 text-center text-xs">
                    <div className="bg-slate-50 border border-slate-200 p-2 rounded-xl">
                      <span className="text-slate-500 text-[10px] block">TOTAL MASUK</span>
                      <strong className="text-emerald-700 text-sm font-bold">{stats.total_masuk}</strong>
                    </div>
                    <div className="bg-slate-50 border border-slate-200 p-2 rounded-xl">
                      <span className="text-slate-500 text-[10px] block">TOTAL KELUAR</span>
                      <strong className="text-sky-700 text-sm font-bold">{stats.total_keluar}</strong>
                    </div>
                  </div>

                </div>

              </div>
            )}

            {/* ========================================================== */}
            {/* VIEW 2: MATRIKS 16 PERTEMUAN DENGAN EARLY WARNING SYSTEM  */}
            {/* ========================================================== */}
            {attendanceViewMode === 'matrix' && (
              <div className="space-y-4">
                
                {/* Early Warning Banner jika ada mahasiswa kritis */}
                {matrixData && matrixData.total_critical > 0 && (
                  <div className="bg-amber-50 border border-amber-200 rounded-2xl p-4 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 text-xs shadow-sm animate-in fade-in">
                    <div className="flex items-center gap-3">
                      <div className="w-9 h-9 rounded-xl bg-amber-100 border border-amber-200 flex items-center justify-center text-amber-700 shrink-0">
                        <AlertTriangle className="w-5 h-5" />
                      </div>
                      <div>
                        <strong className="text-amber-900 text-sm block">Peringatan Dini Batas Alpa (Early Warning System)</strong>
                        <p className="text-amber-800 mt-0.5">
                          Terdapat <strong className="text-slate-900 font-mono">{matrixData.total_critical} mahasiswa</strong> yang berada di ambang batas pencekalan UAS (sisa kuota alpa &le; 1 pertemuan atau dicekal).
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setMatrixCriticalFilter(!matrixCriticalFilter)}
                      className={`px-3.5 py-2 rounded-xl font-semibold text-xs transition shrink-0 ${
                        matrixCriticalFilter 
                          ? 'bg-amber-600 text-white shadow-sm' 
                          : 'bg-white text-amber-800 border border-amber-300 hover:bg-amber-100'
                      }`}
                    >
                      {matrixCriticalFilter ? 'Menampilkan Mahasiswa Kritis Saja' : 'Saring Mahasiswa Kritis / Dicekal'}
                    </button>
                  </div>
                )}

                {/* Bar Pengaturan Mata Kuliah, Stepper, BAP Cepat, dan Aksi */}
                <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-sm space-y-3">
                  <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
                    <div className="flex flex-wrap items-center gap-3">
                      <div>
                        <label className="block text-[10px] uppercase font-bold text-slate-500 mb-1">Mata Kuliah</label>
                        <select
                          value={matrixCourseId || (selectedCourseId !== 0 ? selectedCourseId : (stats.active_course?.id || courses[0]?.id || ''))}
                          onChange={(e) => {
                            const cid = parseInt(e.target.value);
                            setMatrixCourseId(cid);
                            fetchMatrixData(cid);
                          }}
                          className="bg-white border border-slate-300 text-slate-900 font-medium px-3 py-2 rounded-xl text-xs focus:outline-none focus:border-indigo-600"
                        >
                          {courses.map(c => (
                            <option key={c.id} value={c.id}>
                              {c.kode_mk} - {c.nama_mk} ({c.dosen})
                            </option>
                          ))}
                        </select>
                      </div>

                      {matrixData?.course && (
                        <div className="border-l border-slate-200 pl-3">
                          <label className="block text-[10px] uppercase font-bold text-slate-500 mb-1">Pertemuan Aktif (1-16)</label>
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => handleUpdateMeeting(matrixData.course.id, (matrixData.course.pertemuan_aktif || 1) - 1)}
                              disabled={(matrixData.course.pertemuan_aktif || 1) <= 1}
                              className="w-7 h-7 bg-white hover:bg-slate-50 disabled:opacity-40 border border-slate-300 rounded-lg text-slate-700 font-bold flex items-center justify-center text-xs transition"
                              title="Mundur ke pertemuan sebelumnya"
                            >
                              -
                            </button>
                            <span className="font-mono text-xs font-bold text-amber-800 px-3 py-1 bg-amber-50 border border-amber-200 rounded-lg">
                              Pertemuan #{matrixData.course.pertemuan_aktif || 1}
                            </span>
                            <button
                              type="button"
                              onClick={() => handleUpdateMeeting(matrixData.course.id, (matrixData.course.pertemuan_aktif || 1) + 1)}
                              disabled={(matrixData.course.pertemuan_aktif || 1) >= (matrixData.course.total_pertemuan || 16)}
                              className="w-7 h-7 bg-white hover:bg-slate-50 disabled:opacity-40 border border-slate-300 rounded-lg text-slate-700 font-bold flex items-center justify-center text-xs transition"
                              title="Maju ke pertemuan selanjutnya"
                            >
                              +
                            </button>
                          </div>
                        </div>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={handleBulkMarkAllPresent}
                        className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-xs font-semibold text-white shadow-sm transition"
                        title="Tandai semua mahasiswa hadir sekaligus pada pertemuan aktif ini"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>Tandai Hadir Semua (P#{matrixData?.course?.pertemuan_aktif || 1})</span>
                      </button>

                      <button
                        type="button"
                        onClick={handleResetMeetingAttendance}
                        className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white hover:bg-rose-50 border border-slate-200 hover:border-rose-300 text-xs font-medium text-slate-700 hover:text-rose-700 transition"
                        title="Hapus data presensi pertemuan ini saja tanpa menghapus pertemuan lain"
                      >
                        <RefreshCw className="w-3.5 h-3.5 text-slate-500" />
                        <span>Reset Sesi Ini</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => fetchMatrixData(matrixCourseId)}
                        disabled={isLoadingMatrix}
                        className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white hover:bg-slate-50 border border-slate-200 text-xs text-slate-700 hover:text-slate-900 transition"
                      >
                        <RefreshCw className={`w-3.5 h-3.5 ${isLoadingMatrix ? 'animate-spin' : ''}`} />
                        <span>Segarkan</span>
                      </button>
                    </div>
                  </div>

                  {/* Ringkasan BAP Sesi Berjalan */}
                  <div className="border-t border-slate-200 pt-3 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 text-xs">
                    <div className="flex items-center gap-2">
                      <FileText className="w-4 h-4 text-slate-500 shrink-0" />
                      <span className="text-slate-500 font-medium">Pokok Bahasan P#{matrixData?.course?.pertemuan_aktif || 1}:</span>
                      <strong className="text-slate-900 truncate max-w-lg">
                        {matrixData?.active_bap?.materi_pokok || "Materi Perkuliahan Belum Diinput"}
                      </strong>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setAttendanceViewMode('bap');
                        fetchBAP(matrixData?.course?.id, matrixData?.course?.pertemuan_aktif || 1);
                      }}
                      className="text-indigo-600 hover:text-indigo-700 font-medium text-[11px] flex items-center gap-1 shrink-0"
                    >
                      <Edit3 className="w-3 h-3" />
                      <span>Edit Jurnal Materi BAP</span>
                    </button>
                  </div>
                </div>

                {/* 4 Kartu Metrik Ringkasan Akademik */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                  <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-sm flex items-center gap-3">
                    <div className="w-10 h-10 rounded-xl bg-slate-100 border border-slate-200 flex items-center justify-center text-slate-600">
                      <Users className="w-4 h-4" />
                    </div>
                    <div>
                      <span className="text-[11px] text-slate-500 block font-medium">Total Mahasiswa Terdaftar</span>
                      <strong className="text-lg font-bold text-slate-900 font-mono">{matrixData?.total_students || 0} Mahasiswa</strong>
                    </div>
                  </div>

                  <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-sm flex items-center gap-3">
                    <div className="w-10 h-10 rounded-xl bg-emerald-50 border border-emerald-200 flex items-center justify-center text-emerald-700">
                      <CheckCircle2 className="w-4 h-4" />
                    </div>
                    <div>
                      <span className="text-[11px] text-slate-500 block font-medium">Memenuhi Syarat UAS (&ge;75%)</span>
                      <strong className="text-lg font-bold text-slate-900 font-mono flex items-center gap-1.5">
                        <span className="w-2 h-2 rounded-full bg-emerald-500" />
                        {matrixData?.total_eligible || 0} Mahasiswa
                      </strong>
                    </div>
                  </div>

                  <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-sm flex items-center gap-3">
                    <div className="w-10 h-10 rounded-xl bg-rose-50 border border-rose-200 flex items-center justify-center text-rose-700">
                      <AlertTriangle className="w-4 h-4" />
                    </div>
                    <div>
                      <span className="text-[11px] text-slate-500 block font-medium">Dicekal UAS (&lt;75%)</span>
                      <strong className="text-lg font-bold text-slate-900 font-mono flex items-center gap-1.5">
                        <span className="w-2 h-2 rounded-full bg-rose-500" />
                        {matrixData?.total_ineligible || 0} Mahasiswa
                      </strong>
                    </div>
                  </div>

                  <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-sm flex items-center gap-3">
                    <div className="w-10 h-10 rounded-xl bg-indigo-50 border border-indigo-200 flex items-center justify-center text-indigo-600">
                      <BookOpen className="w-4 h-4" />
                    </div>
                    <div>
                      <span className="text-[11px] text-slate-500 block font-medium">Pertemuan Berjalan</span>
                      <strong className="text-lg font-bold text-slate-900 font-mono">
                        P#{matrixData?.course?.pertemuan_aktif || 1} ({matrixData?.meetings_conducted || 1} Sesi)
                      </strong>
                    </div>
                  </div>
                </div>

                {/* Tabel Matriks 16 Pertemuan Presensi */}
                <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4 shadow-sm">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-200 pb-3">
                    <div>
                      <h3 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
                        <FileSpreadsheet className="w-4 h-4 text-emerald-600" />
                        Matriks Kehadiran Mahasiswa 16 Pertemuan
                      </h3>
                      <p className="text-xs text-slate-500">Status detail per pertemuan: [H] Hadir, [T] Terlambat, [S] Sakit, [I] Izin, [A] Alpa</p>
                    </div>

                    <div className="flex items-center gap-3 text-xs text-slate-600">
                      <span className="flex items-center gap-1"><span className="w-2.5 h-2.5 rounded bg-emerald-500 inline-block"></span> H/T: Hadir</span>
                      <span className="flex items-center gap-1"><span className="w-2.5 h-2.5 rounded bg-sky-500 inline-block"></span> S: Sakit</span>
                      <span className="flex items-center gap-1"><span className="w-2.5 h-2.5 rounded bg-purple-500 inline-block"></span> I: Izin</span>
                      <span className="flex items-center gap-1"><span className="w-2.5 h-2.5 rounded bg-rose-500 inline-block"></span> A: Alpa</span>
                    </div>
                  </div>

                  <div className="overflow-x-auto border border-slate-200 rounded-xl bg-white">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead className="bg-slate-50 text-slate-600 text-[11px] font-semibold sticky top-0">
                        <tr className="border-b border-slate-200 divide-x divide-slate-200">
                          <th className="py-2.5 px-2.5 text-center w-10">No</th>
                          <th className="py-2.5 px-3 min-w-[100px]">NIM</th>
                          <th className="py-2.5 px-3 min-w-[160px]">Nama Mahasiswa</th>
                          {Array.from({ length: matrixData?.course?.total_pertemuan || 16 }, (_, i) => (
                            <th 
                              key={`th-p-${i+1}`} 
                              className={`py-2 px-1.5 text-center min-w-[34px] font-mono ${
                                (i + 1) === (matrixData?.course?.pertemuan_aktif || 1)
                                  ? 'bg-amber-50 text-amber-800 font-bold border-b-2 border-amber-500'
                                  : ''
                              }`}
                              title={`Pertemuan ke-${i+1}`}
                            >
                              P{i + 1}
                            </th>
                          ))}
                          <th className="py-2.5 px-2 text-center text-emerald-700 min-w-[32px]" title="Total Hadir">H</th>
                          <th className="py-2.5 px-2 text-center text-sky-700 min-w-[32px]" title="Total Sakit">S</th>
                          <th className="py-2.5 px-2 text-center text-purple-700 min-w-[32px]" title="Total Izin">I</th>
                          <th className="py-2.5 px-2 text-center text-rose-700 min-w-[32px]" title="Total Alpa">A</th>
                          <th className="py-2.5 px-2 text-center min-w-[75px]" title="Sisa batas izin alpa yang diperbolehkan sebelum dicekal (maksimal 4x alpa)">Sisa Alpa</th>
                          <th className="py-2.5 px-3 text-center min-w-[80px]">Persen</th>
                          <th className="py-2.5 px-3 text-center min-w-[140px]">Status UAS</th>
                          <th className="py-2.5 px-3 text-center min-w-[70px]">Aksi</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200 font-sans">
                        {!matrixData || !matrixData.matrix || matrixData.matrix.length === 0 ? (
                          <tr>
                            <td colSpan={27} className="text-center py-12 text-slate-500">
                              {isLoadingMatrix ? 'Memuat data matriks perkuliahan...' : 'Belum ada data mahasiswa terdaftar pada KRS mata kuliah ini.'}
                            </td>
                          </tr>
                        ) : (() => {
                          const visibleRows = matrixData.matrix.filter(r => !matrixCriticalFilter || r.warning_level !== 'safe');
                          if (visibleRows.length === 0) {
                            return (
                              <tr>
                                <td colSpan={27} className="text-center py-12 text-slate-500">
                                  Tidak ada mahasiswa dalam status peringatan/kritis pada mata kuliah ini.
                                </td>
                              </tr>
                            );
                          }
                          return visibleRows.map((row, idx) => {
                            const totalP = matrixData.course?.total_pertemuan || 16;
                            return (
                              <tr key={row.nim} className={`hover:bg-slate-50 transition divide-x divide-slate-200 ${(row.warning_level === 'critical' || row.warning_level === 'barred') ? 'bg-rose-50/50' : row.warning_level === 'warning' ? 'bg-amber-50/50' : ''}`}>
                                <td className="py-2 px-2 text-center text-slate-500 font-mono text-[11px]">{idx + 1}</td>
                                <td className="py-2 px-3 font-mono font-medium text-indigo-700 whitespace-nowrap">{row.nim}</td>
                                <td className="py-2 px-3 font-semibold text-slate-900 whitespace-nowrap">{row.name}</td>
                                
                                {Array.from({ length: totalP }, (_, i) => {
                                  const pNum = i + 1;
                                  const st = row.meetings[pNum];
                                  const isActiveP = pNum === (matrixData.course?.pertemuan_aktif || 1);
                                  const isKeluarOnly = st && (st === 'Selesai / Keluar' || st === 'Hadir Penuh (Keluar Selesai)' || st.startsWith('Keluar'));
                                  return (
                                    <td 
                                      key={`p-${pNum}`} 
                                      className={`py-2 px-1 text-center font-mono ${isActiveP ? 'bg-amber-50/40' : ''}`}
                                    >
                                      {st === 'Tepat Waktu' || st === 'Hadir' || st === 'Masuk (Luar Sesi)' || isKeluarOnly ? (
                                        <span className="inline-block px-1.5 py-0.5 rounded text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200" title={st}>H</span>
                                      ) : st === 'Terlambat' ? (
                                        <span className="inline-block px-1.5 py-0.5 rounded text-[10px] font-bold bg-amber-50 text-amber-700 border border-amber-200" title="Terlambat">T</span>
                                      ) : st === 'Sakit' ? (
                                        <span className="inline-block px-1.5 py-0.5 rounded text-[10px] font-bold bg-sky-50 text-sky-700 border border-sky-200" title="Sakit (Surat Dokter)">S</span>
                                      ) : st === 'Izin' ? (
                                        <span className="inline-block px-1.5 py-0.5 rounded text-[10px] font-bold bg-purple-50 text-purple-700 border border-purple-200" title="Izin (Dispensasi)">I</span>
                                      ) : st === 'Alpa' ? (
                                        <span className="inline-block px-1.5 py-0.5 rounded text-[10px] font-bold bg-rose-50 text-rose-700 border border-rose-200" title="Alpa (Tidak Hadir)">A</span>
                                      ) : (
                                        <span className="text-slate-300 font-mono text-[11px]">-</span>
                                      )}
                                    </td>
                                  );
                                })}

                                <td className="py-2 px-2 text-center font-mono font-bold text-emerald-700 bg-emerald-50/50">{row.total_hadir}</td>
                                <td className="py-2 px-2 text-center font-mono font-bold text-sky-700 bg-sky-50/50">{row.total_sakit}</td>
                                <td className="py-2 px-2 text-center font-mono font-bold text-purple-700 bg-purple-50/50">{row.total_izin}</td>
                                <td className="py-2 px-2 text-center font-mono font-bold text-rose-700 bg-rose-50/50">{row.total_alpa}</td>

                                <td className="py-2 px-2 text-center whitespace-nowrap font-mono">
                                  <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                                    (row.sisa_kuota_alpa ?? 4) >= 3 
                                      ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                      : (row.sisa_kuota_alpa ?? 4) > 0
                                        ? 'bg-amber-50 text-amber-800 border border-amber-200'
                                        : 'bg-rose-50 text-rose-700 border border-rose-200 font-bold'
                                  }`}>
                                    {(row.sisa_kuota_alpa ?? 4) > 0 ? `${row.sisa_kuota_alpa ?? 4}x Sisa` : '0 (Habis)'}
                                  </span>
                                </td>

                                <td className="py-2 px-3 text-center whitespace-nowrap">
                                  <div className="flex flex-col items-center">
                                    <span className={`font-mono font-bold text-[11px] ${row.uas_eligible ? 'text-emerald-700' : 'text-rose-700'}`}>
                                      {row.attendance_percentage}%
                                    </span>
                                    <div className="w-12 bg-slate-200 rounded-full h-1.5 mt-0.5 overflow-hidden">
                                      <div 
                                        className={`h-full rounded-full ${row.uas_eligible ? 'bg-emerald-600' : 'bg-rose-600'}`} 
                                        style={{ width: `${Math.min(100, row.attendance_percentage)}%` }}
                                      />
                                    </div>
                                  </div>
                                </td>

                                <td className="py-2 px-3 text-center whitespace-nowrap">
                                  {row.uas_eligible ? (
                                    <span className="px-2.5 py-1 rounded-full text-[10px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200 inline-flex items-center gap-1">
                                      <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                                      <span>Memenuhi Syarat</span>
                                    </span>
                                  ) : (
                                    <span className="px-2.5 py-1 rounded-full text-[10px] font-semibold bg-rose-50 text-rose-700 border border-rose-200 inline-flex items-center gap-1">
                                      <AlertTriangle className="w-3 h-3 text-rose-600" />
                                      <span>Dicekal UAS</span>
                                    </span>
                                  )}
                                </td>

                                <td className="py-2 px-2 text-center">
                                  <button
                                    onClick={() => openManualAttendanceModal(row.nim)}
                                    className="px-2.5 py-1 rounded-lg bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 hover:text-slate-900 text-[11px] font-medium flex items-center gap-1 mx-auto transition"
                                    title={`Koreksi presensi ${row.name}`}
                                  >
                                    <Edit3 className="w-3 h-3" />
                                    <span>Edit</span>
                                  </button>
                                </td>
                              </tr>
                            );
                          });
                        })()}
                      </tbody>
                    </table>
                  </div>

                  <div className="flex flex-wrap items-center justify-between text-xs text-slate-600 pt-2 border-t border-slate-200">
                    <p>
                      <strong className="text-slate-800">Aturan Kelayakan UAS:</strong> Sesuai regulasi akademik, batas kehadiran minimal adalah <strong className="text-slate-900">75%</strong> dan maksimal <strong className="text-slate-900">4 kali Alpa</strong> dari 16 pertemuan untuk dapat mengikuti Ujian Akhir Semester.
                    </p>
                    <div className="flex items-center gap-2">
                      <button
                        onClick={exportMatrixToCSV}
                        className="text-indigo-600 hover:text-indigo-700 font-semibold flex items-center gap-1"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>Unduh Matriks Lengkap (.CSV)</span>
                      </button>
                    </div>
                  </div>

                </div>

              </div>
            )}

            {/* ========================================================== */}
            {/* VIEW 3: JURNAL & BERITA ACARA PERKULIAHAN (BAP)            */}
            {/* ========================================================== */}
            {attendanceViewMode === 'bap' && (
              <div className="space-y-5">
                <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-sm space-y-4">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-200 pb-3">
                    <div>
                      <h3 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
                        <FileText className="w-4 h-4 text-indigo-600" />
                        Jurnal Mengajar & Berita Acara Perkuliahan (BAP)
                      </h3>
                      <p className="text-xs text-slate-500">Dokumentasi resmi pokok bahasan materi, metode kelas, dan evaluasi perkuliahan per sesi</p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <select
                        value={bapCourseId || matrixCourseId || (selectedCourseId !== 0 ? selectedCourseId : (stats.active_course?.id || courses[0]?.id || ''))}
                        onChange={(e) => {
                          const cId = parseInt(e.target.value);
                          setBapCourseId(cId);
                          fetchBAP(cId, bapMeeting);
                          fetchMatrixData(cId);
                        }}
                        className="bg-white border border-slate-300 px-3 py-2 rounded-xl text-xs text-slate-900 font-medium focus:outline-none focus:border-indigo-600"
                      >
                        {courses.map(c => (
                          <option key={`bap-c-${c.id}`} value={c.id}>
                            {c.kode_mk} - {c.nama_mk} ({c.dosen})
                          </option>
                        ))}
                      </select>

                      <button
                        type="button"
                        onClick={() => {
                          const cId = bapCourseId || matrixCourseId || (selectedCourseId !== 0 ? selectedCourseId : (stats.active_course?.id || courses[0]?.id));
                          if (cId && matrixData?.course?.id !== cId) {
                            fetchMatrixData(cId);
                          }
                          setShowPrintBAPModal(true);
                        }}
                        className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white hover:bg-slate-50 border border-slate-300 text-xs font-medium text-slate-800 transition shadow-sm"
                      >
                        <Printer className="w-3.5 h-3.5 text-slate-600" />
                        <span>Cetak BAP Resmi (PDF/Print)</span>
                      </button>
                    </div>
                  </div>

                  {/* Form Input BAP */}
                  <form onSubmit={handleSaveBAP} className="space-y-4">
                    <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
                      <div>
                        <label className="block text-[11px] font-medium text-slate-600 uppercase mb-1">Pilih Pertemuan</label>
                        <select
                          value={bapMeeting}
                          onChange={(e) => {
                            const p = parseInt(e.target.value);
                            setBapMeeting(p);
                            const cId = bapCourseId || matrixCourseId || (selectedCourseId !== 0 ? selectedCourseId : (stats.active_course?.id || courses[0]?.id));
                            if (cId) fetchBAP(cId, p);
                          }}
                          className="w-full bg-white border border-slate-300 px-3 py-2 rounded-xl text-xs text-slate-900 focus:outline-none focus:border-indigo-600 font-mono"
                        >
                          {Array.from({ length: 16 }, (_, i) => (
                            <option key={`opt-bap-${i+1}`} value={i + 1}>
                              Pertemuan #{i + 1}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className="md:col-span-2">
                        <label className="block text-[11px] font-medium text-slate-600 uppercase mb-1">Pokok Bahasan / Judul Materi Kuliah</label>
                        <input
                          type="text"
                          required
                          placeholder="Contoh: Konvolusi Citra, Filter Gaussian, dan Morfologi Citra"
                          value={bapTopic}
                          onChange={e => setBapTopic(e.target.value)}
                          className="w-full bg-white border border-slate-300 px-3 py-2 rounded-xl text-xs text-slate-900 placeholder-slate-400 focus:outline-none focus:border-indigo-600"
                        />
                      </div>

                      <div>
                        <label className="block text-[11px] font-medium text-slate-600 uppercase mb-1">Metode Perkuliahan</label>
                        <select
                          value={bapMethod}
                          onChange={e => setBapMethod(e.target.value)}
                          className="w-full bg-white border border-slate-300 px-3 py-2 rounded-xl text-xs text-slate-900 focus:outline-none focus:border-indigo-600"
                        >
                          <option value="Teori Kelas">Teori Kelas</option>
                          <option value="Teori & Praktikum Lab">Teori & Praktikum Lab</option>
                          <option value="Praktikum Mandiri">Praktikum Mandiri</option>
                          <option value="Seminar & Presentasi">Seminar & Presentasi</option>
                          <option value="Ujian Tengah Semester (UTS)">Ujian Tengah Semester (UTS)</option>
                          <option value="Ujian Akhir Semester (UAS)">Ujian Akhir Semester (UAS)</option>
                        </select>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-[11px] font-medium text-slate-600 uppercase mb-1">Sub-Pokok Bahasan / Rincian Praktik</label>
                        <input
                          type="text"
                          placeholder="Contoh: Implementasi OpenCV cv2.filter2D pada citra grayscale"
                          value={bapSubTopic}
                          onChange={e => setBapSubTopic(e.target.value)}
                          className="w-full bg-white border border-slate-300 px-3 py-2 rounded-xl text-xs text-slate-900 placeholder-slate-400 focus:outline-none focus:border-indigo-600"
                        />
                      </div>

                      <div>
                        <label className="block text-[11px] font-medium text-slate-600 uppercase mb-1">Catatan Evaluasi / Keterangan Dosen</label>
                        <input
                          type="text"
                          placeholder="Contoh: Mahasiswa aktif mengikuti praktikum, seluruh tugas mandiri terkumpul"
                          value={bapNotes}
                          onChange={e => setBapNotes(e.target.value)}
                          className="w-full bg-white border border-slate-300 px-3 py-2 rounded-xl text-xs text-slate-900 placeholder-slate-400 focus:outline-none focus:border-indigo-600"
                        />
                      </div>
                    </div>

                    <div className="flex justify-end gap-2 pt-2 border-t border-slate-200">
                      <button
                        type="submit"
                        disabled={isSavingBAP}
                        className="bg-indigo-600 hover:bg-indigo-700 text-white font-semibold px-4 py-2 rounded-xl text-xs transition flex items-center gap-1.5 shadow-sm disabled:opacity-50"
                      >
                        {isSavingBAP ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
                        <span>Simpan BAP Pertemuan #{bapMeeting}</span>
                      </button>
                    </div>
                  </form>
                </div>

                {/* Info Card Format BAP */}
                <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-2 shadow-sm">
                  <h4 className="text-xs font-bold text-slate-900 flex items-center gap-2">
                    <ShieldCheck className="w-4 h-4 text-emerald-600" />
                    Standar Dokumen Mutu Akademik Berita Acara Perkuliahan
                  </h4>
                  <p className="text-xs text-slate-600 leading-relaxed">
                    Setiap Berita Acara yang disimpan otomatis disinkronkan dengan data absensi riil di kamera. Saat dicetak, sistem akan menghasilkan format baku Berita Acara Perkuliahan lengkap dengan KOP Program Studi, nama dosen pengampu, daftar kehadiran mahasiswa, dan kolom tanda tangan pengesahan.
                  </p>
                </div>
              </div>
            )}

            {/* ========================================================== */}
            {/* VIEW 4: MANAJEMEN PESERTA KELAS (KRS)                      */}
            {/* ========================================================== */}
            {attendanceViewMode === 'krs' && (
              <div className="space-y-4">
                <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-sm space-y-4">
                  
                  {/* Header & Pemilih Mata Kuliah untuk Roster KRS */}
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-200 pb-4">
                    <div>
                      <h3 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
                        <Users className="w-4 h-4 text-indigo-600" />
                        Pemetaan Roster Peserta Kelas (KRS)
                      </h3>
                      <p className="text-xs text-slate-500 mt-0.5">
                        Atur mahasiswa yang secara resmi mengontrak mata kuliah. Mahasiswa yang tidak mengontrak tidak akan dicatat presensinya saat melintas di kamera.
                      </p>
                    </div>

                    {/* Dropdown Pemilih Mata Kuliah */}
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="text-xs text-slate-600 font-medium">Pilih Mata Kuliah:</span>
                      <select
                        value={krsCourseId || (stats.active_course?.id || courses[0]?.id || '')}
                        onChange={(e) => {
                          const cId = parseInt(e.target.value);
                          setKrsCourseId(cId);
                          fetchEnrollments(cId);
                        }}
                        className="bg-white border border-slate-300 px-3 py-1.5 rounded-xl text-xs text-slate-900 font-medium focus:outline-none focus:border-indigo-600"
                      >
                        {courses.map(c => (
                          <option key={`krs-c-${c.id}`} value={c.id}>
                            {c.kode_mk} - {c.nama_mk} ({c.dosen})
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  {/* Ringkasan & Toolbar Aksi Roster */}
                  {(() => {
                    const activeKrsCourse = courses.find(c => c.id === (krsCourseId || stats.active_course?.id || courses[0]?.id));
                    const totalMahasiswa = usersList.filter(u => !u.role || u.role.toLowerCase() === 'mahasiswa').length;
                    return (
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-slate-50 border border-slate-200 p-3.5 rounded-xl text-xs">
                        <div>
                          <span className="text-slate-600">Roster untuk: </span>
                          <strong className="text-slate-900 font-semibold">{activeKrsCourse?.kode_mk} - {activeKrsCourse?.nama_mk}</strong>
                          <span className="text-slate-500"> • Dosen: </span>
                          <strong className="text-slate-800">{activeKrsCourse?.dosen || '-'}</strong>
                          <div className="text-[11px] text-slate-600 mt-0.5">
                            Status Terdaftar: <strong className="text-slate-900">{enrolledUserIds.length}</strong> dari <strong>{totalMahasiswa}</strong> Mahasiswa mengontrak mata kuliah ini.
                          </div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() => {
                              const allIds = usersList.filter(u => !u.role || u.role.toLowerCase() === 'mahasiswa').map(u => u.id);
                              setEnrolledUserIds(allIds);
                            }}
                            className="px-3 py-1.5 rounded-xl bg-white hover:bg-slate-50 border border-slate-300 text-xs text-slate-700 hover:text-slate-900 transition shadow-sm"
                          >
                            Pilih Semua
                          </button>
                          <button
                            type="button"
                            onClick={() => setEnrolledUserIds([])}
                            className="px-3 py-1.5 rounded-xl bg-white hover:bg-rose-50 border border-slate-300 hover:border-rose-300 text-xs text-slate-600 hover:text-rose-700 transition shadow-sm"
                          >
                            Kosongkan
                          </button>
                          <button
                            type="button"
                            onClick={handleSaveEnrollments}
                            disabled={isSavingEnrollments}
                            className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-semibold text-xs shadow-sm transition disabled:opacity-50"
                          >
                            {isSavingEnrollments ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
                            <span>Simpan Roster KRS ({enrolledUserIds.length})</span>
                          </button>
                        </div>
                      </div>
                    );
                  })()}

                  {/* Daftar Mahasiswa Checkbox Cards */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
                    {usersList
                      .filter(u => !u.role || u.role.toLowerCase() === 'mahasiswa')
                      .map((u) => {
                        const isEnrolled = enrolledUserIds.includes(u.id);
                        return (
                          <div
                            key={u.id}
                            onClick={() => {
                              if (isEnrolled) {
                                setEnrolledUserIds(enrolledUserIds.filter(id => id !== u.id));
                              } else {
                                setEnrolledUserIds([...enrolledUserIds, u.id]);
                              }
                            }}
                            className={`p-3.5 rounded-xl border cursor-pointer transition flex items-center justify-between ${
                              isEnrolled
                                ? 'bg-indigo-50/70 border-indigo-200 text-slate-900 shadow-sm'
                                : 'bg-white border-slate-200 text-slate-500 hover:border-slate-300 hover:bg-slate-50'
                            }`}
                          >
                            <div>
                              <div className={`font-mono text-xs font-semibold ${isEnrolled ? 'text-indigo-700' : 'text-slate-600'}`}>{u.nim_nip}</div>
                              <div className="font-semibold text-xs mt-0.5 text-slate-900">{u.name}</div>
                              <div className="text-[10px] text-slate-500">{u.prodi || 'S1 Teknik Komputer'}</div>
                              <div className="mt-1.5">
                                <span className={`text-[10px] px-2 py-0.5 rounded-md font-medium ${
                                  isEnrolled 
                                    ? 'bg-emerald-50 border border-emerald-200 text-emerald-700' 
                                    : 'bg-slate-100 border border-slate-200 text-slate-500'
                                }`}>
                                  {isEnrolled ? 'Mengontrak Mata Kuliah' : 'Tidak Mengontrak'}
                                </span>
                              </div>
                            </div>
                            <div className={`w-6 h-6 rounded-lg flex items-center justify-center text-xs font-bold transition shrink-0 ${
                              isEnrolled ? 'bg-indigo-600 border border-indigo-600 text-white shadow-sm' : 'border border-slate-300 bg-white text-transparent'
                            }`}>
                              <Check className="w-3.5 h-3.5" />
                            </div>
                          </div>
                        );
                      })}
                  </div>

                </div>
              </div>
            )}

          </div>
        )}

        {/* ======================================================== */}
        {/* TAB 3: MANAJEMEN AKADEMIK & SISTEM                       */}
        {/* ======================================================== */}
        {activeTab === 'management' && (
          <div className="space-y-6 animate-in fade-in duration-150">
            
            {/* Header Manajemen */}
            <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-sm flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
              <div>
                <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
                  <Layers className="w-5 h-5 text-indigo-600" />
                  Manajemen Data Akademik & Status Hardware
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Kelola data mahasiswa terdaftar, konfigurasi jadwal kuliah, dan pantau status multi-kamera & AI.
                </p>
              </div>

              <div className="flex items-center gap-2">
                <button
                  onClick={() => setShowAddModal(true)}
                  className="flex items-center gap-1.5 bg-indigo-600 hover:bg-indigo-700 text-white font-medium px-4 py-2 rounded-xl text-xs transition shadow-sm"
                >
                  <UserPlus className="w-4 h-4" />
                  <span>Tambah Mahasiswa</span>
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              
              {/* PANEL 1: DAFTAR MAHASISWA TERDAFTAR */}
              <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4 shadow-sm">
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
                      <Users className="w-4 h-4 text-slate-600" />
                      Data Mahasiswa Terdaftar ({usersList.length})
                    </h3>
                    <p className="text-xs text-slate-500">Tersimpan dalam database dan model pengenalan LBPH</p>
                  </div>
                  <button
                    onClick={fetchUsers}
                    className="p-1.5 rounded-lg bg-white hover:bg-slate-50 border border-slate-200 text-slate-600 hover:text-slate-900 transition"
                    title="Refresh Data Mahasiswa"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                  </button>
                </div>

                <div className="relative">
                  <Search className="w-3.5 h-3.5 absolute left-3 top-2.5 text-slate-400" />
                  <input
                    type="text"
                    placeholder="Cari berdasarkan NIM, Nama, atau Prodi..."
                    value={userSearchTerm}
                    onChange={e => setUserSearchTerm(e.target.value)}
                    className="w-full bg-white border border-slate-300 pl-8 pr-3 py-1.5 rounded-xl text-xs text-slate-900 placeholder-slate-400 focus:outline-none focus:border-indigo-600"
                  />
                </div>

                <div className="overflow-x-auto max-h-72 border border-slate-200 rounded-xl bg-white">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead className="bg-slate-50 sticky top-0">
                      <tr className="border-b border-slate-200 text-slate-600 text-[11px]">
                        <th className="py-2 px-3 font-semibold">NIM</th>
                        <th className="py-2 px-3 font-semibold">Nama</th>
                        <th className="py-2 px-3 font-semibold">Prodi</th>
                        <th className="py-2 px-3 font-semibold text-center">Aksi</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200">
                      {filteredUsers.length === 0 ? (
                        <tr>
                          <td colSpan="4" className="text-center py-8 text-slate-500">
                            Tidak ada data mahasiswa ditemukan
                          </td>
                        </tr>
                      ) : (
                        filteredUsers.map((u) => (
                          <tr key={u.id} className="hover:bg-slate-50 transition">
                            <td className="py-2 px-3 font-mono font-medium text-indigo-700">{u.nim_nip}</td>
                            <td className="py-2 px-3 font-semibold text-slate-900">{u.name}</td>
                            <td className="py-2 px-3 text-slate-600 text-[11px]">{u.prodi || 'S1 Teknik Komputer'}</td>
                            <td className="py-2 px-3 text-center">
                              <button
                                onClick={() => handleDeleteUser(u.nim_nip, u.name)}
                                className="bg-rose-50 hover:bg-rose-600 text-rose-700 hover:text-white border border-rose-200 px-2 py-0.5 rounded text-[10px] font-medium transition inline-flex items-center gap-1"
                                title="Hapus Mahasiswa & Dataset Wajah"
                              >
                                <Trash2 className="w-2.5 h-2.5" />
                                Hapus
                              </button>
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* PANEL 2: JADWAL PERKULIAHAN */}
              <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4 shadow-sm">
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
                      <BookOpen className="w-4 h-4 text-indigo-600" />
                      Jadwal Perkuliahan & Toleransi ({courses.length})
                    </h3>
                    <p className="text-xs text-slate-500">Pengaturan jam kuliah, toleransi, dan ruangan</p>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      onClick={openAddCourseModal}
                      className="flex items-center gap-1 bg-white hover:bg-slate-50 text-slate-700 border border-slate-300 font-medium py-1 px-2.5 rounded-lg text-xs transition shadow-sm"
                    >
                      <PlusCircle className="w-3.5 h-3.5 text-indigo-600" />
                      <span>Matkul</span>
                    </button>
                  </div>
                </div>

                <div className="overflow-x-auto max-h-72 border border-slate-200 rounded-xl bg-white">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead className="bg-slate-50 sticky top-0">
                      <tr className="border-b border-slate-200 text-slate-600 text-[11px]">
                        <th className="py-2 px-3 font-semibold">Mata Kuliah</th>
                        <th className="py-2 px-3 font-semibold">Jadwal</th>
                        <th className="py-2 px-3 font-semibold">Ruang</th>
                        <th className="py-2 px-3 font-semibold">Toleransi</th>
                        <th className="py-2 px-3 font-semibold text-center">Aksi</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200">
                      {courses.map((c) => (
                        <tr key={c.id} className="hover:bg-slate-50 transition">
                          <td className="py-2 px-3">
                            <div className="font-semibold text-slate-900">{c.nama_mk}</div>
                            <div className="text-[10px] text-slate-500 font-mono">{c.kode_mk} • {c.dosen}</div>
                          </td>
                          <td className="py-2 px-3 font-mono text-[11px] text-slate-700">
                            {c.hari}, {c.jam_mulai} - {c.jam_selesai}
                          </td>
                          <td className="py-2 px-3 text-slate-700 text-[11px]">{c.ruang}</td>
                          <td className="py-2 px-3 text-amber-700 font-semibold font-mono text-[11px]">{c.toleransi_menit ?? 15} mnt</td>
                          <td className="py-2 px-3 text-center">
                            <button
                              type="button"
                              onClick={() => openEditCourseModal(c)}
                              className="px-2 py-1 rounded bg-white hover:bg-slate-50 text-slate-700 hover:text-slate-900 border border-slate-300 text-[10px] font-medium inline-flex items-center gap-1 transition"
                              title={`Edit ${c.nama_mk}`}
                            >
                              <Edit3 className="w-2.5 h-2.5" />
                              Edit
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

            </div>

            {/* PANEL 3: DIAGNOSTIK HARDWARE & AI VISION */}
            <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4 shadow-sm">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                <div>
                  <h3 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
                    <Settings className="w-4 h-4 text-indigo-600" />
                    Status Diagnostik Hardware & Visi Komputer AI
                  </h3>
                  <p className="text-xs text-slate-500">Kesiapan komponen fisik dan arsitektur pengenalan wajah</p>
                </div>
                <button
                  type="button"
                  onClick={openCameraSettings}
                  className="self-start sm:self-auto flex items-center gap-1.5 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 font-semibold px-3 py-1.5 rounded-lg text-xs transition"
                >
                  <Sliders className="w-3.5 h-3.5" />
                  <span>Konfigurasi Kamera Hardware</span>
                </button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                
                {/* Status Cam Ingress */}
                <div className="bg-slate-50 border border-slate-200 p-3.5 rounded-xl space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-emerald-700 flex items-center gap-1.5">
                      <span className="w-2 h-2 rounded-full bg-emerald-500" />
                      Kamera 1: Ingress
                    </span>
                    <span className="text-[10px] font-mono text-slate-500">Node Masuk</span>
                  </div>
                  <p className="text-xs text-slate-700">
                    Index Fisik: <strong className="font-mono text-slate-900">{camerasStatus?.cameras?.ingress?.index ?? '0'}</strong>
                  </p>
                  <p className="text-[11px] text-slate-500">Algoritma: MediaPipe BlazeFace + Centroid Tracking Virtual Line</p>
                </div>

                {/* Status Cam Egress */}
                <div className="bg-slate-50 border border-slate-200 p-3.5 rounded-xl space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-sky-700 flex items-center gap-1.5">
                      <span className="w-2 h-2 rounded-full bg-sky-500" />
                      Kamera 2: Egress
                    </span>
                    <span className="text-[10px] font-mono text-slate-500">Node Keluar</span>
                  </div>
                  <p className="text-xs text-slate-700">
                    Index Fisik: <strong className="font-mono text-slate-900">{camerasStatus?.cameras?.egress?.index ?? '1'}</strong>
                  </p>
                  <p className="text-[11px] text-slate-500">Algoritma: Dual-Camera Validation (Mencegah log keluar mendahului masuk)</p>
                </div>

                {/* Status AI Engine */}
                <div className="bg-slate-50 border border-slate-200 p-3.5 rounded-xl space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-indigo-700 flex items-center gap-1.5">
                      <span className="w-2 h-2 rounded-full bg-indigo-600" />
                      AI Vision Engine
                    </span>
                    <span className="text-[10px] font-mono text-emerald-700 font-semibold">LBPH + AGC</span>
                  </div>
                  <p className="text-xs text-slate-700">
                    Sampel: <strong className="font-mono text-slate-900">Video 15s (25 Frame × 13 Aug = 325)</strong>
                  </p>
                  <p className="text-[11px] text-slate-500">Kompensasi Cahaya: Adaptive Gamma Correction (AGC) + Bilateral + CLAHE</p>
                </div>

              </div>
            </div>

          </div>
        )}


        {/* ======================================================== */}
        {/* MODAL 0: SETTING & ALOKASI HARDWARE KAMERA MANUAL        */}
        {/* ======================================================== */}
        {showCamSettings && (
          <div className="fixed inset-0 bg-slate-900/45 backdrop-blur-sm z-50 flex items-center justify-center p-4 overflow-y-auto">
            <div className="bg-white border border-slate-200 rounded-2xl max-w-3xl w-full p-6 space-y-5 shadow-xl animate-in zoom-in-95 duration-150 my-auto">
              
              {/* Header */}
              <div className="flex items-center justify-between border-b border-slate-200 pb-4">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-indigo-50 border border-indigo-200 flex items-center justify-center text-indigo-600">
                    <Sliders className="w-5 h-5" />
                  </div>
                  <div>
                    <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
                      Konfigurasi Perangkat Keras Webcam & Alokasi Peran
                    </h2>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Petakan kamera fisik USB / Laptop ke peran Registrasi, Masuk, dan Keluar secara terkoordinasi
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-[11px] font-mono px-2.5 py-1 rounded-full bg-slate-100 border border-slate-200 text-slate-700">
                    {detectedCameras?.total ?? '…'} Hardware Terdeteksi
                  </span>
                  <button 
                    onClick={() => setShowCamSettings(false)} 
                    className="text-slate-400 hover:text-slate-700 transition p-1.5 rounded-lg hover:bg-slate-100"
                    title="Tutup Jendela"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>
              </div>

              {/* Status Notice Toast / Alert */}
              {camSettingNotice && (
                <div className={`p-3 rounded-xl text-xs flex items-center justify-between shadow-sm animate-in fade-in ${
                  camSettingNotice.type === 'success' 
                    ? 'bg-emerald-50 border border-emerald-200 text-emerald-800' 
                    : 'bg-rose-50 border border-rose-200 text-rose-800'
                }`}>
                  <div className="flex items-center gap-2">
                    {camSettingNotice.type === 'success' ? <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" /> : <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />}
                    <span>{camSettingNotice.text}</span>
                  </div>
                  <button onClick={() => setCamSettingNotice(null)} className="text-slate-500 hover:text-slate-900 ml-2 text-sm">✕</button>
                </div>
              )}

              {/* Action Bar: Quick Swap & Rescan Hardware */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {/* Safe Quick Swap Card */}
                <div className="bg-indigo-50/60 border border-indigo-200 rounded-xl p-3.5 flex items-center justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-indigo-800">
                      <ArrowLeftRight className="w-3.5 h-3.5 text-indigo-600" />
                      <span>Tukar Posisi Masuk & Keluar</span>
                    </div>
                    <p className="text-[11px] text-slate-600 mt-0.5">
                      Ingress: <span className="font-mono font-semibold text-slate-900">Idx {selectedAssignments.ingress ?? '—'}</span> ⇄ Egress: <span className="font-mono font-semibold text-slate-900">Idx {selectedAssignments.egress ?? '—'}</span>
                    </p>
                  </div>
                  <button
                    disabled={isSwappingCam || isApplyingBatchCam}
                    onClick={handleSafeSwapCameras}
                    className="bg-white hover:bg-indigo-50 text-indigo-700 border border-indigo-200 font-semibold px-3 py-1.5 rounded-lg text-xs transition whitespace-nowrap disabled:opacity-50 flex items-center gap-1.5 shadow-sm"
                    title="Tukar posisi kamera Ingress dan Egress secara aman tanpa tabrakan driver"
                  >
                    {isSwappingCam ? <RefreshCw className="w-3 h-3 animate-spin" /> : null}
                    <span>Tukar Sekarang</span>
                  </button>
                </div>

                {/* Safe Rescan Card */}
                <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 flex items-center justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-800">
                      <RefreshCw className="w-3.5 h-3.5 text-slate-600" />
                      <span>Rescan Hardware Webcam</span>
                    </div>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      Pindai ulang perangkat webcam USB yang baru ditancapkan
                    </p>
                  </div>
                  <button
                    disabled={isRescanningCam || isApplyingBatchCam}
                    onClick={handleSafeRescanCameras}
                    className="bg-white hover:bg-slate-100 text-slate-700 border border-slate-300 font-semibold px-3 py-1.5 rounded-lg text-xs transition whitespace-nowrap disabled:opacity-50 flex items-center gap-1.5 shadow-sm"
                  >
                    {isRescanningCam ? <RefreshCw className="w-3 h-3 animate-spin" /> : null}
                    <span>Rescan Hardware</span>
                  </button>
                </div>
              </div>

              {/* Hardware Overview Strip */}
              <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 space-y-2">
                <span className="text-[10px] uppercase font-mono tracking-wider text-slate-500 font-semibold block">
                  Webcam Fisik Terdeteksi di Sistem ({detectedCameras?.total ?? 0}):
                </span>
                <div className="flex flex-wrap gap-2">
                  {detectedCameras?.detected?.length > 0 ? (
                    detectedCameras.detected.map(cam => {
                      const assignedRoles = [];
                      if (selectedAssignments.enrollment === cam.index) assignedRoles.push('Registrasi');
                      if (selectedAssignments.ingress === cam.index) assignedRoles.push('Ingress');
                      if (selectedAssignments.egress === cam.index) assignedRoles.push('Egress');
                      const isUsed = assignedRoles.length > 0;
                      return (
                        <div 
                          key={cam.index} 
                          className={`text-xs px-2.5 py-1 rounded-lg border flex items-center gap-2 ${
                            isUsed 
                              ? 'bg-white border-slate-300 text-slate-800 shadow-sm' 
                              : 'bg-slate-100 border-slate-200 text-slate-500'
                          }`}
                        >
                          <span className={`w-2 h-2 rounded-full ${isUsed ? 'bg-emerald-500' : 'bg-slate-400'}`} />
                          <span className="font-mono font-semibold text-slate-900">Index {cam.index}</span>
                          <span className="text-[10px] text-slate-500 font-mono">({cam.backend}{cam.fourcc ? ` · ${cam.fourcc}` : ''})</span>
                          {isUsed && (
                            <span className="text-[10px] font-semibold text-indigo-700 bg-indigo-50 border border-indigo-200 px-1.5 py-0.5 rounded">
                              {assignedRoles.join(' & ')}
                            </span>
                          )}
                        </div>
                      );
                    })
                  ) : (
                    <span className="text-xs text-slate-500 italic">Tidak ada webcam fisik terdeteksi. Silakan klik Rescan Hardware.</span>
                  )}
                </div>
              </div>

              {/* 3 Dedicated Role Configuration Cards */}
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-800">
                    Alokasi Peran Kamera (Pilih index untuk setiap peran):
                  </span>
                  <span className="text-[11px] text-slate-500">
                    Konfigurasi disimpan sementara dan diterapkan serentak saat tombol ditekan
                  </span>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  {[
                    {
                      role: 'enrollment',
                      title: 'Kamera Registrasi (Laptop)',
                      desc: 'Merekam 1 video terpandu (±15 detik, 5 fase gerak) lalu mengekstrak 25 frame terbaik untuk AI LBPH.',
                      icon: <Laptop className="w-4 h-4 text-indigo-600" />,
                      colorBorder: 'border-slate-200',
                      badge: 'Kamera 3 · Laptop'
                    },
                    {
                      role: 'ingress',
                      title: 'Kamera Ingress (Masuk)',
                      desc: 'Mencatat mahasiswa yang melangkah masuk ke ruang kelas.',
                      icon: <ArrowDownRight className="w-4 h-4 text-emerald-600" />,
                      colorBorder: 'border-slate-200',
                      badge: 'Kamera 1 · Ingress'
                    },
                    {
                      role: 'egress',
                      title: 'Kamera Egress (Keluar)',
                      desc: 'Mencatat mahasiswa yang melangkah keluar meninggalkan kelas.',
                      icon: <ArrowUpRight className="w-4 h-4 text-sky-600" />,
                      colorBorder: 'border-slate-200',
                      badge: 'Kamera 2 · Egress'
                    },
                  ].map(({ role, title, desc, icon, colorBorder, badge }) => {
                    const assignedIdx = selectedAssignments[role] ?? detectedCameras?.current_assignment?.[role] ?? -1;
                    return (
                      <div 
                        key={role} 
                        className={`bg-slate-50 border ${colorBorder} rounded-xl p-4 flex flex-col justify-between space-y-3 shadow-sm hover:border-slate-300 transition`}
                      >
                        <div className="space-y-1.5">
                          <div className="flex items-center justify-between">
                            <span className="text-[10px] font-mono uppercase px-2 py-0.5 rounded bg-white text-slate-700 border border-slate-200 font-medium">
                              {badge}
                            </span>
                            <div className="p-1.5 rounded-lg bg-white border border-slate-200">
                              {icon}
                            </div>
                          </div>
                          <h4 className="text-xs font-bold text-slate-900 pt-1">{title}</h4>
                          <p className="text-[11px] text-slate-500 leading-relaxed min-h-[32px]">{desc}</p>
                        </div>

                        <div className="space-y-1 pt-2 border-t border-slate-200">
                          <label className="text-[10px] font-medium text-slate-600 uppercase">Pilih Index Kamera:</label>
                          <select
                            value={assignedIdx}
                            onChange={(e) => {
                              const val = parseInt(e.target.value, 10);
                              setSelectedAssignments(prev => ({ ...prev, [role]: val }));
                            }}
                            className="w-full bg-white border border-slate-300 text-slate-900 text-xs px-3 py-2 rounded-lg focus:outline-none focus:border-indigo-600 font-mono"
                          >
                            <option value={-1}>— Nonaktif / Offline —</option>
                            {detectedCameras?.detected?.map(cam => (
                              <option key={cam.index} value={cam.index}>
                                Index {cam.index} ({cam.backend}){detectedCameras?.current_assignment?.[role] === cam.index ? ' (Aktif)' : ''}
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Conflict Warning Banner */}
              {cameraConflicts.length > 0 && (
                <div className="bg-amber-50 border border-amber-200 rounded-xl p-3 text-amber-800 text-xs flex items-start gap-2.5 animate-in fade-in">
                  <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                  <div>
                    <span className="font-semibold block text-amber-900">Peringatan Konflik Kamera Fisik:</span>
                    <ul className="list-disc list-inside text-[11px] text-amber-800 mt-0.5 space-y-0.5">
                      {cameraConflicts.map((c, idx) => (
                        <li key={idx}>{c}</li>
                      ))}
                    </ul>
                    <p className="text-[10px] text-amber-700 mt-1">
                      Webcam fisik tidak dapat diakses serentak oleh dua proses OpenCV. Mohon pilih index berbeda untuk masing-masing peran sebelum menerapkan.
                    </p>
                  </div>
                </div>
              )}

              {/* Footer with Single Batch Apply Button */}
              <div className="flex flex-col sm:flex-row items-center justify-between gap-3 pt-3 border-t border-slate-200 text-xs">
                <span className="text-[11px] text-slate-500 text-center sm:text-left flex items-center gap-1.5">
                  <Info className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                  <span>Sistem akan menghentikan dan merilis semua kamera secara aman terlebih dahulu sebelum menerapkan alokasi baru.</span>
                </span>

                <div className="flex items-center gap-2 w-full sm:w-auto justify-end">
                  <button
                    type="button"
                    onClick={() => setShowCamSettings(false)}
                    className="bg-white hover:bg-slate-50 text-slate-700 font-medium px-4 py-2 rounded-xl text-xs transition border border-slate-300"
                  >
                    Tutup
                  </button>

                  <button
                    type="button"
                    disabled={isApplyingBatchCam || cameraConflicts.length > 0}
                    onClick={handleBatchApplyCameras}
                    className="bg-indigo-600 hover:bg-indigo-700 text-white font-semibold px-5 py-2 rounded-xl text-xs transition disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-2 shadow-sm"
                  >
                    {isApplyingBatchCam ? (
                      <>
                        <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                        <span>Menerapkan Semua Kamera...</span>
                      </>
                    ) : (
                      <>
                        <Check className="w-4 h-4" />
                        <span>Terapkan Semua Konfigurasi</span>
                      </>
                    )}
                  </button>
                </div>
              </div>

            </div>
          </div>
        )}

        {/* ======================================================== */}
        {/* MODAL KONFIRMASI: KOSONGKAN SELURUH LOG PRESENSI */}
        {showResetAttendanceModal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/45 backdrop-blur-sm animate-fadeIn">
            <div className="bg-white border border-slate-200 rounded-2xl max-w-md w-full p-6 shadow-xl space-y-4">
              <div className="flex items-center gap-3">
                <div className="w-11 h-11 rounded-xl bg-rose-50 border border-rose-200 text-rose-600 flex items-center justify-center flex-shrink-0">
                  <AlertTriangle className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-slate-900">Kosongkan Seluruh Riwayat Presensi?</h3>
                  <p className="text-xs text-slate-500">Pengaturan Ulang Sesi Pengujian dari Awal</p>
                </div>
              </div>

              <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 space-y-2 text-xs text-slate-700">
                <p>
                  Tindakan ini akan menghapus <strong className="text-rose-700 font-mono">{logs.length} rekaman presensi</strong> yang tersimpan di database serta me-reset buffer deteksi kamera.
                </p>
                <div className="flex items-center gap-2 text-emerald-800 bg-emerald-50 p-2 rounded-lg border border-emerald-200">
                  <ShieldCheck className="w-4 h-4 text-emerald-600 flex-shrink-0" />
                  <span>Akun mahasiswa dan dataset biometrik wajah <strong>tetap aman dan tidak terhapus</strong>.</span>
                </div>
              </div>

              <div className="flex items-center justify-end gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => setShowResetAttendanceModal(false)}
                  disabled={isResettingAttendance}
                  className="px-4 py-2 bg-white hover:bg-slate-50 border border-slate-300 text-slate-700 rounded-xl text-xs font-semibold transition"
                >
                  Batal
                </button>
                <button
                  type="button"
                  onClick={handleResetAllAttendance}
                  disabled={isResettingAttendance}
                  className="px-4 py-2 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-xs font-semibold transition flex items-center gap-1.5 shadow-sm"
                >
                  {isResettingAttendance ? (
                    <>
                      <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                      <span>Menghapus...</span>
                    </>
                  ) : (
                    <>
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Ya, Kosongkan Semua Log</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* MODAL 1: TAMBAH MAHASISWA & REKAM VIDEO TERPANDU BIOMETRIK AI */}
        {/* ======================================================== */}
        {showAddModal && (
          <div className="fixed inset-0 bg-slate-900/45 backdrop-blur-sm z-50 flex items-center justify-center p-4 overflow-y-auto">
            <div className="bg-white border border-slate-200 rounded-2xl max-w-4xl w-full p-6 space-y-4 shadow-xl animate-in fade-in duration-150 my-auto">
              
              <div className="flex items-center justify-between border-b border-slate-200 pb-3">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-indigo-50 border border-indigo-200 flex items-center justify-center text-indigo-600">
                    <Video className="w-5 h-5" />
                  </div>
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-base font-bold text-slate-900">
                        Pendaftaran Mahasiswa & Biometrik AI
                      </h3>
                      <span className="bg-indigo-50 text-indigo-700 text-[10px] font-semibold font-mono px-2 py-0.5 rounded-full border border-indigo-200">
                        Video Terpandu 15 Detik · 25 Frame · 325 Sampel
                      </span>
                    </div>
                    <p className="text-xs text-slate-500 mt-0.5">
                      {enrolling 
                        ? "Rekam 1 video kontinu mengikuti aba-aba 5 fase gerakan; sistem otomatis mengekstrak hingga 25 frame paling tajam." 
                        : "Isi identitas mahasiswa, lalu rekam 1 video singkat (±15 detik) sesuai panduan gerakan wajah."}
                    </p>
                  </div>
                </div>
                <button 
                  type="button"
                  onClick={() => {
                    if (enrolling) handleCancelEnroll();
                    if (enrollPollRef.current) {
                      clearInterval(enrollPollRef.current);
                      enrollPollRef.current = null;
                    }
                    if (enrollAutoCloseRef.current) {
                      clearTimeout(enrollAutoCloseRef.current);
                      enrollAutoCloseRef.current = null;
                    }
                    if (enrollSuccess) {
                      setNewNim('');
                      setNewName('');
                    }
                    setEnrolling(false);
                    setEnrollSuccess(false);
                    setEnrollError('');
                    setShowAddModal(false);
                  }} 
                  className="text-slate-400 hover:text-slate-700 transition p-1.5 rounded-lg hover:bg-slate-100"
                  title="Tutup Jendela"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {/* Jika Sukses Ekstraksi Video Terpandu */}
              {enrollSuccess ? (
                <div className="bg-emerald-50 border border-emerald-200 rounded-2xl p-8 text-center space-y-4 animate-in zoom-in-95 duration-200">
                  <div className="w-16 h-16 bg-white text-emerald-600 rounded-full flex items-center justify-center mx-auto border border-emerald-200 shadow-sm">
                    <Check className="w-8 h-8" />
                  </div>
                  <div>
                    <h4 className="text-lg font-bold text-slate-900">Perekaman Video Terpandu & Training Berhasil!</h4>
                    <p className="text-xs text-slate-600 mt-1 max-w-lg mx-auto leading-relaxed">
                      Video registrasi mahasiswa <span className="font-semibold text-emerald-700">{newName} ({newNim})</span> selesai direkam dan diekstrak menjadi <strong className="text-slate-900">{enrollSamples} frame wajah terbaik</strong> (rata-rata Laplacian blur <strong className="text-emerald-700">{enrollStepInfo.avg_blur_score || '-'}</strong>) serta diaugmentasi menjadi <strong className="text-slate-900">{enrollSamples * 13} sampel terlatih LBPH</strong>. Model pengenal wajah telah diperbarui otomatis.
                    </p>
                    {enrollStepInfo.video_filename && (
                      <p className="text-[11px] font-mono text-slate-500 mt-2">
                        Arsip video tersimpan: {enrollStepInfo.video_filename}
                      </p>
                    )}
                  </div>
                  <div className="pt-2 flex justify-center">
                    <button
                      type="button"
                      onClick={() => {
                        if (enrollAutoCloseRef.current) {
                          clearTimeout(enrollAutoCloseRef.current);
                          enrollAutoCloseRef.current = null;
                        }
                        setEnrollSuccess(false);
                        setShowAddModal(false);
                        setNewNim('');
                        setNewName('');
                      }}
                      className="bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold px-6 py-2.5 rounded-xl transition shadow-sm flex items-center gap-2"
                    >
                      <Check className="w-4 h-4" />
                      Selesai & Tutup Jendela
                    </button>
                  </div>
                </div>
              ) : (
                <form onSubmit={handleEnrollWithFace}>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-5">

                  {/* KOLOM KIRI: Form Identitas + Timeline 5 Fase Video Terpandu */}
                  <div className="space-y-3">
                    <div className="grid grid-cols-2 gap-2.5">
                      <div>
                        <label className="block text-[11px] font-medium text-slate-600 uppercase mb-1">NIM Mahasiswa</label>
                        <input 
                          type="text" 
                          required 
                          disabled={enrolling}
                          placeholder="Contoh: 2203556"
                          value={newNim}
                          onChange={e => setNewNim(e.target.value)}
                          className="w-full bg-white border border-slate-300 px-3 py-2 rounded-xl text-xs text-slate-900 placeholder-slate-400 focus:outline-none focus:border-indigo-600 disabled:bg-slate-100 disabled:text-slate-500"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-medium text-slate-600 uppercase mb-1">Program Studi</label>
                        <input 
                          type="text" 
                          disabled={enrolling}
                          value={newProdi}
                          onChange={e => setNewProdi(e.target.value)}
                          className="w-full bg-white border border-slate-300 px-3 py-2 rounded-xl text-xs text-slate-900 focus:outline-none focus:border-indigo-600 disabled:bg-slate-100 disabled:text-slate-500"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block text-[11px] font-medium text-slate-600 uppercase mb-1">Nama Lengkap Mahasiswa</label>
                      <input 
                        type="text" 
                        required 
                        disabled={enrolling}
                        placeholder="Contoh: Ray Gavriel Buulolo"
                        value={newName}
                        onChange={e => setNewName(e.target.value)}
                        className="w-full bg-white border border-slate-300 px-3 py-2 rounded-xl text-xs text-slate-900 placeholder-slate-400 focus:outline-none focus:border-indigo-600 disabled:bg-slate-100 disabled:text-slate-500"
                      />
                    </div>

                    {enrollError && (
                      <div className="p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs flex items-start gap-2">
                        <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                        <span>{enrollError}</span>
                      </div>
                    )}

                    {/* Ringkasan Progres & 5 Fase Video Terpandu */}
                    <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 space-y-3">
                      <div className="flex items-center justify-between">
                        <span className="text-[11px] font-semibold text-slate-900 flex items-center gap-1.5">
                          <Video className="w-3.5 h-3.5 text-indigo-600" />
                          <span>Alur 5 Fase Video Terpandu:</span>
                        </span>
                        <span className="text-[11px] font-mono font-bold text-indigo-700">
                          {enrollStepInfo.status === 'processing'
                            ? 'Ekstraksi Frame...'
                            : enrollStepInfo.status === 'recording'
                              ? `${Number(enrollStepInfo.elapsed_seconds || 0).toFixed(1)}s / ${enrollStepInfo.total_seconds || 15}s`
                              : enrollStepInfo.status === 'preparing'
                                ? `Mulai ${enrollCountdown}s`
                                : 'Durasi ±15 Detik'}
                        </span>
                      </div>

                      {/* Progress Bar Kontinu */}
                      <div className="w-full bg-slate-200 h-2 rounded-full overflow-hidden">
                        <div 
                          className={`h-full transition-all duration-200 rounded-full ${
                            enrollStepInfo.status === 'processing'
                              ? 'bg-emerald-600 w-full'
                              : 'bg-indigo-600'
                          }`}
                          style={{
                            width: enrollStepInfo.status === 'processing'
                              ? '100%'
                              : `${Math.min(100, Math.round(((enrollStepInfo.elapsed_seconds || 0) / (enrollStepInfo.total_seconds || 15)) * 100))}%`
                          }}
                        />
                      </div>

                      {/* 5 Phase Cards Compact Grid */}
                      <div className="grid grid-cols-5 gap-1.5 pt-0.5">
                        {enrollVideoPhases.map((ph) => {
                          const isRecording = enrollStepInfo.status === 'recording';
                          const isProcessing = enrollStepInfo.status === 'processing';
                          const isDone = isProcessing || (isRecording && enrollStepInfo.current_phase > ph.phase);
                          const isCurrent = isRecording && enrollStepInfo.current_phase === ph.phase;
                          return (
                            <div
                              key={ph.phase}
                              title={`Fase ${ph.phase} (${ph.timeLabel}): ${ph.label} — ${ph.desc}`}
                              className={`p-1.5 rounded-lg border text-center transition-all ${
                                isDone
                                  ? 'bg-emerald-50 border-emerald-300 text-emerald-800'
                                  : isCurrent
                                    ? 'bg-indigo-50 border-indigo-500 ring-1 ring-indigo-500 text-indigo-900 font-semibold'
                                    : 'bg-white border-slate-200 text-slate-500'
                              }`}
                            >
                              <div className="text-xs font-mono font-bold leading-none">{ph.icon}</div>
                              <div className="text-[9px] font-mono mt-1 opacity-80">{ph.timeLabel}</div>
                              <div className="text-[9px] font-semibold truncate">{ph.label.split(' ')[0]}</div>
                            </div>
                          );
                        })}
                      </div>

                      {!enrolling ? (
                        <div className="p-2.5 rounded-lg bg-white border border-slate-200 text-slate-600 text-xs flex items-start gap-2.5">
                          <Camera className="w-4 h-4 text-indigo-600 shrink-0 mt-0.5" />
                          <div>
                            <p className="font-semibold text-slate-900 text-[11px]">Cukup 1 Video Mengalir (~15 Detik)</p>
                            <p className="text-[10px] text-slate-500 mt-0.5 leading-relaxed">
                              Tidak perlu berhenti di setiap pose. Ikuti aba-aba gerakan bertahap selama 15 detik, lalu sistem mengekstrak hingga 25 frame paling tajam per segmen untuk melatih AI.
                            </p>
                          </div>
                        </div>
                      ) : (
                        <div className="flex items-center justify-between text-[11px] text-slate-700 bg-white px-3 py-2 rounded-lg border border-slate-200 font-mono">
                          <span className="flex items-center gap-1.5">
                            <span className={`w-2 h-2 rounded-full ${enrollStepInfo.status === 'recording' ? 'bg-rose-600 animate-pulse' : 'bg-indigo-600'}`}></span>
                            <span>
                              {enrollStepInfo.status === 'processing'
                                ? 'Memilah frame tajam...'
                                : enrollStepInfo.status === 'preparing'
                                  ? `Persiapan (${enrollCountdown}s)`
                                  : `Fase ${enrollStepInfo.current_phase}/5 · ${enrollStepInfo.recorded_frames} frame`}
                            </span>
                          </span>
                          <span className="text-emerald-700 font-bold">
                            {enrollStepInfo.status === 'recording'
                              ? `Sisa ${enrollCountdown}s`
                              : enrollStepInfo.status === 'processing'
                                ? 'Training LBPH'
                                : 'Siap-siap'}
                          </span>
                        </div>
                      )}
                    </div>

                    {/* Teleprompter Panduan Gerakan Aktif (saat enrolling) */}
                    {enrolling && (
                      <div className="bg-indigo-50/70 border border-indigo-200 rounded-xl p-3 text-center space-y-1.5 shadow-sm">
                        <div>
                          <span className="text-[9px] text-indigo-700 font-mono font-semibold uppercase tracking-wider block">
                            {enrollStepInfo.status === 'processing'
                              ? 'TAHAP AKHIR · EKSTRAKSI VIDEO'
                              : enrollStepInfo.status === 'preparing'
                                ? `BERSIAP MULAI DALAM ${enrollCountdown} DETIK`
                                : `FASE ${enrollStepInfo.current_phase} DARI ${enrollStepInfo.total_phases}`}
                          </span>
                          <p className="text-xs font-bold text-slate-900 mt-0.5">{enrollStepInfo.prompt}</p>
                        </div>
                        <p className="text-[11px] text-slate-600">{enrollStepInfo.hint}</p>
                        <div className="pt-2 flex justify-center gap-2">
                          {enrollStepInfo.status === 'recording' && enrollStepInfo.recorded_frames >= 15 && (
                            <button 
                              type="button" 
                              onClick={handleFinishVideoNow}
                              className="bg-emerald-600 hover:bg-emerald-700 text-white font-medium text-xs px-3.5 py-1.5 rounded-lg transition shadow-sm flex items-center gap-1.5"
                            >
                              <Check className="w-3.5 h-3.5" />
                              Proses Video Sekarang
                            </button>
                          )}
                          <button 
                            type="button" 
                            onClick={handleCancelEnroll}
                            className="bg-white hover:bg-slate-50 text-slate-700 text-xs px-3 py-1.5 rounded-lg transition border border-slate-300"
                          >
                            Batal Perekaman
                          </button>
                        </div>
                      </div>
                    )}

                    {/* Tombol Aksi Form */}
                    <div className="flex flex-col gap-2 pt-2 border-t border-slate-200">
                      {!enrolling && (
                        <button 
                          type="button"
                          onClick={handleAddUserOnly}
                          className="w-full bg-white hover:bg-slate-50 text-slate-700 font-medium py-2 rounded-xl text-xs transition border border-slate-300"
                        >
                          Simpan Metadata Saja (Tanpa Wajah)
                        </button>
                      )}
                      <button 
                        type="submit"
                        disabled={enrolling}
                        className="w-full bg-indigo-600 hover:bg-indigo-700 text-white font-semibold py-2.5 rounded-xl text-xs transition disabled:opacity-60 flex items-center justify-center gap-2 shadow-sm"
                      >
                        {enrolling 
                          ? <><RefreshCw className="w-3.5 h-3.5 animate-spin" /><span>{enrollStepInfo.status === 'processing' ? 'Mengekstrak Frame & Melatih AI...' : 'Sedang Merekam Video Terpandu...'}</span></>
                          : <><Video className="w-4 h-4" /><span>Mulai Rekam Video Terpandu (15 Detik)</span></>}
                      </button>
                    </div>
                  </div>

                  {/* KOLOM KANAN: Live Preview Kamera Registrasi + Oval Face Reticle Guide */}
                  <div className="space-y-2">
                    <div className="flex items-center justify-between text-xs px-0.5">
                      <span className="font-semibold text-slate-800 flex items-center gap-1.5">
                        <span className={`w-2 h-2 rounded-full ${enrolling ? 'bg-rose-600 animate-pulse' : 'bg-indigo-600'}`} />
                        Kamera 3 — Registrasi Biometrik (Laptop)
                      </span>
                      <span className="text-[10px] text-slate-700 font-mono bg-slate-100 border border-slate-200 px-2 py-0.5 rounded flex items-center gap-1.5">
                        <span className={`w-1.5 h-1.5 rounded-full ${
                          enrollStepInfo.status === 'recording' ? 'bg-rose-600' : enrollStepInfo.status === 'processing' ? 'bg-indigo-600' : enrollStepInfo.status === 'preparing' ? 'bg-amber-500' : 'bg-emerald-500'
                        }`} />
                        {enrollStepInfo.status === 'processing'
                          ? 'MEMPROSES FRAME'
                          : enrollStepInfo.status === 'recording'
                            ? `REC VIDEO (${Number(enrollStepInfo.elapsed_seconds || 0).toFixed(1)}s/15s)`
                            : enrollStepInfo.status === 'preparing'
                              ? `BERSIAP (${enrollCountdown}s)`
                              : 'LIVE PREVIEW'}
                      </span>
                    </div>

                    <div className="relative aspect-[4/3] bg-slate-950 rounded-xl overflow-hidden border border-slate-300 shadow-inner">
                      <img 
                        src={`${API_BASE}/api/video_feed?role=${enrolling ? enrollCameraUsed : 'enrollment'}&t=${streamKey}`}
                        alt="Kamera Registrasi"
                        className="w-full h-full object-cover"
                      />

                      {/* Overlay Oval Face Reticle Guide */}
                      <div className="absolute inset-0 pointer-events-none flex items-center justify-center">
                        <svg className="w-full h-full" viewBox="0 0 400 300" fill="none">
                          <ellipse 
                            cx="200" 
                            cy="145" 
                            rx="85" 
                            ry="110" 
                            className={`transition-colors duration-200 ${
                              enrolling && enrollStepInfo.pose_valid && enrollStepInfo.sharp_valid
                                ? 'stroke-emerald-400/80 stroke-2'
                                : enrolling && (!enrollStepInfo.pose_valid || !enrollStepInfo.sharp_valid)
                                  ? 'stroke-amber-400/80 stroke-2'
                                  : 'stroke-white/50 stroke-1'
                            }`}
                            strokeDasharray="6 4"
                          />
                          <path d="M 170 30 L 170 45 M 230 30 L 230 45" stroke="currentColor" className="text-white/40" strokeWidth="2" />
                          <path d="M 100 145 L 115 145 M 285 145 L 300 145" stroke="currentColor" className="text-white/40" strokeWidth="2" />
                          <circle cx="200" cy="145" r="2" fill="white" fillOpacity="0.4" />
                        </svg>
                      </div>

                      {/* Top Overlay Badge */}
                      <div className="absolute top-2 left-2 bg-slate-950/85 text-white border border-white/15 text-[9px] font-mono px-2 py-0.5 rounded font-semibold uppercase flex items-center gap-1.5">
                        <span className={`w-1.5 h-1.5 rounded-full ${enrolling ? 'bg-rose-500 animate-pulse' : 'bg-indigo-400'}`} />
                        VIDEO TERPANDU · {enrolling ? `FASE ${enrollStepInfo.current_phase}/5` : 'STANDBY'}
                      </div>

                      {/* Live Feedback & Quality Status Bar saat Enrolling */}
                      {enrolling && (
                        <div className="absolute bottom-2 inset-x-2 flex flex-col gap-1 pointer-events-none">
                          <div className="flex items-center justify-between gap-1.5">
                            <span className={`px-2 py-1 rounded-md text-[10px] font-medium border flex items-center gap-1 shadow-md ${
                              enrollStepInfo.pose_valid && enrollStepInfo.sharp_valid
                                ? 'bg-emerald-950/90 text-emerald-200 border-emerald-500/50'
                                : !enrollStepInfo.sharp_valid
                                  ? 'bg-rose-950/90 text-rose-200 border-rose-500/50'
                                  : 'bg-amber-950/90 text-amber-200 border-amber-500/50'
                            }`}>
                              {enrollStepInfo.pose_valid && enrollStepInfo.sharp_valid ? (
                                <CheckCircle2 className="w-3 h-3 text-emerald-400 shrink-0" />
                              ) : (
                                <AlertCircle className="w-3 h-3 text-amber-400 shrink-0" />
                              )}
                              <span className="truncate">{enrollStepInfo.feedback_msg || 'Posisikan wajah di dalam frame'}</span>
                            </span>

                            <div className="flex items-center gap-1 shrink-0">
                              <span className={`px-1.5 py-0.5 rounded text-[9px] font-mono border ${
                                enrollStepInfo.sharp_valid 
                                  ? 'bg-emerald-950/90 text-emerald-200 border-emerald-700' 
                                  : 'bg-rose-950/90 text-rose-200 border-rose-700'
                              }`}>
                                Blur: {enrollStepInfo.blur_score || 0}
                              </span>
                              <span className={`px-1.5 py-0.5 rounded text-[9px] font-mono border ${
                                enrollStepInfo.pose_valid 
                                  ? 'bg-emerald-950/90 text-emerald-200 border-emerald-700' 
                                  : 'bg-amber-950/90 text-amber-200 border-amber-700'
                              }`}>
                                {enrollStepInfo.pose_valid ? 'Wajah OK' : 'Posisi'}
                              </span>
                            </div>
                          </div>
                        </div>
                      )}

                      {/* Petunjuk Awal saat belum enrolling */}
                      {!enrolling && (
                        <div className="absolute inset-0 flex items-end pb-3 justify-center pointer-events-none">
                          <div className="bg-slate-950/85 border border-white/15 px-3.5 py-1.5 rounded-lg text-center shadow-lg">
                            <p className="text-[11px] text-white font-medium">Posisikan wajah di dalam garis oval reticle</p>
                            <p className="text-[10px] text-slate-300">Gerakkan kepala perlahan saat fase berjalan (hindari gerak terlalu cepat)</p>
                          </div>
                        </div>
                      )}
                    </div>

                    <div className="bg-slate-50 border border-slate-200 rounded-xl p-2.5 text-[11px] text-slate-600 space-y-1">
                      <div className="flex items-center gap-1.5 text-slate-800 font-semibold text-[10px]">
                        <ShieldCheck className="w-3.5 h-3.5 text-indigo-600" />
                        <span>Ekstraksi Frame Otomatis & Kualitas Dataset:</span>
                      </div>
                      <p className="text-[10px] leading-relaxed text-slate-500">
                        Video direkam selama ±15 detik mengikuti 5 fase gerak, lalu diseleksi otomatis dengan filter Laplacian Blur untuk mengekstrak 25 frame paling tajam (×13 augmentasi multi-skala = 325 citra wajah terlatih LBPH).
                      </p>
                    </div>
                  </div>

                </div>
                </form>
              )}

            </div>
          </div>
        )}

        {/* ======================================================== */}
        {/* MODAL 2: KELOLA & HAPUS DATA MAHASISWA                    */}
        {/* ======================================================== */}
        {showManageModal && (
          <div className="fixed inset-0 bg-slate-900/45 backdrop-blur-sm z-50 flex items-center justify-center p-4 overflow-y-auto">
            <div className="bg-white border border-slate-200 rounded-2xl max-w-3xl w-full p-6 space-y-4 shadow-xl animate-in fade-in duration-150 my-auto">
              
              <div className="flex items-center justify-between border-b border-slate-200 pb-3">
                <div>
                  <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
                    <Users className="w-4 h-4 text-indigo-600" />
                    Kelola Data Mahasiswa Terdaftar
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Data mahasiswa terdaftar pada basis data dan model AI Face Recognition
                  </p>
                </div>
                <button onClick={() => setShowManageModal(false)} className="text-slate-400 hover:text-slate-700 p-1 rounded-lg hover:bg-slate-100 transition">
                  <X className="w-5 h-5" />
                </button>
              </div>

              {/* Pencarian Mahasiswa */}
              <div className="flex items-center justify-between gap-3">
                <div className="relative flex-1">
                  <Search className="w-3.5 h-3.5 absolute left-3 top-2.5 text-slate-400" />
                  <input 
                    type="text" 
                    placeholder="Cari berdasarkan NIM, Nama, atau Program Studi..." 
                    value={userSearchTerm}
                    onChange={e => setUserSearchTerm(e.target.value)}
                    className="w-full bg-white border border-slate-300 pl-8 pr-3 py-1.5 rounded-xl text-xs text-slate-900 placeholder-slate-400 focus:outline-none focus:border-indigo-600"
                  />
                </div>
                <button
                  onClick={fetchUsers}
                  className="bg-white hover:bg-slate-50 text-slate-700 p-2 rounded-xl transition border border-slate-300"
                  title="Perbarui Data"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                </button>
              </div>

              {/* Tabel Daftar Pengguna */}
              <div className="overflow-x-auto max-h-80 border border-slate-200 rounded-xl bg-white">
                <table className="w-full text-left border-collapse text-xs">
                  <thead className="bg-slate-50 sticky top-0">
                    <tr className="border-b border-slate-200 text-slate-600 text-[11px]">
                      <th className="py-2.5 px-3 font-semibold">NIM</th>
                      <th className="py-2.5 px-3 font-semibold">Nama Mahasiswa</th>
                      <th className="py-2.5 px-3 font-semibold">Program Studi</th>
                      <th className="py-2.5 px-3 font-semibold">Status</th>
                      <th className="py-2.5 px-3 font-semibold text-center">Aksi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {filteredUsers.length === 0 ? (
                      <tr>
                        <td colSpan="5" className="text-center py-8 text-slate-500">
                          Tidak ada data mahasiswa ditemukan
                        </td>
                      </tr>
                    ) : (
                      filteredUsers.map((u) => (
                        <tr key={u.id} className="hover:bg-slate-50 transition">
                          <td className="py-2.5 px-3 font-mono font-medium text-indigo-700">{u.nim_nip}</td>
                          <td className="py-2.5 px-3 font-semibold text-slate-900">{u.name}</td>
                          <td className="py-2.5 px-3 text-slate-600">{u.prodi || 'S1 Teknik Komputer'}</td>
                          <td className="py-2.5 px-3">
                            <span className="bg-slate-100 text-slate-700 border border-slate-200 px-2 py-0.5 rounded text-[10px] font-medium">
                              {u.status}
                            </span>
                          </td>
                          <td className="py-2.5 px-3 text-center">
                            <button
                              onClick={() => handleDeleteUser(u.nim_nip, u.name)}
                              className="bg-rose-50 hover:bg-rose-600 text-rose-700 hover:text-white border border-rose-200 px-2.5 py-1 rounded-md text-[11px] font-medium transition flex items-center gap-1 mx-auto"
                              title="Hapus Mahasiswa & Dataset Wajah"
                            >
                              <Trash2 className="w-3 h-3" />
                              Hapus
                            </button>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>

              <div className="flex justify-between items-center pt-2 text-xs text-slate-600">
                <span>Total Mahasiswa Terdaftar: <strong className="text-slate-900">{usersList.length}</strong></span>
                <button
                  onClick={() => setShowManageModal(false)}
                  className="bg-white hover:bg-slate-50 text-slate-700 border border-slate-300 px-4 py-1.5 rounded-xl transition text-xs font-medium"
                >
                  Tutup
                </button>
              </div>

            </div>
          </div>
        )}

        {/* ======================================================== */}
        {/* MODAL 3: EDIT / TAMBAH MATA KULIAH & JADWAL               */}
        {/* ======================================================== */}
        {showEditCourseModal && (
          <div className="fixed inset-0 bg-slate-900/45 backdrop-blur-sm z-50 flex items-center justify-center p-4 overflow-y-auto">
            <div className="bg-white border border-slate-200 rounded-2xl max-w-lg w-full p-6 space-y-4 shadow-xl animate-in fade-in duration-150 my-auto">
              
              <div className="flex items-center justify-between border-b border-slate-200 pb-3">
                <div>
                  <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
                    <BookOpen className="w-4 h-4 text-indigo-600" />
                    {isNewCourseMode ? 'Tambah Mata Kuliah Baru' : 'Edit Detail Mata Kuliah & Jadwal'}
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    {isNewCourseMode 
                      ? 'Daftarkan mata kuliah baru untuk jadwal dan pengujian presensi'
                      : 'Perbarui nama mata kuliah, dosen, ruang, jam kuliah, dan batas toleransi'}
                  </p>
                </div>
                <button onClick={() => setShowEditCourseModal(false)} className="text-slate-400 hover:text-slate-700 p-1 rounded-lg hover:bg-slate-100 transition">
                  <X className="w-5 h-5" />
                </button>
              </div>

              <form onSubmit={handleSaveCourse} className="space-y-3.5">
                <div className="grid grid-cols-3 gap-3">
                  <div className="col-span-1">
                    <label className="block text-[11px] font-medium text-slate-600 uppercase mb-1">Kode MK</label>
                    <input 
                      type="text" 
                      required 
                      placeholder="TK302"
                      value={editCourseCode}
                      onChange={e => setEditCourseCode(e.target.value)}
                      className="w-full bg-white border border-slate-300 px-3 py-2 rounded-xl text-xs font-mono text-slate-900 focus:outline-none focus:border-indigo-600"
                    />
                  </div>

                  <div className="col-span-2">
                    <label className="block text-[11px] font-medium text-slate-600 uppercase mb-1">Nama Mata Kuliah</label>
                    <input 
                      type="text" 
                      required 
                      placeholder="Pengolahan Citra Digital"
                      value={editCourseName}
                      onChange={e => setEditCourseName(e.target.value)}
                      className="w-full bg-white border border-slate-300 px-3 py-2 rounded-xl text-xs text-slate-900 focus:outline-none focus:border-indigo-600"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] font-medium text-slate-600 uppercase mb-1">Dosen Pengampu</label>
                  <input 
                    type="text" 
                    required 
                    placeholder="Dr. Asep Supriatna, M.T."
                    value={editCourseLecturer}
                    onChange={e => setEditCourseLecturer(e.target.value)}
                    className="w-full bg-white border border-slate-300 px-3 py-2 rounded-xl text-xs text-slate-900 focus:outline-none focus:border-indigo-600"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 uppercase mb-1">Ruang Perkuliahan</label>
                    <input 
                      type="text" 
                      required 
                      placeholder="Lab Komputer & IoT"
                      value={editCourseRoom}
                      onChange={e => setEditCourseRoom(e.target.value)}
                      className="w-full bg-white border border-slate-300 px-3 py-2 rounded-xl text-xs text-slate-900 focus:outline-none focus:border-indigo-600"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 uppercase mb-1">Hari Kuliah</label>
                    <select
                      value={editCourseDay}
                      onChange={e => setEditCourseDay(e.target.value)}
                      className="w-full bg-white border border-slate-300 px-3 py-2 rounded-xl text-xs text-slate-900 focus:outline-none focus:border-indigo-600"
                    >
                      <option value="Senin">Senin</option>
                      <option value="Selasa">Selasa</option>
                      <option value="Rabu">Rabu</option>
                      <option value="Kamis">Kamis</option>
                      <option value="Jumat">Jumat</option>
                      <option value="Sabtu">Sabtu</option>
                      <option value="Minggu">Minggu</option>
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-3">
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 uppercase mb-1">Jam Mulai</label>
                    <input 
                      type="text" 
                      required 
                      placeholder="08:00"
                      value={editCourseStart}
                      onChange={e => setEditCourseStart(e.target.value)}
                      className="w-full bg-white border border-slate-300 px-3 py-2 rounded-xl text-xs font-mono text-slate-900 focus:outline-none focus:border-indigo-600"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 uppercase mb-1">Jam Selesai</label>
                    <input 
                      type="text" 
                      required 
                      placeholder="10:30"
                      value={editCourseEnd}
                      onChange={e => setEditCourseEnd(e.target.value)}
                      className="w-full bg-white border border-slate-300 px-3 py-2 rounded-xl text-xs font-mono text-slate-900 focus:outline-none focus:border-indigo-600"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 uppercase mb-1">Toleransi (Mnt)</label>
                    <input 
                      type="number" 
                      required 
                      min="0"
                      max="60"
                      value={editCourseTolerance}
                      onChange={e => setEditCourseTolerance(e.target.value)}
                      className="w-full bg-white border border-slate-300 px-3 py-2 rounded-xl text-xs font-mono text-slate-900 focus:outline-none focus:border-indigo-600"
                    />
                  </div>
                </div>

                <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl text-[11px] text-slate-600 leading-relaxed flex items-start gap-2">
                  <Info className="w-3.5 h-3.5 text-slate-500 shrink-0 mt-0.5" />
                  <span>
                    Mahasiswa yang melintas presensi masuk setelah pukul <strong className="text-slate-900">{editCourseStart} WIB + {editCourseTolerance} menit</strong> akan otomatis dikategorikan sebagai <strong className="text-amber-700">Terlambat</strong>.
                  </span>
                </div>

                <div className="flex justify-end gap-2 pt-2 border-t border-slate-200">
                  <button 
                    type="button" 
                    onClick={() => setShowEditCourseModal(false)}
                    className="px-3.5 py-2 rounded-xl text-xs font-medium text-slate-600 hover:text-slate-900 transition"
                  >
                    Batal
                  </button>
                  <button 
                    type="submit"
                    className="bg-indigo-600 hover:bg-indigo-700 text-white font-semibold px-4 py-2 rounded-xl text-xs transition shadow-sm"
                  >
                    Simpan Perubahan
                  </button>
                </div>
              </form>

            </div>
          </div>
        )}

        {/* ======================================================== */}
        {/* MODAL INPUT / KOREKSI MANUAL DOSEN (H-S-I-A)             */}
        {/* ======================================================== */}
        {showManualModal && (
          <div className="fixed inset-0 bg-slate-900/45 backdrop-blur-sm z-50 flex items-center justify-center p-4 overflow-y-auto">
            <div className="bg-white border border-slate-200 rounded-2xl max-w-md w-full p-6 space-y-4 shadow-xl animate-in fade-in duration-150 my-auto">
              
              <div className="flex items-center justify-between border-b border-slate-200 pb-3">
                <div>
                  <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
                    <UserCheck className="w-4 h-4 text-indigo-600" />
                    Input & Koreksi Presensi Dosen
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Catat kehadiran mahasiswa untuk Sakit, Izin, Hadir, atau Alpa dengan catatan resmi.
                  </p>
                </div>
                <button onClick={() => setShowManualModal(false)} className="text-slate-400 hover:text-slate-700 p-1 rounded-lg hover:bg-slate-100 transition">
                  <X className="w-5 h-5" />
                </button>
              </div>

              <form onSubmit={handleSaveManualAttendance} className="space-y-3.5">
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="block text-[11px] font-medium text-slate-600 uppercase">
                      Pilih Mahasiswa
                    </label>
                    {availableStudents.length > 0 ? (
                      <span className="text-[10px] text-indigo-700 font-mono font-medium">
                        ({availableStudents.length} Mahasiswa Terdaftar)
                      </span>
                    ) : (
                      <button 
                        type="button" 
                        onClick={fetchUsers} 
                        className="text-[10px] text-indigo-600 hover:underline flex items-center gap-1"
                      >
                        <RefreshCw className="w-3 h-3" />
                        <span>Segarkan Data Mahasiswa</span>
                      </button>
                    )}
                  </div>
                  <select
                    value={manualNim}
                    onChange={e => setManualNim(e.target.value)}
                    required
                    className="w-full bg-white border border-slate-300 px-3 py-2 rounded-xl text-xs text-slate-900 focus:outline-none focus:border-indigo-600"
                  >
                    {availableStudents.length === 0 ? (
                      <option value="">-- Sedang memuat data mahasiswa... --</option>
                    ) : (
                      <option value="">-- Pilih Mahasiswa ({availableStudents.length}) --</option>
                    )}
                    {availableStudents.map(s => (
                      <option key={s.nim} value={s.nim}>
                        {s.nim} - {s.name} ({s.prodi})
                      </option>
                    ))}
                  </select>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 uppercase mb-1">Mata Kuliah</label>
                    <select
                      value={manualCourseId}
                      onChange={e => setManualCourseId(e.target.value)}
                      required
                      className="w-full bg-white border border-slate-300 px-3 py-2 rounded-xl text-xs text-slate-900 focus:outline-none focus:border-indigo-600"
                    >
                      {courses.map(c => (
                        <option key={c.id} value={c.id}>
                          {c.kode_mk} - {c.nama_mk}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 uppercase mb-1">Pertemuan Ke-</label>
                    <select
                      value={manualMeeting}
                      onChange={e => setManualMeeting(parseInt(e.target.value))}
                      className="w-full bg-white border border-slate-300 px-3 py-2 rounded-xl text-xs text-slate-900 focus:outline-none focus:border-indigo-600 font-mono"
                    >
                      {Array.from({ length: 16 }, (_, i) => (
                        <option key={`opt-meet-${i+1}`} value={i + 1}>
                          Pertemuan #{i + 1}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] font-medium text-slate-600 uppercase mb-1">Status Kehadiran</label>
                  <div className="grid grid-cols-5 gap-2">
                    {[
                      { val: 'Hadir', col: 'text-emerald-700 border-emerald-300 bg-emerald-50' },
                      { val: 'Terlambat', col: 'text-amber-700 border-amber-300 bg-amber-50' },
                      { val: 'Sakit', col: 'text-sky-700 border-sky-300 bg-sky-50' },
                      { val: 'Izin', col: 'text-purple-700 border-purple-300 bg-purple-50' },
                      { val: 'Alpa', col: 'text-rose-700 border-rose-300 bg-rose-50' }
                    ].map(st => (
                      <button
                        type="button"
                        key={st.val}
                        onClick={() => {
                          setManualStatus(st.val);
                          if (st.val === 'Sakit') setManualNote('Surat Keterangan Dokter');
                          else if (st.val === 'Izin') setManualNote('Dispensasi Kegiatan Akademik');
                          else if (st.val === 'Alpa') setManualNote('Tidak Hadir Tanpa Keterangan');
                          else if (st.val === 'Terlambat') setManualNote('Terlambat (Koreksi Manual Dosen)');
                          else setManualNote('Hadir (Koreksi Manual Dosen)');
                        }}
                        className={`py-2 px-1.5 rounded-xl text-[11px] font-bold border text-center transition ${
                          manualStatus === st.val
                            ? `${st.col} ring-2 ring-indigo-600`
                            : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                        }`}
                      >
                        {st.val}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] font-medium text-slate-600 uppercase mb-1">Catatan / Bukti Keterangan</label>
                  <input
                    type="text"
                    required
                    placeholder="Contoh: Surat Dokter RSUD / Dispensasi Lomba"
                    value={manualNote}
                    onChange={e => setManualNote(e.target.value)}
                    className="w-full bg-white border border-slate-300 px-3 py-2 rounded-xl text-xs text-slate-900 placeholder-slate-400 focus:outline-none focus:border-indigo-600"
                  />
                </div>

                <div className="flex justify-end gap-2 pt-2 border-t border-slate-200">
                  <button 
                    type="button" 
                    onClick={() => setShowManualModal(false)}
                    className="px-3.5 py-2 rounded-xl text-xs font-medium text-slate-600 hover:text-slate-900 transition"
                  >
                    Batal
                  </button>
                  <button 
                    type="submit"
                    disabled={isSubmittingManual}
                    className="bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white font-semibold px-4 py-2 rounded-xl text-xs transition flex items-center gap-2 shadow-sm"
                  >
                    {isSubmittingManual ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : null}
                    <span>Simpan Presensi Manual</span>
                  </button>
                </div>
              </form>

            </div>
          </div>
        )}

        {/* ======================================================== */}
        {/* MODAL BUKTI SNAPSHOT FOTO MELINTAS (PHOTO EVIDENCE)      */}
        {/* ======================================================== */}
        {selectedSnapshotLog && (
          <div className="fixed inset-0 bg-slate-900/45 backdrop-blur-sm z-50 flex items-center justify-center p-4 overflow-y-auto">
            <div className="bg-white border border-slate-200 rounded-2xl max-w-md w-full p-6 space-y-4 shadow-xl animate-in fade-in duration-150 my-auto">
              
              <div className="flex items-center justify-between border-b border-slate-200 pb-3">
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-xl bg-indigo-50 border border-indigo-200 flex items-center justify-center text-indigo-600">
                    <Camera className="w-4 h-4" />
                  </div>
                  <div>
                    <h3 className="text-sm font-bold text-slate-900">Bukti Forensik Visual Presensi</h3>
                    <p className="text-[11px] text-slate-500">Verifikasi visual kehadiran berbasis Computer Vision</p>
                  </div>
                </div>
                <button onClick={() => setSelectedSnapshotLog(null)} className="text-slate-400 hover:text-slate-700 p-1 rounded-lg hover:bg-slate-100 transition">
                  <X className="w-5 h-5" />
                </button>
              </div>

              {/* Tampilan Gambar Snapshot atau Penjelasan Log Terdahulu */}
              {selectedSnapshotLog?.snapshot_url ? (
                <div className="relative rounded-xl overflow-hidden border border-slate-300 bg-slate-950 aspect-square flex items-center justify-center">
                  <img
                    src={`${API_BASE}${selectedSnapshotLog.snapshot_url}`}
                    alt={`Snapshot Asli Melintas ${selectedSnapshotLog?.name || ''}`}
                    className="w-full h-full object-cover"
                    onError={(e) => {
                      e.target.onerror = null;
                      e.target.src = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='100' height='100' fill='%2364748b' viewBox='0 0 24 24'%3E%3Cpath d='M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm0 3c1.66 0 3 1.34 3 3s-1.34 3-3 3-3-1.34-3-3 1.34-3 3-3zm0 14.2c-2.5 0-4.71-1.28-6-3.22.03-1.99 4-3.08 6-3.08 1.99 0 5.97 1.09 6 3.08-1.29 1.94-3.5 3.22-6 3.22z'/%3E%3C/svg%3E";
                    }}
                  />

                  {/* Badge Foto Asli Real-Time */}
                  <div className="absolute top-2 left-2">
                    <span className="px-2 py-0.5 rounded-md bg-slate-950/85 border border-emerald-400/50 text-[10px] font-semibold text-emerald-300 flex items-center gap-1">
                      <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
                      Foto Asli Melintas Kamera (Real-Time)
                    </span>
                  </div>

                  {/* Watermark Timestamp & NIM */}
                  <div className="absolute bottom-2 left-2 right-2 bg-slate-950/85 p-2 rounded-lg border border-white/15 flex items-center justify-between text-[10px] text-slate-200 font-mono">
                    <span>{selectedSnapshotLog?.timestamp ? new Date(selectedSnapshotLog.timestamp).toLocaleString('id-ID') : '-'}</span>
                    <span className="text-emerald-300 font-bold">
                      {selectedSnapshotLog?.confidence ? `${(selectedSnapshotLog.confidence * 100).toFixed(0)}% Match` : 'Terverifikasi'}
                    </span>
                  </div>
                </div>
              ) : (
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-3 text-center">
                  <div className="w-11 h-11 mx-auto rounded-full bg-amber-50 border border-amber-200 flex items-center justify-center text-amber-600">
                    <Camera className="w-5 h-5" />
                  </div>
                  <div className="space-y-1">
                    <h4 className="text-xs font-semibold text-slate-900">Foto Asli Kamera Belum Tersedia Pada Baris Ini</h4>
                    <p className="text-[11px] text-slate-500 leading-relaxed max-w-xs mx-auto">
                      Baris presensi ini dicatat pada sesi terdahulu (sebelum modul tangkapan foto real-time aktif) atau diinput secara manual.
                    </p>
                  </div>

                  {/* Foto Referensi Arsip Pendaftaran */}
                  <div className="p-3 bg-white border border-slate-200 rounded-xl text-left flex items-center gap-3">
                    <img
                      src={`${API_BASE}/api/users/${selectedSnapshotLog?.nim_nip}/photo`}
                      alt="Foto Arsip Registrasi"
                      className="w-12 h-12 rounded-lg object-cover border border-slate-200 bg-slate-100 shrink-0"
                      onError={(e) => { e.target.style.display = 'none'; }}
                    />
                    <div className="text-[10px] text-slate-600 leading-tight space-y-0.5">
                      <div className="text-slate-900 font-semibold flex items-center gap-1">
                        <ShieldCheck className="w-3 h-3 text-indigo-600" />
                        Foto Arsip Pendaftaran Awal
                      </div>
                      <div>Foto di samping adalah sampel wajah saat pertama kali Anda mendaftarkan biometrik.</div>
                      <div className="text-emerald-700 font-medium">Presensi baru saat melintas di kamera akan langsung menyimpan foto asli real-time Anda.</div>
                    </div>
                  </div>
                </div>
              )}

              {/* Rincian Identitas Mahasiswa */}
              <div className="bg-slate-50 border border-slate-200 p-3 rounded-xl space-y-1.5 text-xs">
                <div className="flex justify-between items-center">
                  <span className="text-slate-500">NIM:</span>
                  <span className="font-mono font-bold text-indigo-700">{selectedSnapshotLog?.nim_nip}</span>
                </div>
                <div className="flex justify-between items-center">
                  <span className="text-slate-500">Nama:</span>
                  <span className="font-semibold text-slate-900">{selectedSnapshotLog?.name}</span>
                </div>
                <div className="flex justify-between items-center">
                  <span className="text-slate-500">Arah / Posisi:</span>
                  <span className="font-semibold text-emerald-700">{selectedSnapshotLog?.direction} ({selectedSnapshotLog?.status_kehadiran})</span>
                </div>
                <div className="flex justify-between items-center">
                  <span className="text-slate-500">Kamera Node:</span>
                  <span className="text-slate-700 font-mono text-[10px] truncate max-w-[180px]">{selectedSnapshotLog?.camera_id || 'Kamera Presensi'}</span>
                </div>
              </div>

              <div className="flex justify-end pt-1">
                <button
                  type="button"
                  onClick={() => setSelectedSnapshotLog(null)}
                  className="px-4 py-2 rounded-xl bg-white hover:bg-slate-50 border border-slate-300 text-xs font-medium text-slate-700 transition"
                >
                  Tutup Pratinjau
                </button>
              </div>

            </div>
          </div>
        )}

        {/* ======================================================== */}
        {/* MODAL RIWAYAT AUDIT TRAIL KOREKSI MANUAL                  */}
        {/* ======================================================== */}
        {selectedAuditLog && (
          <div className="fixed inset-0 bg-slate-900/45 backdrop-blur-sm z-50 flex items-center justify-center p-4 overflow-y-auto">
            <div className="bg-white border border-slate-200 rounded-2xl max-w-md w-full p-6 space-y-4 shadow-xl animate-in fade-in duration-150 my-auto">
              
              <div className="flex items-center justify-between border-b border-slate-200 pb-3">
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-xl bg-indigo-50 border border-indigo-200 flex items-center justify-center text-indigo-600">
                    <ShieldCheck className="w-4 h-4" />
                  </div>
                  <div>
                    <h3 className="text-sm font-bold text-slate-900">Riwayat Audit Perubahan Data</h3>
                    <p className="text-[11px] text-slate-500">Jejak transparansi koreksi manual dosen</p>
                  </div>
                </div>
                <button onClick={() => setSelectedAuditLog(null)} className="text-slate-400 hover:text-slate-700 p-1 rounded-lg hover:bg-slate-100 transition">
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="bg-slate-50 border border-slate-200 p-3 rounded-xl space-y-1 text-xs">
                <div className="text-slate-900 font-bold">{selectedAuditLog.name} ({selectedAuditLog.nim_nip})</div>
                <div className="text-[11px] text-slate-500">
                  {selectedAuditLog.course_name} · Pertemuan #{selectedAuditLog.pertemuan || 1}
                </div>
              </div>

              <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
                {isLoadingAudits ? (
                  <div className="text-center py-6 text-slate-500 text-xs">Memuat jejak audit...</div>
                ) : auditTrailList.length === 0 ? (
                  <div className="text-center py-6 text-slate-500 text-xs">
                    Presensi ini diinput secara manual oleh dosen dengan keterangan: <br />
                    <strong className="text-slate-800">"{selectedAuditLog.keterangan || 'Koreksi Dosen'}"</strong>
                  </div>
                ) : (
                  auditTrailList.map((aud, i) => (
                    <div key={aud.id || i} className="p-3 bg-slate-50 border border-slate-200 rounded-xl space-y-1 text-xs">
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="font-semibold text-indigo-700">{aud.changed_by}</span>
                        <span className="text-slate-500 font-mono text-[10px]">{new Date(aud.timestamp).toLocaleString('id-ID')}</span>
                      </div>
                      <div className="text-slate-700 text-[11px]">
                        Perubahan Status: <span className="text-rose-600 line-through mr-1">{aud.status_sebelum || '-'}</span> → <span className="text-emerald-700 font-bold">{aud.status_baru}</span>
                      </div>
                      <div className="text-[10px] text-slate-500 italic">
                        Alasan: "{aud.alasan}"
                      </div>
                    </div>
                  ))
                )}
              </div>

              <div className="flex justify-end pt-2 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setSelectedAuditLog(null)}
                  className="px-4 py-2 rounded-xl bg-white hover:bg-slate-50 border border-slate-300 text-xs font-medium text-slate-700 transition"
                >
                  Tutup
                </button>
              </div>

            </div>
          </div>
        )}

        {/* ======================================================== */}
        {/* MODAL JADWAL KULIAH PENGGANTI (MAKE-UP CLASS)            */}
        {/* ======================================================== */}
        {showMakeupModal && (
          <div className="fixed inset-0 bg-slate-900/45 backdrop-blur-sm z-50 flex items-center justify-center p-4 overflow-y-auto">
            <div className="bg-white border border-slate-200 rounded-2xl max-w-md w-full p-6 space-y-4 shadow-xl animate-in fade-in duration-150 my-auto">
              
              <div className="flex items-center justify-between border-b border-slate-200 pb-3">
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-xl bg-indigo-50 border border-indigo-200 flex items-center justify-center text-indigo-600">
                    <Calendar className="w-4 h-4" />
                  </div>
                  <div>
                    <h3 className="text-sm font-bold text-slate-900">Jadwal Kuliah Pengganti (Make-Up)</h3>
                    <p className="text-[11px] text-slate-500">Pengaturan sesi darurat di luar jadwal mingguan</p>
                  </div>
                </div>
                <button onClick={() => setShowMakeupModal(false)} className="text-slate-400 hover:text-slate-700 p-1 rounded-lg hover:bg-slate-100 transition">
                  <X className="w-5 h-5" />
                </button>
              </div>

              <form onSubmit={handleSaveMakeupClass} className="space-y-3.5 text-xs">
                <div>
                  <label className="block text-[11px] font-medium text-slate-600 uppercase mb-1">Pilih Mata Kuliah yang Diganti</label>
                  <select
                    value={makeupCourseId || (stats.active_course?.id || courses[0]?.id || '')}
                    onChange={e => {
                      const selectedId = parseInt(e.target.value);
                      setMakeupCourseId(selectedId);
                      const found = courses.find(c => c.id === selectedId);
                      if (found) {
                        setMakeupDate(found.makeup_date || getLocalDateStr());
                        setMakeupStart(found.makeup_start || '08:00');
                        setMakeupEnd(found.makeup_end || '10:30');
                      }
                    }}
                    className="w-full bg-white border border-slate-300 px-3 py-2 rounded-xl text-xs text-slate-900 focus:outline-none focus:border-indigo-600 font-medium"
                  >
                    {courses.map(c => (
                      <option key={`makeup-c-${c.id}`} value={c.id}>
                        {c.kode_mk} - {c.nama_mk} ({c.dosen || 'Dosen Pengampu'}) {c.is_makeup_class ? ' • [Sedang Aktif Pengganti]' : ''}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-medium text-slate-600 uppercase mb-1">Tanggal Kuliah Pengganti</label>
                  <input
                    type="date"
                    required
                    value={makeupDate}
                    onChange={e => setMakeupDate(e.target.value)}
                    className="w-full bg-white border border-slate-300 px-3 py-2 rounded-xl text-xs text-slate-900 focus:outline-none focus:border-indigo-600"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 uppercase mb-1">Jam Mulai</label>
                    <input
                      type="text"
                      placeholder="08:00"
                      value={makeupStart}
                      onChange={e => setMakeupStart(e.target.value)}
                      className="w-full bg-white border border-slate-300 px-3 py-2 rounded-xl text-xs text-slate-900 font-mono focus:outline-none focus:border-indigo-600"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 uppercase mb-1">Jam Selesai</label>
                    <input
                      type="text"
                      placeholder="10:30"
                      value={makeupEnd}
                      onChange={e => setMakeupEnd(e.target.value)}
                      className="w-full bg-white border border-slate-300 px-3 py-2 rounded-xl text-xs text-slate-900 font-mono focus:outline-none focus:border-indigo-600"
                    />
                  </div>
                </div>

                <div className="p-3 bg-indigo-50 border border-indigo-200 rounded-xl text-indigo-900 text-[11px] leading-relaxed flex items-start gap-2">
                  <Info className="w-3.5 h-3.5 text-indigo-600 shrink-0 mt-0.5" />
                  <span>Pada tanggal dan jam kuliah pengganti, sistem multi-kamera akan otomatis mengenali mata kuliah ini meskipun bukan jadwal hari regulernya.</span>
                </div>

                <div className="flex justify-between items-center pt-2 border-t border-slate-200">
                  <button
                    type="button"
                    disabled={isSavingMakeup}
                    onClick={() => handleSaveMakeupClass(null, true)}
                    className="text-rose-600 hover:text-rose-700 text-xs font-medium disabled:opacity-50"
                  >
                    Nonaktifkan Pengganti
                  </button>

                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => setShowMakeupModal(false)}
                      className="px-3 py-2 rounded-xl text-xs text-slate-600 hover:text-slate-900 transition"
                    >
                      Batal
                    </button>
                    <button
                      type="submit"
                      disabled={isSavingMakeup}
                      className="bg-indigo-600 hover:bg-indigo-700 text-white font-semibold px-4 py-2 rounded-xl text-xs transition shadow-sm disabled:opacity-50"
                    >
                      {isSavingMakeup ? 'Menyimpan...' : 'Simpan Jadwal Pengganti'}
                    </button>
                  </div>
                </div>
              </form>

            </div>
          </div>
        )}

{showCloseSessionModal && (
          <div className="fixed inset-0 bg-slate-900/45 backdrop-blur-sm z-50 flex items-center justify-center p-4 overflow-y-auto">
            <div className="bg-white border border-slate-200 rounded-2xl max-w-md w-full p-6 space-y-4 shadow-xl animate-in fade-in duration-150 my-auto">
              
              <div className="flex items-center justify-between border-b border-slate-200 pb-3">
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-xl bg-amber-50 border border-amber-200 flex items-center justify-center text-amber-600">
                    <Clock className="w-4 h-4" />
                  </div>
                  <div>
                    <h3 className="text-sm font-bold text-slate-900">Tutup Sesi Kuliah & Catat Alpa</h3>
                    <p className="text-[11px] text-slate-500">Rekonsiliasi kehadiran kelas berakhir</p>
                  </div>
                </div>
                <button onClick={() => setShowCloseSessionModal(false)} className="text-slate-400 hover:text-slate-700 p-1 rounded-lg hover:bg-slate-100 transition">
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="space-y-3 text-xs text-slate-700">
                <p>
                  Pilih mata kuliah dan pertemuan yang akan ditutup sesinya:
                </p>
                <div className="space-y-2.5">
                  <div>
                    <label className="block text-[10px] font-medium text-slate-600 uppercase mb-1">Mata Kuliah</label>
                    <select
                      value={closeCourseId || ''}
                      onChange={e => {
                        const cid = parseInt(e.target.value);
                        setCloseCourseId(cid);
                        const found = courses.find(c => c.id === cid);
                        if (found) setCloseMeeting(found.pertemuan_aktif || 1);
                      }}
                      className="w-full bg-white border border-slate-300 px-3 py-2 rounded-xl text-xs text-slate-900 focus:outline-none focus:border-indigo-600"
                    >
                      {courses.map(c => (
                        <option key={`close-c-${c.id}`} value={c.id}>
                          {c.kode_mk} - {c.nama_mk}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[10px] font-medium text-slate-600 uppercase mb-1">Pertemuan Ke-</label>
                    <select
                      value={closeMeeting}
                      onChange={e => setCloseMeeting(parseInt(e.target.value))}
                      className="w-full bg-white border border-slate-300 px-3 py-2 rounded-xl text-xs text-slate-900 font-mono focus:outline-none focus:border-indigo-600"
                    >
                      {Array.from({ length: 16 }, (_, i) => (
                        <option key={`close-p-${i+1}`} value={i + 1}>
                          Pertemuan #{i + 1}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-rose-800 space-y-1">
                  <strong className="flex items-center gap-1.5 text-[11px] text-rose-900">
                    <AlertTriangle className="w-3.5 h-3.5 text-rose-600" />
                    Otomatisasi Alpa:
                  </strong>
                  <span>Semua mahasiswa peserta KRS yang <strong>belum tercatat hadir</strong> hingga sesi ini ditutup akan secara otomatis dicatat sebagai <strong>ALPA</strong> pada pertemuan ini.</span>
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-slate-200">
                <button 
                  type="button" 
                  onClick={() => setShowCloseSessionModal(false)}
                  className="px-3.5 py-2 rounded-xl text-xs font-medium text-slate-600 hover:text-slate-900 transition"
                >
                  Batal
                </button>
                <button 
                  type="button"
                  onClick={handleCloseSession}
                  disabled={isClosingSession}
                  className="bg-indigo-600 hover:bg-indigo-700 text-white font-semibold px-4 py-2 rounded-xl text-xs transition flex items-center gap-2 shadow-sm disabled:opacity-50"
                >
                  {isClosingSession ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : null}
                  <span>Tutup Sesi & Catat Alpa Sekarang</span>
                </button>
              </div>

            </div>
          </div>
        )}

      </div>

      {/* ======================================================== */}
      {/* MODAL CETAK RESMI BERITA ACARA PERKULIAHAN (BAP)        */}
      {/* Diletakkan di luar container .no-print agar cetak bersih  */}
      {/* ======================================================== */}
      {showPrintBAPModal && (() => {
        const printCourseId = bapCourseId || matrixCourseId || (selectedCourseId !== 0 ? selectedCourseId : (stats.active_course?.id || courses[0]?.id));
        const printCourse = courses.find(c => c.id === printCourseId) || matrixData?.course || stats.active_course;
        const printStudents = (matrixData && matrixData.course?.id === printCourseId) ? matrixData.matrix : [];
        return (
          <div className="fixed inset-0 bg-slate-900/50 backdrop-blur-sm z-50 flex items-center justify-center p-4 overflow-y-auto print-bap-backdrop">
            <div className="bg-white border border-slate-200 text-slate-900 rounded-2xl max-w-3xl w-full p-8 space-y-6 shadow-xl animate-in fade-in duration-150 my-auto print-bap-sheet">
              
              {/* Header KOP Resmi Cetak */}
              <div className="border-b-2 border-slate-900 pb-4 flex items-center justify-between">
                <div>
                  <h2 className="text-sm uppercase tracking-wider font-bold text-slate-600">KEMENTERIAN PENDIDIKAN, KEBUDAYAAN, RISET, DAN TEKNOLOGI</h2>
                  <h1 className="text-lg font-black uppercase text-slate-900">FAKULTAS TEKNIK · PROGRAM STUDI S1 TEKNIK KOMPUTER</h1>
                  <p className="text-[11px] text-slate-600">Dokumen Berita Acara Perkuliahan & Presensi Real-Time Multi-Kamera</p>
                </div>
                <div className="text-right">
                  <div className="font-mono font-bold text-xs bg-slate-100 px-2.5 py-1 rounded border border-slate-300">
                    BAP #{bapMeeting} / 16
                  </div>
                </div>
              </div>

              {/* Informasi Mata Kuliah */}
              <div className="grid grid-cols-2 gap-4 text-xs">
                <div className="space-y-1">
                  <div><strong>Mata Kuliah:</strong> {printCourse?.nama_mk || '-'} ({printCourse?.kode_mk || '-'})</div>
                  <div><strong>Dosen Pengampu:</strong> {printCourse?.dosen || '-'}</div>
                  <div><strong>Ruang & Jadwal:</strong> {printCourse?.ruang || '-'} ({printCourse?.hari || '-'}, {printCourse?.jam_mulai || '-'} - {printCourse?.jam_selesai || '-'} WIB)</div>
                </div>
                <div className="space-y-1">
                  <div><strong>Pertemuan Ke-:</strong> {bapMeeting} dari {printCourse?.total_pertemuan || 16} Pertemuan</div>
                  <div><strong>Tanggal Cetak:</strong> {new Date().toLocaleDateString('id-ID', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })}</div>
                  <div><strong>Metode Kuliah:</strong> {bapMethod}</div>
                </div>
              </div>

              {/* Pokok Bahasan */}
              <div className="bg-slate-50 border border-slate-200 p-3.5 rounded-xl space-y-1 text-xs">
                <strong className="block text-slate-800">Pokok Bahasan / Materi yang Diajarkan:</strong>
                <p className="text-slate-700">{bapTopic || `Materi Perkuliahan Pertemuan #${bapMeeting}`}</p>
                {bapSubTopic && <p className="text-slate-500 text-[11px]">Sub-materi: {bapSubTopic}</p>}
                {bapNotes && <p className="text-slate-500 text-[11px]">Catatan Evaluasi: {bapNotes}</p>}
              </div>

              {/* Ringkasan Presensi Peserta KRS */}
              <div className="border border-slate-300 rounded-xl overflow-hidden">
                <table className="w-full text-left text-xs border-collapse">
                  <thead className="bg-slate-100 text-slate-700 border-b border-slate-300">
                    <tr>
                      <th className="py-2 px-3">No</th>
                      <th className="py-2 px-3">NIM</th>
                      <th className="py-2 px-3">Nama Mahasiswa</th>
                      <th className="py-2 px-3 text-center">Status Kehadiran</th>
                      <th className="py-2 px-3">Keterangan</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {printStudents.length === 0 ? (
                      <tr>
                        <td colSpan="5" className="py-4 px-3 text-center text-slate-500">
                          Belum ada mahasiswa terdaftar pada KRS mata kuliah ini.
                        </td>
                      </tr>
                    ) : printStudents.map((s, i) => {
                      const st = s.meetings?.[bapMeeting] || 'Belum Tercatat';
                      return (
                        <tr key={s.nim}>
                          <td className="py-2 px-3 text-slate-500">{i + 1}</td>
                          <td className="py-2 px-3 font-mono font-medium">{s.nim}</td>
                          <td className="py-2 px-3 font-semibold">{s.name}</td>
                          <td className="py-2 px-3 text-center">
                            <span className="font-bold px-2 py-0.5 rounded bg-slate-100 border border-slate-300 text-[11px]">
                              {st}
                            </span>
                          </td>
                          <td className="py-2 px-3 text-slate-500 text-[11px]">
                            {s.meetings?.[bapMeeting] ? 'Rekap Sistem PresensiHub' : '-'}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* Tanda Tangan */}
              <div className="grid grid-cols-2 gap-8 pt-4 text-xs text-center">
                <div>
                  <p className="text-slate-500 mb-12">Ketua Tingkat / Perwakilan Mahasiswa,</p>
                  <p className="font-bold underline text-slate-900">( ............................................ )</p>
                  <p className="text-[10px] text-slate-500">NIM: .......................................</p>
                </div>
                <div>
                  <p className="text-slate-500 mb-12">Dosen Pengampu Mata Kuliah,</p>
                  <p className="font-bold underline text-slate-900">{printCourse?.dosen || 'Dosen Pengampu'}</p>
                  <p className="text-[10px] text-slate-500">NIP / NIDN Terdaftar</p>
                </div>
              </div>

              {/* Aksi Print / Tutup */}
              <div className="flex justify-end gap-2 pt-4 border-t border-slate-200 no-print">
                <button
                  type="button"
                  onClick={() => setShowPrintBAPModal(false)}
                  className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-600 hover:text-slate-900 transition"
                >
                  Tutup
                </button>
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="bg-indigo-600 hover:bg-indigo-700 text-white font-semibold px-5 py-2 rounded-xl text-xs transition flex items-center gap-2 shadow-sm"
                >
                  <Printer className="w-4 h-4" />
                  <span>Cetak Dokumen Resmi (Print / PDF)</span>
                </button>
              </div>

            </div>
          </div>
        );
      })()}
    </div>
  );
}