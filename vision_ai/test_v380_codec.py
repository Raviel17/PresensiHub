import cv2
import time

print("==================================================")
print("   NEGOSIASI CODEC & FORMAT WARNA V380 (INDEX 0)  ")
print("==================================================")

codecs = [
    ("MJPEG Codec", cv2.VideoWriter_fourcc(*'MJPG')),
    ("YUY2 Codec", cv2.VideoWriter_fourcc(*'YUY2')),
    ("NV12 Codec", cv2.VideoWriter_fourcc(*'NV12')),
    ("YV12 Codec", cv2.VideoWriter_fourcc(*'YV12')),
]

success = False

for name, fourcc in codecs:
    print(f"\n[MENCOBA FORMAT]: {name}...")
    cap = cv2.VideoCapture(0, cv2.CAP_MSMF)
    
    # Kunci format warna SEBELUM membaca frame
    cap.set(cv2.CAP_PROP_FOURCC, fourcc)
    cap.set(cv2.CAP_PROP_FRAME_WIDTH, 1280)
    cap.set(cv2.CAP_PROP_FRAME_HEIGHT, 720)

    if cap.isOpened():
        # Baca 5 frame awal untuk negosiasi handshake
        for _ in range(5):
            ret, frame = cap.read()
            time.sleep(0.05)

        ret, frame = cap.read()
        if ret and frame is not None and frame.size > 0:
            h, w, _ = frame.shape
            save_path = f"d:\\Skrispi\\vision_ai\\v380_berhasil_{name.split()[0]}.jpg"
            cv2.imwrite(save_path, frame)
            print(f" -> 🌟 BERHASIL SEMPURNA! Format {name} COCOK!")
            print(f" -> Resolusi: {w}x{h} piksel")
            print(f" -> Bukti foto tersimpan di: {save_path}")
            success = True
            cap.release()
            break
        else:
            print(" -> Format tidak diterima oleh sensor V380.")
        cap.release()
    else:
        print(" -> Tidak dapat menginisialisasi kamera.")

print("\n" + "="*50)
if success:
    print("V380 SUDAH BERHASIL DIBACA OLEH OPENCV!")
else:
    print("TIPS: Coba cabut lalu colokkan kembali kabel USB webcam ke port USB lain.")
print("="*50)