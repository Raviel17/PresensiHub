import time
import random
import requests

BASE_URL = "http://localhost:8000"
API_URL = f"{BASE_URL}/api/attendance"

FALLBACK_USERS = [
    {"nim_nip": "2203556", "name": "Ray Gavriel Buulolo"},
    {"nim_nip": "234435", "name": "dhafin"},
    {"nim_nip": "243242", "name": "mega"},
]

DIRECTIONS = ["Masuk", "Keluar"]

def fetch_registered_students():
    try:
        res = requests.get(f"{BASE_URL}/api/users", timeout=3)
        if res.status_code == 200:
            students = [
                {"nim_nip": u["nim_nip"], "name": u["name"]}
                for u in res.json()
                if (u.get("role") or "Mahasiswa").lower() == "mahasiswa"
            ]
            if students:
                return students
    except Exception:
        pass
    return FALLBACK_USERS

def send_mock_attendance():
    users = fetch_registered_students()
    user = random.choice(users)
    direction = random.choice(DIRECTIONS)
    confidence = round(random.uniform(0.91, 0.99), 2)

    payload = {
        "nim_nip": user["nim_nip"],
        "name": user["name"],
        "direction": direction,
        "camera_id": "Dual Camera Simulator",
        "confidence": confidence
    }

    try:
        response = requests.post(API_URL, json=payload, timeout=5)
        if response.status_code == 200:
            print(f"[SUCCESS] Terkirim: {user['name']} | {direction} | Akurasi: {confidence*100:.0f}%")
        else:
            print(f"[INFO] Ditolak ({response.status_code}): {response.text}")
    except Exception as e:
        print(f"[CONNECTION ERROR] Pastikan backend FastAPI aktif: {e}")

if __name__ == "__main__":
    print("=== SIMULATOR JETSON NANO DUAL CAMERA DIMULAI ===")
    print("Mengirim event presensi otomatis setiap 4 detik ke Dashboard...")
    try:
        while True:
            send_mock_attendance()
            time.sleep(4)
    except KeyboardInterrupt:
        print("\nSimulator dihentikan.")
