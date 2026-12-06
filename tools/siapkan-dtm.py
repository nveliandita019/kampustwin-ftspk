#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""
Kecilkan DTM jadi satu gambar yang bisa dibaca kartu grafis:
data/dtm.png dan data/dtm.json.

    python tools/siapkan-dtm.py

Dipakai js/banjir.js untuk menggambar genangan.

KENAPA GAMBAR, BUKAN POLIGON
----------------------------
Versi pertama fitur ini menghitung sebaran genangan di sini: untuk tiap
tinggi muka air, satu poligon hasil penvektoran DTM, lalu peramban
tinggal menyaring menurut tinggi yang dipilih. Jalan, tapi tiga
kelemahannya tidak bisa ditawar:

  - 1,1 MB untuk 15 tingkatan, dan sebagian besar isinya pengulangan:
    tepi genangan 1,0 m hampir sama dengan tepi 1,2 m.
  - Slidernya jadi patah-patah. Hanya 15 bentuk yang ada, jadi air
    melompat tiap 20 cm, bukan naik mulus.
  - Airnya diam. Permukaan air yang tidak bergerak terlihat seperti
    noda biru, bukan seperti air.

Yang dikirim sekarang DTM-nya sendiri, dikecilkan jadi gambar 1 m per
piksel, sekitar 629 x 462. Peramban memuatnya sebagai tekstur, dan
sebuah shader membandingkan tiap piksel layar dengan tinggi muka air
yang sedang dipilih. Ukurannya seperlima, tingginya mulus karena
perbandingan itu dilakukan dengan angka pecahan, dan riaknya gratis
karena shader-nya memang digambar ulang tiap bingkai.

CARA ELEVASINYA DISIMPAN
------------------------
Tinggi tanah di kampus ini hanya terbentang sekitar 10 meter. Disimpan
di dua kanal 8 bit sebagai bilangan bulat 12 bit yang digeser ke kiri 4:

    e = bulat((z - z_min) / (z_maks - z_min) * 4095) << 4
    R = e >> 8      G = e & 255      A = 255 kalau pikselnya berdata

Ketelitiannya z-rentang/4095, sekitar 2,5 mm. Jauh lebih halus daripada
DTM-nya sendiri, jadi tidak ada yang hilang.

Kenapa 12 bit, bukan 8 atau 16. Satu kanal 8 bit memberi langkah 4 cm,
dan langkah sebesar itu terlihat sebagai garis-garis tinggi di tepi
genangan waktu slidernya digeser pelan. 16 bit penuh menghilangkannya,
tapi kanal bawahnya jadi berisi bit paling tidak berarti dari tiap
piksel -- praktis derau, dan PNG tidak bisa memampatkan derau: berkasnya
355 KB. Dengan 12 bit, kanal bawah hanya punya 16 nilai yang mungkin,
dan ukurannya tinggal sepertiga tanpa ada bedanya di layar.

Kanal alfa menandai piksel berdata. Di luar liputan DTM nilainya
-32767; kalau ikut disandikan, daerah di luar kampus akan tampak sebagai
dataran paling rendah dan tergenang duluan.
"""

import io
import json
import os
import sys

# Harus sebelum rasterio dipakai; alasannya sama dengan di
# tools/siapkan-ortho.py (proj.db milik PostGIS ikut terbaca).
import rasterio as _r
_proj = os.path.join(os.path.dirname(_r.__file__), 'proj_data')
if os.path.isdir(_proj):
    os.environ['PROJ_DATA'] = os.environ['PROJ_LIB'] = _proj

import numpy as np
import rasterio
import shapefile
from PIL import Image
from pyproj import Transformer
from rasterio.enums import Resampling
from rasterio.features import geometry_mask

AKAR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
# Lihat keterangan yang sama di tools/siapkan-gedung.py.
VEKTOR = os.path.join(AKAR, 'data', 'lod')
DTM = 'C:/ProgramData/kampustwin-geodata/DTM.tif'
TAPAK = os.path.join(VEKTOR, 'LOD0.shp')
GAMBAR = os.path.join(AKAR, 'data', 'dtm.png')
KETERANGAN = os.path.join(AKAR, 'data', 'dtm.json')

KE_WGS84 = Transformer.from_crs('EPSG:32749', 'EPSG:4326', always_xy=True)

# Meter per piksel. 1 m sudah jauh lebih halus daripada yang bisa
# dibedakan mata pada zoom peta mana pun, dan membuat berkasnya tetap
# di bawah 200 KB.
METER = 1.0

# Acuan "tinggi banjir 0 m". Persentil, bukan nilai terendah: titik
# terendah di DTM ini satu lubang sempit 30,1 m yang bukan gambaran
# permukaan kampus, dan kalau dipakai sebagai nol, dua langkah pertama
# slider cuma menggenangi lubang itu.
PERSENTIL_ACUAN = 2


def topeng_gedung(lebar, tinggi, transform):
    """
    Tandai piksel yang berada di dalam tapak gedung, di kanal biru.

    Gunanya di shader: piksel bertanda ini tidak pernah digambari air.
    Air memang tidak menggenangi tapak gedung, ia mengalir di
    sekelilingnya -- dan tanpa tanda ini atap gedung ikut kena sapuan
    biru waktu air digambar di atas splat, karena di sana tidak ada
    buffer kedalaman yang bisa dipakai menolaknya.

    Dibaca dari shapefile yang sama dengan tapak di peta, jadi
    batasnya persis sama.
    """
    if not os.path.exists(TAPAK):
        print(f'tanpa topeng gedung: {TAPAK} tidak ada')
        return np.zeros((tinggi, lebar), dtype='uint8')

    bentuk = []
    with shapefile.Reader(TAPAK) as r:
        for s in r.shapes():
            batas = list(s.parts) + [len(s.points)]
            cincin = []
            for i in range(len(batas) - 1):
                b = s.points[batas[i]:batas[i + 1]]
                if len(b) >= 4:
                    cincin.append(list(b) + ([b[0]] if b[0] != b[-1] else []))
            if cincin:
                bentuk.append({'type': 'Polygon', 'coordinates': cincin})

    if not bentuk:
        return np.zeros((tinggi, lebar), dtype='uint8')

    # invert=True: True di DALAM poligon. Bawaannya kebalikan.
    topeng = geometry_mask(bentuk, out_shape=(tinggi, lebar),
                           transform=transform, invert=True)
    print(f'topeng gedung: {len(bentuk)} tapak, {topeng.mean():.1%} luas liputan')
    return topeng.astype('uint8')


def main():
    if not os.path.exists(DTM):
        print(f'Tidak ada: {DTM}\nJalankan dulu tools/salin-data-geoserver.ps1')
        return 1

    with rasterio.open(DTM) as d:
        skala = METER / abs(d.transform.a)
        lebar = max(int(round(d.width / skala)), 1)
        tinggi = max(int(round(d.height / skala)), 1)
        # out_shape dua dimensi: untuk read(1) bentuk tiga dimensi tidak
        # ditolak, tapi diam-diam mengembalikan larik satu dimensi.
        z = d.read(1, out_shape=(tinggi, lebar), resampling=Resampling.average)
        batas = d.bounds
        transform = d.transform * d.transform.scale(d.width / lebar, d.height / tinggi)
        print(f'DTM {d.width} x {d.height} pada {abs(d.transform.a):.3f} m'
              f'  ->  {lebar} x {tinggi} pada {METER} m')

    sah = z > -1000
    if not sah.any():
        print('DTM tidak punya piksel berdata.')
        return 1

    nilai = z[sah].astype('float64')
    z_min = float(nilai.min())
    z_maks = float(nilai.max())
    acuan = float(np.percentile(nilai, PERSENTIL_ACUAN))

    rentang = max(z_maks - z_min, 1e-6)
    # 12 bit, bukan 16: lihat keterangan di kepala berkas.
    e = np.zeros(z.shape, dtype='uint16')
    e[sah] = (np.clip(np.rint((nilai - z_min) / rentang * 4095), 0, 4095).astype('uint16') << 4)

    rgba = np.zeros((tinggi, lebar, 4), dtype='uint8')
    rgba[..., 0] = (e >> 8).astype('uint8')
    rgba[..., 1] = (e & 255).astype('uint8')
    rgba[..., 2] = topeng_gedung(lebar, tinggi, transform) * 255
    rgba[..., 3] = np.where(sah, 255, 0).astype('uint8')

    os.makedirs(os.path.dirname(GAMBAR), exist_ok=True)
    # optimize=True memangkas belasan persen dan cuma dibayar sekali, di
    # sini, bukan oleh pengunjung.
    Image.fromarray(rgba).save(GAMBAR, optimize=True)

    # Sudut dalam bujur-lintang. Di UTM sebuah kotak tidak tetap jadi
    # kotak sesudah diproyeksikan, jadi keempat sudutnya disebut satu per
    # satu -- itu juga bentuk yang diminta MapLibre untuk sumber gambar.
    kiri_atas = KE_WGS84.transform(batas.left, batas.top)
    kanan_atas = KE_WGS84.transform(batas.right, batas.top)
    kanan_bawah = KE_WGS84.transform(batas.right, batas.bottom)
    kiri_bawah = KE_WGS84.transform(batas.left, batas.bottom)

    with io.open(KETERANGAN, 'w', encoding='utf-8') as f:
        json.dump({
            'keterangan': 'Dihasilkan tools/siapkan-dtm.py. Elevasi 16 bit di kanal R dan G; '
                          'z = z_min + (R * 256 + G) / 65535 * (z_maks - z_min). '
                          'Biru 255 = di dalam tapak gedung. Alfa 0 = tanpa data.',
            'gambar': 'data/dtm.png',
            'lebar': lebar,
            'tinggi': tinggi,
            'meter_per_piksel': METER,
            'z_min': round(z_min, 3),
            'z_maks': round(z_maks, 3),
            'acuan': round(acuan, 3),
            'sudut': [
                [round(kiri_atas[0], 7), round(kiri_atas[1], 7)],
                [round(kanan_atas[0], 7), round(kanan_atas[1], 7)],
                [round(kanan_bawah[0], 7), round(kanan_bawah[1], 7)],
                [round(kiri_bawah[0], 7), round(kiri_bawah[1], 7)],
            ],
        }, f, ensure_ascii=False, indent=2)

    kb = os.path.getsize(GAMBAR) / 1024
    print(f'{lebar} x {tinggi}, {kb:.0f} KB -> data/dtm.png')
    print(f'z {z_min:.2f} .. {z_maks:.2f} m dpl, acuan {acuan:.2f} m dpl')
    print(f'{sah.mean():.0%} piksel berdata')
    return 0


if __name__ == '__main__':
    sys.exit(main())
