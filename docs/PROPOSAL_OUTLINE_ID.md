# Outline Proposal Teknis (Bahasa Indonesia) — TukarPasok

> **Mapped 1:1 ke Guidebook Software Development Hal. 16**
> **Format Wajib:** Times New Roman (Judul 14 pt, Isi 12 pt), spasi 1,5, rata kiri-kanan (*justified*), margin Kiri 4 cm / Atas 3 cm / Kanan 3 cm / Bawah 3 cm, A4 portrait, **maks. 10 halaman isi** (di luar Sampul, Daftar Pustaka maks. 1 hal, Lampiran maks. 5 hal). Istilah teknis bahasa asing wajib dicetak miring (*italic*).
> **Nama Berkas:** `SoftDev_Nama Tim_Nama Ketua Tim_Proposal.pdf` (maks. 10 MB).

---

## A. Sampul (*Cover*)
- Wajib menggunakan template resmi: `ipb.link/cover-proposal-tech-league`.

## B. Latar Belakang Masalah (~1,5–2 halaman)
1. **Konteks Ekonomi Digital B2B & Kerentanan Rantai Pasok:** Transformasi ekonomi digital Indonesia tidak hanya terjadi pada *e-commerce* ritel (B2C), melainkan juga pada infrastruktur *B2B e-procurement* dan jaringan pemasok digital (*digital supply network*).
2. **Masalah Nyata & Data Pendukung (Terverifikasi):** Tekanan kurs USD/IDR, biaya bahan baku impor pada industri padat karya Jawa (tekstil/garmen, alas kaki, makanan-minuman kemasan), serta lambatnya proses re-kalkulasi *Bill of Materials* (*BOM*) dan pencarian substitusi bahan baku lokal (TKDN) yang masih manual lewat *spreadsheet* dan WhatsApp (5–7 hari per gejolak harga). *(Verifikasi ulang setiap angka & tautan sumber sebelum finalisasi!)*
3. **Satu Pelanggan Utama (*Single Primary Customer*):** Manajer *PPIC* / *Procurement Lead* pada pabrik manufaktur padat karya skala menengah (50–500 pekerja) di koridor industri Jawa.
4. **Batasan Ruang Lingkup:** Fokus pada satu vertikal terkurasi (garmen & alas kaki) dengan data sintetis/fiktif berbasis spesifikasi industri nyata, serta alur kerja hingga tahap penerbitan *Digital RFQ* dan permintaan sampel fisik (*lab-dip/swatch*), bukan eksekusi *Purchase Order* massal otomatis.

## C. Solusi yang Ditawarkan (~2 halaman)
1. **Bentuk Produk:** Aplikasi web (*browser-based B2B operational console*) berbasis *Agentic AI* yang dapat diakses tanpa *login* pada mode demonstrasi.
2. **4 Fitur Utama:**
   - Deteksi *FX-Shock* & *Parsing* Pesan Pemasok Tak Terstruktur (*WhatsApp/Email*).
   - Re-kalkulasi Margin *BOM* Deterministik & *Split-Order Optimizer* Pemasok Lokal (katalog pemasok berupa data sintetis untuk demonstrasi).
   - Gerbang *Human-in-the-Loop* (*HITL*) Terkunci di Basis Data dengan Re-Perencanaan Bahasa Alami (*Reject with Constraint*).
   - Penerbitan Otomatis *Costing Sheet PDF* & Pengiriman *Digital Sample-RFQ* via *Webhook*/*Telegram*.
3. **Keunggulan Dibanding Solusi Eksisting (Tabel Perbandingan):** Bandingkan *TukarPasok* vs *ERP* tradisional (SAP/Odoo/Accurate — pasif & statis) vs *Chatbot LLM* generik (halusinasi hitung biaya, tanpa akses katalog pemasok & tanpa *HITL lock*).
4. **Pembagian Peran Agen AI vs Kendali Manusia (*Human-in-the-Loop*):**
   - **Agen AI:** Membaca pesan tak terstruktur, memecah tugas (*task decomposition*), memanggil *tool* deterministik, mendiagnosis konflik *MOQ*/*lead time*, dan menyusun ulang rencana saat ditolak manusia.
   - **Manusia (*Procurement Lead*):** Menilai toleransi teknis (*GSM*, densitas busa), menetapkan kendala operasional baru, dan mengotorisasi pengiriman *Digital Sample-RFQ*.

## D. Rancangan Teknis (~3 halaman)
1. **Diagram Arsitektur Sistem (*Neuro-Symbolic*):** Hubungan *Frontend* (Next.js 15), *Backend* (FastAPI), *Orchestrator* (`google-genai` + `gemini-4-hydrogen`, *fallback* `gemini-3.5-flash`), *Deterministic Engine* (Python `Decimal`), *Database* (PostgreSQL/Supabase dengan *HITL Trigger*), serta *PDF & Webhook Adapter*.
2. **Alur Kerja Pengguna & Interaksi Agen (*User & Agent Workflow*):** *Sequence diagram* lengkap mencakup jalur persetujuan (*Approve*) dan jalur penolakan dengan kendala (*Reject with Constraint -> Re-plan*).
3. **Spesifikasi Integrasi AI & Daftar *Tool Calling*:** Tabel 5 *tool* (`fetch_fx_rate`, `compute_bom_margin_shock`, `query_local_substitutes`, `optimize_split_allocation`, `stage_sample_rfq_dispatch`), skema *input/output* JSON, serta penjelasan mengapa perhitungan finansial dipisahkan 100% dari *LLM*.
4. **Keamanan Data & Mekanisme *DB-Enforced HITL*:** Penjelasan *state machine* dan *PostgreSQL trigger* yang memblokir transisi ke `DISPATCHED` tanpa otorisasi manusia.
5. **Tech Stack, Versi, & Daftar *Library/Dependency* Utama:** Tabel versi terpin (*pinned versions*) dan lisensi masing-masing pustaka *open-source*.

## E. Rencana Pengerjaan (~1 halaman)
- Tabel pembagian peran teknis per anggota tim (2–4 orang: *AI/Backend Engineer*, *Frontend/UI Engineer*, *Database & QA/DevOps*, *Product/Docs*).
- Linimasa mingguan 7 Desember 2026 – 6 Januari 2027 (selaras dengan `docs/ROADMAP_28_DAYS.md`).

## F. Dampak dan Keberlanjutan (~1 halaman)
1. **Tolok Ukur Keberhasilan Terukur:** Pemangkasan waktu respon *shock-to-RFQ* (7 hari → <3 menit), pemulihan margin kotor per *BOM* (+3–6%), akurasi matematis 100% (*Decimal engine*), dan pengurangan risiko penolakan *batch* berkat gerbang *Sample-RFQ*.
2. **Potensi Implementasi Nyata & Model Bisnis:** *B2B SaaS* bertingkat berbasis volume *SKU/BOM* + ekosistem pemasok lokal TKDN terverifikasi.
3. **Peta Jalan (*Roadmap*) Pasca-Kompetisi:** Fase 1 (Validasi *pilot* klaster IKM Jawa Barat), Fase 2 (Konektor *webhook* ERP Accurate/Odoo & portal balasan *vendor*), Fase 3 (Grafik performa pemasok lokal lintas industri).

## G. Kesimpulan dan Saran (~0,5 halaman)
- Ringkasan pencapaian sistem, batasan teknis jujur (data sintetis, simulasi *webhook*, cakupan satu vertikal), serta saran pengembangan teknis lanjutan.

## H. Daftar Pustaka (Maks. 1 halaman — Gaya IEEE)
- Seluruh referensi makro, regulasi, dan dokumentasi teknis ditulis dengan format `[1] Penulis/Lembaga, "Judul," ...` dan **wajib diverifikasi aktif sebelum dikumpulkan**.

## I. Lampiran (Maks. 5 halaman — Tanpa Narasi Isi!)
- **Wajib:** 3–6 tangkapan layar aplikasi berjalan (*live screenshots*) dengan keterangan ringkas **1 baris per gambar**.
- **Opsional (Direkomendasikan):**
  - *ERD* / Skema Basis Data PostgreSQL.
  - Potongan kode inti (**maks. 10 baris per blok**, font *Courier New* 10 pt), misal: *PostgreSQL HITL Trigger* dan fungsi *Decimal margin shock*.
