# URL Collector

Alat untuk mencari dan mengumpulkan URL dari **banyak domain sekaligus**, bukan hanya satu situs. Cocok untuk merapikan daftar tautan, audit halaman publik, atau menyiapkan bahan riset.

Tersedia antarmuka web dan perintah terminal.

## Fitur

- Mulai dari banyak URL atau domain sekaligus
- Mode cakupan: semua domain tertaut, domain + subdomain, host yang sama, atau daftar izin
- Mengambil tautan HTML, canonical, sitemap, dan URL berkas
- Menghormati `robots.txt` secara default
- Jeda, batas halaman, dan kedalaman agar perayapan tetap sopan
- Jeda / lanjut / stop saat proses berjalan
- Filter hasil per domain
- Ekspor TXT, CSV, dan JSON
- CLI untuk otomatisasi

## Syarat

- [Node.js](https://nodejs.org/) 18 atau lebih baru

## Instalasi

```bash
npm install
```

## Antarmuka web

```bash
npm start
```

Buka [http://localhost:3780](http://localhost:3780).

1. Isi URL atau domain awal, satu per baris.
2. Pilih cakupan. Default-nya **Semua domain yang tertaut**.
3. Atur batas halaman, kedalaman, dan jeda.
4. Klik **Mulai kumpulkan**.
5. Unduh hasil dalam TXT, CSV, atau JSON.

## CLI

```bash
node cli.js https://example.com https://example.org --mode all --max-pages 80 --out hasil.json
```

Contoh lain:

```bash
node cli.js example.com wikipedia.org --mode same-domain --format csv --out urls.csv
node cli.js https://example.com --mode allowlist --allowlist "example.com, example.org" --out urls.txt --format txt
```

Opsi penting:

| Opsi | Arti |
| --- | --- |
| `--mode` | `all`, `same-domain`, `same-origin`, atau `allowlist` |
| `--max-pages` | Batas halaman yang dicek |
| `--max-depth` | Kedalaman tautan |
| `--delay` | Jeda antar permintaan dalam milidetik |
| `--allowlist` | Domain yang diizinkan, dipisah koma |
| `--no-robots` | Abaikan robots.txt |
| `--out` | Simpan hasil ke berkas |

## Catatan pemakaian

- Alat ini hanya mengakses halaman publik lewat HTTP/HTTPS.
- Host lokal dan jaringan privat diblokir, kecuali CLI dijalankan dengan `--allow-local`.
- Jangan dipakai untuk masuk ke area privat, membobol login, atau mengambil data yang bukan hak Anda.
- Patuhi ketentuan situs, hukum yang berlaku, dan batas permintaan yang wajar.
- Internet terlalu besar untuk dikumpulkan seluruhnya. Selalu pakai batas halaman dan daftar domain awal.

## Tes

```bash
npm test
```

## Lisensi

MIT
