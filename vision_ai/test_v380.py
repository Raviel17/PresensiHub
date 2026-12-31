import cv2
import time
import os

print("==================================================")
print("     UJI COBA SPESIFIK: V380 FHD & LAPTOP WEBCAM  ")
print("==================================================")

for idx in [0, 1]:
    print(f"\n[MEMBUKA KAMERA INDEX {idx}]...")
    cap = cv2.VideoCapture(idx, cv2.CAP_DSHOW)
    
    # Konfigurasi khusus untuk V380 FHD Camera
    cap.set(cv2.CAP_PROP_FOURCC, cv2.VideoWriter_fourcc(*'MJPG'))
    cap.set(cv2.CAP_PROP_FRAME_WIDTH, 1280)
    cap.set(cv2.CAP_PROP_FRAME_HEIGHT, 720)
    cap.set(cv2.CAP_PROP_FPS, 30)

    if cap.isOpened():
        print(f" -> Kamera Index {idx} terhubung! Melakukan warm-up sensor...")
        
        # Warm-up 15 frame agar sensor cahaya dan auto-exposure aktif
        frame = None
        for i in range(15):
            ret, frame = cap.read()
            time.sleep(0.04)

        if ret and frame is not None and frame.size > 0:
            h, w, _ = frame.shape
            save_path = f"d:\\Skrispi\\vision_ai\\photo_cam_{idx}.jpg"
            cv2.imwrite(save_path, frame)
            print(f"    >>> SUKSES BESAR! Foto jernih ({w}x{h} piksel) tersimpan di:")
            print(f"    >>> {save_path}")
        else:
            print(f"    x Frame masih kosong.")
        cap.release()
    else:
        print(f"    x Kamera Index {idx} tidak dapat dibuka.")

print("\n" + "="*50)
print("SELESAI! Silakan cek foto 'photo_cam_0.jpg' dan 'photo_cam_1.jpg'")
print("di folder 'd:\\Skrispi\\vision_ai\\'")
print("="*50)