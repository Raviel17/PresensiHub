import cv2
import os
import time

print("==================================================")
print("      UJI COBA & DIAGNOSTIK HARDWARE WEBCAM       ")
print("==================================================")

backends = [
    ("Media Foundation (MSMF)", cv2.CAP_MSMF),
    ("DirectShow (DSHOW)", cv2.CAP_DSHOW),
    ("Default (ANY)", cv2.CAP_ANY)
]

found_success = False

for idx in [0, 1, 2]:
    print(f"\n--- Memeriksa Kamera Index {idx} ---")
    for b_name, b_code in backends:
        print(f" -> Mencoba Driver: {b_name}...")
        cap = cv2.VideoCapture(idx, b_code)
        
        if cap.isOpened():
            # Beri jeda 0.5 detik agar sensor kamera siap
            time.sleep(0.5)
            ret, frame = cap.read()
            if ret and frame is not None and frame.size > 0:
                h, w, _ = frame.shape
                save_path = f"d:\\Skrispi\\vision_ai\\test_cam_{idx}.jpg"
                cv2.imwrite(save_path, frame)
                print(f"    >>> BERHASIL! Gambar tertangkap ({w}x{h} piksel)")
                print(f"    >>> Bukti foto tersimpan di: {save_path}")
                found_success = True
                cap.release()
                break
            else:
                print(f"    x Lampu menyala tapi frame kosong.")
            cap.release()
        else:
            print(f"    x Driver tidak cocok.")

print("\n" + "="*50)
if found_success:
    print("HASIL: WEBCAM ANDA BERHASIL MENGAMBIL GAMBAR!")
    print("Silakan buka folder 'd:\\Skrispi\\vision_ai\\' untuk melihat hasil fotonya.")
else:
    print("TIPS: Pastikan aplikasi Camera bawaan Windows / Zoom ditutup total.")
print("="*50)