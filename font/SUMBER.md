# Sumber font

Ketiga font di folder ini diambil dari Google Fonts dan dipasang
sendiri di server, tidak lagi dipanggil dari `fonts.googleapis.com`.
Alasannya ada di kepala `css/font.css`: panggilan ke domain lain
membuat teks sempat digambar dengan font cadangan lalu melompat waktu
font aslinya tiba.

| Berkas | Keluarga | Tebal | Perancang |
|---|---|---|---|
| `barlow-semi-condensed-400.woff2` | Barlow Semi Condensed | 400 | Jeremy Tribby |
| `barlow-semi-condensed-600.woff2` | Barlow Semi Condensed | 600 | Jeremy Tribby |
| `barlow-semi-condensed-700.woff2` | Barlow Semi Condensed | 700 | Jeremy Tribby |
| `playfair-display.woff2` | Playfair Display | 400–500 (variabel) | Claus Eggers Sørensen |
| `space-mono-400.woff2` | Space Mono | 400 | Colophon Foundry |
| `space-mono-700.woff2` | Space Mono | 700 | Colophon Foundry |

Hanya potongan **latin** yang diambil, karena situs ini berbahasa
Indonesia. Totalnya sekitar 140 KB.

## Lisensi

Ketiganya berlisensi **SIL Open Font License 1.1**, yang membolehkan
pemakaian, penyalinan dan pemasangan di server sendiri, termasuk untuk
keperluan komersial, selama font itu sendiri tidak dijual terpisah dan
pemberitahuan lisensinya ikut disertakan — itulah gunanya berkas ini.

Teks lengkap lisensinya: <https://openfontlicense.org/>

Laman resmi tiap keluarga:

- <https://fonts.google.com/specimen/Barlow+Semi+Condensed>
- <https://fonts.google.com/specimen/Playfair+Display>
- <https://fonts.google.com/specimen/Space+Mono>

## Kalau ingin menambah tebal atau potongan huruf

Jangan menambah `@font-face` yang menunjuk balik ke Google — itu
mengembalikan masalah yang baru saja diperbaiki. Unduh berkasnya ke
folder ini, lalu daftarkan di `css/font.css`. Pastikan tebal yang
didaftarkan memang dipakai: setiap tebal adalah satu berkas tambahan
yang harus diunduh pengunjung.

Alex Brush sengaja **tidak** ada di sini. Dulu ia ikut diunduh padahal
tidak pernah dipanggil satu kali pun.
