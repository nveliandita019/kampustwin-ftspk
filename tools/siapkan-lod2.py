#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""
Ekspor bentuk 3D LOD2 jadi jala segitiga yang bisa digambar peramban:
data/lod2.bin + data/lod2.json.

    python tools/siapkan-gedung.py     # harus lebih dulu
    python tools/siapkan-lod2.py

KENAPA BUKAN GEOJSON
--------------------
lod2.shp berisi 18.163 segitiga. Sebagai GeoJSON itu sekitar 4 MB teks
yang harus diurai JSON.parse sebelum satu piksel pun tergambar, dan
MapLibre tidak bisa menggambarnya: tidak ada tipe layer untuk jala
segitiga sembarang. Yang masuk akal cuma satu berkas biner yang langsung
disalin ke buffer GPU apa adanya.

Jadi: tiap simpul disimpan sebagai tiga Uint16 (bujur, lintang,
ketinggian) yang sudah dikuantisasi terhadap kotak liputan kampus.
Liputannya 514 m x 435 m, jadi satu langkah Uint16 kira-kira 0,8 cm
mendatar dan 0,6 mm tegak -- jauh lebih halus daripada ketelitian
modelnya sendiri (RMSE 0,44 sampai 0,70 m menurut kolom RMSE-nya).
Hasilnya 320 KB, bukan 4 MB, dan tidak ada yang perlu diurai.

Normal permukaan tidak ikut disimpan. Jala ini sup segitiga -- simpulnya
tidak dipakai bersama antarsegitiga -- jadi normalnya dihitung
js/lod2.js saat memuat, 18 ribu hasil kali silang yang selesai dalam
hitungan milidetik. Menyimpannya hanya akan menambah 160 KB untuk
sesuatu yang bisa dihitung lebih cepat daripada mengunduhnya.

TINGGINYA RELATIF TANAH, BUKAN MUKA LAUT
----------------------------------------
Z asli di shapefile adalah meter di atas muka laut (31,19 sampai 67,38).
Kalau dipakai apa adanya, jala LOD2 akan melayang 32 m di atas blok LOD1,
karena fill-extrusion MapLibre menghitung tinggi dari bidang nol peta.
Jadi tiap simpul dikurangi elevasi tanah gedungnya sendiri -- angka yang
sudah dihitung tools/siapkan-gedung.py dari DTM dan tersimpan sebagai
properti `tanah` di data/gedung.geojson. Itu sebabnya skrip ini harus
dijalankan sesudahnya.

Dikurangi per gedung, bukan satu acuan sekampus: tanah kampus beda 1,15 m
antara ujung yang satu dan yang lain, dan selisih sebesar itu cukup untuk
membuat sebagian gedung LOD2 tampak tertanam dan sebagian melayang kalau
dipukul rata.

MENJODOHKAN DENGAN TAPAK
------------------------
Menurut urutan baris, tanpa penjodohan apa pun. Ini berbeda dengan yang
dilakukan tools/siapkan-gedung.py, dan catatan di kepala berkas itu
sempat menyatakan urutan barisnya tidak bisa dipercaya. Catatan itu
keliru: yang diukur di situ adalah rata-rata SEMUA simpul, dan untuk
sebuah sup segitiga angka itu condong ke bagian atap yang segitiganya
paling rapat, bukan titik tengah bangunan. Diukur ulang lewat pusat kotak
pembatas, LOD0 baris ke-i dan lod2 baris ke-i meleset 1 sampai 4 cm, dan
IoU kotaknya 0,963 pada kasus terburuk dari 63 baris. Urutannya cocok
satu lawan satu.

TIPE BAGIAN MULTIPATCH
----------------------
18.005 bagian bertipe 1 (TriangleFan) berisi tepat 3 titik, jadi
masing-masing satu segitiga biasa. Sisanya 33 bagian bertipe 4
(FirstRing) berisi 4 sampai 43 titik, dan tidak ada satu pun bagian
bertipe 5 (Ring) yang mengikutinya -- artinya tidak ada lubang, tiap
cincin berdiri sendiri. Cincin itu dijahit kipas dari simpul pertama.
Untuk cincin cekung cara itu bisa menghasilkan segitiga yang saling
menimpa, tapi 33 dari 18.038 bagian dan semuanya bidang atap yang
nyaris persegi, jadi tidak ada bedanya di layar.

SATU LAGI YANG TIDAK DIPAKAI: LOD2_BARU.shp
-------------------------------------------
Di folder data ada pasangan kedua, tapak_lod1.shp + LOD2_BARU.shp, berisi
45 gedung dengan RMSE lebih kecil (0,44 lawan 0,70 pada gedung pertama).
Liputannya sama persis, jadi itu memang olahan ulang yang lebih teliti --
tapi 45 gedung, bukan 63, dan tapaknya digambar ulang sehingga cuma 21
yang masih berpasangan dengan LOD0. Memakainya berarti kehilangan 18
gedung dan memutus penomoran yang dipakai data/gedung-info.json.
Jadi yang dipakai tetap pasangan LOD0 + lod2 yang 63 itu.
"""

import io
import json
import math
import os
import sys

# Harus sebelum rasterio/pyproj dipakai; alasannya sama dengan di
# tools/siapkan-ortho.py (proj.db milik PostGIS ikut terbaca).
import rasterio as _r
_proj = os.path.join(os.path.dirname(_r.__file__), 'proj_data')
if os.path.isdir(_proj):
    os.environ['PROJ_DATA'] = os.environ['PROJ_LIB'] = _proj

import numpy as np
import shapefile
from pyproj import Transformer

AKAR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
# Lihat keterangan yang sama di tools/siapkan-gedung.py.
VEKTOR = os.path.join(AKAR, 'data', 'lod')

LOD2 = os.path.join(VEKTOR, 'lod2.shp')
GEDUNG = os.path.join(AKAR, 'data', 'gedung.geojson')
KELUAR_BIN = os.path.join(AKAR, 'data', 'lod2.bin')
KELUAR_META = os.path.join(AKAR, 'data', 'lod2.json')
KELUAR_INFO = os.path.join(AKAR, 'data', 'gedung-info.json')

KE_WGS84 = Transformer.from_crs('EPSG:32749', 'EPSG:4326', always_xy=True)

# Simpul dengan Z di bawah ini dianggap galat, bukan lantai dasar.
Z_MASUK_AKAL = 1.0

# Tipe bagian MultiPatch yang kita kenali.
KIPAS_SEGITIGA = 1
CINCIN_PERTAMA = 4


def segitiga_dari_bagian(titik, tipe):
    """Satu bagian MultiPatch -> daftar segitiga (tiap elemen 3 indeks lokal)."""
    n = len(titik)
    if n < 3:
        return []
    if tipe == KIPAS_SEGITIGA or tipe == CINCIN_PERTAMA:
        # Kipas dari simpul pertama. Untuk bagian 3 titik ini persis satu
        # segitiga, yang memang bentuk 99,8% bagian di berkas ini.
        return [(0, i, i + 1) for i in range(1, n - 1)]
    return []


def tulis_info(gedung):
    """
    Buat atau segarkan data/gedung-info.json.

    Berkas ini milik pengguna, bukan milik skrip: nama gedung, departemen,
    fungsi dan daftar fotonya diisi tangan. Jadi yang sudah ada TIDAK
    pernah ditimpa. Yang dilakukan skrip cuma dua: menambahkan entri untuk
    nomor gedung yang belum ada, dan menyegarkan satu baris `_acuan` berisi
    ukuran hasil olahan -- ukuran kasar gedungnya, supaya nomor di peta bisa
    dicocokkan dengan bangunan yang dimaksud tanpa membuka peta.

    `_acuan` sengaja diawali garis bawah: js/buildings.js tidak membacanya,
    dan kalau suatu saat ukurannya berubah, yang tertimpa cuma baris itu.
    """
    ada = {}
    if os.path.exists(KELUAR_INFO):
        try:
            ada = json.load(io.open(KELUAR_INFO, encoding='utf-8'))
        except ValueError as e:
            print(f'  data/gedung-info.json tidak bisa diurai ({e}); dilewati, tidak ditimpa')
            return

    isi = ada.get('gedung') or {}
    baru = 0

    for g in gedung:
        kunci = str(g['id'])
        lebar = (g['kotak'][2] - g['kotak'][0]) * 111320.0 * math.cos(math.radians(g['kotak'][1]))
        dalam = (g['kotak'][3] - g['kotak'][1]) * 110574.0
        acuan = (f"tinggi {g['z1']:.1f} m, alas sekitar {lebar:.0f} x {dalam:.0f} m, "
                 f"titik tengah {(g['kotak'][1] + g['kotak'][3]) / 2:.5f}, "
                 f"{(g['kotak'][0] + g['kotak'][2]) / 2:.5f}")

        if kunci not in isi:
            isi[kunci] = {
                'nama': '',
                'departemen': '',
                'fungsi': '',
                'tahun': '',
                'lantai': '',
                'keterangan': '',
                'foto': [],
            }
            baru += 1
        isi[kunci]['_acuan'] = acuan

    paket = {
        # Contoh bentuk isinya, BUKAN data gedung mana pun. Sengaja di
        # luar 'gedung' supaya tidak pernah terbaca sebagai keterangan
        # salah satu nomor: kalau ditaruh di dalam dengan nomor palsu,
        # cepat atau lambat ada yang menyangka itu data sungguhan.
        '_contoh': {
            'nama': 'Gedung Teknik Geomatika',
            'departemen': 'Teknik Geomatika',
            'fungsi': 'Kuliah, laboratorium, administrasi departemen',
            'tahun': '1996',
            'lantai': '3',
            'keterangan': 'Satu alinea bebas. Tampil di bagian bawah pop-up.',
            'foto': [
                {'berkas': 'gambar/gedung/geomatika-depan.jpg',
                 'keterangan': 'Tampak depan dari jalan utama'},
                {'berkas': 'gambar/gedung/geomatika-lab.jpg',
                 'keterangan': 'Laboratorium fotogrametri'},
            ],
        },
        '_petunjuk': (
            'Keterangan gedung yang diisi tangan. Dibaca js/buildings.js setiap kali '
            'halaman peta dimuat, jadi cukup sunting berkas ini lalu muat ulang -- '
            'tidak perlu menjalankan skrip apa pun. Kuncinya nomor gedung; nyalakan '
            '"Nomor gedung" di panel peta untuk melihat nomor mana yang mana. '
            'Isi "foto" dengan daftar {"berkas": "gambar/gedung/namafile.jpg", '
            '"keterangan": "..."}; berkas yang tidak ada akan dilewati diam-diam. '
            'Baris "_acuan" ditulis ulang tools/siapkan-lod2.py dan boleh diabaikan, '
            'dan "_contoh" di atas memperlihatkan bentuk isiannya yang lengkap.'
        ),
        'gedung': {k: isi[k] for k in sorted(isi, key=lambda s: int(s))},
    }

    with io.open(KELUAR_INFO, 'w', encoding='utf-8') as f:
        json.dump(paket, f, ensure_ascii=False, indent=2)

    terisi = sum(1 for v in isi.values() if v.get('nama'))
    if baru:
        print(f'{baru} entri baru -> data/gedung-info.json')
    print(f'data/gedung-info.json: {len(isi)} gedung, {terisi} sudah bernama')


def main():
    if not os.path.exists(LOD2):
        print(f'Tidak ada: {LOD2}\nJalankan dulu tools/salin-data-geoserver.ps1')
        return 1
    if not os.path.exists(GEDUNG):
        print(f'Tidak ada: {GEDUNG}\nJalankan dulu tools/siapkan-gedung.py')
        return 1

    paket = json.load(io.open(GEDUNG, encoding='utf-8'))
    tanah = {f['properties']['id']: f['properties']['tanah'] for f in paket['features']}

    with shapefile.Reader(LOD2) as r:
        bentuk = r.shapes()

    if len(bentuk) != len(tanah):
        print(f'Jumlahnya tidak sama: lod2.shp {len(bentuk)}, gedung.geojson {len(tanah)}')
        return 1

    # --- kumpulkan semua simpul dalam derajat + meter relatif tanah ----
    gedung = []
    lon_semua, lat_semua, z_semua = [], [], []
    lewat_bagian = 0

    for i, s in enumerate(bentuk):
        nomor = i + 1
        dasar = tanah[nomor]
        tipe_bagian = list(getattr(s, 'partTypes', []) or [])
        batas = list(s.parts) + [len(s.points)]

        xs = np.array([p[0] for p in s.points], dtype=float)
        ys = np.array([p[1] for p in s.points], dtype=float)
        zs = np.array(list(s.z), dtype=float)
        lons, lats = KE_WGS84.transform(xs, ys)

        mulai = len(lon_semua)
        for b in range(len(batas) - 1):
            a, akhir = batas[b], batas[b + 1]
            tipe = tipe_bagian[b] if b < len(tipe_bagian) else KIPAS_SEGITIGA
            tri = segitiga_dari_bagian(s.points[a:akhir], tipe)
            if not tri:
                lewat_bagian += 1
                continue
            for t in tri:
                for k in t:
                    lon_semua.append(lons[a + k])
                    lat_semua.append(lats[a + k])
                    z_semua.append(zs[a + k] - dasar)

        jumlah = len(lon_semua) - mulai
        if jumlah == 0:
            print(f'  gedung {nomor}: tidak ada segitiga sama sekali')

        zg = zs - dasar
        zg = zg[zg > -Z_MASUK_AKAL]
        gedung.append({
            'id': nomor,
            'mulai': mulai,
            'jumlah': jumlah,
            'kotak': [None, None, None, None],   # diisi sesudah dikuantisasi
            'z0': float(zg.min()) if len(zg) else 0.0,
            'z1': float(zg.max()) if len(zg) else 0.0,
        })

    lon = np.array(lon_semua, dtype=np.float64)
    lat = np.array(lat_semua, dtype=np.float64)
    z = np.array(z_semua, dtype=np.float64)
    print(f'lod2.shp: {len(bentuk)} gedung, {len(lon) // 3} segitiga, {len(lon)} simpul')
    if lewat_bagian:
        print(f'  {lewat_bagian} bagian dilewati (tipe tidak dikenali atau < 3 titik)')

    # --- kuantisasi ---------------------------------------------------
    asal = [float(lon.min()), float(lat.min()), float(z.min())]
    rentang = [float(lon.max() - lon.min()),
               float(lat.max() - lat.min()),
               float(z.max() - z.min())]
    # Rentang nol akan membuat pembagian di bawah jadi nan.
    rentang = [v if v > 1e-12 else 1e-12 for v in rentang]

    q = np.empty((len(lon), 3), dtype=np.uint16)
    for k, (nilai, a, re) in enumerate(((lon, asal[0], rentang[0]),
                                        (lat, asal[1], rentang[1]),
                                        (z, asal[2], rentang[2]))):
        q[:, k] = np.clip(np.rint((nilai - a) / re * 65535.0), 0, 65535).astype(np.uint16)

    # Kotak pembatas tiap gedung dibaca dari nilai yang SUDAH
    # dikuantisasi, bukan dari aslinya: dengan begitu kotak yang digambar
    # dan jala yang digambar memakai angka yang sama persis, dan tidak ada
    # simpul yang menyembul 1 cm di luar kotaknya sendiri.
    def nyata(v, sumbu):
        return asal[sumbu] + (float(v) / 65535.0) * rentang[sumbu]

    for g in gedung:
        if g['jumlah'] == 0:
            continue
        bagian = q[g['mulai']:g['mulai'] + g['jumlah']]
        g['kotak'] = [round(nyata(bagian[:, 0].min(), 0), 7),
                      round(nyata(bagian[:, 1].min(), 1), 7),
                      round(nyata(bagian[:, 0].max(), 0), 7),
                      round(nyata(bagian[:, 1].max(), 1), 7)]
        g['z0'] = round(nyata(bagian[:, 2].min(), 2), 3)
        g['z1'] = round(nyata(bagian[:, 2].max(), 2), 3)

    # --- tulis ---------------------------------------------------------
    os.makedirs(os.path.dirname(KELUAR_BIN), exist_ok=True)
    with open(KELUAR_BIN, 'wb') as f:
        f.write(q.tobytes())

    meta = {
        'keterangan': (
            'Jala segitiga LOD2, dihasilkan tools/siapkan-lod2.py dari lod2.shp. '
            'lod2.bin berisi Uint16[jumlah_simpul][3]: bujur, lintang, tinggi, '
            'dikuantisasi terhadap asal dan rentang di bawah. Tinggi dalam meter '
            'di atas tanah gedungnya sendiri, bukan di atas muka laut.'
        ),
        'jumlah_simpul': int(len(lon)),
        'jumlah_segitiga': int(len(lon) // 3),
        'asal': [round(asal[0], 9), round(asal[1], 9), round(asal[2], 4)],
        'rentang': [round(rentang[0], 9), round(rentang[1], 9), round(rentang[2], 4)],
        'gedung': gedung,
    }
    with io.open(KELUAR_META, 'w', encoding='utf-8') as f:
        json.dump(meta, f, ensure_ascii=False, separators=(',', ':'))

    tulis_info(gedung)

    kb = os.path.getsize(KELUAR_BIN) / 1024
    mkb = os.path.getsize(KELUAR_META) / 1024
    tinggi = sorted(g['z1'] for g in gedung)
    print(f'{kb:.0f} KB -> data/lod2.bin   ({mkb:.0f} KB -> data/lod2.json)')
    print(f'tinggi jala: {tinggi[0]:.2f} .. {tinggi[-1]:.2f} m di atas tanah masing-masing')
    print(f'asal   bujur {asal[0]:.6f}  lintang {asal[1]:.6f}  z {asal[2]:.2f} m')
    meter_per_derajat = 111320.0 * math.cos(math.radians(asal[1]))
    print(f'langkah kuantisasi: {rentang[0] / 65535 * meter_per_derajat * 100:.2f} cm mendatar, '
          f'{rentang[2] / 65535 * 1000:.2f} mm tegak')
    return 0


if __name__ == '__main__':
    sys.exit(main())
