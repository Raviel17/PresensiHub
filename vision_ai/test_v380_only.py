import cv2
import time

print("==================================================")
print("     PENGUJIAN KHUSUS V380 FHD WEBCAM (INDEX 0)   ")
print("==================================================")

configs = [
    ("MSMF 1080p (1920x1080)", cv2.CAP_MSMF, 1920, 1080),
    ("MSMF 720p (1280x720)", cv2.CAP_MSMF, 1280, 720),
    ("MSMF Default Resolution", cv2.CAP_MSMF, None, None),
    ("ANY Default Mode", cv2.CAP_ANY, None, None),
]

for name, backend, w, h in configs:
    print(f"\n[MENCOBA MODE]: {name}...")
    cap = cv2.VideoCapture(0, backend)
    
    if w and h:
        cap.set(cv2.CAP_PROP_FRAME_WIDTH, w)
        cap.set(cv2.CAP_PROP_FRAME_HEIGHT, h)

    if cap.isOpened():
        time.sleep(1) # Jeda inisialisasi sensor V380
        ret, frame = cap.read()
        
        if ret and frame is not None and frame.size > 0:
            fh, fw, _ = frame.shape
            save_name = f"d:\\Skrispi\\vision_ai\\v380_success_{fw}x{fh}.jpg"
            cv2.imwrite(save_name, frame)
            print(f" -> BERHASIL TOTAL! Gambar V380 tertangkap ({fw}x{fh})")
            print(f" -> Foto tersimpan di: {save_name}")
            cap.release()
            break
        else:
            print(" -> Terhubung tapi frame belum terbaca.")
        cap.release()
    else:
        print(" -> Mode ini tidak cocok.")

print("\n" + "="*50)
print("PENGUJIAN V380 SELESAI")
print("="*50)