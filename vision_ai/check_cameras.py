import cv2
import time

print("==================================================")
print("       SCANNER DIAGNOSTIK KAMERA WINDOWS          ")
print("==================================================")

working_cams = []

for idx in range(4):
    print(f"\n[SCAN] Memeriksa Kamera Index {idx}...")
    
    # Coba DirectShow
    cap = cv2.VideoCapture(idx, cv2.CAP_DSHOW)
    if not cap.isOpened():
        cap = cv2.VideoCapture(idx, cv2.CAP_MSMF)
    
    if cap.isOpened():
        ret, frame = cap.read()
        if ret and frame is not None:
            h, w, _ = frame.shape
            print(f" -> BERHASIL! Kamera Index {idx} AKTIF (Resolusi: {w}x{h})")
            working_cams.append(idx)
        else:
            print(f" -> Kamera Index {idx} terdeteksi tetapi gagal membaca gambar.")
        cap.release()
    else:
        print(f" -> Kamera Index {idx} tidak ditemukan.")

print("\n" + "="*50)
print(f"HASIL SCAN: Ditemukan {len(working_cams)} Kamera Aktif: {working_cams}")
print("="*50)