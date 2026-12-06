#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""
Rakit data gedung untuk peta: data/gedung.geojson.

    python tools/siapkan-gedung.py

Dibaca langsung oleh js/buildings.js sebagai berkas statis.

KENAPA BERKAS STATIS, BUKAN WFS
-------------------------------
Tapaknya cuma 63 poligon, sekitar 40 KB sesudah koordinatnya dibulatkan.
Lewat WFS itu berarti satu permintaan lintas proses ke GeoServer setiap
kali halaman dibuka, untuk data yang tidak pernah berubah saat jalan.
Sebagai berkas statis ia ikut cache peramban dan sampai dalam satu
putaran. Rasternya tetap lewat GeoServer, karena di sana ubin dan
piramida memang ada gunanya.

KENAPA TINGGINYA TIDAK DIAMBIL DARI KOLOM SHAPEFILE
---------------------------------------------------
LOD0.shp dan lod2.shp sama-sama punya kolom Z, ZDSM, ZNDSM dan ZDTM yang
kelihatan persis seperti yang dibutuhkan. Keduanya tidak terpakai, dan
ini alasannya: di ketiga shapefile itu SELURUH 63 baris berisi angka
yang sama persis --

    Z = ZDSM = 49.1340    ZNDSM = 16.8323    ZDTM = 32.3017

Jadi menurut kolom itu semua gedung di kampus tingginya 16,83 m dan
berdiri di tanah setinggi 32,30 m. Jelas bukan begitu kenyataannya;
tabelnya kena join yang menyiarkan baris pertama ke semua baris. Dipakai
apa adanya, simulasi banjirnya akan menenggelamkan seluruh kampus pada
detik yang sama, dan tidak ada gedung yang lebih tinggi dari yang lain.

Yang dipakai sebagai gantinya adalah data yang memang masih utuh:

    tanah  disampel dari DTM.tif tepat di bawah tiap tapak (median
           piksel di dalam poligon, jadi satu nilai nyasar tidak menarik
           hasilnya).
    atap   dari geometri 3D lod2.shp. MultiPatch-nya menyimpan Z asli
           tiap simpul, dan itu memang berbeda per gedung (dicek: 32,19
           sampai 51,63 pada gedung pertama saja). Diambil persentil 95,
           bukan nilai tertinggi, supaya antena atau satu simpul nyasar
           di atap tidak dihitung sebagai tinggi gedung.
    tinggi atap - tanah.

MENJODOHKAN TAPAK DENGAN BENTUK 3D
----------------------------------
Tidak ada kolom kunci yang bisa dipakai -- Id, Id_1 dan ORIG_FID
semuanya bernilai 0 di seluruh baris. Urutan barisnya pun tidak bisa
dipercaya: diuji berpasangan menurut urutan, selisih titik tengahnya
median 3,5 m tapi ada yang sampai 33 m, artinya sebagian memang tertukar.

Jadi dijodohkan menurut tempat: tiap tapak dicarikan bentuk 3D yang
kotak pembatasnya paling banyak beririsan dengannya (IoU tertinggi).
63 lawan 63 cuma 3969 perbandingan, selesai seketika.

Catatan yang perlu diluruskan: alinea di atas dulu menyebut urutan
barisnya meleset "median 3,5 m, ada yang sampai 33 m". Angka itu diukur
dari rata-rata SELURUH simpul tiap bentuk, dan untuk sup segitiga LOD2
rata-rata itu condong ke bagian atap yang segitiganya paling rapat --
bukan titik tengah bangunan. Diukur ulang lewat pusat kotak pembatas,
LOD0 baris ke-i dan lod2 baris ke-i meleset 1 sampai 4 cm, dan IoU
kotaknya 0,963 pada kasus terburuk dari 63 baris. Jadi urutannya
sebenarnya cocok satu lawan satu; penjodohan IoU di bawah ini tetap
dipakai karena tidak ada ruginya, bukan karena urutannya tidak bisa
dipercaya. tools/siapkan-lod2.py memakai urutan barisnya langsung.

NAMA GEDUNG
-----------
Shapefile-nya tidak membawa nama, dan skrip ini tidak mengurusnya.
Nama, departemen, fungsi dan foto tiap gedung ada di
data/gedung-info.json, yang dibuat tools/siapkan-lod2.py dan dibaca
js/buildings.js langsung di peramban. Sengaja tidak dijahit ke dalam
gedung.geojson: kalau dijahit, mengisi satu nama berarti menjalankan
ulang skrip ini, dan nama yang sudah diisi ikut dipertaruhkan setiap
kali datanya diolah ulang. Yang belum diisi tampil "Gedung <nomor>".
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
from pyproj import Transformer
from rasterio.features import geometry_mask

AKAR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
# Shapefile-nya ikut repo, di data/lod (2,5 MB). Tanpa itu tidak ada
# yang bisa membuat ulang berkas di data/ sesudah clone, dan skrip ini
# jadi tidak berguna bagi siapa pun selain yang punya folder aslinya.
#
# Rasternya TIDAK ikut: DTM.tif 139 MB dan ORTHO.tif 173 MB, keduanya
# di atas batas 100 MB per berkas milik GitHub. Jadi raster tetap
# dibaca dari folder yang boleh dibaca akun layanan GeoServer, hasil
# tools/salin-data-geoserver.ps1.
VEKTOR = os.path.join(AKAR, 'data', 'lod')
RASTER = 'C:/ProgramData/kampustwin-geodata'
KELUAR = os.path.join(AKAR, 'data', 'gedung.geojson')

TAPAK = os.path.join(VEKTOR, 'LOD0.shp')
LOD2 = os.path.join(VEKTOR, 'lod2.shp')
DTM = f'{RASTER}/DTM.tif'

# always_xy: tanpa itu pyproj mengembalikan (lintang, bujur) untuk
# EPSG:4326, karena urutan resmi EPSG memang begitu. GeoJSON menuntut
# (bujur, lintang).
KE_WGS84 = Transformer.from_crs('EPSG:32749', 'EPSG:4326', always_xy=True)

# Enam angka di belakang koma kira-kira 11 cm. Lebih dari itu hanya
# menggemukkan berkas: tapak gedung tidak digambar seteliti itu.
DESIMAL = 6

# Persentil yang dianggap "atap". Lihat keterangan di kepala berkas.
PERSENTIL_ATAP = 95

# Kalau sebuah tapak tidak dapat pasangan 3D sama sekali.
TINGGI_CADANGAN = 10.0


def cincin(titik):
    """Satu bagian poligon shapefile -> satu cincin GeoJSON."""
    keluar = [[round(lon, DESIMAL), round(lat, DESIMAL)]
              for lon, lat in (KE_WGS84.transform(x, y) for x, y in titik)]
    # Shapefile tidak selalu menutup cincinnya, GeoJSON mengharuskan.
    if keluar and keluar[0] != keluar[-1]:
        keluar.append(keluar[0])
    return keluar


def bagian_poligon(bentuk):
    """Pisahkan bentuk shapefile jadi daftar bagian (dalam UTM)."""
    batas = list(bentuk.parts) + [len(bentuk.points)]
    return [bentuk.points[batas[i]:batas[i + 1]] for i in range(len(batas) - 1)]


def geometri(bentuk):
    """
    Polygon atau MultiPolygon GeoJSON dari satu bentuk shapefile.

    Shapefile tidak memisahkan "poligon kedua" dari "lubang di poligon
    pertama": keduanya cuma bagian berikutnya. Yang membedakan arah
    putarannya -- searah jarum jam berarti cincin luar, berlawanan
    berarti lubang. Jadi tiap bagian dilihat tandanya, lalu lubang
    ditempelkan ke cincin luar terakhir sebelum dia.
    """
    kumpulan = []
    for b in bagian_poligon(bentuk):
        if len(b) < 4:
            continue
        luas2 = sum(b[i][0] * b[i + 1][1] - b[i + 1][0] * b[i][1] for i in range(len(b) - 1))
        r = cincin(b)
        if luas2 < 0 or not kumpulan:          # searah jarum jam -> cincin luar
            kumpulan.append([r])
        else:
            kumpulan[-1].append(r)

    if not kumpulan:
        return None
    if len(kumpulan) == 1:
        return {'type': 'Polygon', 'coordinates': kumpulan[0]}
    return {'type': 'MultiPolygon', 'coordinates': kumpulan}


def geometri_utm(bentuk):
    """Versi UTM dari geometri(), untuk menyampel raster."""
    cincin_cincin = [list(b) + ([b[0]] if b[0] != b[-1] else [])
                     for b in bagian_poligon(bentuk) if len(b) >= 4]
    return {'type': 'Polygon', 'coordinates': cincin_cincin} if cincin_cincin else None


def kotak(bentuk):
    xs = [p[0] for p in bentuk.points]
    ys = [p[1] for p in bentuk.points]
    return min(xs), min(ys), max(xs), max(ys)


def iou(a, b):
    """Irisan dibagi gabungan, dua kotak UTM."""
    x0, y0 = max(a[0], b[0]), max(a[1], b[1])
    x1, y1 = min(a[2], b[2]), min(a[3], b[3])
    if x1 <= x0 or y1 <= y0:
        return 0.0
    irisan = (x1 - x0) * (y1 - y0)
    luas_a = (a[2] - a[0]) * (a[3] - a[1])
    luas_b = (b[2] - b[0]) * (b[3] - b[1])
    return irisan / (luas_a + luas_b - irisan)


def tanah_dari_dtm(sumber, geom_utm, cadangan):
    """
    Median elevasi DTM di dalam satu tapak.

    Dibaca per jendela kecil, bukan seluruh raster: DTM-nya 8020 x 5885
    dan tapak terbesar pun cuma segelintir ribu piksel.
    """
    if geom_utm is None:
        return cadangan
    try:
        jendela = rasterio.features.geometry_window(sumber, [geom_utm], pad_x=2, pad_y=2)
        petak = sumber.read(1, window=jendela)
        if petak.size == 0:
            return cadangan
        topeng = geometry_mask(
            [geom_utm], out_shape=petak.shape,
            transform=sumber.window_transform(jendela), invert=True,
        )
        nilai = petak[topeng & (petak > -1000)]
        if nilai.size == 0:
            return cadangan
        return float(np.median(nilai))
    except Exception:                                     # noqa: BLE001
        return cadangan


def main():
    for p in (TAPAK, LOD2, DTM):
        if not os.path.exists(p):
            print(f'Tidak ada: {p}\nJalankan dulu tools/salin-data-geoserver.ps1')
            return 1

    # --- bentuk 3D: kotak pembatas + tinggi atap ---------------------
    tiga_d = []
    with shapefile.Reader(LOD2) as r:
        for bentuk in r.shapes():
            z = [v for v in (getattr(bentuk, 'z', None) or []) if v is not None]
            if not bentuk.points or not z:
                continue
            tiga_d.append({'kotak': kotak(bentuk),
                           'atap': float(np.percentile(z, PERSENTIL_ATAP))})
    print(f'lod2.shp: {len(tiga_d)} bentuk 3D')

    # --- tapak + penjodohan + sampel DTM ------------------------------
    fitur = []
    tanpa_pasangan = 0
    with shapefile.Reader(TAPAK) as rt, rasterio.open(DTM) as dtm:
        for i, bentuk in enumerate(rt.shapes()):
            geom = geometri(bentuk)
            if geom is None:
                continue

            kt = kotak(bentuk)
            pasangan, nilai = None, 0.0
            for t in tiga_d:
                v = iou(kt, t['kotak'])
                if v > nilai:
                    pasangan, nilai = t, v

            tanah = round(tanah_dari_dtm(dtm, geometri_utm(bentuk), 32.3), 2)
            if pasangan is not None and nilai > 0.05:
                atap = round(pasangan['atap'], 2)
                tinggi = round(max(atap - tanah, 2.5), 2)
            else:
                tanpa_pasangan += 1
                tinggi = TINGGI_CADANGAN
                atap = round(tanah + tinggi, 2)

            lon0, lat0 = KE_WGS84.transform(kt[0], kt[1])
            lon1, lat1 = KE_WGS84.transform(kt[2], kt[3])

            fitur.append({
                'type': 'Feature',
                'id': i + 1,
                'geometry': geom,
                'properties': {
                    'id': i + 1,
                    'tanah': tanah,
                    'atap': atap,
                    'tinggi': tinggi,
                    'kotak': [round(lon0, DESIMAL), round(lat0, DESIMAL),
                              round(lon1, DESIMAL), round(lat1, DESIMAL)],
                },
            })

    tanah_semua = sorted(f['properties']['tanah'] for f in fitur)
    tinggi_semua = sorted(f['properties']['tinggi'] for f in fitur)

    paket = {
        'type': 'FeatureCollection',
        'keterangan': (
            'Dihasilkan tools/siapkan-gedung.py dari LOD0.shp (tapak), '
            'lod2.shp (tinggi atap) dan DTM.tif (elevasi tanah). '
            'Jangan disunting tangan; nama dan keterangan gedung ada di '
            'data/gedung-info.json, dibaca terpisah oleh js/buildings.js.'
        ),
        'tanah_min': tanah_semua[0],
        'tanah_maks': tanah_semua[-1],
        'features': fitur,
    }

    os.makedirs(os.path.dirname(KELUAR), exist_ok=True)
    with io.open(KELUAR, 'w', encoding='utf-8') as f:
        json.dump(paket, f, ensure_ascii=False, separators=(',', ':'))

    kb = os.path.getsize(KELUAR) / 1024
    print(f'{len(fitur)} gedung, {kb:.0f} KB -> data/gedung.geojson')
    print(f'tanah  {tanah_semua[0]:.2f} .. {tanah_semua[-1]:.2f} m  (tengah {tanah_semua[len(tanah_semua)//2]:.2f})')
    print(f'tinggi {tinggi_semua[0]:.2f} .. {tinggi_semua[-1]:.2f} m  (tengah {tinggi_semua[len(tinggi_semua)//2]:.2f})')
    if tanpa_pasangan:
        print(f'{tanpa_pasangan} tapak tanpa pasangan 3D, tingginya dipakai {TINGGI_CADANGAN} m')
    return 0


if __name__ == '__main__':
    sys.exit(main())
