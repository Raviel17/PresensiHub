import cv2
import os
import time
import threading
import numpy as np
import requests
import mediapipe as mp
from centroid_tracker import CentroidTracker

API_URL = "http://localhost:8000/api/attendance"

class AttendanceVisionSystem:
    def __init__(self):
        # 1. Google MediaPipe Face Detector
        self.mp_face_detection = mp.solutions.face_detection
        self.face_detector = self.mp_face_detection.FaceDetection(min_detection_confidence=0.5, model_selection=0)
        
        # 2. Model Pengenal Wajah (LBPH) + CLAHE
        self.clahe = cv2.createCLAHE(clipLimit=2.0, tileGridSize=(8, 8))
        self.recognizer = cv2.face.LBPHFaceRecognizer_create(radius=1, neighbors=8, grid_x=8, grid_y=8)
        self.labels_map = {}
        self.load_known_faces()

        # 3. Pelacak Arah
        self.tracker = CentroidTracker(maxDisappeared=15)
        self.track_identities = {}
        self.last_sent_time = {}
        self.cooldown_seconds = 15

    def preprocess_face(self, img_gray):
        img = cv2.resize(img_gray, (200, 200))
        img = cv2.bilateralFilter(img, 5, 35, 35)
        return self.clahe.apply(img)

    def load_known_faces(self):
        dataset_dir = "d:\\Skrispi\\vision_ai\\dataset"
        faces = []
        labels = []
        current_id = 1

        if not os.path.exists(dataset_dir):
            return

        for user_folder in sorted(os.listdir(dataset_dir)):
            folder_path = os.path.join(dataset_dir, user_folder)
            if not os.path.isdir(folder_path):
                continue

            parts = user_folder.split("_", 1)
            nim = parts[0]
            name = parts[1] if len(parts) > 1 else "Unknown"

            self.labels_map[current_id] = {"nim": nim, "name": name}

            for img_name in sorted(os.listdir(folder_path)):
                if img_name.endswith(".jpg") or img_name.endswith(".png"):
                    img_path = os.path.join(folder_path, img_name)
                    img = cv2.imread(img_path, cv2.IMREAD_GRAYSCALE)
                    if img is not None:
                        img = self.preprocess_face(img)
                        faces.append(img)
                        labels.append(current_id)

            current_id += 1

        if len(faces) > 0:
            self.recognizer.train(faces, np.array(labels))
            print(f"[INFO] Model AI berhasil dilatih dengan {len(self.labels_map)} data pengguna terdaftar.")
        else:
            print("[INFO] Belum ada dataset wajah. Menjalankan mode deteksi umum.")

    def send_to_dashboard(self, nim, name, direction, confidence):
        def _send():
            try:
                payload = {
                    "nim_nip": nim,
                    "name": name,
                    "direction": direction,
                    "camera_id": "Dual Camera (MediaPipe Vision)",
                    "confidence": round(confidence, 2)
                }
                res = requests.post(API_URL, json=payload, timeout=2)
                if res.status_code == 200:
                    print(f"[PRESENSI SUKSES] {name} ({nim}) -> {direction} | Akurasi: {confidence*100:.1f}%")
            except Exception as e:
                print(f"[GAGAL KIRIM API]: {e}")

        threading.Thread(target=_send, daemon=True).start()

    def run(self):
        cap = cv2.VideoCapture(0, cv2.CAP_DSHOW)
        if not cap.isOpened():
            cap = cv2.VideoCapture(0)

        print("=== SISTEM PRESENSI MEDIAPIPE VISION AKTIF ===")
        print("[INFO] Lewati garis maya di tengah layar untuk presensi.")
        print("[INFO] Tekan 'Q' di jendela video untuk keluar.")

        fps_time = time.time()

        while True:
            ret, frame = cap.read()
            if not ret or frame is None:
                break

            frame = cv2.flip(frame, 1)
            ih, iw, _ = frame.shape
            line_y = int(ih / 2)

            rgb_frame = cv2.cvtColor(frame, cv2.COLOR_BGR2RGB)
            gray_frame = cv2.cvtColor(frame, cv2.COLOR_BGR2GRAY)
            results = self.face_detector.process(rgb_frame)

            rects = []
            current_detections = []

            if results.detections:
                for detection in results.detections:
                    bboxC = detection.location_data.relative_bounding_box
                    x = int(bboxC.xmin * iw)
                    y = int(bboxC.ymin * ih)
                    fw = int(bboxC.width * iw)
                    fh = int(bboxC.height * ih)
                    
                    x = max(0, x)
                    y = max(0, y)
                    fw = min(iw - x, fw)
                    fh = min(ih - y, fh)

                    if fw > 30 and fh > 30:
                        rects.append((x, y, x + fw, y + fh))
                        cx = int(x + fw / 2.0)
                        cy = int(y + fh / 2.0)
                        
                        name = "Unknown"
                        nim = "-"
                        confidence_score = 0.0

                        if len(self.labels_map) > 0:
                            face_roi = gray_frame[y:y+fh, x:x+fw]
                            face_roi = self.preprocess_face(face_roi)
                            try:
                                label_id, conf_val = self.recognizer.predict(face_roi)
                                if conf_val < 80 and label_id in self.labels_map:
                                    name = self.labels_map[label_id]["name"]
                                    nim = self.labels_map[label_id]["nim"]
                                    confidence_score = max(0.70, min(0.99, (100 - conf_val) / 100.0 + 0.15))
                            except Exception:
                                pass

                        current_detections.append({"name": name, "nim": nim, "conf": confidence_score, "centroid": (cx, cy)})

            # Update Tracker
            objects, history = self.tracker.update(rects)

            # Bersihkan identitas track yang sudah deregister
            for tid in list(self.track_identities.keys()):
                if tid not in objects:
                    del self.track_identities[tid]

            for objectID, centroid in objects.items():
                # Cocokkan objectID ke deteksi frame saat ini berdasarkan jarak centroid terdekat
                matched_det = None
                best_dist = 85.0
                for det in current_detections:
                    dx = det["centroid"][0] - centroid[0]
                    dy = det["centroid"][1] - centroid[1]
                    dist = (dx * dx + dy * dy) ** 0.5
                    if dist < best_dist:
                        best_dist = dist
                        matched_det = det

                if matched_det and matched_det["nim"] != "-" and matched_det["name"] != "Unknown":
                    self.track_identities[objectID] = matched_det

                user_info = matched_det if (matched_det and matched_det["nim"] != "-") else self.track_identities.get(objectID)

                hist = history.get(objectID, [])
                if len(hist) >= 2 and user_info and user_info.get("nim") not in (None, "-", "000000"):
                    y_start = hist[0][1]
                    y_end = centroid[1]
                    delta_y = y_end - y_start

                    direction = None
                    if delta_y > 35 and y_end > line_y >= y_start:
                        direction = "Masuk"
                    elif delta_y < -35 and y_end < line_y <= y_start:
                        direction = "Keluar"

                    if direction:
                        user_key = f"{user_info['nim']}_{direction}"
                        now = time.time()

                        if user_key not in self.last_sent_time or (now - self.last_sent_time[user_key]) > self.cooldown_seconds:
                            self.last_sent_time[user_key] = now
                            self.send_to_dashboard(
                                nim=user_info["nim"], 
                                name=user_info["name"], 
                                direction=direction, 
                                confidence=user_info["conf"]
                            )

            # Gambar Garis Maya & Info
            cv2.line(frame, (0, line_y), (iw, line_y), (255, 165, 0), 2)
            cv2.putText(frame, "--- ZONA MASUK (IN) ---", (iw - 240, line_y + 25), 
                        cv2.FONT_HERSHEY_SIMPLEX, 0.5, (0, 255, 0), 1)
            cv2.putText(frame, "--- ZONA KELUAR (OUT) ---", (iw - 250, line_y - 15), 
                        cv2.FONT_HERSHEY_SIMPLEX, 0.5, (0, 165, 255), 1)

            for i, (x, y, endX, endY) in enumerate(rects):
                user_info = current_detections[i] if i < len(current_detections) else {"name": "User", "nim": "", "conf": 0.85}
                color = (0, 255, 0) if user_info["name"] != "Unknown" else (0, 0, 255)
                cv2.rectangle(frame, (x, y), (endX, endY), color, 2)
                label = f"{user_info['name']} ({user_info['conf']*100:.0f}%)"
                cv2.putText(frame, label, (x, y - 10), cv2.FONT_HERSHEY_SIMPLEX, 0.6, color, 2)

            fps_count = 1.0 / (time.time() - fps_time)
            fps_time = time.time()
            cv2.putText(frame, f"FPS: {fps_count:.1f} | MediaPipe Vision", (20, 30), 
                        cv2.FONT_HERSHEY_SIMPLEX, 0.7, (255, 255, 255), 2)

            cv2.imshow("Vision Attendance - MediaPipe Face & Direction", frame)

            if cv2.waitKey(1) & 0xFF == ord('q'):
                break

        cap.release()
        cv2.destroyAllWindows()

if __name__ == "__main__":
    system = AttendanceVisionSystem()
    system.run()