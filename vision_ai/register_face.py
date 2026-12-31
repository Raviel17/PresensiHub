import argparse
import cv2
import os
import re
import sys
import time
import mediapipe as mp

def run_auto_registration(nim: str = "", name: str = ""):
    print("==================================================")
    print("   SMART AUTO-CAPTURE PENDAFTARAN WAJAH MAHASISWA")
    print("==================================================")
    
    if not nim:
        nim = input("Masukkan NIM Mahasiswa: ").strip()
    if not name:
        name = input("Masukkan Nama Mahasiswa: ").strip()
    if not nim or not name:
        print("[ERROR] NIM dan Nama wajib diisi.")
        return

    safe_nim = re.sub(r'[\\/:*?"<>|.]+', '_', nim)
    safe_name = re.sub(r'[\\/:*?"<>|]+', '_', name)
    user_dir = os.path.join("d:\\Skrispi\\vision_ai\\dataset", f"{safe_nim}_{safe_name}")
    os.makedirs(user_dir, exist_ok=True)

    print(f"\n[INFO] Mendaftarkan Pengguna: {name} ({nim})")
    print("[INFO] Mengaktifkan MediaPipe AI & Webcam...")

    mp_face = mp.solutions.face_detection
    detector = mp_face.FaceDetection(min_detection_confidence=0.6, model_selection=0)

    cap = None
    for backend in [cv2.CAP_ANY, cv2.CAP_DSHOW]:
        for idx in [0, 1]:
            temp_cap = cv2.VideoCapture(idx, backend)
            if temp_cap.isOpened():
                ret, test_frame = temp_cap.read()
                if ret and test_frame is not None:
                    cap = temp_cap
                    break
                temp_cap.release()
        if cap is not None:
            break

    if cap is None:
        print("[ERROR] Webcam tidak dapat diakses.")
        return

    print("\n>>> SILAKAN LIHAT & HADAPKAN WAJAH KE WEBCAM SEKARANG <<<")
    print("Sistem akan otomatis mengambil 5 foto secara otomatis...\n")

    count = 0
    last_capture_time = time.time()
    time.sleep(2)  # Jeda awal 2 detik agar pengguna siap

    try:
        while count < 5:
            ret, frame = cap.read()
            if not ret or frame is None:
                time.sleep(0.05)
                continue

            frame = cv2.flip(frame, 1)
            ih, iw, _ = frame.shape
            rgb = cv2.cvtColor(frame, cv2.COLOR_BGR2RGB)
            results = detector.process(rgb)

            now = time.time()
            if results.detections and (now - last_capture_time) >= 1.2:
                for det in results.detections:
                    bbox = det.location_data.relative_bounding_box
                    x = max(0, int(bbox.xmin * iw))
                    y = max(0, int(bbox.ymin * ih))
                    w = min(iw - x, int(bbox.width * iw))
                    h = min(ih - y, int(bbox.height * ih))

                    if w > 40 and h > 40:
                        face_roi = cv2.cvtColor(frame[y:y+h, x:x+w], cv2.COLOR_BGR2GRAY)
                        face_roi = cv2.resize(face_roi, (200, 200))
                        
                        file_path = os.path.join(user_dir, f"face_{count+1}.jpg")
                        cv2.imwrite(file_path, face_roi)
                        
                        count += 1
                        last_capture_time = now
                        print(f"📸 [BERHASIL] Foto ke-{count}/5 tersimpan! (Arahkan wajah sedikit berbeda/senyum...)")
                        break
    finally:
        cap.release()
    print("\n" + "="*50)
    print(f"🎉 SUKSES! 5 Sampel Wajah {name} Berhasil Disimpan!")
    print(f"📁 Lokasi Dataset: {user_dir}")
    print("="*50)

if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Registrasi cepat wajah mahasiswa")
    parser.add_argument("--nim", default="", help="NIM Mahasiswa")
    parser.add_argument("--name", default="", help="Nama Lengkap Mahasiswa")
    args = parser.parse_args()
    run_auto_registration(args.nim, args.name)