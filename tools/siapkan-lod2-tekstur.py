"""
Siapkan jala LOD2 bertekstur foto untuk peramban.

    python -X utf8 tools/siapkan-lod2-tekstur.py
    python -X utf8 tools/siapkan-lod2-tekstur.py --sumber D:\\hasil_tekstur

Masukan  LOD2_tekstur_lokal.obj + atlas_00.jpg + atlas_01.jpg
Keluaran data/lod2-tekstur.bin, .json, dan dua atlas .webp


APA INI, DAN KENAPA TIDAK MENGGANTIKAN lod2.bin
-----------------------------------------------
Model bertekstur ini dibangun dari LOD2_BARU, bukan dari lod2.shp yang
dipakai tools/siapkan-lod2.py. Dua akibatnya, dan keduanya diukur:

  1. Liputannya 34 dari 63 gedung. Dua puluh sembilan gedung tidak punya
     versi bertekstur sama sekali.
  2. Satu gedung di shapefile bisa terpecah jadi beberapa bagian di
     sini. Gedung 8 jadi tiga bagian, gedung 2 dan 5 juga tiga, dan ada
     lima gedung lain yang jadi dua.

Jadi berkas ini MELENGKAPI lod2.bin, bukan menggantikannya. Yang punya
tekstur digambar bertekstur; 29 sisanya tetap digambar dari lod2.bin
dengan warna rata. Kalau yang bertekstur dipakai sendirian, 29 gedung
akan lenyap dari mode LOD 2, dan itu kemunduran yang jauh lebih terasa
daripada permukaan yang belum berfoto.


BAGAIMANA BAGIANNYA DIKENALI
----------------------------
OBJ-nya sudah berkelompok -- `g building_1` sampai `g building_45` --
tapi nomor itu urutan baris LOD2_BARU, bukan nomor 1..63 yang dipakai
data/gedung-info.json dan yang muncul di layar. Memakai nomor OBJ apa
adanya berarti keterangan yang sudah diisi tangan akan menempel di
gedung yang salah.

Jadi tiap bagian dicocokkan ke gedung bernomor lewat rasio tutupan:
berapa besar bagian dari kotak pembatas bagian itu yang jatuh di dalam
tapak sebuah gedung. Bukan IoU -- IoU menghukum bagian kecil di dalam
tapak besar, dan justru itu yang banyak terjadi di sini.

Hasil ukurnya: 45 dari 45 bagian cocok, yang terendah 0,914 dan
sebagian besar 1,000. Ambangnya 0,6; di bawah itu bagiannya dibuang
dengan pemberitahuan, bukan ditebak.


KENAPA TINGGINYA DIKURANGI ELEVASI TANAH
----------------------------------------
Sama persis dengan alasan di tools/siapkan-lod2.py: lod2.bin menyimpan
tinggi relatif tanah tiap gedung, bukan di atas muka laut. Kalau yang
bertekstur memakai Z mutlak, ia akan melayang 32 meter di atas blok
LOD 1 dan di atas jala yang tak bertekstur.

Elevasi tanahnya diambil dari kolom `tanah` di data/gedung.geojson --
sumber yang sama, jadi kedua jala pasti berdiri di bidang yang sama.


KENAPA ATLASNYA DIPERKECIL SETENGAH
-----------------------------------
Aslinya dua atlas 8192 piksel, 22,5 MB, pada 4 cm per texel. Setengahnya
4096 piksel pada 8 cm per texel, dan dalam WebP q80 jadi 3,5 MB.

Delapan sentimeter masih lebih halus daripada yang bisa ditampilkan:
orthofoto di zoom tertinggi pun 14,9 cm per piksel layar. Jadi yang
dibuang adalah ketelitian yang tidak pernah sampai ke mata, dan yang
dihemat 19 MB di tiap clone.

WebP, bukan JPEG, karena pada ukuran yang sama ia sekitar sepertiga
lebih kecil, dan tiap peramban yang bisa WebGL2 sudah mendukungnya.


KENAPA KOORDINAT V DIBALIK
--------------------------
OBJ menaruh titik asal UV di kiri-BAWAH gambar; WebGL membaca data
gambar dari kiri-ATAS. Tanpa dibalik, teksturnya tampil terbalik secara
tegak. Dibalik di sini, sekali, supaya js/lod2.js tidak perlu
mengurusnya waktu menggambar.
"""

import argparse
import json
import math
import os
import sys

import numpy as np

import rasterio as _r
_proj = os.path.join(os.path.dirname(_r.__file__), 'proj_data')
if os.path.isdir(_proj):
    os.environ['PROJ_DATA'] = os.environ['PROJ_LIB'] = _proj

from PIL import Image
from pyproj import Transformer

Image.MAX_IMAGE_PIXELS = None

AKAR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SUMBER_BAWAAN = r'C:\Users\Lubak\Documents\01-SEMESTER\SEMESTER 7\images\hasil_tekstur'

NAMA_OBJ = 'LOD2_tekstur_lokal.obj'
NAMA_OFFSET = 'offset_lokal.txt'
ATLAS = ['atlas_00.jpg', 'atlas_01.jpg']

GEDUNG = os.path.join(AKAR, 'data', 'gedung.geojson')
KELUAR_BIN = os.path.join(AKAR, 'data', 'lod2-tekstur.bin')
KELUAR_META = os.path.join(AKAR, 'data', 'lod2-tekstur.json')
KELUAR_ATLAS = os.path.join(AKAR, 'data', 'lod2-tekstur-{}.webp')

BAGI_ATLAS = 2
MUTU_ATLAS = 80

# Di bawah ini bagiannya dianggap tidak berada di dalam tapak gedung
# mana pun, dan dibuang dengan pemberitahuan alih-alih ditebak.
AMBANG_TUTUPAN = 0.6

KE_WGS84 = Transformer.from_crs('EPSG:32749', 'EPSG:4326', always_xy=True)


def baca_offset(jalur):
    """Ambil offset X dan Y dari offset_lokal.txt.

    Berkasnya ditulis untuk dibaca manusia, jadi yang dicari barisnya,
    bukan posisi angkanya: 'X_UTM = x_lokal + 698130.0000'.
    """
    ox = oy = None
    with open(jalur, encoding='utf-8', errors='replace') as f:
        for baris in f:
            b = baris.replace(' ', '')
            if b.startswith('X_UTM=x_lokal+'):
                ox = float(b.split('+', 1)[1])
            elif b.startswith('Y_UTM=y_lokal+'):
                oy = float(b.split('+', 1)[1])
    if ox is None or oy is None:
        sys.exit(f'Tidak menemukan offset X/Y di {jalur}')
    return ox, oy


def baca_obj(jalur):
    """Simpul, UV, dan segitiga per (grup, material)."""
    simpul, uv = [], []
    muka = {}
    grup = mtl = None

    with open(jalur, encoding='utf-8', errors='replace') as f:
        for baris in f:
            if baris.startswith('v '):
                _, x, y, z = baris.split()[:4]
                simpul.append((float(x), float(y), float(z)))
            elif baris.startswith('vt '):
                bagian = baris.split()
                uv.append((float(bagian[1]), float(bagian[2])))
            elif baris.startswith('g '):
                grup = baris.split(None, 1)[1].strip()
            elif baris.startswith('usemtl '):
                mtl = baris.split(None, 1)[1].strip()
            elif baris.startswith('f '):
                sudut = baris.split()[1:]
                if len(sudut) != 3:
                    sys.exit(f'Muka bukan segitiga ({len(sudut)} sudut) di {grup}')
                segi = []
                for s in sudut:
                    bagian = s.split('/')
                    vi = int(bagian[0])
                    ti = int(bagian[1]) if len(bagian) > 1 and bagian[1] else 0
                    segi.append((
                        vi - 1 if vi > 0 else len(simpul) + vi,
                        ti - 1 if ti > 0 else (len(uv) + ti if ti else -1),
                    ))
                muka.setdefault((grup, mtl), []).append(segi)

    return np.array(simpul, dtype=np.float64), np.array(uv, dtype=np.float64), muka


def baca_gedung():
    """Kotak pembatas UTM dan elevasi tanah tiap gedung bernomor."""
    with open(GEDUNG, encoding='utf-8') as f:
        gj = json.load(f)

    ke_utm = Transformer.from_crs('EPSG:4326', 'EPSG:32749', always_xy=True)
    hasil = {}
    for ft in gj['features']:
        geom = ft['geometry']
        cincin = (geom['coordinates'] if geom['type'] == 'Polygon'
                  else [c for poli in geom['coordinates'] for c in poli])
        xs, ys = [], []
        for c in cincin:
            for lon, lat in c:
                x, y = ke_utm.transform(lon, lat)
                xs.append(x)
                ys.append(y)
        sifat = ft['properties']
        hasil[sifat['id']] = {
            'x': (min(xs), max(xs)),
            'y': (min(ys), max(ys)),
            'tanah': float(sifat['tanah']),
        }
    return hasil


def tutupan(bx, by, g):
    """Bagian dari kotak (bx, by) yang jatuh di dalam tapak gedung g."""
    x0 = max(bx[0], g['x'][0])
    x1 = min(bx[1], g['x'][1])
    y0 = max(by[0], g['y'][0])
    y1 = min(by[1], g['y'][1])
    if x1 <= x0 or y1 <= y0:
        return 0.0
    luas = max((bx[1] - bx[0]) * (by[1] - by[0]), 1e-9)
    return (x1 - x0) * (y1 - y0) / luas


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument('--sumber', default=SUMBER_BAWAAN,
                    help='folder berisi OBJ dan atlas (bawaan: folder penyusun data)')
    arg = ap.parse_args()

    jalur_obj = os.path.join(arg.sumber, NAMA_OBJ)
    if not os.path.exists(jalur_obj):
        sys.exit(
            f'Tidak ada: {jalur_obj}\n'
            'Model bertekstur (24 MB) tidak ikut repo. Minta lewat drive\n'
            'kelompok, lalu sebutkan foldernya dengan --sumber.'
        )

    ox, oy = baca_offset(os.path.join(arg.sumber, NAMA_OFFSET))
    simpul, uv, muka = baca_obj(jalur_obj)
    gedung = baca_gedung()

    print(f'{NAMA_OBJ}: {len(simpul)} simpul, {len(uv)} UV, '
          f'{sum(len(v) for v in muka.values())} segitiga')
    print(f'offset lokal -> UTM: +{ox:.1f} +{oy:.1f}\n')

    # ---- cocokkan tiap grup ke gedung bernomor -----------------------------
    grup_simpul = {}
    for (grup, _), segitiga in muka.items():
        s = grup_simpul.setdefault(grup, set())
        for segi in segitiga:
            for vi, _ in segi:
                s.add(vi)

    ke_id = {}
    for grup, idx in grup_simpul.items():
        p = simpul[sorted(idx)]
        bx = (p[:, 0].min() + ox, p[:, 0].max() + ox)
        by = (p[:, 1].min() + oy, p[:, 1].max() + oy)
        skor, id_ = max(((tutupan(bx, by, g), i) for i, g in gedung.items()))
        if skor < AMBANG_TUTUPAN:
            print(f'  ! {grup} tidak berada di dalam tapak gedung mana pun '
                  f'(terbaik {skor:.3f} ke gedung {id_}) -- dibuang')
            continue
        ke_id[grup] = id_

    per_gedung = {}
    for grup, i in ke_id.items():
        per_gedung.setdefault(i, []).append(grup)

    pecah = {i: len(v) for i, v in per_gedung.items() if len(v) > 1}
    print(f'{len(ke_id)} bagian -> {len(per_gedung)} gedung bertekstur '
          f'dari {len(gedung)}')
    if pecah:
        print(f'gedung terpecah jadi beberapa bagian: {pecah}')
    print(f'gedung tanpa tekstur ({len(gedung) - len(per_gedung)}): '
          f'{sorted(set(gedung) - set(per_gedung))}\n')

    # ---- susun sup segitiga, diurutkan per gedung lalu per atlas -----------
    nama_atlas = [os.path.splitext(a)[0] for a in ATLAS]
    pos, tex, bagian = [], [], []

    for i in sorted(per_gedung):
        tanah = gedung[i]['tanah']
        for n, mtl in enumerate(nama_atlas):
            mulai = len(pos)
            for grup in sorted(per_gedung[i], key=lambda g: int(g.split('_')[1])):
                for segi in muka.get((grup, mtl), []):
                    for vi, ti in segi:
                        x, y, z = simpul[vi]
                        lon, lat = KE_WGS84.transform(x + ox, y + oy)
                        pos.append((lon, lat, z - tanah))
                        u, v = uv[ti] if ti >= 0 else (0.0, 0.0)
                        # v dibalik: OBJ dari bawah, WebGL dari atas.
                        tex.append((u, 1.0 - v))
            if len(pos) > mulai:
                bagian.append({'id': i, 'atlas': n,
                               'mulai': mulai, 'jumlah': len(pos) - mulai})

    pos = np.array(pos, dtype=np.float64)
    tex = np.array(tex, dtype=np.float64)
    print(f'{len(pos)} simpul ({len(pos) // 3} segitiga), {len(bagian)} rentang gambar')

    if tex.min() < -0.001 or tex.max() > 1.001:
        print(f'  ! UV di luar 0..1: {tex.min():.3f} .. {tex.max():.3f}')

    # ---- kuantisasi, sama skemanya dengan lod2.bin -------------------------
    asal = pos.min(axis=0)
    rentang = np.maximum(pos.max(axis=0) - asal, 1e-12)
    q = np.empty((len(pos), 3), dtype=np.uint16)
    for k in range(3):
        q[:, k] = np.clip(
            np.rint((pos[:, k] - asal[k]) / rentang[k] * 65535.0), 0, 65535
        ).astype(np.uint16)
    qt = np.clip(np.rint(tex * 65535.0), 0, 65535).astype(np.uint16)

    with open(KELUAR_BIN, 'wb') as f:
        f.write(q.tobytes())
        f.write(qt.tobytes())

    # ---- kotak pembatas per gedung, dibaca ulang dari nilai terkuantisasi --
    # Dibaca dari yang sudah dikuantisasi, bukan dari aslinya, supaya kotak
    # yang digambar dan jala yang digambar memakai angka yang sama persis.
    deq = asal + q.astype(np.float64) / 65535.0 * rentang
    kotak = {}
    for b in bagian:
        p = deq[b['mulai']:b['mulai'] + b['jumlah']]
        k = kotak.setdefault(b['id'], {
            'kotak': [p[:, 0].min(), p[:, 1].min(), p[:, 0].max(), p[:, 1].max()],
            'z0': p[:, 2].min(), 'z1': p[:, 2].max(),
        })
        k['kotak'][0] = min(k['kotak'][0], p[:, 0].min())
        k['kotak'][1] = min(k['kotak'][1], p[:, 1].min())
        k['kotak'][2] = max(k['kotak'][2], p[:, 0].max())
        k['kotak'][3] = max(k['kotak'][3], p[:, 1].max())
        k['z0'] = min(k['z0'], p[:, 2].min())
        k['z1'] = max(k['z1'], p[:, 2].max())

    meta = {
        'keterangan': (
            'Jala LOD2 bertekstur foto, dihasilkan tools/siapkan-lod2-tekstur.py. '
            'lod2-tekstur.bin berisi Uint16[jumlah_simpul][3] posisi (bujur, '
            'lintang, tinggi di atas tanah gedungnya sendiri) lalu '
            'Uint16[jumlah_simpul][2] koordinat tekstur, keduanya dikuantisasi '
            'terhadap asal dan rentang di bawah; UV terhadap 0..1. Melengkapi '
            'lod2.bin, tidak menggantikannya: 29 gedung tidak ada di sini dan '
            'tetap digambar dari lod2.bin.'
        ),
        'jumlah_simpul': int(len(pos)),
        'jumlah_segitiga': int(len(pos) // 3),
        'asal': [round(float(v), 9) for v in asal],
        'rentang': [round(float(v), 9) for v in rentang],
        'atlas': [os.path.basename(KELUAR_ATLAS).format(n) for n in range(len(ATLAS))],
        'bagian': bagian,
        'gedung': [
            {
                'id': i,
                'kotak': [round(float(v), 7) for v in kotak[i]['kotak']],
                'z0': round(float(kotak[i]['z0']), 3),
                'z1': round(float(kotak[i]['z1']), 3),
            }
            for i in sorted(kotak)
        ],
    }
    with open(KELUAR_META, 'w', encoding='utf-8') as f:
        json.dump(meta, f, ensure_ascii=False, separators=(',', ':'))
        f.write('\n')

    kb_bin = os.path.getsize(KELUAR_BIN) / 1024
    kb_meta = os.path.getsize(KELUAR_META) / 1024
    print(f'{kb_bin:.0f} KB -> data/lod2-tekstur.bin   '
          f'({kb_meta:.0f} KB -> data/lod2-tekstur.json)')

    langkah_xy = rentang[0] / 65535 * 111320 * math.cos(math.radians(abs(asal[1])))
    print(f'langkah kuantisasi: {langkah_xy * 100:.2f} cm mendatar, '
          f'{rentang[2] / 65535 * 1000:.2f} mm tegak')
    print(f'tinggi jala: {pos[:, 2].min():.2f} .. {pos[:, 2].max():.2f} m '
          f'di atas tanah masing-masing\n')

    # ---- atlas -------------------------------------------------------------
    total = 0
    for n, nama in enumerate(ATLAS):
        p = os.path.join(arg.sumber, nama)
        with Image.open(p) as im:
            im = im.convert('RGB')
            w, h = im.size
            kecil = im.resize((w // BAGI_ATLAS, h // BAGI_ATLAS), Image.LANCZOS)
        keluar = KELUAR_ATLAS.format(n)
        kecil.save(keluar, 'WEBP', quality=MUTU_ATLAS, method=4)
        ukuran = os.path.getsize(keluar)
        total += ukuran
        print(f'{nama} {w}x{h} -> {kecil.size[0]}x{kecil.size[1]} '
              f'{ukuran / 1024 / 1024:.2f} MB -> {os.path.basename(keluar)}')

    print(f'\natlas {total / 1024 / 1024:.1f} MB, '
          f'seluruhnya {(total + os.path.getsize(KELUAR_BIN)) / 1024 / 1024:.1f} MB')


if __name__ == '__main__':
    main()
