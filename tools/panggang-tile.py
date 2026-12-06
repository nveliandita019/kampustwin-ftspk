"""
Panggang orthofoto jadi tile XYZ statis di dalam repo.

    python -X utf8 tools/panggang-tile.py

Hasilnya data/tile/{z}/{x}/{y}.webp dan data/tile/tile.json.


KENAPA TILE STATIS, PADAHAL SUDAH ADA GEOSERVER
-----------------------------------------------
GeoServer tetap dipakai dan tetap benar. Yang jadi masalah bukan
GeoServer-nya, tapi apa yang dituntutnya dari setiap orang yang clone
repo ini. Untuk memunculkan satu layer permukaan, mereka harus:

    1. mengunduh DTM.tif + ORTHO.tif, 312 MB, lewat drive
    2. memasang Java lalu GeoServer di port 8080
    3. memasang rasterio, pyshp, pyproj, Pillow
    4. menjalankan salin-data-geoserver.ps1 (butuh hak admin)
    5. menjalankan siapkan-ortho.py di berkas 173 MB
    6. menjalankan terbitkan-geoserver.py
    7. menyalakan mod_proxy dan ProxyPass /geoserver di httpd.conf
    8. me-restart Apache

Delapan langkah, dan dua di antaranya -- memasang GeoServer, dan
menyunting httpd.conf -- berada di luar repo, jadi `git pull` tidak
akan pernah bisa membawanya. Tile statis memangkas semuanya jadi dua:
pull, lalu buka halamannya.

Harganya 8 MB di repo. Dibandingkan delapan langkah yang harus berhasil
di empat komputer berbeda, itu murah.

Yang perlu diingat: tile ini potret sekali jadi. Kalau orthofotonya
diganti, jalankan skrip ini lagi lalu commit hasilnya. Jalur GeoServer
tidak dicabut dan tetap jadi sumber kebenaran untuk data yang berubah.


KENAPA ortho-web.tif, BUKAN ORTHO.tif
-------------------------------------
Karena ortho-web.tif sudah EPSG:3857, sistem koordinat yang sama dengan
tile XYZ. Jadi tidak ada reproyeksi di sini sama sekali: tiap tile cuma
jendela piksel yang dibaca ulang dari berkas itu. Satu-satunya
resampling yang pernah terjadi sudah dilakukan siapkan-ortho.py, sekali,
dan di situ dia bisa diperiksa.

Kalau ORTHO.tif (EPSG:32749) dipakai langsung, tiap tile akan
mereproyeksi ulang petak kecil, 300 kali, dan hasilnya lebih buram tanpa
imbalan apa pun.


KENAPA ZOOM MENTOK DI 20
------------------------
ortho-web.tif beresolusi 0,1 m per piksel. Resolusi tile XYZ di zoom z
adalah 156543,034 / 2^z meter per piksel, jadi 0,1 m jatuh di z = 20,6.

Artinya z20 (0,149 m/piksel) sedikit lebih kasar dari aslinya, dan z21
(0,075 m/piksel) lebih halus daripada datanya sendiri -- murni
memperbesar piksel yang sama, +28 MB untuk nol tambahan keterangan.
Jadi 20 batasnya, dan MapLibre memperbesar sendiri di atas itu lewat
maxzoom pada source-nya.

Batas bawahnya 15. Di z15 kampus seluas 634 m hanya selebar 65 piksel;
lebih jauh dari itu tidak ada yang bisa dilihat, dan peta ini tidak
pernah dibuka sejauh itu.


KENAPA WEBP, BUKAN JPEG
-----------------------
Karena orthofoto drone punya pita alpha: liputannya tidak persis
segi empat, dan di luar jalur terbang nilainya kosong. JPEG tidak
mengenal alpha, jadi bagian kosong itu akan keluar jadi hitam pekat --
kampus dengan kerangka hitam bergerigi di tepinya.

WebP mengenal alpha dan ukurannya setara JPEG. Semua peramban yang bisa
menjalankan WebGL2 -- yang memang sudah jadi syarat halaman ini --
mendukung WebP.


KENAPA TILE KOSONG TETAP DITULIS
--------------------------------
Tile yang seluruhnya transparan bisa saja dilewati; berkasnya tidak
akan ada, MapLibre dapat 404, dan gambarnya tetap benar. Tapi 404 itu
menumpuk di konsol dan tab jaringan, dan nanti ada yang menghabiskan
waktu mengira ada yang rusak.

WebP transparan 256x256 besarnya di bawah 200 byte. Menulisnya lebih
murah daripada menjelaskan 404-nya.


KENAPA DTM TIDAK IKUT DIPANGGANG
--------------------------------
Diukur: luasan DTM.tif dan ORTHO.tif sama sampai dalam 1 meter. Karena
orthofotonya digambar opak di atas DTM, tidak ada satu piksel pun DTM
yang pernah terlihat. Dulu keduanya jadi dua layer WMTS terpisah, dan
itu memang sia-sia sejak awal.

DTM yang benar-benar dipakai halaman ini tidak pernah lewat GeoServer:
data/dtm.png, 222 KB, dibaca shader banjir di js/banjir.js untuk
menghitung bentuk genangan. Itu sudah ikut repo.
"""

import json
import math
import os
import sys

import numpy as np

import rasterio as _r
# PostGIS menitipkan proj.db tua di PATH dan itu menutupi milik rasterio.
# Harus disetel sebelum rasterio dipakai, bukan sesudah.
_proj = os.path.join(os.path.dirname(_r.__file__), 'proj_data')
if os.path.isdir(_proj):
    os.environ['PROJ_DATA'] = os.environ['PROJ_LIB'] = _proj

import rasterio
from PIL import Image
from rasterio.enums import Resampling
from rasterio.windows import from_bounds

AKAR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ASAL = 'C:/ProgramData/kampustwin-geodata/ortho-web.tif'
KELUAR = os.path.join(AKAR, 'data', 'tile')
KETERANGAN = os.path.join(KELUAR, 'tile.json')

ZOOM_MIN = 15
ZOOM_MAX = 20
UKURAN = 256

# 80 sudah di ambang tempat mata berhenti bisa membedakan pada foto udara,
# dan selisihnya ke 90 hampir dua kali ukuran berkas.
MUTU = 80

# Setengah lingkar bumi dalam meter EPSG:3857. Tepi grid tile XYZ.
TEPI = 20037508.342789244


def indeks_tile(x, y, z):
    """Nomor kolom dan baris tile yang memuat titik 3857 (x, y)."""
    bentang = 2 * TEPI / (2 ** z)
    return int((x + TEPI) // bentang), int((TEPI - y) // bentang)


def batas_tile(tx, ty, z):
    """Batas 3857 satu tile: (kiri, bawah, kanan, atas)."""
    bentang = 2 * TEPI / (2 ** z)
    kiri = -TEPI + tx * bentang
    atas = TEPI - ty * bentang
    return kiri, atas - bentang, kiri + bentang, atas


def main():
    if not os.path.exists(ASAL):
        sys.exit(
            f'Tidak ada: {ASAL}\n'
            'Jalankan dulu:\n'
            '  powershell -ExecutionPolicy Bypass -File tools\\salin-data-geoserver.ps1\n'
            '  python -X utf8 tools/siapkan-ortho.py'
        )

    with rasterio.open(ASAL) as d:
        if d.crs.to_epsg() != 3857:
            sys.exit(f'Diharap EPSG:3857, dapat {d.crs}. Jalankan siapkan-ortho.py.')
        if d.count < 4:
            sys.exit(f'Diharap 4 pita (RGB + alpha), dapat {d.count}.')

        kiri, bawah, kanan, atas = d.bounds
        print(f'{os.path.basename(ASAL)}: {d.width} x {d.height}, '
              f'{d.res[0]:.3f} m/piksel, {d.count} pita')
        print(f'liputan {kanan - kiri:.1f} x {atas - bawah:.1f} m\n')

        total = 0
        kosong = 0
        byte = 0
        per_zoom = []

        for z in range(ZOOM_MIN, ZOOM_MAX + 1):
            x0, y0 = indeks_tile(kiri, atas, z)
            x1, y1 = indeks_tile(kanan, bawah, z)
            n = 0
            n_kosong = 0
            n_byte = 0

            for tx in range(x0, x1 + 1):
                for ty in range(y0, y1 + 1):
                    tb = batas_tile(tx, ty, z)

                    # boundless: tile di tepi menjulur ke luar raster, dan
                    # bagian yang menjulur harus jadi alpha 0, bukan galat.
                    jendela = from_bounds(*tb, transform=d.transform)
                    petak = d.read(
                        indexes=[1, 2, 3, 4],
                        window=jendela,
                        out_shape=(4, UKURAN, UKURAN),
                        resampling=Resampling.average,
                        boundless=True,
                        fill_value=0,
                    )

                    alpha = petak[3]
                    if not alpha.any():
                        n_kosong += 1

                    # average pada pita alpha menghasilkan tepi setengah
                    # tembus yang benar, tapi RGB di piksel kosong jadi
                    # gelap dan ikut tercampur waktu MapLibre menyusunnya.
                    # Dinolkan supaya yang tembus benar-benar tidak
                    # menyumbang warna.
                    rgb = petak[:3].copy()
                    rgb[:, alpha == 0] = 0

                    # Tanpa argumen mode: Pillow 13 mencabutnya, dan
                    # susunan uint8 empat kanal sudah jelas RGBA.
                    gambar = Image.fromarray(
                        np.dstack([rgb[0], rgb[1], rgb[2], alpha])
                    )

                    folder = os.path.join(KELUAR, str(z), str(tx))
                    os.makedirs(folder, exist_ok=True)
                    berkas = os.path.join(folder, f'{ty}.webp')
                    gambar.save(berkas, 'WEBP', quality=MUTU, method=4)

                    n += 1
                    n_byte += os.path.getsize(berkas)

            lebar = x1 - x0 + 1
            tinggi = y1 - y0 + 1
            res = 156543.03392804097 / (2 ** z)
            print(f'z{z}  {lebar:3d} x {tinggi:3d} = {n:4d} tile  '
                  f'{n_byte / 1024:7.0f} KB  {res:7.3f} m/piksel'
                  + (f'  ({n_kosong} kosong)' if n_kosong else ''))

            per_zoom.append({'zoom': z, 'tile': n, 'kb': round(n_byte / 1024)})
            total += n
            kosong += n_kosong
            byte += n_byte

        # Batas dalam derajat: MapLibre memakainya untuk tidak pernah
        # meminta tile di luar liputan, jadi tidak ada 404 sama sekali.
        from rasterio.warp import transform_bounds
        b4326 = transform_bounds(d.crs, 'EPSG:4326', kiri, bawah, kanan, atas)

    os.makedirs(KELUAR, exist_ok=True)
    with open(KETERANGAN, 'w', encoding='utf-8') as f:
        json.dump({
            'sumber': os.path.basename(ASAL),
            'minzoom': ZOOM_MIN,
            'maxzoom': ZOOM_MAX,
            'ukuranTile': UKURAN,
            'batas': [round(v, 6) for v in b4326],
            'tile': total,
            'kb': round(byte / 1024),
            'perZoom': per_zoom,
        }, f, ensure_ascii=False, indent=2)
        f.write('\n')

    print(f'\n{total} tile ({kosong} kosong), {byte / 1024 / 1024:.1f} MB'
          f' -> data/tile/')
    print(f'batas 4326: {b4326[0]:.6f} {b4326[1]:.6f} {b4326[2]:.6f} {b4326[3]:.6f}')
    print(f'keterangan -> data/tile/tile.json')


if __name__ == '__main__':
    main()
