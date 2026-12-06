#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""
Terbitkan data LOD FTSPK ke GeoServer.

Dipakai sekali waktu menyiapkan server, dan setiap kali datanya diganti.
Aman dijalankan berulang: tiap langkah memeriksa dulu apakah sudah ada,
jadi menjalankannya dua kali tidak membuat layer kembar.

    python tools/terbitkan-geoserver.py

APA YANG DITERBITKAN
--------------------
Raster (GeoTIFF, dibaca di tempat -- tidak diimpor ke dalam GeoServer):
    ftspk:ortho   orthofoto drone, 3,9 cm
    ftspk:dtm     permukaan tanah, dasar model banjir

DSM tidak diterbitkan: tinggi atap tiap gedung sudah ada sebagai kolom
ZDSM di shapefile-nya, jadi rasternya 164 MB tanpa tambahan guna.

Vektor (shapefile):
    ftspk:lod0        63 tapak + kolom tinggi (Z, ZDTM, ZDSM, ZNDSM)
    ftspk:tapak_lod1  45 tapak versi baru, kolom tinggi yang sama

lod2.shp dan LOD2_BARU.shp tidak diterbitkan di sini. Keduanya bertipe
MultiPatch (shape type 31), yaitu permukaan 3D, dan pembaca shapefile
GeoServer tidak menanganinya. Keduanya dipakai di luar jaringan oleh
tools/siapkan-gedung.py untuk menghitung bounding box tiap gedung.

KENAPA DATANYA DISALIN DULU
---------------------------
Layanan GeoServer di mesin ini berjalan sebagai akun layanan
NT AUTHORITY/NetworkService, yang tidak berhak membaca apa pun di dalam
C:/Users/Lubak. Jadi data aslinya disalin lebih dulu ke C:/ProgramData oleh

    tools/salin-data-geoserver.ps1

Jalankan skrip itu sebelum yang ini, dan setiap kali datanya diperbarui.
Alasan lengkapnya ada di kepala skrip tersebut.

KENAPA TIDAK PERLU KONVERSI
---------------------------
Ketiga GeoTIFF-nya sudah dioptimalkan dari sananya: tersusun ubin
256x256 dengan overview internal sampai 64x, dan ORTHO terkompresi JPEG.
Itu sudah bentuk yang dibaca GeoServer dengan efisien -- membangun ulang
piramidanya hanya akan menggandakan 492 MB tanpa hasil yang lebih baik.
Yang perlu dinyalakan justru di sisi penyajian: GeoWebCache, supaya ubin
hasil reproyeksi ke 3857 tidak dihitung ulang tiap kali.
"""

import base64
import json
import sys
import urllib.error
import urllib.request

GEOSERVER = 'http://localhost:8080/geoserver/rest'
PENGGUNA, SANDI = 'admin', 'geoserver'
RUANG = 'ftspk'

# Salinan yang bisa dibaca akun layanan; lihat keterangan di kepala berkas.
DATA = 'C:/ProgramData/kampustwin-geodata'

# Shapefile dan DTM masih UTM 49S; GeoServer yang mereproyeksi ke 3857
# waktu diminta. Orthofotonya sudah disiapkan di 3857 oleh
# tools/siapkan-ortho.py, jadi SRS-nya disebut sendiri di daftar di bawah.
SRS = 'EPSG:32749'

RASTER = [
    # Bukan ORTHO.tif aslinya. Berkas asli itu terkompresi JPEG di dalam
    # GeoTIFF, dan GeoServer menggambarnya sebagai negatif: pohon ungu,
    # atap biru. Lihat tools/siapkan-ortho.py untuk pengukurannya dan
    # untuk alasan kenapa sekalian diturunkan ke 10 cm dan direproyeksi.
    ('ortho', 'ortho-web.tif', 'Orthofoto FTSPK',
     'Mosaik orthofoto drone. Aslinya 3,9 cm, disiapkan ulang pada 10 cm di EPSG:3857.',
     'EPSG:3857'),
    ('dtm', 'DTM.tif', 'DTM FTSPK',
     'Digital Terrain Model: permukaan tanah, bangunan dan pohon sudah dibuang. 7,8 cm.',
     SRS),
]

VEKTOR = [
    ('lod0', 'LOD0.shp', 'Tapak bangunan LOD0',
     '63 tapak bangunan dengan kolom tinggi: Z, ZDTM (tanah), ZDSM (atap), ZNDSM (tinggi bangunan).'),
    ('tapak_lod1', 'tapak_lod1.shp', 'Tapak bangunan LOD1',
     '45 tapak versi pemutakhiran, kolom tinggi sama dengan LOD0.'),
]


def panggil(metode, jalur, isi=None, tipe='application/json'):
    data = None
    if isi is not None:
        data = isi.encode('utf-8') if isinstance(isi, str) else json.dumps(isi).encode('utf-8')
    permintaan = urllib.request.Request(GEOSERVER + jalur, data=data, method=metode)
    sandi = base64.b64encode(f'{PENGGUNA}:{SANDI}'.encode()).decode()
    permintaan.add_header('Authorization', 'Basic ' + sandi)
    permintaan.add_header('Accept', 'application/json')
    if data:
        permintaan.add_header('Content-Type', tipe)
    try:
        with urllib.request.urlopen(permintaan, timeout=600) as balasan:
            return balasan.status, balasan.read().decode('utf-8', 'replace')
    except urllib.error.HTTPError as e:
        return e.code, e.read().decode('utf-8', 'replace')
    except Exception as e:                                   # noqa: BLE001
        return 0, str(e)


def ada(jalur):
    return panggil('GET', jalur)[0] == 200


def lapor(label, kode, pesan=''):
    tanda = 'ok  ' if kode in (200, 201) else ('ada ' if kode == 409 else 'GAGAL')
    baris = f'  {tanda} {label}'
    if tanda == 'GAGAL':
        baris += f'  (HTTP {kode}) {pesan.strip()[:160]}'
    print(baris)
    return kode in (200, 201, 409)


def ruang_kerja():
    print(f'Workspace {RUANG}')
    if ada(f'/workspaces/{RUANG}.json'):
        return lapor(RUANG, 409)
    kode, pesan = panggil('POST', '/workspaces', {'workspace': {'name': RUANG}})
    return lapor(RUANG, kode, pesan)


def terbitkan_raster():
    print('\nRaster')
    sukses = True
    for nama, berkas, judul, abstrak, srs in RASTER:
        if ada(f'/workspaces/{RUANG}/coverages/{nama}.json'):
            lapor(f'{RUANG}:{nama}', 409)
            continue

        # Store dibuat (atau diperbarui) dulu, baru layernya. Kalau
        # store-nya sudah ada dari percobaan sebelumnya, URL-nya ditimpa
        # supaya percobaan yang jalurnya salah tidak menetap.
        isi = {'coverageStore': {
            'name': nama, 'type': 'GeoTIFF', 'enabled': True,
            'workspace': {'name': RUANG},
            'url': f'file:///{DATA}/{berkas}',
        }}
        if ada(f'/workspaces/{RUANG}/coveragestores/{nama}.json'):
            panggil('PUT', f'/workspaces/{RUANG}/coveragestores/{nama}.json', isi)
        else:
            kode, pesan = panggil('POST', f'/workspaces/{RUANG}/coveragestores', isi)
            if not lapor(f'store {nama}', kode, pesan):
                sukses = False
                continue

        kode, pesan = panggil(
            'POST', f'/workspaces/{RUANG}/coveragestores/{nama}/coverages',
            {'coverage': {
                'name': nama,
                'nativeName': berkas.rsplit('.', 1)[0],
                'title': judul, 'abstract': abstrak,
                'srs': srs, 'enabled': True,
            }})
        sukses = lapor(f'{RUANG}:{nama}', kode, pesan) and sukses
    return sukses


def terbitkan_vektor():
    print('\nVektor')
    sukses = True
    for nama, berkas, judul, abstrak in VEKTOR:
        if ada(f'/workspaces/{RUANG}/featuretypes/{nama}.json'):
            lapor(f'{RUANG}:{nama}', 409)
            continue

        isi = {'dataStore': {
            'name': nama, 'enabled': True,
            'connectionParameters': {'entry': [
                {'@key': 'url', '$': f'file:///{DATA}/{berkas}'},
                # .prj-nya ditulis ArcGIS dalam WKT gaya ESRI. GeoServer
                # bisa membacanya, tapi hasil tebakannya tidak selalu
                # EPSG:32749 -- jadi SRS-nya dipaksa di bawah.
                {'@key': 'charset', '$': 'UTF-8'},
            ]},
        }}
        if ada(f'/workspaces/{RUANG}/datastores/{nama}.json'):
            panggil('PUT', f'/workspaces/{RUANG}/datastores/{nama}.json', isi)
        else:
            kode, pesan = panggil('POST', f'/workspaces/{RUANG}/datastores', isi)
            if not lapor(f'store {nama}', kode, pesan):
                sukses = False
                continue

        kode, pesan = panggil(
            'POST', f'/workspaces/{RUANG}/datastores/{nama}/featuretypes',
            {'featureType': {
                'name': nama,
                'nativeName': berkas.rsplit('.', 1)[0],
                'title': judul, 'abstract': abstrak,
                'srs': SRS,
                # Dipaksa: pakai SRS yang kita deklarasikan, jangan yang
                # ditebak dari .prj gaya ESRI.
                'projectionPolicy': 'FORCE_DECLARED',
                'enabled': True,
            }})
        sukses = lapor(f'{RUANG}:{nama}', kode, pesan) and sukses
    return sukses


def main():
    print(f'GeoServer {GEOSERVER}\nData      {DATA}\n')
    kode, _ = panggil('GET', '/about/version.json')
    if kode != 200:
        print(f'GeoServer tidak menjawab (HTTP {kode}). Pastikan layanannya hidup.')
        return 1

    hasil = [ruang_kerja(), terbitkan_raster(), terbitkan_vektor()]
    print('\nSelesai.' if all(hasil) else '\nAda yang gagal, lihat di atas.')
    return 0 if all(hasil) else 1


if __name__ == '__main__':
    sys.exit(main())
