<p align="center">
  <img src="banner.jpg" alt="Wenium - Visual Browser Automation & Step Recorder" width="100%" />
</p>

# Wenium

**Visual Browser Automation & Step Recorder** berbasis Web UI, **Puppeteer Stealth**, dan **Docker**. Cukup rekam interaksi browser secara visual (klik, ketik, scroll, sampai delay), simpan jadi workflow, lalu putar ulang otomatis lengkap dengan laporan visual *step-by-step* (*Before vs After*).

---

## Yang Bisa Dilakuin Wenium

- **Studio Recording Visual** — Halaman web bakal dirender di kanvas interaktif (`1280×800`). Kamu tinggal klik langsung di elemen yang dimau buat ngerekam koordinat, plus bisa tambah aksi ketik teks, scroll, wait/delay, atau reset.
- **Playback Real-Time (SSE)** — Jalankan workflow sambil mantau progress bar secara live, lengkap dengan perbandingan screenshot sebelum dan sesudah aksi, plus ringkasan halaman akhir.
- **Manajemen Workflow** — Simpan, load, atau hapus workflow secara lokal di `data/workflows.json`.
- **Sudah Siap Production** — Ada validasi URL (proteksi SSRF), security headers, opsi `API_KEY`, endpoint `/health`, auto-cleanup screenshot, dan *graceful shutdown*.
- **Docker Ready** — Sudah support `amd64` (Google Chrome) dan `arm64` (Chromium / Apple Silicon).

---

## Cara Jalanin (Quick Start)

### Pakai Docker (Paling Praktis)

```bash
docker compose up --build
```

Setelah jalan, tinggal buka **`http://localhost:3000`** di browser kamu.

### Jalanin Lokal (Node.js)

```bash
# 1. Install dependencies
npm install

# 2. Nyalakan server
npm start
```

> Server bakal otomatis nyari Google Chrome/Chromium di komputer kamu atau nyambung ke Chrome Remote Debugging di `http://localhost:9222`.

---

## Konfigurasi (Environment Variables)

Kalau mau ubah setelan default, tinggal copy `.env.example` jadi `.env` dan sesuaikan:

| Variabel | Default | Penjelasan |
| :--- | :--- | :--- |
| `PORT` | `3000` | Port server HTTP |
| `HEADLESS` | `true` | Jalanin browser tanpa GUI (`false` kalau mau lihat jendela Chrome-nya) |
| `API_KEY` | *(kosong)* | Kalau diisi, semua endpoint `/api/*` butuh header `x-api-key` atau `Authorization: Bearer <key>` |
| `ALLOW_LOCAL_URLS` | `false` | Ubah ke `true` kalau mau akses `localhost` atau IP jaringan lokal |
| `SCREENSHOT_TTL_MS` | `3600000` | Lama penyimpanan screenshot (dalam ms) sebelum otomatis dihapus (default 1 jam) |
| `PUPPETEER_EXECUTABLE_PATH` | *(auto)* | Path manual ke binary Chrome/Chromium |
| `CHROME_URL` | `http://localhost:9222` | URL Chrome Remote Debugging |

---

## Endpoint Penting

- `GET /health` — Cek kondisi server & status koneksi browser (`{ ok, uptime, browserConnected }`).
- `POST /api/browser/navigate` — Buka URL target.
- `POST /api/browser/click` | `type` | `scroll` | `wait` | `reset` — Kontrol sekaligus rekam aksi browser.
- `GET /api/workflows` | `POST /api/workflows` | `DELETE /api/workflows/:id` — Atur workflow yang tersimpan.
- `POST /api/workflows/play` & `GET /api/workflows/play-stream` — Jalanin workflow (mode JSON atau SSE real-time).

---

## Struktur Project

```text
.
├── server.js            # Express server, controller Puppeteer, & API endpoints
├── public/              # Frontend Web UI (HTML, CSS, JS)
├── data/                # Tempat simpan workflow (workflows.json)
├── screenshots/         # Hasil screenshot sementara (auto-cleanup)
├── Dockerfile           # Config image Docker (amd64 & arm64)
├── docker-compose.yml   # Orkestrasi container & volume persistence
├── .env.example         # Contoh isi environment variables
└── banner.jpg           # Banner promosi aplikasi
```
