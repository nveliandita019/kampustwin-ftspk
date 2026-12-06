#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""
Ubah ORTHO.tif jadi satu berkas yang siap disajikan GeoServer.

    python tools/siapkan-ortho.py

Hasilnya C:/ProgramData/kampustwin-geodata/ortho-web.tif, lalu terbitkan
ulang dengan tools/terbitkan-geoserver.py.

KENAPA PERLU DIUBAH
-------------------
Dua alasan, dan keduanya tidak bisa diperbaiki dari sisi GeoServer.

1. WARNANYA TERBALIK.
   ORTHO.tif terkompresi JPEG di dalam GeoTIFF. Dibuka dengan GDAL
   warnanya benar: pohon hijau, atap genteng jingga. Disajikan GeoServer
   warnanya jadi negatif -- pohon ungu, atap biru muda. Itu bukan salah
   style: diukur piksel per piksel, korelasi tiap kanal terhadap aslinya
   -0,88 sampai -0,89, dan piksel [74, 92, 32] keluar jadi [183, 164,
   222], tepat 255 dikurangi aslinya. Pembaca JPEG-dalam-TIFF di
   GeoServer salah menafsirkan tag fotometrik berkas ini. Menyimpan
   ulang tanpa JPEG menghilangkan persoalannya sama sekali.

2. TERLALU BESAR UNTUK APA YANG DIPERLUKAN.
   Aslinya 16013 x 11792 piksel pada 3,9 cm. Di Web Mercator pada
   lintang kampus, satu piksel ubin zoom 19 setara 0,3 m dan zoom 21
   setara 0,07 m. Jadi 3,9 cm itu sekitar delapan kali lebih rinci
   daripada yang pernah sampai ke layar. Diturunkan ke 10 cm, jumlah
   pikselnya tinggal seperenam, dan tidak ada detail yang hilang pada
   zoom mana pun yang dipakai peta ini.

SEKALIAN DIREPROYEKSI
---------------------
Data aslinya UTM 49S, sedangkan peta memakai Web Mercator. Kalau
dibiarkan, GeoServer mereproyeksi ulang setiap kali satu ubin diminta.
Dikerjakan sekali di sini, GeoServer tinggal memotong dan mengecilkan.

KENAPA DEFLATE, BUKAN JPEG LAGI
-------------------------------
JPEG memang jauh lebih kecil, tapi justru penyandian itu yang membuat
warnanya terbalik. DEFLATE tidak merusak satu piksel pun dan dibaca
semua versi GeoServer dengan benar. Berkasnya memang beberapa puluh MB
lebih besar, dan itu tidak sampai ke pengunjung: yang dikirim ke
peramban adalah ubin PNG/JPEG hasil GeoServer, bukan berkas ini.

Overview internal tetap dibuat (piramida 2x sampai 32x) supaya zoom jauh
tidak memaksa membaca resolusi penuh.
"""

import os
import sys

# HARUS sebelum rasterio diimpor.
#
# Di mesin ini ada PostgreSQL + PostGIS, dan pemasangannya menaruh
# proj.db miliknya sendiri di tempat yang ikut terbaca. Berkas itu
# berformat lama (DATABASE.LAYOUT.VERSION.MINOR = 2, sedangkan PROJ yang
# dipakai rasterio menuntut >= 6), jadi setiap pemanggilan proyeksi
# berakhir "The EPSG code is unknown" -- pesan yang terdengar seperti
# kode EPSG-nya salah, padahal basis datanya yang salah.
#
# Diarahkan ke salinan yang memang dibawa rasterio. Hanya berlaku untuk
# proses ini, tidak mengubah apa pun di sistem.
try:
    import rasterio as _r
    _proj = os.path.join(os.path.dirname(_r.__file__), 'proj_data')
    if os.path.isdir(_proj):
        os.environ['PROJ_DATA'] = _proj
        os.environ['PROJ_LIB'] = _proj
except ImportError:
    pass

import numpy as np
import rasterio
from rasterio.enums import ColorInterp, Resampling
from rasterio.warp import calculate_default_transform, reproject

ASAL = 'C:/ProgramData/kampustwin-geodata/ORTHO.tif'
HASIL = 'C:/ProgramData/kampustwin-geodata/ortho-web.tif'

TUJUAN_CRS = 'EPSG:3857'

# Meter per piksel di Web Mercator. Lihat keterangan di kepala berkas:
# ini kira-kira sepadan dengan ubin zoom 20 dan masih satu tingkat lebih
# rinci daripada yang biasanya terlihat.
#
# Catatan satuan: di Web Mercator satu "meter" proyeksi tidak sama
# dengan satu meter di tanah; pada lintang 7,28 derajat selisihnya
# 1/cos(7,28) = 1,008, jadi 0,1 unit proyeksi kira-kira 9,9 cm di tanah.
# Selisih sekian tidak berarti untuk tampilan, tapi jangan dipakai
# menghitung jarak.
PIKSEL = 0.1


def main():
    if not os.path.exists(ASAL):
        print(f'Tidak ada: {ASAL}\nJalankan dulu tools/salin-data-geoserver.ps1')
        return 1

    with rasterio.open(ASAL) as asal:
        transform, lebar, tinggi = calculate_default_transform(
            asal.crs, TUJUAN_CRS, asal.width, asal.height, *asal.bounds, resolution=PIKSEL
        )

        print(f'{asal.width} x {asal.height} pada {abs(asal.transform.a):.3f} m  ({asal.crs.to_string()})')
        print(f'{lebar} x {tinggi} pada {PIKSEL} m  ({TUJUAN_CRS})')
        print(f'piksel tinggal {lebar * tinggi / (asal.width * asal.height):.0%}')

        profil = {
            'driver': 'GTiff',
            'dtype': 'uint8',
            'count': 4,
            'width': lebar,
            'height': tinggi,
            'crs': TUJUAN_CRS,
            'transform': transform,
            'tiled': True,
            'blockxsize': 512,
            'blockysize': 512,
            'compress': 'deflate',
            'predictor': 2,
            'zlevel': 6,
            'BIGTIFF': 'IF_SAFER',
        }

        print('mereproyeksi...')
        with rasterio.open(HASIL, 'w', **profil) as hasil:
            for b in range(1, 5):
                # Band 4 adalah alfa: di luar liputan nilainya 0. Dipakai
                # resampling average untuk RGB supaya hasil pengecilannya
                # halus, tapi alfa ikut average juga supaya tepi liputan
                # melandai, bukan bergerigi.
                reproject(
                    source=rasterio.band(asal, b),
                    destination=rasterio.band(hasil, b),
                    src_transform=asal.transform,
                    src_crs=asal.crs,
                    dst_transform=transform,
                    dst_crs=TUJUAN_CRS,
                    resampling=Resampling.average,
                    num_threads=os.cpu_count() or 4,
                )
            hasil.colorinterp = [
                ColorInterp.red, ColorInterp.green, ColorInterp.blue, ColorInterp.alpha
            ]

        print('membangun overview...')
        with rasterio.open(HASIL, 'r+') as hasil:
            hasil.build_overviews([2, 4, 8, 16, 32], Resampling.average)

    mb = os.path.getsize(HASIL) / 1024 / 1024
    with rasterio.open(HASIL) as d:
        contoh = d.read(out_shape=(4, 64, 64), resampling=Resampling.average)
        hijau = float(np.mean(contoh[1])) - float(np.mean(contoh[2]))
    print(f'\n{HASIL}  {mb:.0f} MB')
    # Pemeriksaan kasar: di foto udara kampus yang penuh pohon, rata-rata
    # kanal hijau selalu di atas kanal biru. Kalau yang keluar sebaliknya,
    # warnanya terbalik lagi dan tidak ada gunanya diterbitkan.
    print(f'hijau - biru = {hijau:+.1f}  ({"wajar" if hijau > 0 else "CURIGA, warna mungkin terbalik"})')
    print('\nLanjut: python -X utf8 tools/terbitkan-geoserver.py')
    return 0


if __name__ == '__main__':
    sys.exit(main())
