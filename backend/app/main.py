import cv2
import json
import math
import os
import re
import shutil
import time
import threading
import uuid
import asyncio
from datetime import datetime
from collections import deque
from typing import List, Dict, Optional, Any
from fastapi import FastAPI, Depends, WebSocket, WebSocketDisconnect, Query, HTTPException
from fastapi.responses import StreamingResponse, FileResponse
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
from sqlalchemy.orm import Session
import mediapipe as mp
import numpy as np

from . import models, schemas, crud
from .database import engine, get_db, SessionLocal

# Buat tabel jika belum ada
models.Base.metadata.create_all(bind=engine)

app = FastAPI(title="PresensiHub - Sistem Presensi Mahasiswa Berbasis Multi-Camera")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Reference ke main asyncio loop untuk broadcast dari sync threads
MAIN_LOOP: Optional[asyncio.AbstractEventLoop] = None

@app.on_event("startup")
async def startup_event():
    global MAIN_LOOP
    MAIN_LOOP = asyncio.get_running_loop()
    # Pastikan database memiliki course default
    db = SessionLocal()
    try:
        from .migrate import run_migration
        run_migration()
    except Exception as e:
        print(f"[STARTUP MIGRATION NOTICE] {e}")
    finally:
        db.close()

@app.on_event("shutdown")
def shutdown_event():
    try:
        vision_engine.running = False
        for role in ["ingress", "egress", "enrollment"]:
            vision_engine.stop_worker(role, timeout=1.5)
    except Exception:
        pass

# ============================================================
# AUTO-DISCOVERY KAMERA
# Sistem akan secara otomatis menemukan index kamera yang aktif
# dan memetakannya ke peran: enrollment, ingress, egress.
# Urutan prioritas penemuan: enrollment (kamera laptop) duluan,
# lalu ingress, lalu egress.
# ============================================================

def _discover_cameras() -> list:
    """
    Scan index 0–9 menggunakan DSHOW lalu MSMF.
    Kembalikan list dict berurutan: [{index, backend, fourcc_mjpg}, ...]
    """
    found = []
    seen_indices = set()
    for idx in range(10):
        if idx in seen_indices:
            continue
        for b_name, b_val in [("DSHOW", cv2.CAP_DSHOW), ("MSMF", cv2.CAP_MSMF)]:
            cap = cv2.VideoCapture(idx, b_val)
            if not cap.isOpened():
                cap.release()
                continue
            # Coba MJPG terlebih dahulu
            cap.set(cv2.CAP_PROP_FOURCC, cv2.VideoWriter_fourcc(*'MJPG'))
            cap.set(cv2.CAP_PROP_FRAME_WIDTH, 640)
            cap.set(cv2.CAP_PROP_FRAME_HEIGHT, 480)
            ret, frame = False, None
            for _ in range(8):
                ret, frame = cap.read()
                time.sleep(0.04)
            if ret and frame is not None and frame.size > 0:
                found.append({"index": idx, "backend": b_val, "fourcc": "MJPG"})
                seen_indices.add(idx)
                print(f"[CAM DISCOVERY] Kamera aktif → Index={idx}, Backend={b_name}, MJPG OK, Res={frame.shape[1]}x{frame.shape[0]}")
                cap.release()
                break
            # Coba YUY2 / auto format
            cap.release()
            cap = cv2.VideoCapture(idx, b_val)
            cap.set(cv2.CAP_PROP_FRAME_WIDTH, 640)
            cap.set(cv2.CAP_PROP_FRAME_HEIGHT, 480)
            ret, frame = False, None
            for _ in range(8):
                ret, frame = cap.read()
                time.sleep(0.04)
            if ret and frame is not None and frame.size > 0:
                found.append({"index": idx, "backend": b_val, "fourcc": None})
                seen_indices.add(idx)
                print(f"[CAM DISCOVERY] Kamera aktif → Index={idx}, Backend={b_name}, Default format, Res={frame.shape[1]}x{frame.shape[0]}")
                cap.release()
                break
            cap.release()
    return found

print("[CAM DISCOVERY] Memulai auto-discovery kamera (maks 10 index)...")
_DETECTED_CAMERAS = _discover_cameras()
print(f"[CAM DISCOVERY] Selesai. {len(_DETECTED_CAMERAS)} kamera terdeteksi: {[c['index'] for c in _DETECTED_CAMERAS]}")

# Petakan kamera yang ditemukan ke peran berdasarkan urutan penemuan:
# - Kamera pertama (index terkecil) = enrollment (kamera laptop biasanya index terkecil)
# - Kamera kedua = ingress
# - Kamera ketiga = egress
# Jika lebih sedikit dari 3 kamera, peran yang tidak terpenuhi pakai index -1 (offline)
def _build_camera_config(detected: list) -> dict:
    roles = ["enrollment", "ingress", "egress"]
    labels = {
        "enrollment": "KAMERA 3: REGISTRASI (KAMERA LAPTOP)",
        "ingress": "KAMERA 1: INGRESS (PINTU MASUK)",
        "egress": "KAMERA 2: EGRESS (PINTU KELUAR)",
    }
    directions = {"enrollment": "Daftar", "ingress": "Masuk", "egress": "Keluar"}
    widths = {"enrollment": 640, "ingress": 640, "egress": 640}
    heights = {"enrollment": 480, "ingress": 480, "egress": 480}

    cfg = {}
    for i, role in enumerate(roles):
        if i < len(detected):
            cam = detected[i]
            cfg[role] = {
                "index": cam["index"],
                "label": labels[role],
                "backend": cam["backend"],
                "fourcc": cam["fourcc"],
                "width": widths[role],
                "height": heights[role],
                "direction": directions[role],
            }
            print(f"[CAM CONFIG] {role.upper()} → Index={cam['index']}, Backend={'DSHOW' if cam['backend']==cv2.CAP_DSHOW else 'MSMF'}")
        else:
            # Peran tidak terpenuhi karena kamera tidak tersedia
            cfg[role] = {
                "index": -1,  # Offline / tidak tersedia
                "label": labels[role],
                "backend": cv2.CAP_DSHOW,
                "fourcc": None,
                "width": widths[role],
                "height": heights[role],
                "direction": directions[role],
            }
            print(f"[CAM CONFIG] {role.upper()} → TIDAK TERSEDIA (kamera tidak cukup, tampil standby)")
    return cfg

CAMERA_CONFIG = _build_camera_config(_DETECTED_CAMERAS)

# Jendela waktu anti-duplikasi lintas kamera (dalam detik)
T_WINDOW = 3.0

# Cooldown per individu per kamera (dalam detik)
COOLDOWN_SECONDS = 10

# Jeda persiapan dan konfigurasi Perekaman Video Terpandu (Guided Video Enrollment)
# 1 sesi video kontinu (5 fase × 3 detik = 15 detik) diekstrak menjadi hingga 25 frame tajam
# 25 frame × 13 augmentasi = 325 sampel latih LBPH per mahasiswa.
VIDEO_PREP_SECONDS = 2.0
VIDEO_PHASE_SECONDS = 3.0
VIDEO_TARGET_FRAMES = 25
AUGMENTATIONS_PER_FRAME = 13
TOTAL_ENROLL_STEPS = VIDEO_TARGET_FRAMES

ENROLL_VIDEO_PHASES = [
    {
        "phase": 1,
        "start_s": 0.0,
        "end_s": 3.0,
        "prompt": "Hadap Lurus & Ekspresi Alami",
        "icon": "👤",
        "hint": "Tatap lurus ke kamera, tersenyum ringan, lalu berkedip alami",
    },
    {
        "phase": 2,
        "start_s": 3.0,
        "end_s": 6.0,
        "prompt": "Toleh Kanan & Kiri Perlahan",
        "icon": "↔️",
        "hint": "Tolehkan kepala perlahan ke kanan (30-45°), lalu toleh ke kiri",
    },
    {
        "phase": 3,
        "start_s": 6.0,
        "end_s": 9.0,
        "prompt": "Dongak Atas & Tunduk Bawah",
        "icon": "↕️",
        "hint": "Angkat dagu perlahan ke atas, lalu tundukkan kepala ke bawah",
    },
    {
        "phase": 4,
        "start_s": 9.0,
        "end_s": 12.0,
        "prompt": "Miring Bahu & Sudut Diagonal",
        "icon": "🧭",
        "hint": "Miringkan kepala kanan-kiri dan serong seolah berjalan memasuki kelas",
    },
    {
        "phase": 5,
        "start_s": 12.0,
        "end_s": 15.0,
        "prompt": "Kalibrasi Jarak (Maju - Mundur)",
        "icon": "🔍",
        "hint": "Majukan wajah sedikit ke arah kamera, lalu mundur ke jarak normal",
    },
]
VIDEO_MAX_DURATION = len(ENROLL_VIDEO_PHASES) * VIDEO_PHASE_SECONDS


class ConnectionManager:
    def __init__(self):
        self.active_connections: List[WebSocket] = []

    async def connect(self, websocket: WebSocket):
        await websocket.accept()
        self.active_connections.append(websocket)

    def disconnect(self, websocket: WebSocket):
        if websocket in self.active_connections:
            self.active_connections.remove(websocket)

    async def broadcast(self, message: dict):
        for connection in list(self.active_connections):
            try:
                await connection.send_text(json.dumps(message, default=str))
            except Exception:
                self.disconnect(connection)

    def broadcast_sync(self, message: dict):
        global MAIN_LOOP
        if MAIN_LOOP and MAIN_LOOP.is_running():
            try:
                asyncio.run_coroutine_threadsafe(self.broadcast(message), MAIN_LOOP)
            except Exception:
                pass

manager = ConnectionManager()


class MultiCameraVisionEngine:
    """
    Engine visi komputer untuk arsitektur 3 Webcam:
      - Kamera 1 (Ingress): Pintu Masuk
      - Kamera 2 (Egress): Pintu Keluar
      - Kamera 3 (Enrollment): Registrasi Tambah Data User Baru (dengan fallback otomatis ke Kamera 1 jika Kamera 3 belum dicolok)
    """

    def __init__(self):
        self.mp_face = mp.solutions.face_detection
        self.model_lock = threading.Lock()
        self.labels_map = {}
        self.recognizer = cv2.face.LBPHFaceRecognizer_create(
            radius=1, neighbors=8, grid_x=8, grid_y=8
        )
        self.clahe = cv2.createCLAHE(clipLimit=2.0, tileGridSize=(8, 8))
        self.dataset_dir = "d:\\Skrispi\\vision_ai\\dataset"
        self.load_dataset()

        # Anti-duplikasi lintas kamera
        self.global_last_log: Dict[str, float] = {}
        self.global_lock = threading.Lock()

        # Cooldown per kamera per NIM
        self.cooldown_map: Dict[str, float] = {}

        # Temporal smoothing untuk confidence score pengenalan wajah
        self.confidence_history: Dict[str, float] = {}

        # ── Temporal Voting ────────────────────────────────────────────────
        # Kumpulkan hasil prediksi dari N frame terakhir per kamera per wajah.
        # Identitas hanya dikonfirmasi jika menang voting (≥ VOTE_MIN_AGREE
        # dari VOTE_WINDOW frame terakhir). Mencegah "Unknown" sesaat akibat
        # frame buram / pose transisi yang tidak ideal.
        # Struktur: { "ingress|nim_or_bbox_id": deque([label, label, ...], maxlen=N) }
        VOTE_WINDOW      = 7   # jumlah frame yang diakumulasi
        VOTE_MIN_AGREE   = 4   # minimal frame setuju untuk konfirmasi identitas
        self._VOTE_WINDOW    = VOTE_WINDOW
        self._VOTE_MIN_AGREE = VOTE_MIN_AGREE
        self.vote_buffers: Dict[str, deque] = {}
        # ──────────────────────────────────────────────────────────────────

        # ── Fusi Spatio-Temporal Multi-Kamera & Retensi Identitas ─────────
        # Buffer pelacakan identitas valid terakhir per kamera per track
        # { role: { track_id: {"nim": str, "name": str, "conf": float, "timestamp": float} } }
        self.tracklet_memory: Dict[str, Dict[str, Any]] = {"ingress": {}, "egress": {}}
        
        # Buffer Handover Lintas Kamera:
        # "entry": perlintasan Ingress yang menunggu verifikasi Egress
        # "exit": perlintasan Egress yang menunggu verifikasi Ingress
        self.pending_handovers: Dict[str, Dict[str, Any]] = {"entry": {}, "exit": {}}
        self.handover_lock = threading.Lock()
        self.HANDOVER_TIMEOUT = 4.5  # Batas waktu maksimal perpindahan fisik antar kamera (detik)
        self.MEMORY_TIMEOUT   = 2.8  # Jendela toleransi pewarisan identitas saat mendekat (detik)
        # ──────────────────────────────────────────────────────────────────

        # Status perekaman video terpandu & ekstraksi frame biometrik
        self.enroll_lock = threading.Lock()
        self.enrolling_user: Optional[Dict] = None
        self.enroll_camera_role = "enrollment"

        # Thread-safe Frame Buffers & Status Kamera
        self.camera_active: Dict[str, bool] = {"ingress": False, "egress": False, "enrollment": False}
        self.running = True
        self.threads: Dict[str, threading.Thread] = {}
        self._stop_flags: Dict[str, bool] = {"ingress": False, "egress": False, "enrollment": False}
        self.active_caps: Dict[str, Optional[cv2.VideoCapture]] = {"ingress": None, "egress": None, "enrollment": None}
        self.camera_transition_lock = threading.Lock()

        # Inisialisasi frame placeholder awal agar browser tidak menerima stream kosong
        self.latest_frames: Dict[str, bytes] = {
            role: self._create_placeholder(role, "Memulai koneksi kamera...")
            for role in ["ingress", "egress", "enrollment"]
        }

        # Jalankan background worker thread untuk setiap peran kamera
        for role in CAMERA_CONFIG.keys():
            t = threading.Thread(target=self._camera_worker, args=(role,), daemon=True)
            t.start()
            self.threads[role] = t
        print("[VISION ENGINE] Multi-Camera Hub aktif (Ingress, Egress, Enrollment).")

    def _create_placeholder(self, role: str, message: str = "Menghubungkan kamera...") -> bytes:
        cfg = CAMERA_CONFIG.get(role, {})
        label = cfg.get("label", role.upper())
        blank = np.zeros((360, 480, 3), dtype=np.uint8)
        blank[:] = (20, 24, 38)
        cv2.rectangle(blank, (0, 0), (480, 50), (15, 23, 42), -1)
        cv2.putText(blank, label, (15, 32), cv2.FONT_HERSHEY_SIMPLEX, 0.48, (56, 189, 248), 1)
        cv2.putText(blank, message, (30, 180), cv2.FONT_HERSHEY_SIMPLEX, 0.45, (148, 163, 184), 1)
        _, buf = cv2.imencode(".jpg", blank, [cv2.IMWRITE_JPEG_QUALITY, 75])
        return buf.tobytes()

    def adaptive_gamma_correction(self, img_gray: np.ndarray, target_mean: float = 120.0) -> np.ndarray:
        """
        Adaptive Gamma Correction (AGC) berbasis intensitas pencahayaan aktual wajah.
        Secara otomatis mencerahkan fitur wajah saat redup (<100 lux) dan meredam kontras saat silau (>600 lux).
        """
        mean_val = float(np.mean(img_gray))
        if mean_val < 5.0 or mean_val > 250.0:
            return img_gray

        # Hitung faktor gamma adaptif
        norm_mean = max(0.05, min(0.95, mean_val / 255.0))
        target_norm = target_mean / 255.0
        gamma = float(np.log(target_norm) / np.log(norm_mean))

        # Batasi rentang gamma agar tetap natural (0.45 = mencerahkan maksimal, 1.70 = meredam silau)
        gamma = float(np.clip(gamma, 0.45, 1.70))

        # Jika pencahayaan sudah berada di rentang ideal (gamma ~ 1.0), lewati transformasi
        if 0.92 <= gamma <= 1.08:
            return img_gray

        # Lookup Table 256 elemen untuk transformasi instan O(1)
        lut = np.array([((i / 255.0) ** gamma) * 255 for i in np.arange(0, 256)]).astype("uint8")
        return cv2.LUT(img_gray, lut)

    def preprocess_face(self, img_gray: np.ndarray) -> np.ndarray:
        """
        Normalisasi citra wajah komprehensif (adaptif terhadap ROI jarak dekat & jauh):
        1. Redam grain ISO kamera pada ROI wajah kecil (<75 px) sebelum upscale agar noise tidak teramplifikasi
        2. Resize seragam 200x200 (INTER_CUBIC untuk ROI kecil guna menjaga ketajaman tepi fitur wajah)
        3. Adaptive Gamma Correction (Kompensasi dinamis cahaya redup / silau)
        4. Bilateral Filter (Denoising tanpa mengaburkan tepi & tekstur mata/hidung/mulut)
        5. CLAHE (Contrast Limited Adaptive Histogram Equalization untuk bayangan lokal)
        """
        h, w = img_gray.shape[:2]
        is_small_roi = min(h, w) < 75
        src = cv2.bilateralFilter(img_gray, 3, 14, 14) if is_small_roi else img_gray
        interp = cv2.INTER_CUBIC if is_small_roi else cv2.INTER_LINEAR
        resized = cv2.resize(src, (200, 200), interpolation=interp)
        gamma_corrected = self.adaptive_gamma_correction(resized)
        denoised = cv2.bilateralFilter(gamma_corrected, 5, 35, 35)
        return self.clahe.apply(denoised)

    # ── Temporal Voting ────────────────────────────────────────────────────
    def _vote_identity(
        self,
        role: str,
        track_id: str,
        raw_label: str,
        raw_nim: str,
        raw_conf: float,
    ) -> tuple:
        """
        Akumulasikan hasil prediksi LBPH dari beberapa frame berturutan
        dan kembalikan identitas yang menang voting.

        Alur:
          1. Setiap frame mendorong label (atau 'Unknown') ke buffer deque.
          2. Setelah buffer penuh (VOTE_WINDOW frame), hitung mayoritas.
          3. Jika label pemenang muncul ≥ VOTE_MIN_AGREE kali → konfirmasi.
          4. Jika tidak ada label yang cukup dominan → kembalikan 'Unknown'.

        Parameter:
          role      : 'ingress' atau 'egress'
          track_id  : NIM jika sudah dikenali, atau bbox-id string jika Unknown
          raw_label : nama hasil LBPH frame ini ('Unknown' jika tidak cocok)
          raw_nim   : NIM hasil LBPH frame ini ('000000' jika Unknown)
          raw_conf  : confidence (%) frame ini

        Return:
          (confirmed_name, confirmed_nim, avg_conf, is_confirmed: bool)
        """
        from collections import Counter

        buf_key = f"{role}|{track_id}"
        if buf_key not in self.vote_buffers:
            self.vote_buffers[buf_key] = deque(maxlen=self._VOTE_WINDOW)

        # Simpan tuple (label, nim, conf) untuk frame ini
        self.vote_buffers[buf_key].append((raw_label, raw_nim, raw_conf))

        buf = self.vote_buffers[buf_key]

        # Belum cukup frame? Belum bisa konfirmasi
        if len(buf) < self._VOTE_WINDOW:
            return raw_label, raw_nim, raw_conf, False

        # Hitung label mana yang paling sering muncul
        label_counts = Counter(item[0] for item in buf)
        winner_label, winner_count = label_counts.most_common(1)[0]

        if winner_count < self._VOTE_MIN_AGREE or winner_label == "Unknown":
            return "Unknown", "000000", 0.0, False

        # Ambil NIM dan rata-rata confidence dari frame yang menang
        winning_frames = [(n, c) for (l, n, c) in buf if l == winner_label]
        confirmed_nim  = winning_frames[0][0]
        avg_conf       = round(sum(c for _, c in winning_frames) / len(winning_frames), 2)

        return winner_label, confirmed_nim, avg_conf, True

    def _clear_vote_buffer(self, role: str, track_id: str):
        """Reset buffer voting setelah crossing terkonfirmasi."""
        buf_key = f"{role}|{track_id}"
        if buf_key in self.vote_buffers:
            del self.vote_buffers[buf_key]
    # ──────────────────────────────────────────────────────────────────────

    def augment_face(self, img_prep: np.ndarray) -> list:
        """
        Menghasilkan variasi citra wajah untuk memperkaya dataset LBPH multi-skala & multi-jarak.
        25 frame terbaik dari video terpandu × 13 augmentasi = 325 sampel per mahasiswa.

        Variasi yang dihasilkan:
          1. Original
          2. Flip horizontal (cerminan)
          3. Brightness +  (simulasi cahaya terang / siang)
          4. Brightness -  (simulasi cahaya redup / mendung)
          5. Gamma gelap (0.82)
          6. Gamma terang (1.18)
          7. Zoom crop 4% (simulasi jarak sangat dekat)
          8. Rotasi +5°   (simulasi kemiringan kepala dinamis kanan)
          9. Rotasi -5°   (simulasi kemiringan kepala dinamis kiri)
          10. Distance Emulation 1: Downsampling ke 65x65 + Soft Blur (simulasi jarak ~1.2m - 1.5m)
          11. Distance Emulation 2: Downsampling ke 48x48 + INTER_CUBIC (simulasi jarak ~1.5m - 1.8m)
          12. Motion / Walking Blur: Kernel horizontal halus (simulasi langkah berjalan)
          13. Distance Emulation 3: Downsampling ke 36x36 + INTER_CUBIC (simulasi jarak ~2.0m - 2.5m)
        """
        h, w = img_prep.shape
        samples = [img_prep]

        # 2. Flip horizontal
        samples.append(cv2.flip(img_prep, 1))

        # 3-4. Variasi kecerahan
        samples.append(cv2.convertScaleAbs(img_prep, alpha=1.1, beta=20))
        samples.append(cv2.convertScaleAbs(img_prep, alpha=0.9, beta=-20))

        # 5-6. Variasi kurva gamma
        for gamma_val in [0.82, 1.18]:
            inv_g = 1.0 / gamma_val
            lut = np.array([((i / 255.0) ** inv_g) * 255 for i in np.arange(256)]).astype("uint8")
            samples.append(cv2.LUT(img_prep, lut))

        # 7. Zoom crop 4%
        crop = img_prep[int(h * 0.04):int(h * 0.96), int(w * 0.04):int(w * 0.96)]
        samples.append(cv2.resize(crop, (w, h)))

        # 8-9. Rotasi ±5°
        center = (w // 2, h // 2)
        for angle in [5.0, -5.0]:
            M = cv2.getRotationMatrix2D(center, angle, 1.0)
            rotated = cv2.warpAffine(img_prep, M, (w, h), flags=cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)
            samples.append(rotated)

        # 10. Distance Emulation 1 (~1.2m - 1.5m): downsample ke 65x65 lalu upscale kembali
        down1 = cv2.resize(img_prep, (65, 65), interpolation=cv2.INTER_AREA)
        blur1 = cv2.GaussianBlur(down1, (3, 3), 0.5)
        samples.append(cv2.resize(blur1, (w, h), interpolation=cv2.INTER_LINEAR))

        # 11. Distance Emulation 2 (~1.5m - 1.8m): downsample ke 48x48 lalu upscale kembali
        down2 = cv2.resize(img_prep, (48, 48), interpolation=cv2.INTER_AREA)
        samples.append(cv2.resize(down2, (w, h), interpolation=cv2.INTER_CUBIC))

        # 12. Walking Motion Blur: simulasi langkah kaki saat melintas
        kernel_motion = np.zeros((1, 5))
        kernel_motion[0, :] = 0.2
        motion_blurred = cv2.filter2D(img_prep, -1, kernel_motion)
        samples.append(motion_blurred)

        # 13. Distance Emulation 3 (~2.0m - 2.5m): downsample ke 36x36 lalu upscale INTER_CUBIC
        down3 = cv2.resize(img_prep, (36, 36), interpolation=cv2.INTER_AREA)
        samples.append(cv2.resize(down3, (w, h), interpolation=cv2.INTER_CUBIC))

        return samples  # total 13 variasi per frame

    def calculate_confidence(self, cval: float) -> float:
        """
        Kalibrasi jarak LBPH (cval) menjadi persentase akurasi (0.0 - 1.0).
        Dengan 10 sampel biometrik dan augmentasi, cval <= 55 memetakan akurasi ke range 88% - 95%+.
        cval <= 35  -> 94% - 98%
        cval <= 55  -> 88% - 94%
        cval <= 72  -> 76% - 88%
        cval <= 80  -> 65% - 76%
        """
        if cval <= 35.0:
            return round(0.94 + (35.0 - cval) / 35.0 * 0.04, 2)
        elif cval <= 55.0:
            return round(0.88 + (55.0 - cval) / 20.0 * 0.06, 2)
        elif cval <= 72.0:
            return round(0.76 + (72.0 - cval) / 17.0 * 0.12, 2)
        elif cval <= 80.0:
            return round(0.65 + (80.0 - cval) / 8.0 * 0.11, 2)
        else:
            return round(max(0.55, 0.65 - (cval - 80.0) / 20.0 * 0.10), 2)

    def load_dataset(self):
        """Memuat dataset wajah, menerapkan Bilateral Filter + CLAHE, dan Auto-Augmentasi LBPH secara thread-safe."""
        faces, labels = [], []
        curr_id = 1
        new_labels_map = {}
        if os.path.exists(self.dataset_dir):
            for folder in sorted(os.listdir(self.dataset_dir)):
                folder_path = os.path.join(self.dataset_dir, folder)
                if os.path.isdir(folder_path):
                    parts = folder.split("_", 1)
                    nim = parts[0]
                    name = parts[1] if len(parts) > 1 else "Unknown"
                    folder_faces = 0
                    for img_f in sorted(os.listdir(folder_path)):
                        if img_f.endswith(".jpg") or img_f.endswith(".png"):
                            img = cv2.imread(
                                os.path.join(folder_path, img_f), cv2.IMREAD_GRAYSCALE
                            )
                            if img is not None:
                                prep = self.preprocess_face(img)
                                augs = self.augment_face(prep)
                                for aug in augs:
                                    faces.append(aug)
                                    labels.append(curr_id)
                                folder_faces += 1
                    if folder_faces > 0:
                        new_labels_map[curr_id] = {"nim": nim, "name": name}
                        curr_id += 1
        new_recognizer = cv2.face.LBPHFaceRecognizer_create(
            radius=1, neighbors=8, grid_x=8, grid_y=8
        )
        if len(faces) > 0:
            new_recognizer.train(faces, np.array(labels))
            print(f"[VISION ENGINE] Model LBPH (CLAHE + Bilateral + Augmentasi) dilatih dengan {len(faces)} sampel ({len(new_labels_map)} mahasiswa terdaftar).")
        else:
            new_labels_map = {}
        with self.model_lock:
            self.recognizer = new_recognizer
            self.labels_map = new_labels_map

    @staticmethod
    def _extract_largest_face_roi(detections, gray: np.ndarray, iw: int, ih: int):
        """Ambil bounding box wajah terbesar dengan padding 12% untuk perekaman & ekstraksi video."""
        if not detections:
            return None, None, None
        max_area = 0
        best_det = None
        best_roi = None
        best_coords = None
        for det in detections:
            bbox = det.location_data.relative_bounding_box
            raw_x = int(bbox.xmin * iw)
            raw_y = int(bbox.ymin * ih)
            raw_w = int(bbox.width * iw)
            raw_h = int(bbox.height * ih)

            pad_w = int(raw_w * 0.12)
            pad_h = int(raw_h * 0.12)
            x = max(0, raw_x - pad_w)
            y = max(0, raw_y - pad_h)
            w = min(iw - x, raw_w + 2 * pad_w)
            h = min(ih - y, raw_h + 2 * pad_h)

            if w * h > max_area and w > 45 and h > 45:
                roi = gray[y : y + h, x : x + w]
                if roi.size > 0:
                    max_area = w * h
                    best_det = det
                    best_roi = roi
                    best_coords = (x, y, w, h)
        return best_det, best_roi, best_coords

    def evaluate_enrollment_frame_quality(self, detection, iw: int, ih: int, face_roi: np.ndarray):
        """Evaluasi ketajaman (Laplacian), iluminasi, dan visibilitas wajah saat perekaman video kontinu."""
        blur_score = float(cv2.Laplacian(face_roi, cv2.CV_64F).var())
        mean_lum = float(np.mean(face_roi))

        if mean_lum < 28.0:
            return False, False, blur_score, mean_lum, "Pencahayaan Terlalu Gelap! Nyalakan Lampu", (0, 0, 240)
        if mean_lum > 240.0:
            return False, False, blur_score, mean_lum, "Pencahayaan Terlalu Silau! Jauhi Sorot Lampu", (0, 0, 240)

        keypoints = detection.location_data.relative_keypoints
        if not keypoints or len(keypoints) < 4:
            return False, False, blur_score, mean_lum, "Posisikan Wajah Terlihat Jelas di Kamera", (0, 165, 255)

        re_x = keypoints[0].x * iw
        le_x = keypoints[1].x * iw
        if abs(re_x - le_x) < 12:
            return False, False, blur_score, mean_lum, "Wajah Terlalu Jauh! Maju sedikit", (0, 165, 255)

        if blur_score < 16.0:
            return True, False, blur_score, mean_lum, "Gerak Terlalu Cepat! Perlambat Gerakan", (0, 140, 255)
        if blur_score < 24.0:
            return True, False, blur_score, mean_lum, "Gerakkan Kepala Perlahan Agar Frame Tajam", (0, 200, 255)

        return True, True, blur_score, mean_lum, "Wajah Tajam & Pencahayaan Baik — Lanjutkan Gerakan", (52, 211, 153)

    @staticmethod
    def _open_enroll_video_writer(user_dir: str, width: int, height: int, fps: float = 15.0):
        """Buka VideoWriter (.mp4 mp4v, fallback .avi MJPG) untuk menyimpan video registrasi terpandu."""
        candidates = [
            ("mp4v", "enroll_recording_tmp.mp4", "enrollment_video.mp4"),
            ("MJPG", "enroll_recording_tmp.avi", "enrollment_video.avi"),
        ]
        for fourcc_str, tmp_name, final_name in candidates:
            tmp_path = os.path.join(user_dir, tmp_name)
            final_path = os.path.join(user_dir, final_name)
            writer = cv2.VideoWriter(tmp_path, cv2.VideoWriter_fourcc(*fourcc_str), fps, (width, height))
            if writer is not None and writer.isOpened():
                return writer, tmp_path, final_path
            if writer is not None:
                writer.release()
            if os.path.exists(tmp_path):
                try:
                    os.remove(tmp_path)
                except OSError:
                    pass
        return None, None, None

    @staticmethod
    def _select_keyframes_from_candidates(
        candidates: list, total_duration: float, target_count: int = VIDEO_TARGET_FRAMES
    ) -> list:
        """
        Pilih hingga target_count (25) frame wajah paling tajam secara merata di seluruh segmen waktu video.
        Setiap segmen memilih frame dengan Laplacian blur_score tertinggi untuk menghindari motion blur dan redundansi.
        """
        if not candidates:
            return []

        usable = [c for c in candidates if 25.0 <= c["lum"] <= 245.0]
        if not usable:
            usable = list(candidates)

        span = max(total_duration, usable[-1]["t_sec"] - usable[0]["t_sec"], 1.0)
        n_bins = min(target_count, len(usable))
        bin_width = span / float(n_bins)

        chosen = []
        chosen_ids = set()

        for b in range(n_bins):
            t_start = b * bin_width
            t_end = (b + 1) * bin_width + (1e-6 if b == n_bins - 1 else 0.0)
            in_bin = [c for c in usable if t_start <= c["t_sec"] < t_end and c["idx"] not in chosen_ids]
            if not in_bin:
                continue
            sharp_in_bin = [c for c in in_bin if c["blur"] >= 24.0]
            pool = sharp_in_bin if sharp_in_bin else [c for c in in_bin if c["blur"] >= 10.0] or in_bin
            best = max(pool, key=lambda c: c["blur"])
            chosen.append(best)
            chosen_ids.add(best["idx"])

        # Lengkapi kuota bila ada sub-segmen kosong (mis. kedip/jeda), tetap utamakan jarak antar frame & ketajaman
        if len(chosen) < min(target_count, len(usable)):
            remaining = sorted(
                [c for c in usable if c["idx"] not in chosen_ids],
                key=lambda c: c["blur"],
                reverse=True,
            )
            min_gap = 2
            for cand in remaining:
                if len(chosen) >= target_count:
                    break
                if all(abs(cand["idx"] - ex["idx"]) >= min_gap for ex in chosen):
                    chosen.append(cand)
                    chosen_ids.add(cand["idx"])
            # Jika masih kurang karena video pendek, izinkan jarak 1 frame
            if len(chosen) < min(target_count, len(usable)):
                for cand in remaining:
                    if len(chosen) >= target_count:
                        break
                    if cand["idx"] not in chosen_ids:
                        chosen.append(cand)
                        chosen_ids.add(cand["idx"])

        chosen.sort(key=lambda c: c["idx"])
        return chosen

    def _process_enrollment_video(self, job: dict):
        """Ekstrak frame wajah terbaik dari file video terpandu, simpan ke dataset, dan latih ulang LBPH."""
        session_id = job["session_id"]
        user_dir = job["user_dir"]
        temp_video_path = job["temp_video_path"]
        final_video_path = job["final_video_path"]
        frame_timestamps = job.get("frame_timestamps", [])
        nim = job["nim"]
        name = job["name"]

        def _is_session_active() -> bool:
            with self.enroll_lock:
                return bool(
                    self.enrolling_user
                    and self.enrolling_user.get("session_id") == session_id
                    and not self.enrolling_user.get("cancel_requested", False)
                )

        def _fail_session(msg: str):
            if temp_video_path and os.path.exists(temp_video_path):
                try:
                    os.remove(temp_video_path)
                except OSError:
                    pass
            with self.enroll_lock:
                if self.enrolling_user and self.enrolling_user.get("session_id") == session_id:
                    self.enrolling_user["status"] = "error"
                    self.enrolling_user["error_msg"] = msg
                    self.enrolling_user["feedback_msg"] = msg
                    self.enrolling_user["done_timestamp"] = time.time()

        try:
            if not temp_video_path or not os.path.exists(temp_video_path):
                _fail_session("File video rekaman sementara tidak ditemukan. Silakan rekam ulang.")
                return

            cap_vid = cv2.VideoCapture(temp_video_path)
            if not cap_vid.isOpened():
                _fail_session("Video rekaman tidak dapat dibaca oleh OpenCV. Silakan rekam ulang.")
                return

            vid_fps = cap_vid.get(cv2.CAP_PROP_FPS) or job.get("video_fps") or 15.0
            candidates = []
            idx = 0

            with self.mp_face.FaceDetection(min_detection_confidence=0.45, model_selection=0) as vid_detector:
                while True:
                    if not _is_session_active():
                        cap_vid.release()
                        if os.path.exists(temp_video_path):
                            try:
                                os.remove(temp_video_path)
                            except OSError:
                                pass
                        return
                    ret, vframe = cap_vid.read()
                    if not ret or vframe is None:
                        break

                    ih, iw, _ = vframe.shape
                    rgb = cv2.cvtColor(vframe, cv2.COLOR_BGR2RGB)
                    gray = cv2.cvtColor(vframe, cv2.COLOR_BGR2GRAY)
                    results = vid_detector.process(rgb)

                    _, best_roi, _ = self._extract_largest_face_roi(results.detections, gray, iw, ih)
                    if best_roi is not None:
                        blur_score = float(cv2.Laplacian(best_roi, cv2.CV_64F).var())
                        mean_lum = float(np.mean(best_roi))
                        t_sec = (
                            frame_timestamps[idx]
                            if idx < len(frame_timestamps)
                            else round(idx / max(vid_fps, 1.0), 3)
                        )
                        candidates.append({
                            "idx": idx,
                            "t_sec": t_sec,
                            "blur": blur_score,
                            "lum": mean_lum,
                            "roi": best_roi,
                        })
                    idx += 1

            cap_vid.release()

            actual_duration = job.get("actual_duration") or (
                frame_timestamps[-1] if frame_timestamps else (idx / max(vid_fps, 1.0))
            )
            selected = self._select_keyframes_from_candidates(
                candidates, actual_duration, VIDEO_TARGET_FRAMES
            )

            if len(selected) < 5:
                _fail_session(
                    f"Wajah hanya terdeteksi layak pada {len(selected)} frame video (minimal 5 frame). "
                    "Pastikan wajah terlihat jelas dengan cahaya cukup, lalu rekam ulang."
                )
                return

            if not _is_session_active():
                if os.path.exists(temp_video_path):
                    try:
                        os.remove(temp_video_path)
                    except OSError:
                        pass
                return

            # Hapus gambar lama HANYA setelah frame baru dari video siap disimpan
            for old_f in os.listdir(user_dir):
                if old_f.lower().endswith((".jpg", ".jpeg", ".png")):
                    try:
                        os.remove(os.path.join(user_dir, old_f))
                    except OSError:
                        pass

            for i, cand in enumerate(selected, start=1):
                face_resized = cv2.resize(cand["roi"], (200, 200))
                out_path = os.path.join(user_dir, f"face_{i:02d}.jpg")
                cv2.imwrite(out_path, face_resized)

            # Simpan video final (overwrite jika ada rekaman lama & bersihkan ekstensi berbeda)
            if os.path.exists(final_video_path):
                try:
                    os.remove(final_video_path)
                except OSError:
                    pass
            os.replace(temp_video_path, final_video_path)

            alt_video = os.path.join(
                user_dir,
                "enrollment_video.avi" if final_video_path.endswith(".mp4") else "enrollment_video.mp4",
            )
            if os.path.exists(alt_video):
                try:
                    os.remove(alt_video)
                except OSError:
                    pass

            blurs = [round(c["blur"], 2) for c in selected]
            avg_blur = round(sum(blurs) / len(blurs), 2)
            meta = {
                "nim": nim,
                "name": name,
                "mode": "guided_video",
                "duration_seconds": round(float(actual_duration), 2),
                "total_video_frames": idx,
                "detected_face_frames": len(candidates),
                "extracted_frames": len(selected),
                "augmented_samples": len(selected) * AUGMENTATIONS_PER_FRAME,
                "avg_blur_score": avg_blur,
                "min_blur_score": min(blurs),
                "max_blur_score": max(blurs),
                "video_file": os.path.basename(final_video_path),
                "created_at": datetime.now().isoformat(timespec="seconds"),
            }
            with open(os.path.join(user_dir, "enrollment_meta.json"), "w", encoding="utf-8") as mf:
                json.dump(meta, mf, indent=2, ensure_ascii=False)

            print(
                f"🎬 Video Terpandu selesai untuk {name} ({nim}): {idx} frame video -> "
                f"{len(selected)} frame terbaik (avg blur {avg_blur}) -> {len(selected) * AUGMENTATIONS_PER_FRAME} sampel LBPH."
            )

            # Latih ulang LBPH secara thread-safe
            self.load_dataset()

            with self.enroll_lock:
                if self.enrolling_user and self.enrolling_user.get("session_id") == session_id:
                    self.enrolling_user["status"] = "done"
                    self.enrolling_user["samples"] = len(selected)
                    self.enrolling_user["max_samples"] = len(selected)
                    self.enrolling_user["avg_blur_score"] = avg_blur
                    self.enrolling_user["video_filename"] = os.path.basename(final_video_path)
                    self.enrolling_user["feedback_msg"] = (
                        f"Video selesai! {len(selected)} frame terbaik diekstrak ({len(selected) * AUGMENTATIONS_PER_FRAME} sampel latih LBPH)."
                    )
                    self.enrolling_user["done_timestamp"] = time.time()
        except Exception as exc:
            print(f"[ENROLL VIDEO ERROR] {exc}")
            _fail_session(f"Terjadi kesalahan saat memproses video: {exc}")

    def start_enrollment(self, nim: str, name: str):
        """Memulai proses registrasi biometrik via 1 sesi Rekam Video Terpandu (5 fase kontinu)."""
        safe_nim = re.sub(r'[\\/:*?"<>|.]+', '_', str(nim).strip())
        safe_name = re.sub(r'[\\/:*?"<>|]+', '_', str(name).strip())
        target_folder_name = f"{safe_nim}_{safe_name}"
        if os.path.exists(self.dataset_dir):
            for folder in os.listdir(self.dataset_dir):
                if (folder == safe_nim or folder.startswith(f"{safe_nim}_")) and folder != target_folder_name:
                    old_path = os.path.join(self.dataset_dir, folder)
                    if os.path.isdir(old_path):
                        shutil.rmtree(old_path, ignore_errors=True)
        user_dir = os.path.join(self.dataset_dir, target_folder_name)
        os.makedirs(user_dir, exist_ok=True)
        now = time.time()

        # Prioritas: enrollment aktif → ingress aktif → kamera apapun yang aktif
        if self.camera_active.get("enrollment", False) and CAMERA_CONFIG["enrollment"]["index"] >= 0:
            self.enroll_camera_role = "enrollment"
            print(f"[ENROLLMENT] Menggunakan KAMERA ENROLLMENT (Index {CAMERA_CONFIG['enrollment']['index']}) untuk {name} ({nim})")
        elif self.camera_active.get("ingress", False) and CAMERA_CONFIG["ingress"]["index"] >= 0:
            self.enroll_camera_role = "ingress"
            print(f"[ENROLLMENT] Fallback ke KAMERA INGRESS (Index {CAMERA_CONFIG['ingress']['index']}) untuk {name} ({nim})")
        elif self.camera_active.get("egress", False) and CAMERA_CONFIG["egress"]["index"] >= 0:
            self.enroll_camera_role = "egress"
            print(f"[ENROLLMENT] Fallback ke KAMERA EGRESS (Index {CAMERA_CONFIG['egress']['index']}) untuk {name} ({nim})")
        else:
            self.enroll_camera_role = "enrollment"
            print(f"[ENROLLMENT] Tidak ada kamera aktif. Menampilkan standby frame untuk {name} ({nim})")

        with self.enroll_lock:
            old = self.enrolling_user
            if old:
                old_writer = old.get("video_writer")
                if old_writer is not None:
                    try:
                        old_writer.release()
                    except Exception:
                        pass
                old_tmp = old.get("temp_video_path")
                if old_tmp and os.path.exists(old_tmp):
                    try:
                        os.remove(old_tmp)
                    except OSError:
                        pass

            self.enrolling_user = {
                "session_id": str(uuid.uuid4()),
                "nim": nim,
                "name": name,
                "user_dir": user_dir,
                "status": "preparing",
                "samples": 0,
                "max_samples": VIDEO_TARGET_FRAMES,
                "recorded_frames": 0,
                "valid_face_frames": 0,
                "prep_start_time": now,
                "record_start_time": None,
                "elapsed_seconds": 0.0,
                "total_seconds": VIDEO_MAX_DURATION,
                "current_phase": 1,
                "total_phases": len(ENROLL_VIDEO_PHASES),
                "countdown": int(np.ceil(VIDEO_PREP_SECONDS)),
                "pose_valid": False,
                "sharp_valid": False,
                "blur_score": 0.0,
                "feedback_msg": "Bersiap di depan kamera, perekaman video terpandu segera dimulai...",
                "error_msg": None,
                "avg_blur_score": 0.0,
                "video_filename": "",
                "temp_video_path": None,
                "final_video_path": None,
                "video_writer": None,
                "video_fps": 15.0,
                "last_written_at": 0.0,
                "frame_timestamps": [],
                "finish_requested": False,
                "cancel_requested": False,
                "start_time": now,
                "done_timestamp": None,
            }

    def trigger_snap(self):
        """Alias kompatibel untuk menyelesaikan perekaman video terpandu lebih awal dan langsung ekstrak frame."""
        with self.enroll_lock:
            if not self.enrolling_user:
                return
            st = self.enrolling_user.get("status")
            if st == "preparing":
                # Lewati masa persiapan langsung ke perekaman
                self.enrolling_user["prep_start_time"] = time.time() - VIDEO_PREP_SECONDS
            elif st == "recording":
                self.enrolling_user["finish_requested"] = True

    def cancel_enrollment(self):
        with self.enroll_lock:
            sess = self.enrolling_user
            if sess:
                sess["cancel_requested"] = True
                writer = sess.get("video_writer")
                if writer is not None:
                    try:
                        writer.release()
                    except Exception:
                        pass
                    sess["video_writer"] = None
                tmp_path = sess.get("temp_video_path")
                if tmp_path and os.path.exists(tmp_path):
                    try:
                        os.remove(tmp_path)
                    except OSError:
                        pass
                u_dir = sess.get("user_dir")
                if u_dir and os.path.isdir(u_dir) and len(os.listdir(u_dir)) == 0:
                    try:
                        os.rmdir(u_dir)
                    except OSError:
                        pass
            self.enrolling_user = None

    def stop_worker(self, role: str, timeout: float = 2.0):
        """Hentikan worker thread untuk role tertentu secara aman tanpa menyentuh cap dari luar thread."""
        self._stop_flags[role] = True
        self.camera_active[role] = False

        thread = self.threads.get(role)
        if thread and thread.is_alive() and thread != threading.current_thread():
            thread.join(timeout=timeout)
            if thread.is_alive():
                print(f"[CAM WARNING] Thread worker '{role}' belum selesai dalam {timeout}s.")

        self.latest_frames[role] = self._create_placeholder(role, "Kamera dinonaktifkan...")

    def start_worker(self, role: str):
        """Jalankan worker thread baru untuk role tertentu."""
        self._stop_flags[role] = False
        self.camera_active[role] = False
        self.latest_frames[role] = self._create_placeholder(role, "Menghubungkan kamera...")

        t = threading.Thread(target=self._camera_worker, args=(role,), daemon=True)
        t.start()
        self.threads[role] = t
        print(f"[CAM START] Worker '{role}' dimulai pada index {CAMERA_CONFIG[role]['index']}")

    def restart_role_worker(self, role: str):
        """Hentikan worker lama lalu jalankan worker baru dengan aman."""
        self.batch_reassign_cameras({role: CAMERA_CONFIG[role]["index"]})

    def batch_reassign_cameras(self, new_assignments: Dict[str, int]) -> Dict[str, Any]:
        """
        Mengubah konfigurasi satu atau lebih role kamera secara serentak dan aman tanpa crash.
        Semua worker kamera dihentikan dan dilepas DAHULU sebelum indeks baru diinisialisasi.
        Mencegah tabrakan handle DirectShow / lock device di Windows.
        """
        with self.camera_transition_lock:
            valid_roles = ["enrollment", "ingress", "egress"]
            roles_to_update = [r for r in valid_roles if r in new_assignments]

            # Cek apakah ada perubahan indeks dari konfigurasi saat ini
            has_changes = any(
                new_assignments.get(r) != CAMERA_CONFIG[r]["index"]
                for r in roles_to_update
            )
            if not has_changes:
                print("[CAM BATCH REASSIGN] Konfigurasi sudah sesuai dengan kondisi aktif saat ini.")
                return {
                    "status": "success",
                    "message": "Konfigurasi kamera sudah aktif (tidak ada perubahan index).",
                    "cameras": {
                        r: {
                            "index": CAMERA_CONFIG[r]["index"],
                            "label": CAMERA_CONFIG[r]["label"],
                            "direction": CAMERA_CONFIG[r]["direction"],
                            "available": CAMERA_CONFIG[r]["index"] >= 0
                        }
                        for r in valid_roles
                    }
                }

            print(f"[CAM BATCH REASSIGN] Memulai reassign aman untuk roles: {roles_to_update}...")
            print(f"[CAM BATCH REASSIGN] Target assignments: {new_assignments}")

            # 1. Hentikan SEMUA role yang akan diupdate terlebih dahulu agar worker melepas capture di thread-nya
            for role in roles_to_update:
                self.stop_worker(role, timeout=2.0)

            # Jeda 350ms agar driver Windows DirectShow melepas resource hardware sepenuhnya
            time.sleep(0.35)

            # 2. Update konfigurasi CAMERA_CONFIG
            role_labels = {
                "enrollment": "KAMERA 3: REGISTRASI (KAMERA LAPTOP)",
                "ingress":    "KAMERA 1: INGRESS (PINTU MASUK)",
                "egress":     "KAMERA 2: EGRESS (PINTU KELUAR)",
            }
            role_directions = {
                "enrollment": "Daftar",
                "ingress":    "Masuk",
                "egress":     "Keluar",
            }

            for role in roles_to_update:
                target_idx = new_assignments[role]
                if target_idx == -1:
                    cam_data = {"index": -1, "backend": cv2.CAP_DSHOW, "fourcc": "MJPG"}
                else:
                    cam_data = next((c for c in _DETECTED_CAMERAS if c["index"] == target_idx), None)
                    if cam_data is None:
                        cam_data = {"index": target_idx, "backend": cv2.CAP_DSHOW, "fourcc": "MJPG"}

                CAMERA_CONFIG[role] = {
                    "index":     cam_data["index"],
                    "backend":   cam_data["backend"],
                    "fourcc":    cam_data.get("fourcc", "MJPG"),
                    "width":     640,
                    "height":    480,
                    "label":     role_labels[role],
                    "direction": role_directions[role],
                }

            # 3. Jalankan kembali worker satu per satu secara berurutan dengan jeda 200ms
            for role in roles_to_update:
                self.start_worker(role)
                time.sleep(0.2)

            print("[CAM BATCH REASSIGN] Selesai dengan sukses!")
            return {
                "status": "success",
                "message": "Konfigurasi kamera berhasil diterapkan serentak.",
                "cameras": {
                    r: {
                        "index": CAMERA_CONFIG[r]["index"],
                        "label": CAMERA_CONFIG[r]["label"],
                        "direction": CAMERA_CONFIG[r]["direction"],
                        "available": CAMERA_CONFIG[r]["index"] >= 0
                    }
                    for r in valid_roles
                }
            }

    def _get_camera_capture(self, role: str):
        cfg = CAMERA_CONFIG[role]

        # Index -1 berarti kamera tidak terdeteksi saat startup
        if cfg["index"] < 0:
            return None

        try:
            cap = cv2.VideoCapture(cfg["index"], cfg["backend"])
            if not cap.isOpened():
                # Fallback: coba backend lain
                alt_backend = cv2.CAP_MSMF if cfg["backend"] == cv2.CAP_DSHOW else cv2.CAP_DSHOW
                cap = cv2.VideoCapture(cfg["index"], alt_backend)
            if not cap.isOpened():
                return None

            # Set FOURCC sebelum set resolusi agar handshake sensor berjalan benar
            if cfg.get("fourcc"):
                try:
                    cap.set(cv2.CAP_PROP_FOURCC, cv2.VideoWriter_fourcc(*cfg["fourcc"]))
                except Exception:
                    pass

            cap.set(cv2.CAP_PROP_FRAME_WIDTH, cfg.get("width", 640))
            cap.set(cv2.CAP_PROP_FRAME_HEIGHT, cfg.get("height", 480))

            # Flush 3 frame pertama untuk handshake auto-exposure sensor
            for _ in range(3):
                if self._stop_flags.get(role, False):
                    cap.release()
                    return None
                cap.read()

            return cap
        except Exception as e:
            print(f"[CAM CAPTURE ERROR] Gagal inisialisasi kamera {role} index {cfg.get('index')}: {e}")
            return None

    def _is_duplicate(self, nim: str, role: str) -> bool:
        now = time.time()
        cooldown_key = f"{nim}_{role}"

        # Cek apakah perlintasan ini menyelesaikan handover dari kamera lawan
        opposite_queue = "entry" if role == "egress" else ("exit" if role == "ingress" else None)
        is_completing_handover = False
        if opposite_queue:
            with self.handover_lock:
                pending_item = self.pending_handovers[opposite_queue].get(nim)
                if pending_item and (now - pending_item["timestamp"]) <= self.HANDOVER_TIMEOUT:
                    is_completing_handover = True

        with self.global_lock:
            if now - self.cooldown_map.get(cooldown_key, 0) < COOLDOWN_SECONDS:
                return True
            if not is_completing_handover:
                last_time = self.global_last_log.get(nim, 0)
                if now - last_time < T_WINDOW:
                    return True
            self.global_last_log[nim] = now
            self.cooldown_map[cooldown_key] = now
        return False

    def _record_attendance_log(
        self,
        nim: str,
        name: str,
        direction: str,
        confidence: float,
        snapshot_url: Optional[str],
        camera_label: str,
    ) -> Optional[Any]:
        """
        Mencatat presensi terverifikasi ke database secara thread-safe,
        memvalidasi sesi perkuliahan aktif dan KRS mahasiswa, serta
        menyiarkan event NEW_ATTENDANCE dan HANDOVER_STATUS melalui WebSocket.
        """
        db_sess = SessionLocal()
        try:
            # 1. Cek sesi perkuliahan aktif (mode jam riil atau override manual)
            active_course = crud.get_active_course(db_sess)
            if not active_course:
                print(f"ℹ️ [PRESENSI DIABAIKAN] {name} ({nim}) -> {direction}, namun TIDAK ADA sesi mata kuliah aktif.")
                return None

            # 2. Validasi kepesertaan KRS: jika mahasiswa tidak mengontrak mata kuliah ini, jangan catat presensi
            u_obj = crud.get_user_by_nim(db_sess, nim)
            if u_obj and not crud.check_student_krs_enrollment(db_sess, active_course.id, u_obj.id):
                print(f"🚫 [KRS FILTER] {name} ({nim}) melintas di kamera, namun TIDAK mengontrak mata kuliah {active_course.nama_mk}. Presensi diabaikan.")
                manager.broadcast_sync({
                    "event": "NON_ENROLLED_STUDENT_DETECTED",
                    "data": {
                        "nim_nip": nim,
                        "name": name,
                        "course_name": active_course.nama_mk,
                        "message": f"Mahasiswa {name} ({nim}) melintas di kelas, namun tidak mengontrak mata kuliah {active_course.nama_mk} (Bukan Peserta KRS)."
                    }
                })
                return None

            active_pertemuan = active_course.pertemuan_aktif or 1

            # 3. Cek status keberadaan fisik mahasiswa hari ini pada mata kuliah & pertemuan ini (anti-duplikasi arah)
            curr_presence = crud.get_student_current_presence(
                db_sess, nim, course_name=active_course.nama_mk, pertemuan=active_pertemuan
            )
            if curr_presence == direction:
                if direction == "Masuk":
                    print(f"⚠️ [PRESENSI DIABAIKAN] {name} ({nim}) SUDAH BERADA DI DALAM KELAS ('Masuk'). Harus keluar terlebih dahulu.")
                else:
                    print(f"⚠️ [PRESENSI DIABAIKAN] {name} ({nim}) SUDAH BERADA DI LUAR KELAS ('Keluar'). Harus masuk terlebih dahulu.")
                return None

            # 4. Simpan data presensi resmi ke database
            log_entry = crud.create_attendance(
                db_sess,
                schemas.AttendanceCreate(
                    nim_nip=nim,
                    name=name,
                    pertemuan=active_pertemuan,
                    direction=direction,
                    confidence=confidence,
                    camera_id=f"FUSI MULTI-KAMERA ({camera_label})",
                    snapshot_url=snapshot_url,
                ),
            )
            if log_entry:
                print(f"🎉 [PRESENSI TERCATAT RESMI] {name} ({nim}) -> {direction} | Status: {log_entry.status_kehadiran} | MK: {log_entry.course_name} (P#{log_entry.pertemuan})")

                # Broadcast instan via WebSocket
                manager.broadcast_sync({
                    "event": "NEW_ATTENDANCE",
                    "data": {
                        "id": log_entry.id,
                        "nim_nip": log_entry.nim_nip,
                        "name": log_entry.name,
                        "prodi": log_entry.prodi,
                        "course_name": log_entry.course_name,
                        "pertemuan": log_entry.pertemuan,
                        "status_kehadiran": log_entry.status_kehadiran,
                        "direction": log_entry.direction,
                        "camera_id": log_entry.camera_id,
                        "confidence": log_entry.confidence,
                        "snapshot_url": log_entry.snapshot_url,
                        "durasi_menit": log_entry.durasi_menit,
                        "timestamp": log_entry.timestamp.strftime("%Y-%m-%d %H:%M:%S"),
                    }
                })

                manager.broadcast_sync({
                    "event": "HANDOVER_STATUS",
                    "data": {
                        "nim_nip": nim,
                        "name": name,
                        "direction": direction,
                        "stage": "verified",
                        "message": f"Kehadiran {name} ({direction}) berhasil diverifikasi fusi asimetris multi-kamera."
                    }
                })
                return log_entry
        except Exception as err:
            print(f"[DB ATTENDANCE ERROR] {err}")
        finally:
            db_sess.close()
        return None

    def _camera_worker(self, role: str):
        """Worker thread independen per kamera fisik."""
        cfg = CAMERA_CONFIG[role]
        cap = self._get_camera_capture(role)
        self.active_caps[role] = cap
        prev_y = {}
        # Ingress & Egress (kamera pintu masuk/keluar kelas): model_selection=1 (Full-Range up to 5 meter)
        # Enrollment (webcam laptop meja): model_selection=0 (Short-Range 0-2 meter)
        is_surveillance = (role in ["ingress", "egress"])
        det_model = 1 if is_surveillance else 0
        det_conf = 0.42 if is_surveillance else 0.50
        detector = self.mp_face.FaceDetection(
            min_detection_confidence=det_conf, model_selection=det_model
        )
        last_reconnect_time = time.time()

        # Pelacak Massa Tubuh (Body Motion Subtractor MOG2) untuk Verifikasi Asimetris
        bg_subtractor = cv2.createBackgroundSubtractorMOG2(history=300, varThreshold=30, detectShadows=False) if is_surveillance else None
        prev_body_y = None
        last_body_seen_time = 0.0
        last_body_verify_time = 0.0
        verified_banner: Optional[Dict[str, Any]] = None

        try:
            while self.running and not self._stop_flags.get(role, False):
                # Coba baca kamera fisik
                ret = False
                frame = None
                if cap and cap.isOpened():
                    ret, frame = cap.read()

                # Jika kamera tidak dapat dibuka / disconnect, render Standby Frame
                if not ret or frame is None:
                    self.camera_active[role] = False

                    # Jaga state video enrollment agar timer tidak berjalan saat kamera standby/putus
                    if role == self.enroll_camera_role:
                        standby_job = None
                        with self.enroll_lock:
                            sess = self.enrolling_user
                            if sess:
                                if sess.get("cancel_requested"):
                                    writer = sess.get("video_writer")
                                    if writer is not None:
                                        try:
                                            writer.release()
                                        except Exception:
                                            pass
                                        sess["video_writer"] = None
                                    tmp_p = sess.get("temp_video_path")
                                    if tmp_p and os.path.exists(tmp_p):
                                        try:
                                            os.remove(tmp_p)
                                        except OSError:
                                            pass
                                    self.enrolling_user = None
                                elif sess.get("status") in ("preparing", "recording"):
                                    sess["feedback_msg"] = "Kamera terputus/standby! Menghubungkan ulang kamera..."
                                    if sess.get("status") == "preparing" and sess.get("prep_start_time"):
                                        sess["prep_start_time"] += 0.1
                                    elif sess.get("status") == "recording":
                                        if sess.get("record_start_time"):
                                            sess["record_start_time"] += 0.1
                                        if sess.get("finish_requested") and sess.get("recorded_frames", 0) >= 5:
                                            writer = sess.get("video_writer")
                                            if writer is not None:
                                                try:
                                                    writer.release()
                                                except Exception:
                                                    pass
                                                sess["video_writer"] = None
                                            sess["status"] = "processing"
                                            sess["feedback_msg"] = "Memproses video rekaman & mengekstrak frame wajah..."
                                            standby_job = {
                                                "session_id": sess["session_id"],
                                                "nim": sess["nim"],
                                                "name": sess["name"],
                                                "user_dir": sess["user_dir"],
                                                "temp_video_path": sess["temp_video_path"],
                                                "final_video_path": sess["final_video_path"],
                                                "frame_timestamps": list(sess["frame_timestamps"]),
                                                "video_fps": sess["video_fps"],
                                                "actual_duration": sess.get("elapsed_seconds", 0.0),
                                            }
                        if standby_job is not None:
                            threading.Thread(
                                target=self._process_enrollment_video, args=(standby_job,), daemon=True
                            ).start()

                    blank = np.zeros((360, 480, 3), dtype=np.uint8)
                    blank[:] = (20, 24, 38)  # Warna gelap elegan

                    # Header Box
                    cv2.rectangle(blank, (0, 0), (480, 50), (15, 23, 42), -1)
                    cv2.putText(
                        blank,
                        cfg["label"],
                        (15, 32),
                        cv2.FONT_HERSHEY_SIMPLEX,
                        0.48,
                        (56, 189, 248),
                        1,
                    )

                    if role == "enrollment":
                        cv2.putText(
                            blank,
                            "[STANDBY] KAMERA LAPTOP BELUM TERDETEKSI",
                            (30, 160),
                            cv2.FONT_HERSHEY_SIMPLEX,
                            0.45,
                            (0, 165, 255),
                            1,
                        )
                        cv2.putText(
                            blank,
                            "Pastikan kamera laptop terpasang & tidak dipakai aplikasi lain",
                            (30, 195),
                            cv2.FONT_HERSHEY_SIMPLEX,
                            0.36,
                            (148, 163, 184),
                            1,
                        )
                    else:
                        cv2.putText(
                            blank,
                            f"{cfg['label']} OFFLINE / STANDBY",
                            (30, 160),
                            cv2.FONT_HERSHEY_SIMPLEX,
                            0.45,
                            (0, 165, 255),
                            1,
                        )
                        cv2.putText(
                            blank,
                            "Tancapkan USB Webcam ke Laptop untuk mengaktifkan",
                            (30, 195),
                            cv2.FONT_HERSHEY_SIMPLEX,
                            0.36,
                            (148, 163, 184),
                            1,
                        )

                    _, buf = cv2.imencode(".jpg", blank, [cv2.IMWRITE_JPEG_QUALITY, 75])
                    self.latest_frames[role] = buf.tobytes()
                    time.sleep(0.1)

                    # Coba reconnect berkala setiap 5 detik HANYA jika tidak sedang di-stop
                    now = time.time()
                    if now - last_reconnect_time >= 5.0 and not self._stop_flags.get(role, False):
                        last_reconnect_time = now
                        if cap is not None:
                            try:
                                cap.release()
                            except Exception:
                                pass
                        cap = self._get_camera_capture(role)
                        self.active_caps[role] = cap
                    continue

                # Kamera berhasil membaca frame aktif
                self.camera_active[role] = True
                frame = cv2.flip(frame, 1)
                ih, iw, _ = frame.shape
                line_y = int(ih / 2)

                rgb = cv2.cvtColor(frame, cv2.COLOR_BGR2RGB)
                gray = cv2.cvtColor(frame, cv2.COLOR_BGR2GRAY)
                results = detector.process(rgb)

                # =======================================================
                # 1. MODE PEREKAMAN VIDEO TERPANDU (ENROLLMENT)
                # =======================================================
                with self.enroll_lock:
                    if (
                        self.enrolling_user
                        and self.enrolling_user.get("status") in ("done", "error")
                        and self.enrolling_user.get("done_timestamp")
                    ):
                        timeout_s = 5.0 if self.enrolling_user.get("status") == "done" else 12.0
                        if (time.time() - self.enrolling_user["done_timestamp"]) > timeout_s:
                            self.enrolling_user = None
                    active_sess_snapshot = (
                        {
                            "status": self.enrolling_user.get("status"),
                            "name": self.enrolling_user.get("name", ""),
                            "samples": self.enrolling_user.get("samples", 0),
                            "error_msg": self.enrolling_user.get("error_msg", ""),
                        }
                        if (role == self.enroll_camera_role and self.enrolling_user)
                        else None
                    )

                enroll_hud_active = False

                if active_sess_snapshot and active_sess_snapshot["status"] == "done":
                    enroll_hud_active = True
                    cv2.rectangle(frame, (0, 0), (iw, 68), (16, 185, 129), -1)
                    cv2.putText(
                        frame,
                        f"SUKSES! {active_sess_snapshot['samples']} FRAME VIDEO DILATIH: {active_sess_snapshot['name'].upper()}",
                        (15, 28),
                        cv2.FONT_HERSHEY_SIMPLEX,
                        0.50,
                        (255, 255, 255),
                        2,
                    )
                    cv2.putText(
                        frame,
                        "Model AI LBPH Berhasil Diperbarui... Jendela Segera Tertutup",
                        (15, 54),
                        cv2.FONT_HERSHEY_SIMPLEX,
                        0.42,
                        (240, 253, 244),
                        1,
                    )
                elif active_sess_snapshot and active_sess_snapshot["status"] == "error":
                    enroll_hud_active = True
                    cv2.rectangle(frame, (0, 0), (iw, 68), (185, 28, 28), -1)
                    cv2.putText(
                        frame,
                        "EKSTRAKSI VIDEO GAGAL - SILAKAN REKAM ULANG",
                        (15, 28),
                        cv2.FONT_HERSHEY_SIMPLEX,
                        0.52,
                        (255, 255, 255),
                        2,
                    )
                    cv2.putText(
                        frame,
                        (active_sess_snapshot.get("error_msg") or "Wajah tidak terdeteksi cukup jelas")[:65],
                        (15, 54),
                        cv2.FONT_HERSHEY_SIMPLEX,
                        0.40,
                        (254, 226, 226),
                        1,
                    )
                elif active_sess_snapshot and active_sess_snapshot["status"] == "processing":
                    enroll_hud_active = True
                    cv2.rectangle(frame, (0, 0), (iw, 68), (30, 41, 59), -1)
                    cv2.putText(
                        frame,
                        f"MEMPROSES VIDEO: {active_sess_snapshot['name'].upper()}",
                        (15, 28),
                        cv2.FONT_HERSHEY_SIMPLEX,
                        0.52,
                        (56, 189, 248),
                        2,
                    )
                    cv2.putText(
                        frame,
                        "Mengekstrak frame wajah tajam & melatih LBPH... Harap tunggu",
                        (15, 54),
                        cv2.FONT_HERSHEY_SIMPLEX,
                        0.42,
                        (203, 213, 225),
                        1,
                    )
                elif active_sess_snapshot and active_sess_snapshot["status"] in ("preparing", "recording"):
                    enroll_hud_active = True
                    clean_enroll_frame = frame.copy()
                    now = time.time()

                    best_det, best_roi, best_coords = self._extract_largest_face_roi(
                        results.detections, gray, iw, ih
                    )
                    if best_det is not None and best_roi is not None:
                        x, y, w, h = best_coords
                        is_usable, is_sharp, blur_score, _, feedback, box_color = self.evaluate_enrollment_frame_quality(
                            best_det, iw, ih, best_roi
                        )
                    else:
                        x = y = w = h = 0
                        is_usable, is_sharp, blur_score = False, False, 0.0
                        feedback, box_color = "Posisikan Wajah di Depan Kamera", (0, 165, 255)

                    video_job = None
                    hud_state = None

                    with self.enroll_lock:
                        sess = self.enrolling_user
                        if sess and role == self.enroll_camera_role:
                            if sess.get("cancel_requested"):
                                writer = sess.get("video_writer")
                                if writer is not None:
                                    try:
                                        writer.release()
                                    except Exception:
                                        pass
                                    sess["video_writer"] = None
                                tmp_p = sess.get("temp_video_path")
                                if tmp_p and os.path.exists(tmp_p):
                                    try:
                                        os.remove(tmp_p)
                                    except OSError:
                                        pass
                                self.enrolling_user = None
                            elif sess["status"] == "preparing":
                                prep_elapsed = max(0.0, now - sess["prep_start_time"])
                                rem_prep = max(0.0, VIDEO_PREP_SECONDS - prep_elapsed)
                                sess["pose_valid"] = is_usable
                                sess["sharp_valid"] = is_sharp
                                sess["blur_score"] = round(blur_score, 1)
                                sess["countdown"] = max(1, int(np.ceil(rem_prep)))
                                sess["feedback_msg"] = (
                                    f"Bersiap! Perekaman dimulai dalam {max(1, int(np.ceil(rem_prep)))}s — {feedback}"
                                )

                                if prep_elapsed >= VIDEO_PREP_SECONDS:
                                    writer, tmp_p, final_p = self._open_enroll_video_writer(
                                        sess["user_dir"], iw, ih, sess["video_fps"]
                                    )
                                    if writer is None:
                                        sess["status"] = "error"
                                        sess["error_msg"] = "Gagal membuka perekam video OpenCV pada kamera ini."
                                        sess["feedback_msg"] = sess["error_msg"]
                                        sess["done_timestamp"] = now
                                    else:
                                        sess["status"] = "recording"
                                        sess["record_start_time"] = now
                                        sess["last_written_at"] = 0.0
                                        sess["temp_video_path"] = tmp_p
                                        sess["final_video_path"] = final_p
                                        sess["video_writer"] = writer
                                        sess["elapsed_seconds"] = 0.0
                                        sess["countdown"] = int(VIDEO_MAX_DURATION)

                                hud_state = {
                                    "status": sess["status"],
                                    "name": sess["name"],
                                    "phase_idx": 0,
                                    "elapsed": 0.0,
                                    "countdown": sess["countdown"],
                                    "recorded_frames": 0,
                                }
                            elif sess["status"] == "recording":
                                elapsed = max(0.0, now - (sess["record_start_time"] or now))
                                phase_idx = min(
                                    len(ENROLL_VIDEO_PHASES) - 1,
                                    int(elapsed // VIDEO_PHASE_SECONDS),
                                )
                                writer = sess.get("video_writer")

                                if writer is not None and (
                                    (now - sess.get("last_written_at", 0.0)) >= 0.045
                                    or sess.get("recorded_frames", 0) == 0
                                ):
                                    writer.write(clean_enroll_frame)
                                    sess["last_written_at"] = now
                                    sess["recorded_frames"] += 1
                                    sess["frame_timestamps"].append(round(elapsed, 3))
                                    if is_usable:
                                        sess["valid_face_frames"] += 1

                                sess["elapsed_seconds"] = round(elapsed, 2)
                                sess["current_phase"] = phase_idx + 1
                                sess["countdown"] = max(0, int(np.ceil(VIDEO_MAX_DURATION - elapsed)))
                                sess["pose_valid"] = is_usable
                                sess["sharp_valid"] = is_sharp
                                sess["blur_score"] = round(blur_score, 1)
                                sess["feedback_msg"] = feedback

                                hud_state = {
                                    "status": "recording",
                                    "name": sess["name"],
                                    "phase_idx": phase_idx,
                                    "elapsed": elapsed,
                                    "countdown": sess["countdown"],
                                    "recorded_frames": sess["recorded_frames"],
                                }

                                if elapsed >= VIDEO_MAX_DURATION or sess.get("finish_requested", False):
                                    if writer is not None:
                                        try:
                                            writer.release()
                                        except Exception:
                                            pass
                                        sess["video_writer"] = None
                                    sess["status"] = "processing"
                                    sess["feedback_msg"] = (
                                        "Video selesai direkam! Mengekstrak 25 frame terbaik & melatih model AI..."
                                    )
                                    video_job = {
                                        "session_id": sess["session_id"],
                                        "nim": sess["nim"],
                                        "name": sess["name"],
                                        "user_dir": sess["user_dir"],
                                        "temp_video_path": sess["temp_video_path"],
                                        "final_video_path": sess["final_video_path"],
                                        "frame_timestamps": list(sess["frame_timestamps"]),
                                        "video_fps": sess["video_fps"],
                                        "actual_duration": round(elapsed, 2),
                                    }

                    if video_job is not None:
                        threading.Thread(
                            target=self._process_enrollment_video, args=(video_job,), daemon=True
                        ).start()

                    # Overlay HUD di frame preview (tidak ikut masuk ke file video rekaman)
                    if hud_state:
                        phase_guide = ENROLL_VIDEO_PHASES[hud_state["phase_idx"]]
                        cv2.rectangle(frame, (0, 0), (iw, 72), (15, 23, 42), -1)

                        if hud_state["status"] == "preparing":
                            cv2.putText(
                                frame,
                                f"BERSIAP REKAM VIDEO ({hud_state['countdown']}s): {hud_state['name'].upper()}",
                                (15, 27),
                                cv2.FONT_HERSHEY_SIMPLEX,
                                0.52,
                                (250, 204, 21),
                                2,
                            )
                            cv2.putText(
                                frame,
                                "Posisikan wajah di tengah layar — ikuti panduan gerak otomatis",
                                (15, 53),
                                cv2.FONT_HERSHEY_SIMPLEX,
                                0.42,
                                (203, 213, 225),
                                1,
                            )
                            badge_lbl, badge_sub, badge_col = f"MULAI: {hud_state['countdown']}s", "PERSIAPAN", (250, 204, 21)
                        else:
                            cv2.circle(frame, (22, 22), 6, (0, 0, 255), -1)
                            cv2.putText(
                                frame,
                                f"REC VIDEO TERPANDU [{hud_state['elapsed']:.1f}s/{VIDEO_MAX_DURATION:.0f}s] - FASE {hud_state['phase_idx'] + 1}/{len(ENROLL_VIDEO_PHASES)}",
                                (36, 27),
                                cv2.FONT_HERSHEY_SIMPLEX,
                                0.48,
                                (56, 189, 248),
                                2,
                            )
                            cv2.putText(
                                frame,
                                f"GERAKAN: {phase_guide['prompt'].upper()}",
                                (15, 53),
                                cv2.FONT_HERSHEY_SIMPLEX,
                                0.46,
                                (52, 211, 153),
                                2,
                            )
                            badge_lbl = f"SISA: {hud_state['countdown']}s"
                            badge_sub = f"Frames: {hud_state['recorded_frames']} | Blur: {blur_score:.0f}"
                            badge_col = (239, 68, 68)

                            # Progress bar kontinu di bagian atas bawah header
                            prog_w = int(iw * min(1.0, hud_state["elapsed"] / VIDEO_MAX_DURATION))
                            cv2.rectangle(frame, (0, 68), (iw, 72), (30, 41, 59), -1)
                            cv2.rectangle(frame, (0, 68), (prog_w, 72), (52, 211, 153), -1)

                        cv2.rectangle(frame, (iw - 215, 8), (iw - 8, 62), (30, 41, 59), -1)
                        cv2.rectangle(frame, (iw - 215, 8), (iw - 8, 62), badge_col, 2)
                        cv2.putText(
                            frame,
                            badge_lbl,
                            (iw - 202, 32),
                            cv2.FONT_HERSHEY_SIMPLEX,
                            0.52,
                            badge_col,
                            2,
                        )
                        cv2.putText(
                            frame,
                            badge_sub,
                            (iw - 202, 52),
                            cv2.FONT_HERSHEY_SIMPLEX,
                            0.38,
                            (203, 213, 225),
                            1,
                        )

                    if best_det is not None and w > 0:
                        cv2.rectangle(frame, (x, y), (x + w, y + h), box_color, 2)
                        cv2.putText(
                            frame,
                            feedback,
                            (x, max(92, y - 10)),
                            cv2.FONT_HERSHEY_SIMPLEX,
                            0.46,
                            box_color,
                            2,
                        )
                    else:
                        cv2.putText(
                            frame,
                            "MENCARI WAJAH...",
                            (15, ih - 20),
                            cv2.FONT_HERSHEY_SIMPLEX,
                            0.55,
                            (239, 68, 68),
                            2,
                        )

                # =======================================================
                # 2. MODE PRESENSI MAHASISWA (INGRESS & EGRESS)
                # =======================================================
                elif role in ["ingress", "egress"]:
                    clean_frame = frame.copy()
                    # Gambar Garis Virtual Crossing
                    cv2.line(frame, (0, line_y), (iw, line_y), (0, 165, 255), 2)
                    if role == "ingress":
                        cv2.putText(
                            frame, ">> PINTU MASUK KELAS >>",
                            (iw - 230, line_y + 20),
                            cv2.FONT_HERSHEY_SIMPLEX, 0.45, (0, 255, 0), 1,
                        )
                    else:
                        cv2.putText(
                            frame, "<< PINTU KELUAR KELAS <<",
                            (iw - 240, line_y + 20),
                            cv2.FONT_HERSHEY_SIMPLEX, 0.45, (0, 165, 255), 1,
                        )

                    # ── Pelacakan Massa Tubuh (MOG2) untuk Verifikasi Fisik Lintas Kamera ──
                    body_crossed = False
                    largest_contour = None
                    body_bbox = None
                    now_frame = time.time()

                    if bg_subtractor is not None:
                        blurred_gray = cv2.GaussianBlur(gray, (7, 7), 0)
                        fg_mask = bg_subtractor.apply(blurred_gray)
                        morph_kernel = cv2.getStructuringElement(cv2.MORPH_RECT, (5, 5))
                        clean_mask = cv2.morphologyEx(fg_mask, cv2.MORPH_OPEN, morph_kernel)
                        clean_mask = cv2.morphologyEx(clean_mask, cv2.MORPH_DILATE, morph_kernel)

                        contours, _ = cv2.findContours(clean_mask, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
                        max_contour_area = 0
                        min_body_area = int(iw * ih * 0.065)  # Minimal ~6.5% area frame (massa tubuh manusia)

                        for c in contours:
                            a = cv2.contourArea(c)
                            if a > min_body_area and a > max_contour_area:
                                max_contour_area = a
                                largest_contour = c

                        if largest_contour is not None:
                            last_body_seen_time = now_frame
                            body_bbox = cv2.boundingRect(largest_contour)
                            M = cv2.moments(largest_contour)
                            if M["m00"] > 0:
                                bcx = int(M["m10"] / M["m00"])
                                bcy = int(M["m01"] / M["m00"])
                            else:
                                bcx = int(body_bbox[0] + body_bbox[2] / 2)
                                bcy = int(body_bbox[1] + body_bbox[3] / 2)

                            if prev_body_y is not None:
                                # Perlintasan garis virtual oleh massa tubuh dengan displacement minimal 12 piksel
                                if bcy > line_y >= prev_body_y and (bcy - prev_body_y) >= 12:
                                    body_crossed = True
                                elif bcy < line_y <= prev_body_y and (prev_body_y - bcy) >= 12:
                                    body_crossed = True
                            prev_body_y = bcy
                        else:
                            if (now_frame - last_body_seen_time) > 1.2:
                                prev_body_y = None

                    face_crossing_handled = False

                    if results.detections:
                        for det in results.detections:
                            bbox = det.location_data.relative_bounding_box
                            raw_x = int(bbox.xmin * iw)
                            raw_y = int(bbox.ymin * ih)
                            raw_w = int(bbox.width * iw)
                            raw_h = int(bbox.height * ih)

                            # Tambahkan padding 12% agar dahi dan garis rahang tidak terpotong
                            pad_w = int(raw_w * 0.12)
                            pad_h = int(raw_h * 0.12)
                            x = max(0, raw_x - pad_w)
                            y = max(0, raw_y - pad_h)
                            w = min(iw - x, raw_w + 2 * pad_w)
                            h = min(ih - y, raw_h + 2 * pad_h)

                            if w > 25 and h > 25:
                                # ── Langkah 1: Prediksi LBPH frame ini (thread-safe snapshot model) ──
                                raw_name = "Unknown"
                                raw_nim  = "000000"
                                raw_conf = 0.0

                                with self.model_lock:
                                    rec_ref = self.recognizer
                                    lmap_ref = self.labels_map

                                if len(lmap_ref) > 0:
                                    face_roi  = gray[y : y + h, x : x + w]
                                    mean_lum  = float(np.mean(face_roi))
                                    if mean_lum < 25.0:
                                        cv2.rectangle(frame, (x, y), (x + w, y + h), (0, 140, 255), 2)
                                        cv2.putText(
                                            frame, "Cahaya Terlalu Gelap",
                                            (x, y - 8),
                                            cv2.FONT_HERSHEY_SIMPLEX, 0.48, (0, 140, 255), 1,
                                        )
                                        continue

                                    face_prep = self.preprocess_face(face_roi)
                                    try:
                                        lid, cval = rec_ref.predict(face_prep)
                                        if cval < 72.0 and lid in lmap_ref:
                                            raw_name = lmap_ref[lid]["name"]
                                            raw_nim  = lmap_ref[lid]["nim"]
                                            raw_conf_raw = self.calculate_confidence(cval)
                                            # Temporal smoothing confidence antar frame
                                            prev_c   = self.confidence_history.get(raw_nim, raw_conf_raw)
                                            raw_conf = round(0.65 * raw_conf_raw + 0.35 * prev_c, 2)
                                            self.confidence_history[raw_nim] = raw_conf
                                    except Exception:
                                        pass

                                # ── Langkah 2: Temporal Voting ──
                                track_id = raw_nim if raw_nim != "000000" else f"unk_{x//40}_{y//40}"
                                name, nim, conf, confirmed = self._vote_identity(
                                    role, track_id, raw_name, raw_nim, raw_conf
                                )

                                now_track_ts = time.time()
                                face_cx = int(x + w / 2)
                                face_cy = int(y + h / 2)

                                # Bersihkan tracklet memory yang kedaluwarsa
                                expired_keys = [
                                    tk for tk, tv in self.tracklet_memory[role].items()
                                    if (now_track_ts - tv["timestamp"]) > self.MEMORY_TIMEOUT
                                ]
                                for tk in expired_keys:
                                    del self.tracklet_memory[role][tk]

                                # Simpan riwayat identitas valid ke tracklet memory (beserta koordinat spasial)
                                if confirmed and nim != "000000" and name != "Unknown":
                                    self.tracklet_memory[role][nim] = {
                                        "nim": nim,
                                        "name": name,
                                        "conf": conf,
                                        "cx": face_cx,
                                        "cy": face_cy,
                                        "timestamp": now_track_ts,
                                    }

                                # ── Langkah 2B: Retensi / Pewarisan Identitas Berbasis Kedekatan Spasial ──
                                is_inherited = False
                                if not confirmed or name == "Unknown":
                                    max_inherit_dist = max(w, h, 90) * 1.4
                                    best_cand = None
                                    best_dist = float("inf")
                                    for m in self.tracklet_memory[role].values():
                                        age = now_track_ts - m["timestamp"]
                                        if age <= min(self.MEMORY_TIMEOUT, 1.5):
                                            dist = math.hypot(face_cx - m.get("cx", face_cx), face_cy - m.get("cy", face_cy))
                                            if dist <= max_inherit_dist and dist < best_dist:
                                                best_dist = dist
                                                best_cand = m

                                    if best_cand:
                                        name = best_cand["name"]
                                        nim  = best_cand["nim"]
                                        conf = best_cand["conf"]
                                        confirmed = True
                                        is_inherited = True
                                        best_cand["cx"] = face_cx
                                        best_cand["cy"] = face_cy
                                        best_cand["timestamp"] = now_track_ts

                                # ── Langkah 3: Tampilkan overlay pada frame ──
                                if not confirmed or name == "Unknown":
                                    buf_key = f"{role}|{track_id}"
                                    buf_len = len(self.vote_buffers.get(buf_key, []))
                                    if buf_len < self._VOTE_WINDOW and raw_name != "Unknown":
                                        dots = "." * (buf_len % 4)
                                        cv2.rectangle(frame, (x, y), (x + w, y + h), (0, 200, 255), 2)
                                        cv2.putText(
                                            frame, f"Mengenali{dots} ({buf_len}/{self._VOTE_WINDOW})",
                                            (x, y - 8),
                                            cv2.FONT_HERSHEY_SIMPLEX, 0.45, (0, 200, 255), 1,
                                        )
                                    else:
                                        cv2.rectangle(frame, (x, y), (x + w, y + h), (0, 0, 255), 2)
                                        cv2.putText(
                                            frame, "Unknown Mahasiswa",
                                            (x, y - 8),
                                            cv2.FONT_HERSHEY_SIMPLEX, 0.5, (0, 0, 255), 1,
                                        )
                                    continue
                                else:
                                    box_color = (0, 255, 128) if not is_inherited else (0, 215, 255)
                                    tag_text = f"{name} ({int(conf*100)}%)" if not is_inherited else f"{name} [Tracking Valid]"
                                    cv2.rectangle(frame, (x, y), (x + w, y + h), box_color, 2)
                                    cv2.putText(
                                        frame, tag_text,
                                        (x, y - 8),
                                        cv2.FONT_HERSHEY_SIMPLEX, 0.48, box_color, 1,
                                    )

                                # ── Langkah 4: Centroid & Virtual Line Crossing ──
                                cent_y = int(y + h / 2)
                                prev_entry = prev_y.get(nim)
                                prev_y[nim] = (cent_y, now_frame)

                                crossed = False
                                if prev_entry is not None and (now_frame - prev_entry[1]) <= 1.2:
                                    p_y = prev_entry[0]
                                    if cent_y > line_y >= p_y and (cent_y - p_y) >= 14:
                                        crossed = True
                                    elif cent_y < line_y <= p_y and (p_y - cent_y) >= 14:
                                        crossed = True

                                if crossed and not self._is_duplicate(nim, role):
                                    self._clear_vote_buffer(role, nim)

                                    # Ambil crop wajah sebagai bukti visual melintas (Snapshot Evidence)
                                    snapshot_filename = None
                                    try:
                                        snap_dir = os.path.join(os.path.dirname(__file__), "snapshots")
                                        os.makedirs(snap_dir, exist_ok=True)
                                        src_img = clean_frame if 'clean_frame' in locals() else frame
                                        fh, fw = src_img.shape[:2]
                                        pad_x = int(w * 0.35)
                                        pad_y = int(h * 0.35)
                                        x1, y1 = max(0, x - pad_x), max(0, y - pad_y)
                                        x2, y2 = min(fw, x + w + pad_x), min(fh, y + h + pad_y)
                                        face_crop = src_img[y1:y2, x1:x2].copy()
                                        if face_crop.size > 0:
                                            ts_str = datetime.now().strftime("%Y%m%d_%H%M%S")
                                            snap_name = f"snap_{nim}_{role}_{ts_str}.jpg"
                                            snap_path = os.path.join(snap_dir, snap_name)
                                            face_resized = cv2.resize(face_crop, (280, 280), interpolation=cv2.INTER_AREA)
                                            cv2.imwrite(snap_path, face_resized, [int(cv2.IMWRITE_JPEG_QUALITY), 90])
                                            snapshot_filename = f"/snapshots/{snap_name}"
                                            print(f"📸 [SNAPSHOT BERHASIL DISIMPAN] {snap_name} ({face_resized.shape})")
                                    except Exception as e_snap:
                                        print(f"❌ [SNAPSHOT SAVE ERROR] {e_snap}")

                                    # ── FUSI MULTI-KAMERA: SERAH-TERIMA (HANDOVER) SPATIO-TEMPORAL ──
                                    other_role = "egress" if role == "ingress" else "ingress"
                                    other_active = self.camera_active.get(other_role, False) and (CAMERA_CONFIG.get(other_role, {}).get("index", -1) >= 0)
                                    now_handover = time.time()

                                    if role == "ingress":
                                        # Cek apakah melintas di Ingress ini menyelesaikan alur KELUAR (Egress -> Ingress)
                                        matching_exit = None
                                        with self.handover_lock:
                                            self.pending_handovers["exit"] = {
                                                k: v for k, v in self.pending_handovers["exit"].items()
                                                if (now_handover - v["timestamp"]) <= self.HANDOVER_TIMEOUT
                                            }
                                            matching_exit = self.pending_handovers["exit"].pop(nim, None)

                                        if matching_exit:
                                            final_nim = matching_exit["nim"]
                                            final_name = matching_exit["name"]
                                            final_conf = matching_exit.get("conf", conf)
                                            final_snapshot = snapshot_filename or matching_exit.get("snapshot_filename")
                                            print(f"✅ [FUSI LINTAS KAMERA: KELUAR SAH (WAJAH)] {final_name} ({final_nim}) terverifikasi Egress -> Ingress!")
                                            self._record_attendance_log(final_nim, final_name, "Keluar", final_conf, final_snapshot, cfg["label"])
                                            verified_banner = {"text": f"FUSI TERVERIFIKASI: {final_name.upper()} KELUAR", "until": now_handover + 2.8}
                                            face_crossing_handled = True
                                        elif other_active:
                                            with self.handover_lock:
                                                self.pending_handovers["entry"][nim] = {
                                                    "nim": nim,
                                                    "name": name,
                                                    "conf": conf,
                                                    "timestamp": now_handover,
                                                    "snapshot_filename": snapshot_filename,
                                                    "camera_id": cfg["label"]
                                                }
                                            print(f"⏳ [FUSI INGRESS: MENUNGGU EGRESS] {name} ({nim}) melintas di Pintu Luar. Menunggu konfirmasi Kamera Dalam...")
                                            manager.broadcast_sync({
                                                "event": "HANDOVER_STATUS",
                                                "data": {
                                                    "nim_nip": nim,
                                                    "name": name,
                                                    "direction": "Masuk",
                                                    "stage": "pending_egress",
                                                    "message": f"Mahasiswa {name} terdeteksi di Pintu Luar. Melangkah masuk untuk mengonfirmasi kehadiran..."
                                                }
                                            })
                                            face_crossing_handled = True
                                        else:
                                            self._record_attendance_log(nim, name, "Masuk", conf, snapshot_filename, cfg["label"])
                                            verified_banner = {"text": f"PRESENSI MASUK: {name.upper()}", "until": now_handover + 2.5}
                                            face_crossing_handled = True

                                    elif role == "egress":
                                        # Cek apakah melintas di Egress ini menyelesaikan alur MASUK (Ingress -> Egress)
                                        matching_entry = None
                                        with self.handover_lock:
                                            self.pending_handovers["entry"] = {
                                                k: v for k, v in self.pending_handovers["entry"].items()
                                                if (now_handover - v["timestamp"]) <= self.HANDOVER_TIMEOUT
                                            }
                                            matching_entry = self.pending_handovers["entry"].pop(nim, None)

                                        if matching_entry:
                                            final_nim = matching_entry["nim"]
                                            final_name = matching_entry["name"]
                                            final_conf = matching_entry.get("conf", conf)
                                            final_snapshot = matching_entry.get("snapshot_filename") or snapshot_filename
                                            print(f"✅ [FUSI LINTAS KAMERA: MASUK SAH (WAJAH)] {final_name} ({final_nim}) terverifikasi Ingress -> Egress!")
                                            self._record_attendance_log(final_nim, final_name, "Masuk", final_conf, final_snapshot, cfg["label"])
                                            verified_banner = {"text": f"FUSI TERVERIFIKASI: {final_name.upper()} MASUK", "until": now_handover + 2.8}
                                            face_crossing_handled = True
                                        elif other_active:
                                            with self.handover_lock:
                                                self.pending_handovers["exit"][nim] = {
                                                    "nim": nim,
                                                    "name": name,
                                                    "conf": conf,
                                                    "timestamp": now_handover,
                                                    "snapshot_filename": snapshot_filename,
                                                    "camera_id": cfg["label"]
                                                }
                                            print(f"⏳ [FUSI EGRESS: MENUNGGU INGRESS] {name} ({nim}) melintas di Pintu Dalam. Menunggu konfirmasi Kamera Luar...")
                                            manager.broadcast_sync({
                                                "event": "HANDOVER_STATUS",
                                                "data": {
                                                    "nim_nip": nim,
                                                    "name": name,
                                                    "direction": "Keluar",
                                                    "stage": "pending_ingress",
                                                    "message": f"Mahasiswa {name} menuju Pintu Keluar. Melangkah keluar untuk mengonfirmasi selesai..."
                                                }
                                            })
                                            face_crossing_handled = True
                                        else:
                                            self._record_attendance_log(nim, name, "Keluar", conf, snapshot_filename, cfg["label"])
                                            verified_banner = {"text": f"PRESENSI KELUAR: {name.upper()}", "until": now_handover + 2.5}
                                            face_crossing_handled = True

                                cv2.rectangle(
                                    frame, (x, y), (x + w, y + h), (0, 255, 0), 2
                                )
                                cv2.putText(
                                    frame,
                                    f"{name} ({conf * 100:.0f}%)",
                                    (x, y - 8),
                                    cv2.FONT_HERSHEY_SIMPLEX, 0.55, (0, 255, 0), 2,
                                )

                    # ── Verifikasi Massa Tubuh (Ketika Mahasiswa Membelakangi Kamera / Asimetris) ──
                    if not face_crossing_handled and body_crossed:
                        now_verify = time.time()
                        if role == "egress":
                            matching_entry = None
                            with self.handover_lock:
                                self.pending_handovers["entry"] = {
                                    k: v for k, v in self.pending_handovers["entry"].items()
                                    if (now_verify - v["timestamp"]) <= self.HANDOVER_TIMEOUT
                                }
                                if len(self.pending_handovers["entry"]) >= 1 and (now_verify - last_body_verify_time) >= 1.2:
                                    # FIFO: ambil mahasiswa yang pertama kali melintas di pintu luar
                                    first_k = next(iter(self.pending_handovers["entry"]))
                                    matching_entry = self.pending_handovers["entry"].pop(first_k)

                            if matching_entry:
                                last_body_verify_time = now_verify
                                final_nim = matching_entry["nim"]
                                final_name = matching_entry["name"]
                                final_conf = matching_entry.get("conf", 0.90)
                                final_snapshot = matching_entry.get("snapshot_filename")
                                print(f"✅ [FUSI ASIMETRIS: VERIFIKASI FISIK TUBUH MASUK] {final_name} ({final_nim}) terverifikasi pergerakan tubuh di Egress!")
                                self._record_attendance_log(final_nim, final_name, "Masuk", final_conf, final_snapshot, cfg["label"])
                                verified_banner = {"text": f"FUSI TERVERIFIKASI (TUBUH): {final_name.upper()} MASUK", "until": now_verify + 2.8}

                        elif role == "ingress":
                            matching_exit = None
                            with self.handover_lock:
                                self.pending_handovers["exit"] = {
                                    k: v for k, v in self.pending_handovers["exit"].items()
                                    if (now_verify - v["timestamp"]) <= self.HANDOVER_TIMEOUT
                                }
                                if len(self.pending_handovers["exit"]) >= 1 and (now_verify - last_body_verify_time) >= 1.2:
                                    # FIFO: ambil mahasiswa yang pertama kali menuju pintu keluar
                                    first_k = next(iter(self.pending_handovers["exit"]))
                                    matching_exit = self.pending_handovers["exit"].pop(first_k)

                            if matching_exit:
                                last_body_verify_time = now_verify
                                final_nim = matching_exit["nim"]
                                final_name = matching_exit["name"]
                                final_conf = matching_exit.get("conf", 0.90)
                                final_snapshot = matching_exit.get("snapshot_filename")
                                print(f"✅ [FUSI ASIMETRIS: VERIFIKASI FISIK TUBUH KELUAR] {final_name} ({final_nim}) terverifikasi pergerakan tubuh di Ingress!")
                                self._record_attendance_log(final_nim, final_name, "Keluar", final_conf, final_snapshot, cfg["label"])
                                verified_banner = {"text": f"FUSI TERVERIFIKASI (TUBUH): {final_name.upper()} KELUAR", "until": now_verify + 2.8}

                    # ── Overlay Visual Bounding Box Tubuh & Banner Notifikasi ──
                    if body_bbox is not None and largest_contour is not None:
                        bx, by, bw, bh = body_bbox
                        now_draw = time.time()
                        if verified_banner and now_draw < verified_banner["until"]:
                            cv2.rectangle(frame, (bx, by), (bx + bw, by + bh), (34, 197, 94), 2)
                            cv2.putText(
                                frame, "[Verifikasi Fisik Tubuh]",
                                (bx, max(20, by - 8)),
                                cv2.FONT_HERSHEY_SIMPLEX, 0.45, (34, 197, 94), 1
                            )
                        else:
                            check_role = "entry" if role == "egress" else "exit"
                            with self.handover_lock:
                                has_pending_queue = len(self.pending_handovers[check_role]) > 0
                            if has_pending_queue:
                                cv2.rectangle(frame, (bx, by), (bx + bw, by + bh), (56, 189, 248), 1)
                                cv2.putText(
                                    frame, "Pelacakan Massa Tubuh",
                                    (bx, max(20, by - 8)),
                                    cv2.FONT_HERSHEY_SIMPLEX, 0.40, (56, 189, 248), 1
                                )

                    # Banner Konfirmasi Verifikasi Fusi Multi-Kamera
                    if verified_banner and time.time() < verified_banner["until"]:
                        cv2.rectangle(frame, (0, 0), (iw, 32), (16, 185, 129), -1)
                        cv2.putText(
                            frame, verified_banner["text"],
                            (15, 21),
                            cv2.FONT_HERSHEY_SIMPLEX, 0.48, (255, 255, 255), 1
                        )
                    else:
                        # Indikator Status Antrean Handover
                        if role == "ingress":
                            with self.handover_lock:
                                cnt = len(self.pending_handovers["entry"])
                            if cnt > 0:
                                cv2.rectangle(frame, (iw - 210, 8), (iw - 10, 32), (30, 41, 59), -1)
                                cv2.putText(frame, f"MENUNGGU EGRESS ({cnt})...", (iw - 200, 24), cv2.FONT_HERSHEY_SIMPLEX, 0.40, (245, 158, 11), 1)
                        elif role == "egress":
                            with self.handover_lock:
                                cnt = len(self.pending_handovers["exit"])
                            if cnt > 0:
                                cv2.rectangle(frame, (iw - 210, 8), (iw - 10, 32), (30, 41, 59), -1)
                                cv2.putText(frame, f"MENUNGGU INGRESS ({cnt})...", (iw - 200, 24), cv2.FONT_HERSHEY_SIMPLEX, 0.40, (245, 158, 11), 1)

                # Label Kamera (jangan menimpa banner HUD saat mode perekaman video enrollment aktif)
                if not enroll_hud_active:
                    cv2.putText(
                        frame,
                        cfg["label"],
                        (15, 30),
                        cv2.FONT_HERSHEY_SIMPLEX, 0.50, (255, 255, 255), 2,
                    )

                _, buffer = cv2.imencode(".jpg", frame, [cv2.IMWRITE_JPEG_QUALITY, 75])
                self.latest_frames[role] = buffer.tobytes()
                time.sleep(0.015)
        finally:
            self.camera_active[role] = False
            if role == self.enroll_camera_role:
                with self.enroll_lock:
                    sess = self.enrolling_user
                    if sess and sess.get("status") in ("preparing", "recording"):
                        writer = sess.get("video_writer")
                        if writer is not None:
                            try:
                                writer.release()
                            except Exception:
                                pass
                            sess["video_writer"] = None
            if cap is not None:
                try:
                    if cap.isOpened():
                        cap.release()
                except Exception:
                    pass
            self.active_caps[role] = None

    async def generate_stream(self, role: str):
        """Streaming generator MJPEG non-blocking."""
        try:
            while self.running:
                frame_bytes = self.latest_frames.get(role)
                if frame_bytes is not None:
                    yield (
                        b"--frame\r\n"
                        b"Content-Type: image/jpeg\r\n\r\n"
                        + frame_bytes
                        + b"\r\n"
                    )
                await asyncio.sleep(0.033)
        except (asyncio.CancelledError, GeneratorExit):
            pass


vision_engine = MultiCameraVisionEngine()


# ============================================================
# API ENDPOINTS
# ============================================================

class EnrollmentRequest(BaseModel):
    nim_nip: str
    name: str
    role: Optional[str] = "Mahasiswa"
    prodi: Optional[str] = "S1 Teknik Komputer"


@app.get("/api/video_feed")
async def video_feed(
    role: str = Query("ingress", description="'ingress', 'egress', atau 'enrollment'"),
    t: Optional[str] = Query(None),
):
    if role not in CAMERA_CONFIG:
        role = "ingress"
    return StreamingResponse(
        vision_engine.generate_stream(role),
        media_type="multipart/x-mixed-replace; boundary=frame",
    )


@app.websocket("/ws/live")
async def ws_endpoint(websocket: WebSocket):
    await manager.connect(websocket)
    try:
        while True:
            await websocket.receive_text()
    except WebSocketDisconnect:
        manager.disconnect(websocket)


# === MATA KULIAH ENDPOINTS ===
@app.get("/api/courses", response_model=List[schemas.CourseResponse])
def list_courses(db: Session = Depends(get_db)):
    return crud.get_courses(db)


@app.get("/api/courses/active", response_model=Optional[schemas.CourseResponse])
def get_active_course(db: Session = Depends(get_db)):
    return crud.get_active_course(db)


@app.post("/api/courses/active/{course_id}", response_model=Optional[schemas.CourseResponse])
def set_active_course(course_id: int, db: Session = Depends(get_db)):
    if course_id == 0:
        crud.set_active_course_override(None)
        return crud.get_active_course(db)
    course = crud.get_course_by_id(db, course_id)
    if not course:
        raise HTTPException(status_code=404, detail="Mata kuliah tidak ditemukan.")
    crud.set_active_course_override(course_id)
    return course


@app.post("/api/courses", response_model=schemas.CourseResponse)
def add_course(course: schemas.CourseCreate, db: Session = Depends(get_db)):
    try:
        return crud.create_course(db, course)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))


@app.put("/api/courses/{course_id}", response_model=schemas.CourseResponse)
def update_course(course_id: int, course_data: schemas.CourseUpdate, db: Session = Depends(get_db)):
    """Mengubah data mata kuliah, jam mulai/selesai, ruangan, dosen, dan toleransi keterlambatan."""
    try:
        updated = crud.update_course(db, course_id, course_data)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    if not updated:
        raise HTTPException(status_code=404, detail="Mata kuliah tidak ditemukan.")
    return updated


# === STATUS KAMERA ENDPOINTS ===
@app.get("/api/cameras/status")
def get_camera_status():
    """Mengembalikan status koneksi hardware ketiga webcam."""
    return {
        "cameras": {
            role: {
                "label": cfg["label"],
                "index": cfg["index"],
                "direction": cfg["direction"],
                "active": vision_engine.camera_active.get(role, False),
                "available": cfg["index"] >= 0,
            }
            for role, cfg in CAMERA_CONFIG.items()
        },
        "enroll_active_role": vision_engine.enroll_camera_role,
        "total_detected": len(_DETECTED_CAMERAS),
    }


@app.get("/api/cameras/rescan")
def rescan_cameras():
    """
    Re-scan hardware kamera dan perbarui CAMERA_CONFIG secara live.
    Panggil endpoint ini setelah mencabut/menancapkan webcam tanpa restart server.
    """
    global CAMERA_CONFIG, _DETECTED_CAMERAS
    with vision_engine.camera_transition_lock:
        print("[CAM RESCAN] Memulai ulang auto-discovery kamera...")

        # 1. Hentikan semua worker dan lepaskan semua capture hardware terlebih dahulu
        for role in ["ingress", "egress", "enrollment"]:
            vision_engine.stop_worker(role, timeout=2.0)

        time.sleep(0.5)

        # 2. Re-discover kamera fisik
        _DETECTED_CAMERAS = _discover_cameras()
        CAMERA_CONFIG = _build_camera_config(_DETECTED_CAMERAS)

        # 3. Jalankan kembali engine workers satu per satu dengan jeda antar start
        for role in ["enrollment", "ingress", "egress"]:
            vision_engine.start_worker(role)
            time.sleep(0.2)

        print(f"[CAM RESCAN] Selesai. {len(_DETECTED_CAMERAS)} kamera terdeteksi ulang.")
        return {
            "message": f"Rescan selesai. {len(_DETECTED_CAMERAS)} kamera terdeteksi.",
            "cameras": {
                role: {"index": cfg["index"], "label": cfg["label"], "available": cfg["index"] >= 0}
                for role, cfg in CAMERA_CONFIG.items()
            }
        }


@app.get("/api/cameras/detected")
def get_detected_cameras():
    """
    Kembalikan daftar semua kamera fisik yang berhasil terdeteksi saat startup/rescan.
    Digunakan oleh UI Settings untuk menampilkan pilihan kamera per role.
    """
    return {
        "detected": [
            {
                "index": cam["index"],
                "backend": "DSHOW" if cam["backend"] == cv2.CAP_DSHOW else "MSMF",
                "fourcc": cam.get("fourcc", ""),
                "label": f"Kamera Index {cam['index']} ({('DSHOW' if cam['backend'] == cv2.CAP_DSHOW else 'MSMF')})",
            }
            for cam in _DETECTED_CAMERAS
        ],
        "total": len(_DETECTED_CAMERAS),
        "current_assignment": {
            role: cfg["index"]
            for role, cfg in CAMERA_CONFIG.items()
        }
    }


class CameraAssignRequest(BaseModel):
    role: str          # "ingress" | "egress" | "enrollment"
    camera_index: int  # index kamera dari _DETECTED_CAMERAS, atau -1 untuk nonaktif


class CameraBatchAssignRequest(BaseModel):
    assignments: Dict[str, int]  # e.g. {"enrollment": 0, "ingress": 1, "egress": 2}


@app.post("/api/cameras/assign")
def assign_camera(req: CameraAssignRequest):
    """
    Assign kamera terdeteksi ke role tertentu secara manual dan aman.
    """
    valid_roles = ["ingress", "egress", "enrollment"]
    if req.role not in valid_roles:
        raise HTTPException(status_code=400, detail=f"Role tidak valid. Pilih: {valid_roles}")

    res = vision_engine.batch_reassign_cameras({req.role: req.camera_index})
    return {
        "message": f"Berhasil: role '{req.role}' sekarang menggunakan kamera index {req.camera_index}.",
        "role": req.role,
        "camera_index": req.camera_index,
        "available": req.camera_index >= 0,
    }


@app.post("/api/cameras/batch_assign")
def batch_assign_cameras(req: CameraBatchAssignRequest):
    """
    Terapkan konfigurasi alokasi ketiga kamera secara serentak dalam satu transaksi aman.
    Semua capture lama dilepaskan terlebih dahulu sehingga bebas deadlock DirectShow.
    """
    active_indices = [idx for idx in req.assignments.values() if idx is not None and idx >= 0]
    if len(active_indices) != len(set(active_indices)):
        raise HTTPException(status_code=400, detail="Konflik: Satu index kamera fisik tidak dapat dipakai dua peran sekaligus.")
    try:
        res = vision_engine.batch_reassign_cameras(req.assignments)
        return res
    except Exception as e:
        print(f"[CAM BATCH ERROR] {e}")
        raise HTTPException(status_code=500, detail=str(e))


@app.post("/api/cameras/swap")
def swap_cameras():
    """
    Tukar posisi kamera Ingress (Masuk) dan Egress (Keluar) secara serentak dan aman.
    Kedua capture dihentikan bersamaan sehingga bebas tabrakan hardware handle.
    """
    global CAMERA_CONFIG
    ingress_idx = CAMERA_CONFIG["ingress"]["index"]
    egress_idx = CAMERA_CONFIG["egress"]["index"]

    try:
        res = vision_engine.batch_reassign_cameras({
            "ingress": egress_idx,
            "egress": ingress_idx
        })

        return {
            "message": f"Kamera berhasil ditukar! Ingress: Idx {egress_idx}, Egress: Idx {ingress_idx}",
            "ingress_index": egress_idx,
            "egress_index": ingress_idx,
        }
    except Exception as e:
        print(f"[CAM SWAP ERROR] {e}")
        raise HTTPException(status_code=500, detail=str(e))


# === STATS & ATTENDANCE ENDPOINTS ===
@app.get("/api/stats", response_model=schemas.DashboardStats)
def get_stats(db: Session = Depends(get_db)):
    return crud.get_dashboard_stats(db)


@app.get("/api/attendance/today", response_model=List[schemas.AttendanceResponse])
def get_today(db: Session = Depends(get_db)):
    return crud.get_today_logs(db)


@app.get("/api/attendance/all", response_model=List[schemas.AttendanceResponse])
def get_all_attendance(
    date: Optional[str] = Query(None, description="'all', 'today', atau 'YYYY-MM-DD'"),
    db: Session = Depends(get_db),
):
    """
    Kembalikan seluruh riwayat presensi yang terus tersimpan secara akumulatif.
    Mendukung filter periode: 'all', 'today', atau tanggal spesifik 'YYYY-MM-DD'.
    """
    return crud.get_all_attendance_logs(db, date_filter=date)


@app.delete("/api/attendance/all")
def delete_all_attendance(db: Session = Depends(get_db)):
    """
    Hapus SELURUH riwayat presensi mahasiswa (memudahkan pengujian ulang dari awal).
    Dataset foto biometrik wajah dan akun mahasiswa TETAP AMAN dan TIDAK terhapus.
    """
    count = crud.delete_all_attendance_logs(db)
    # Bersihkan seluruh buffer antrian, memori tracklet, & cooldown agar mahasiswa dapat langsung dideteksi ulang tanpa jeda
    with vision_engine.global_lock:
        vision_engine.global_last_log.clear()
        vision_engine.cooldown_map.clear()
        vision_engine.confidence_history.clear()
        vision_engine.vote_buffers.clear()
    with vision_engine.handover_lock:
        vision_engine.pending_handovers["entry"].clear()
        vision_engine.pending_handovers["exit"].clear()
        vision_engine.tracklet_memory["ingress"].clear()
        vision_engine.tracklet_memory["egress"].clear()
    return {
        "status": "success",
        "message": f"Seluruh riwayat presensi ({count} log) berhasil dihapus.",
        "deleted_count": count,
    }


@app.delete("/api/attendance/{log_id}")
def delete_single_attendance(log_id: int, db: Session = Depends(get_db)):
    """Hapus satu baris log presensi spesifik berdasarkan ID."""
    success = crud.delete_attendance_log_by_id(db, log_id)
    if not success:
        raise HTTPException(status_code=404, detail="Log presensi tidak ditemukan")
    return {"status": "success", "message": f"Log presensi #{log_id} berhasil dihapus"}


@app.post("/api/attendance", response_model=schemas.AttendanceResponse)
async def post_attendance(data: schemas.AttendanceCreate, db: Session = Depends(get_db)):
    log = crud.create_attendance(db, data)
    if not log:
        raise HTTPException(
            status_code=400,
            detail="Presensi ditolak: tidak ada sesi mata kuliah aktif atau status kehadiran duplikat (sudah Masuk/sudah Keluar)."
        )
    await manager.broadcast(
        {
            "event": "NEW_ATTENDANCE",
            "data": {
                "id": log.id,
                "nim_nip": log.nim_nip,
                "name": log.name,
                "prodi": log.prodi,
                "course_name": log.course_name,
                "pertemuan": log.pertemuan,
                "status_kehadiran": log.status_kehadiran,
                "direction": log.direction,
                "durasi_menit": log.durasi_menit,
                "keterangan": log.keterangan,
                "is_manual": log.is_manual,
                "camera_id": log.camera_id,
                "confidence": log.confidence,
                "snapshot_url": log.snapshot_url,
                "timestamp": log.timestamp.strftime("%Y-%m-%d %H:%M:%S"),
            },
        }
    )
    return log


@app.post("/api/attendance/manual", response_model=schemas.AttendanceResponse)
async def post_manual_attendance(data: schemas.ManualAttendanceRequest, db: Session = Depends(get_db)):
    """Koreksi manual presensi oleh dosen (Sakit, Izin, Hadir, Alpa) dengan catatan keterangan."""
    log = crud.update_or_create_manual_attendance(db, data)
    await manager.broadcast(
        {
            "event": "NEW_ATTENDANCE",
            "data": {
                "id": log.id,
                "nim_nip": log.nim_nip,
                "name": log.name,
                "prodi": log.prodi,
                "course_name": log.course_name,
                "pertemuan": log.pertemuan,
                "status_kehadiran": log.status_kehadiran,
                "direction": log.direction,
                "durasi_menit": log.durasi_menit,
                "keterangan": log.keterangan,
                "is_manual": log.is_manual,
                "camera_id": log.camera_id,
                "confidence": log.confidence,
                "snapshot_url": log.snapshot_url,
                "timestamp": log.timestamp.strftime("%Y-%m-%d %H:%M:%S"),
            },
        }
    )
    return log


@app.post("/api/attendance/close_session")
async def close_session_attendance(req: schemas.CloseSessionRequest, db: Session = Depends(get_db)):
    """
    Tutup sesi perkuliahan dan tandai Alpa otomatis bagi mahasiswa yang belum hadir.
    """
    target_course = crud.get_course_by_id(db, req.course_id) if req.course_id else crud.get_active_course(db)
    if not target_course:
        raise HTTPException(status_code=404, detail="Mata kuliah tidak ditemukan atau tidak ada sesi kuliah aktif untuk ditutup.")
    count, logs = crud.close_session_and_mark_alpa(db, target_course.id, req.pertemuan)
    await manager.broadcast(
        {
            "event": "SESSION_CLOSED",
            "data": {
                "course_id": target_course.id,
                "pertemuan": req.pertemuan or target_course.pertemuan_aktif or 1,
                "alpa_count": count
            }
        }
    )
    return {
        "status": "success",
        "message": f"Sesi perkuliahan '{target_course.nama_mk}' (P#{req.pertemuan or target_course.pertemuan_aktif or 1}) ditutup. {count} mahasiswa otomatis ditandai Alpa.",
        "alpa_count": count
    }


@app.get("/api/attendance/matrix/{course_id}", response_model=schemas.AttendanceMatrixResponse)
def get_attendance_matrix(course_id: int, db: Session = Depends(get_db)):
    """
    Ambil Matriks Rekapitulasi 16 Pertemuan dan status kelayakan UAS untuk mata kuliah tertentu.
    """
    res = crud.get_course_attendance_matrix(db, course_id)
    if not res:
        raise HTTPException(status_code=404, detail="Mata kuliah tidak ditemukan")
    return res


@app.put("/api/courses/{course_id}/meeting")
def update_course_meeting(course_id: int, pertemuan: int = Query(..., ge=1, le=16), db: Session = Depends(get_db)):
    """Ubah pertemuan aktif (1-16) untuk mata kuliah tertentu."""
    course = db.query(models.Course).filter(models.Course.id == course_id).first()
    if not course:
        raise HTTPException(status_code=404, detail="Mata kuliah tidak ditemukan")
    course.pertemuan_aktif = pertemuan
    db.commit()
    db.refresh(course)
    return {"status": "success", "course_id": course_id, "pertemuan_aktif": pertemuan}


@app.post("/api/attendance/bulk_mark")
async def bulk_mark_attendance(req: schemas.BulkMarkAttendanceRequest, db: Session = Depends(get_db)):
    """Tandai hadir seluruh mahasiswa aktif terdaftar untuk pertemuan tertentu."""
    count, logs = crud.bulk_mark_meeting_attendance(
        db, req.course_id, req.pertemuan, req.status_kehadiran or "Hadir", req.keterangan or "Hadir Bersama (Dosen)"
    )
    await manager.broadcast({
        "event": "SESSION_CLOSED",
        "data": {
            "course_id": req.course_id,
            "pertemuan": req.pertemuan,
            "count": count
        }
    })
    return {"status": "success", "marked_count": count, "message": f"{count} mahasiswa berhasil ditandai {req.status_kehadiran}."}


@app.delete("/api/attendance/meeting/{course_id}/{pertemuan}")
async def delete_meeting_attendance(course_id: int, pertemuan: int, db: Session = Depends(get_db)):
    """Hapus / reset log presensi hanya untuk pertemuan tertentu."""
    count = crud.reset_meeting_attendance(db, course_id, pertemuan)
    await manager.broadcast({
        "event": "SESSION_CLOSED",
        "data": {
            "course_id": course_id,
            "pertemuan": pertemuan,
            "deleted_count": count
        }
    })
    return {"status": "success", "deleted_count": count, "message": f"Data presensi Pertemuan #{pertemuan} ({count} rekaman) berhasil direset."}


# === SNAPSHOT FORENSIK & FOTO MAHASISWA ===
@app.get("/snapshots/{filename}")
def serve_snapshot_file(filename: str):
    """Sajikan file bukti visual foto snapshot melintas."""
    safe_name = os.path.basename(filename)
    snap_dir = os.path.abspath(os.path.join(os.path.dirname(__file__), "snapshots"))
    file_path = os.path.abspath(os.path.join(snap_dir, safe_name))
    if not file_path.startswith(snap_dir + os.sep):
        raise HTTPException(status_code=400, detail="Nama file snapshot tidak valid.")
    if os.path.exists(file_path):
        return FileResponse(
            file_path, 
            media_type="image/jpeg",
            headers={"Cache-Control": "no-cache, no-store, must-revalidate"}
        )
    raise HTTPException(status_code=404, detail="File snapshot bukti visual tidak ditemukan.")


@app.get("/api/users/{nim_nip}/photo")
def get_user_biometric_photo(nim_nip: str):
    """Kembalikan sampel foto biometrik wajah terdaftar mahasiswa jika snapshot melintas belum tersedia."""
    dataset_dir = vision_engine.dataset_dir
    if os.path.exists(dataset_dir):
        for folder in os.listdir(dataset_dir):
            if folder.startswith(f"{nim_nip}_") or folder == nim_nip:
                folder_path = os.path.join(dataset_dir, folder)
                if os.path.isdir(folder_path):
                    files = [f for f in os.listdir(folder_path) if f.lower().endswith(('.jpg', '.jpeg', '.png'))]
                    if files:
                        return FileResponse(os.path.join(folder_path, sorted(files)[0]), media_type="image/jpeg")
    raise HTTPException(status_code=404, detail="Foto biometrik mahasiswa belum terdaftar.")


# === USER MANAGEMENT & ENROLLMENT ENDPOINTS ===
@app.get("/api/users", response_model=List[schemas.UserResponse])
def list_users(db: Session = Depends(get_db)):
    return crud.get_users(db)


@app.post("/api/users", response_model=schemas.UserResponse)
def add_user(user: schemas.UserCreate, db: Session = Depends(get_db)):
    try:
        db_user = crud.create_user(db, user)
        return db_user
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))


@app.delete("/api/users/{nim_nip}")
def delete_user(nim_nip: str, db: Session = Depends(get_db)):
    """Menghapus pengguna dari MySQL, menghapus dataset wajah, dan melatih ulang AI."""
    user = crud.get_user_by_nim(db, nim_nip)
    if not user:
        raise HTTPException(status_code=404, detail=f"Pengguna NIM/NIP {nim_nip} tidak ditemukan.")

    user_name = user.name
    crud.delete_user(db, nim_nip)

    dataset_deleted = False
    dataset_dir = vision_engine.dataset_dir
    if os.path.exists(dataset_dir):
        for folder in os.listdir(dataset_dir):
            if folder == nim_nip or folder.startswith(f"{nim_nip}_"):
                folder_path = os.path.join(dataset_dir, folder)
                if os.path.isdir(folder_path):
                    shutil.rmtree(folder_path)
                    dataset_deleted = True

    with vision_engine.global_lock:
        vision_engine.global_last_log.pop(nim_nip, None)
        vision_engine.cooldown_map.pop(f"{nim_nip}_ingress", None)
        vision_engine.cooldown_map.pop(f"{nim_nip}_egress", None)
        vision_engine.confidence_history.pop(nim_nip, None)
        vision_engine.vote_buffers.pop(f"ingress|{nim_nip}", None)
        vision_engine.vote_buffers.pop(f"egress|{nim_nip}", None)
    with vision_engine.handover_lock:
        vision_engine.pending_handovers["entry"].pop(nim_nip, None)
        vision_engine.pending_handovers["exit"].pop(nim_nip, None)
        vision_engine.tracklet_memory["ingress"].pop(nim_nip, None)
        vision_engine.tracklet_memory["egress"].pop(nim_nip, None)

    vision_engine.load_dataset()
    return {
        "status": "deleted",
        "nim_nip": nim_nip,
        "name": user_name,
        "dataset_deleted": dataset_deleted,
        "message": f"Mahasiswa {user_name} ({nim_nip}) berhasil dihapus & model AI dilatih ulang."
    }


@app.post("/api/users/enroll")
def start_face_enrollment(req: EnrollmentRequest, db: Session = Depends(get_db)):
    """Memulai registrasi biometrik wajah menggunakan 1 sesi Rekam Video Terpandu (5 fase kontinu)."""
    nim = req.nim_nip.strip()
    name = req.name.strip()
    if not nim or not name:
        raise HTTPException(status_code=400, detail="NIM dan Nama tidak boleh kosong.")
    user = crud.get_user_by_nim(db, nim)
    if not user:
        user = crud.create_user(db, schemas.UserCreate(
            nim_nip=nim,
            name=name,
            role=req.role or "Mahasiswa",
            prodi=req.prodi or "S1 Teknik Komputer"
        ))
    else:
        # Perbarui nama/prodi jika berubah saat re-enrollment
        if name and user.name != name:
            user.name = name
        if req.prodi:
            user.prodi = req.prodi
        db.commit()

    vision_engine.start_enrollment(nim, user.name)
    return {
        "status": "started",
        "nim_nip": nim,
        "name": user.name,
        "phases": ENROLL_VIDEO_PHASES,
        "total_seconds": VIDEO_MAX_DURATION,
        "prep_seconds": VIDEO_PREP_SECONDS,
        "target_frames": VIDEO_TARGET_FRAMES,
        "camera_used": vision_engine.enroll_camera_role,
        "message": "Perekaman video terpandu wajah dimulai..."
    }


@app.get("/api/users/enroll_status")
def get_face_enrollment_status():
    """Mengecek progres perekaman video terpandu, ekstraksi frame, dan training LBPH."""
    with vision_engine.enroll_lock:
        sess = vision_engine.enrolling_user
        if not sess:
            return {
                "status": "idle",
                "samples": 0,
                "max_samples": VIDEO_TARGET_FRAMES,
                "current_phase": 1,
                "total_phases": len(ENROLL_VIDEO_PHASES),
                "elapsed_seconds": 0.0,
                "total_seconds": VIDEO_MAX_DURATION,
                "recorded_frames": 0,
                "valid_face_frames": 0,
                "countdown": 0,
            }

        status = sess.get("status", "idle")
        now = time.time()

        if status == "done":
            done_time = sess.get("done_timestamp")
            if not done_time:
                sess["done_timestamp"] = now
            samples_cnt = sess.get("samples", VIDEO_TARGET_FRAMES)
            payload = {
                "status": "done",
                "samples": samples_cnt,
                "max_samples": sess.get("max_samples", samples_cnt),
                "nim": sess.get("nim", ""),
                "name": sess.get("name", ""),
                "camera_used": vision_engine.enroll_camera_role,
                "current_phase": len(ENROLL_VIDEO_PHASES),
                "total_phases": len(ENROLL_VIDEO_PHASES),
                "elapsed_seconds": sess.get("elapsed_seconds", VIDEO_MAX_DURATION),
                "total_seconds": sess.get("total_seconds", VIDEO_MAX_DURATION),
                "recorded_frames": sess.get("recorded_frames", 0),
                "valid_face_frames": sess.get("valid_face_frames", 0),
                "avg_blur_score": sess.get("avg_blur_score", 0.0),
                "video_filename": sess.get("video_filename", ""),
                "countdown": 0,
                "prompt": "Video Terpandu & Training Selesai!",
                "icon": "🎉",
                "hint": f"{samples_cnt} frame terbaik berhasil diekstrak menjadi {samples_cnt * AUGMENTATIONS_PER_FRAME} sampel latih",
                "pose_valid": True,
                "sharp_valid": True,
                "blur_score": sess.get("avg_blur_score", sess.get("blur_score", 100.0)),
                "feedback_msg": sess.get("feedback_msg", "Ekstraksi video selesai!"),
            }
            if done_time and (now - done_time > 10.0):
                vision_engine.enrolling_user = None
            return payload

        if status == "error":
            done_time = sess.get("done_timestamp")
            if not done_time:
                sess["done_timestamp"] = now
            err_payload = {
                "status": "error",
                "samples": 0,
                "max_samples": VIDEO_TARGET_FRAMES,
                "nim": sess.get("nim", ""),
                "name": sess.get("name", ""),
                "camera_used": vision_engine.enroll_camera_role,
                "current_phase": sess.get("current_phase", 1),
                "total_phases": len(ENROLL_VIDEO_PHASES),
                "elapsed_seconds": sess.get("elapsed_seconds", 0.0),
                "total_seconds": sess.get("total_seconds", VIDEO_MAX_DURATION),
                "recorded_frames": sess.get("recorded_frames", 0),
                "valid_face_frames": sess.get("valid_face_frames", 0),
                "countdown": 0,
                "prompt": "Perekaman Video Gagal",
                "icon": "⚠️",
                "hint": "Silakan ulangi perekaman video terpandu",
                "pose_valid": False,
                "sharp_valid": False,
                "blur_score": sess.get("blur_score", 0.0),
                "feedback_msg": sess.get("error_msg") or sess.get("feedback_msg", "Terjadi kesalahan"),
                "error_msg": sess.get("error_msg") or "Ekstraksi frame wajah gagal.",
            }
            if done_time and (now - done_time > 12.0):
                vision_engine.enrolling_user = None
            return err_payload

        phase_idx = max(0, min(len(ENROLL_VIDEO_PHASES) - 1, sess.get("current_phase", 1) - 1))
        current_guide = ENROLL_VIDEO_PHASES[phase_idx]

        return {
            "status": status,
            "samples": sess.get("samples", 0),
            "max_samples": sess.get("max_samples", VIDEO_TARGET_FRAMES),
            "nim": sess.get("nim", ""),
            "name": sess.get("name", ""),
            "camera_used": vision_engine.enroll_camera_role,
            "current_phase": phase_idx + 1,
            "total_phases": len(ENROLL_VIDEO_PHASES),
            "elapsed_seconds": sess.get("elapsed_seconds", 0.0),
            "total_seconds": sess.get("total_seconds", VIDEO_MAX_DURATION),
            "recorded_frames": sess.get("recorded_frames", 0),
            "valid_face_frames": sess.get("valid_face_frames", 0),
            "countdown": sess.get("countdown", 0),
            "prompt": (
                "Mengekstrak Frame & Melatih Model AI..."
                if status == "processing"
                else current_guide["prompt"]
            ),
            "icon": "⚙️" if status == "processing" else current_guide["icon"],
            "hint": (
                "Menyeleksi frame paling tajam per segmen lalu menjalankan augmentasi LBPH"
                if status == "processing"
                else current_guide["hint"]
            ),
            "pose_valid": sess.get("pose_valid", False),
            "sharp_valid": sess.get("sharp_valid", False),
            "blur_score": sess.get("blur_score", 0.0),
            "feedback_msg": sess.get("feedback_msg", "Menunggu wajah..."),
        }


@app.post("/api/users/enroll_finish")
def finish_face_enrollment_early():
    """Selesaikan perekaman video lebih awal dan langsung proses ekstraksi frame."""
    vision_engine.trigger_snap()
    return {"status": "finishing"}


@app.post("/api/users/enroll_snap")
def snap_now_face_enrollment():
    """Alias kompatibel untuk memproses perekaman video saat ini."""
    vision_engine.trigger_snap()
    return {"status": "snapped"}


@app.post("/api/users/enroll_cancel")
def cancel_face_enrollment():
    vision_engine.cancel_enrollment()
    return {"status": "cancelled"}


@app.post("/api/model/retrain")
def retrain_face_model():
    """Latih ulang model LBPH secara instan dengan dataset yang ada beserta augmentasi."""
    vision_engine.load_dataset()
    return {
        "status": "success",
        "message": "Model LBPH berhasil dilatih ulang dengan augmentasi data.",
        "enrolled_users": len(vision_engine.labels_map),
    }

# =========================================================================
# ENDPOINTS PILAR AKADEMIK: BAP, KRS, KULIAH PENGGANTI & AUDIT TRAIL
# =========================================================================

@app.get("/api/courses/{course_id}/bap/{pertemuan}", response_model=schemas.CourseBAPResponse)
def get_course_bap(course_id: int, pertemuan: int, db: Session = Depends(get_db)):
    """Ambil atau inisialisasi Berita Acara Perkuliahan (BAP) pertemuan tertentu."""
    if pertemuan < 1 or pertemuan > 16:
        raise HTTPException(status_code=400, detail="Nomor pertemuan harus berada di antara 1 sampai 16.")
    bap = crud.get_or_create_bap(db, course_id, pertemuan)
    if not bap:
        raise HTTPException(status_code=404, detail="Mata kuliah tidak ditemukan.")
    return bap

@app.post("/api/courses/{course_id}/bap", response_model=schemas.CourseBAPResponse)
async def post_course_bap(course_id: int, req: schemas.CourseBAPCreate, db: Session = Depends(get_db)):
    """Simpan atau perbarui isi Berita Acara Perkuliahan (BAP)."""
    if req.pertemuan < 1 or req.pertemuan > 16:
        raise HTTPException(status_code=400, detail="Nomor pertemuan harus berada di antara 1 sampai 16.")
    bap = crud.save_course_bap(db, course_id, req)
    if not bap:
        raise HTTPException(status_code=404, detail="Mata kuliah tidak ditemukan.")
    await manager.broadcast({
        "event": "BAP_UPDATED",
        "data": {
            "course_id": course_id,
            "pertemuan": req.pertemuan,
            "materi_pokok": req.materi_pokok
        }
    })
    return bap

@app.get("/api/courses/{course_id}/baps", response_model=List[schemas.CourseBAPResponse])
def get_course_all_baps(course_id: int, db: Session = Depends(get_db)):
    """Ambil seluruh rekapitulasi BAP pertemuan mata kuliah."""
    if not crud.get_course_by_id(db, course_id):
        raise HTTPException(status_code=404, detail="Mata kuliah tidak ditemukan.")
    return crud.get_all_baps(db, course_id)

@app.get("/api/courses/{course_id}/enrollments")
def get_course_enrolled_students(course_id: int, db: Session = Depends(get_db)):
    """Ambil daftar ID mahasiswa yang mengontrak mata kuliah (KRS)."""
    if not crud.get_course_by_id(db, course_id):
        raise HTTPException(status_code=404, detail="Mata kuliah tidak ditemukan.")
    user_ids = crud.get_course_enrollments(db, course_id)
    return {"course_id": course_id, "enrolled_user_ids": user_ids}

@app.post("/api/courses/{course_id}/enrollments")
async def post_course_enrollments(course_id: int, req: schemas.CourseEnrollmentRequest, db: Session = Depends(get_db)):
    """Perbarui daftar mahasiswa peserta kelas mata kuliah (KRS)."""
    try:
        count = crud.set_course_enrollments(db, course_id, req.user_ids)
    except ValueError as e:
        raise HTTPException(status_code=404, detail=str(e))
    await manager.broadcast({
        "event": "SESSION_CLOSED",
        "data": {"course_id": course_id, "enrolled_count": count}
    })
    return {"status": "success", "enrolled_count": count, "message": f"{count} mahasiswa berhasil didaftarkan ke kelas."}

@app.post("/api/courses/{course_id}/makeup", response_model=schemas.CourseResponse)
async def post_course_makeup(course_id: int, req: schemas.CourseMakeupRequest, db: Session = Depends(get_db)):
    """Atur jadwal kuliah pengganti (make-up class) untuk mata kuliah."""
    updated_course = crud.set_course_makeup(db, course_id, req)
    if not updated_course:
        raise HTTPException(status_code=404, detail="Mata kuliah tidak ditemukan")
    await manager.broadcast({
        "event": "MAKEUP_UPDATED",
        "data": {
            "course_id": course_id,
            "is_makeup_class": updated_course.is_makeup_class,
            "makeup_date": updated_course.makeup_date
        }
    })
    return updated_course

@app.get("/api/attendance/{log_id}/audits", response_model=List[schemas.AttendanceAuditResponse])
def get_attendance_audits(log_id: int, db: Session = Depends(get_db)):
    """Ambil riwayat perubahan manual (Audit Trail) untuk log presensi tertentu."""
    audits = db.query(models.AttendanceAudit).filter(models.AttendanceAudit.log_id == log_id).order_by(models.AttendanceAudit.timestamp.desc()).all()
    return audits
