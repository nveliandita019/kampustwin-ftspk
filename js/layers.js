/**
 * Layer vektor dan raster dari GeoServer.
 *
 * Tiap layer dimuat sekali saat pertama dinyalakan (lazy), lalu
 * dinyala-matikan lewat visibility. Layer yang belum dipublikasikan di
 * GeoServer akan gagal sekali, ditandai, dan checkbox-nya dinonaktifkan
 * -- bukan mencoba terus setiap kali diklik.
 */

import { LAYERS, urlWfs, urlWms, urlWmts } from './config.js';
import { SEKAT_DASAR } from './map.js';

export class Layers {
  constructor(map) {
    this.map = map;
    this.status = new Map(); // id -> 'kosong' | 'siap' | 'galat'
    for (const d of LAYERS) this.status.set(d.id, 'kosong');
  }

  def(id) {
    return LAYERS.find((d) => d.id === id);
  }

  /** Nyalakan atau matikan satu layer. Mengembalikan status akhirnya. */
  async setAktif(id, aktif) {
    const d = this.def(id);
    if (!d) return 'galat';

    if (aktif && this.status.get(id) === 'kosong') {
      const ok = d.tipe === 'wfs' ? await this._tambahWfs(d) : this._tambahRaster(d);
      this.status.set(id, ok ? 'siap' : 'galat');
    }

    if (this.status.get(id) !== 'siap') return this.status.get(id);

    for (const layerId of this._idLayer(d)) {
      if (this.map.getLayer(layerId)) {
        this.map.setLayoutProperty(layerId, 'visibility', aktif ? 'visible' : 'none');
      }
    }
    return 'siap';
  }

  _idLayer(d) {
    if (d.lapis) return d.lapis.map((_, i) => `lyr-${d.id}-${i}`);
    return d.geom === 'line' ? [`lyr-${d.id}`, `lyr-${d.id}-halo`] : [`lyr-${d.id}`];
  }

  /**
   * Layer raster. Tiga asal ubin, dan bedanya cuma di URL-nya:
   *
   *   tile   berkas statis di dalam repo, data/tile/{z}/{x}/{y}.webp
   *   wmts   ubin GeoWebCache
   *   wms    gambar per permintaan
   *
   * Satu entri bisa berisi beberapa raster bertumpuk lewat `lapis`;
   * urutannya jadi urutan gambarnya, yang pertama paling bawah. Tidak
   * ada yang memakainya sekarang -- "Permukaan kampus" sempat
   * menumpuk orthofoto di atas DTM, lalu DTM-nya dicabut karena tidak
   * pernah terlihat. Dipertahankan karena tumpukan raster di belakang
   * satu sakelar itu kebutuhan yang wajar dan kodenya tiga baris.
   */
  _tambahRaster(d) {
    const lapis = d.lapis
      || [{ typeName: d.typeName, url: d.url, opasitas: d.opasitas ?? 0.85 }];
    try {
      lapis.forEach((l, i) => {
        const nama = d.lapis ? `${d.id}-${i}` : d.id;
        const statis = d.tipe === 'tile';
        this.map.addSource(`src-${nama}`, {
          type: 'raster',
          tiles: [
            statis ? l.url
              : d.tipe === 'wmts' ? urlWmts(l.typeName) : urlWms(l.typeName),
          ],
          tileSize: 256,
          // Di luar liputan kampus tidak ada ubin sama sekali: tile
          // statisnya memang tidak dipanggang di sana, dan GeoWebCache
          // menjawab galat "TileOutOfRange", bukan ubin kosong.
          // Dibatasi di sini supaya MapLibre tidak memintanya.
          bounds: d.batas,
          // Di bawah minzoom MapLibre tidak meminta apa pun; di atas
          // maxzoom ia memperbesar ubin terakhir. Untuk tile statis
          // keduanya wajib, kalau tidak ia meminta zoom yang berkasnya
          // tidak pernah dibuat.
          ...(statis
            ? { minzoom: d.minzoom ?? 0, maxzoom: d.maxzoom ?? 22 }
            : { maxzoom: 22 }),
        });
        this.map.addLayer(
          {
            id: `lyr-${nama}`,
            type: 'raster',
            source: `src-${nama}`,
            layout: { visibility: 'none' },
            paint: { 'raster-opacity': l.opasitas ?? 0.85 },
          },
          this._sebelum()
        );
      });
      return true;
    } catch (err) {
      console.warn(`[layer ${d.id}]`, err.message);
      return false;
    }
  }

  /**
   * Nama entri dari nama source, untuk pendengar `error` di main.js.
   * 'src-permukaan-1' -> 'permukaan'.
   */
  idDariSource(sourceId) {
    const bersih = String(sourceId || '').replace(/^src-/, '');
    if (this.def(bersih)) return bersih;
    const tanpaNomor = bersih.replace(/-\d+$/, '');
    return this.def(tanpaNomor) ? tanpaNomor : null;
  }

  async _tambahWfs(d) {
    let data;
    try {
      const res = await fetch(urlWfs(d.typeName));
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      data = await res.json();
    } catch (err) {
      console.warn(`[layer ${d.id}] tidak bisa dimuat dari GeoServer:`, err.message);
      return false;
    }

    if (!data?.features?.length) {
      console.warn(`[layer ${d.id}] kosong di GeoServer`);
      return false;
    }

    this.map.addSource(`src-${d.id}`, { type: 'geojson', data });

    if (d.geom === 'line') {
      // Halo gelap di bawah garis supaya tetap terbaca di atas splat
      // dan di atas citra satelit yang ramai.
      this.map.addLayer(
        {
          id: `lyr-${d.id}-halo`,
          type: 'line',
          source: `src-${d.id}`,
          layout: { visibility: 'none', 'line-cap': 'round', 'line-join': 'round' },
          paint: {
            'line-color': '#0a0e14',
            'line-width': (d.lebar || 2) + 3,
            'line-opacity': 0.5,
          },
        },
        this._sebelum()
      );
      this.map.addLayer(
        {
          id: `lyr-${d.id}`,
          type: 'line',
          source: `src-${d.id}`,
          layout: { visibility: 'none', 'line-cap': 'round', 'line-join': 'round' },
          paint: { 'line-color': d.warna, 'line-width': d.lebar || 2 },
        },
        this._sebelum()
      );
    } else {
      this.map.addLayer(
        {
          id: `lyr-${d.id}`,
          type: 'circle',
          source: `src-${d.id}`,
          layout: { visibility: 'none' },
          paint: {
            'circle-radius': ['interpolate', ['linear'], ['zoom'], 14, 2, 18, 5],
            'circle-color': d.warna,
            'circle-stroke-width': 1,
            'circle-stroke-color': '#0a0e14',
          },
        },
        this._sebelum()
      );
    }
    return true;
  }

  /**
   * Sisipkan di bawah sekat dasar, jadi selalu di bawah gedung, jala
   * LOD2 dan genangan.
   *
   * Dulu di sini ada daftar nama layer gedung dan rasternya disisipkan
   * sebelum yang pertama ditemukan. Daftar itu ikut basi waktu layer
   * gedung diganti nama, dan akibatnya tidak kelihatan sebagai galat:
   * rasternya cuma pindah ke atas blok LOD1, lalu orthofoto tergambar
   * menimpa gedung-gedungnya. Sekat dasar tidak bisa basi -- ia bagian
   * dari style peta, dibuat sekali di js/map.js.
   */
  _sebelum() {
    return this.map.getLayer(SEKAT_DASAR) ? SEKAT_DASAR : undefined;
  }
}
