@echo off
rem ===========================================================================
rem  Ganti foto halaman depan.
rem
rem    ganti-foto.bat                                 lihat daftar slot
rem    ganti-foto.bat <slot> "C:\jalan\foto-baru.jpg" ganti satu slot
rem
rem  Berkas ini cuma pembungkus. Kerjanya di tools\ganti-foto.mjs, dan
rem  penjelasan lengkapnya ada di kepala berkas itu.
rem
rem  %~dp0 adalah folder tempat .bat ini berada, lengkap dengan garis
rem  miring penutupnya. Dipakai supaya perintahnya tetap jalan dari folder
rem  mana pun, bukan hanya dari akar proyek.
rem
rem  %* meneruskan seluruh argumen apa adanya, termasuk tanda kutipnya, jadi
rem  jalan berkas yang memuat spasi tetap utuh.
rem ===========================================================================

where node >nul 2>nul
if errorlevel 1 (
  echo.
  echo   Node.js tidak ditemukan di PATH.
  echo.
  echo   Perintah ini perlu Node untuk membaca ukuran asli fotonya dan
  echo   memperbarui index.html. Pasang dari https://nodejs.org lalu buka
  echo   jendela perintah yang baru.
  echo.
  exit /b 1
)

node "%~dp0tools\ganti-foto.mjs" %*
