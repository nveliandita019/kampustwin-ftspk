<#
    Salin data LOD ke folder yang bisa dibaca layanan GeoServer.

        powershell -ExecutionPolicy Bypass -File tools\salin-data-geoserver.ps1
        powershell -ExecutionPolicy Bypass -File tools\salin-data-geoserver.ps1 -Raster D:\data

    DUA SUMBER, BUKAN SATU
    ----------------------
    Shapefile-nya diambil dari repo ini (data\lod), jadi sesudah clone ia
    selalu ada dan tidak perlu diminta ke siapa pun.

    Rasternya tidak ikut repo: DTM.tif 139 MB dan ORTHO.tif 173 MB, dua-duanya
    di atas batas 100 MB per berkas milik GitHub. Minta kedua berkas itu ke
    pemilik datanya, taruh di satu folder, lalu sebutkan foldernya lewat
    -Raster. Tanpa itu skripnya tetap jalan: shapefile tersalin, rasternya
    dilewati dengan pemberitahuan, dan layer permukaan belum akan muncul.

    KENAPA HARUS DISALIN
    --------------------
    Layanan GeoServer di mesin ini berjalan sebagai NT AUTHORITY\NetworkService,
    bukan sebagai Anda. Akun itu tidak punya hak membaca apa pun di dalam
    C:\Users\Lubak, jadi setiap percobaan menerbitkan data langsung dari
    "...\SEMESTER 6\dataLOD" berakhir sama:

        HTTP 500 Failed to create reader from file:///C:/.../ORTHO.tif
        HTTP 500 Index 0 out of bounds for length 0            (shapefile)

    Dua pesan yang terdengar seperti masalah format, padahal keduanya cuma
    "berkasnya tidak bisa dibuka". Dicoba dulu lewat junction tanpa spasi
    (C:\Users\Lubak\geodata-ftspk) karena spasi di "SEMESTER 6" dikira
    penyebabnya -- tidak menolong, dan sekarang jelas kenapa: junction
    menunjuk folder yang sama, jadi izinnya ikut sama.

    C:\ProgramData boleh dibaca semua akun layanan, jadi di situlah data
    diletakkan, lalu NetworkService diberi hak baca secara eksplisit.

    APA YANG DISALIN
    ----------------
    ORTHO.tif, DTM.tif            dasar tampilan dan model banjir
    LOD0, tapak_lod1              tapak bangunan + kolom tinggi
    lod2, LOD2_BARU               permukaan 3D, dipakai menghitung bounding box

    DSM.tif (164 MB) TIDAK disalin. Tinggi atap tiap gedung sudah ada di
    kolom ZDSM shapefile-nya, jadi rasternya tidak menambah apa pun untuk
    fitur yang dipakai sekarang. Kalau suatu saat perlu, tambahkan namanya
    ke $BERKAS_RASTER di bawah lalu daftarkan di tools/terbitkan-geoserver.py.

    Aman dijalankan berulang: Copy-Item -Force menimpa, jadi memperbarui
    data cukup dengan menjalankan skrip ini lagi lalu terbitkan ulang.
#>

param(
    # Folder tempat DTM.tif dan ORTHO.tif berada. Bawaannya folder milik
    # penyusun datanya; di mesin lain sebutkan sendiri.
    [string]$Raster = 'C:\Users\Lubak\Documents\01-SEMESTER\SEMESTER 6\dataLOD'
)

$ErrorActionPreference = 'Stop'

$AKAR   = Split-Path -Parent $PSScriptRoot
$FOLDER_SHP = Join-Path $AKAR 'data\lod'
$TUJUAN = 'C:\ProgramData\kampustwin-geodata'

$BERKAS_RASTER = @('ORTHO.tif', 'DTM.tif')

# Shapefile bukan satu berkas. .shp saja tidak bisa dibaca: .shx indeksnya,
# .dbf atributnya, .prj proyeksinya, .cpg penyandian hurufnya.
$VEKTOR     = @('LOD0', 'tapak_lod1', 'lod2', 'LOD2_BARU')
$IKUTAN_SHP = @('shp', 'shx', 'dbf', 'prj', 'cpg')

if (-not (Test-Path $FOLDER_SHP)) {
    Write-Error "Shapefile repo tidak ada: $FOLDER_SHP"
}

# Rasternya tidak wajib ada. Yang tidak punya DTM.tif dan ORTHO.tif masih
# bisa menjalankan skrip ini untuk shapefile-nya, lalu memakai LOD1, LOD2,
# splat dan simulasi banjir seperti biasa -- hanya layer permukaan yang
# belum muncul. Menggagalkan skripnya di sini akan menahan semua itu.
$adaRaster = Test-Path $Raster
if (-not $adaRaster) {
    Write-Host "Folder raster tidak ada, rasternya dilewati: $Raster" -ForegroundColor Yellow
}

New-Item -ItemType Directory -Path $TUJUAN -Force | Out-Null
Write-Host "Tujuan $TUJUAN"

foreach ($nama in $(if ($adaRaster) { $BERKAS_RASTER } else { @() })) {
    $dari = Join-Path $Raster $nama
    if (-not (Test-Path $dari)) { Write-Host "  lewat  $nama (tidak ada)"; continue }
    Copy-Item $dari $TUJUAN -Force
    # .aux.xml menyimpan statistik raster yang sudah dihitung ArcGIS.
    # Tanpa itu GeoServer menghitung sendiri, lambat sekali di berkas 170 MB.
    $aux = "$dari.aux.xml"
    if (Test-Path $aux) { Copy-Item $aux $TUJUAN -Force }
    $mb = [math]::Round((Get-Item $dari).Length / 1MB, 1)
    Write-Host "  ok     $nama  ($mb MB)"
}

foreach ($dasar in $VEKTOR) {
    $ada = 0
    foreach ($ext in $IKUTAN_SHP) {
        $dari = Join-Path $FOLDER_SHP "$dasar.$ext"
        if (Test-Path $dari) { Copy-Item $dari $TUJUAN -Force; $ada++ }
    }
    if ($ada) { Write-Host "  ok     $dasar  ($ada berkas)" }
    else      { Write-Host "  lewat  $dasar (tidak ada)" }
}

# *S-1-5-20 dipakai, bukan nama "NETWORK SERVICE", supaya skripnya tetap
# jalan di Windows berbahasa lain -- di sana namanya diterjemahkan, SID-nya
# tidak. (OI)(CI) = berlaku untuk berkas dan subfolder, RX = baca + jalankan.
icacls $TUJUAN /grant '*S-1-5-20:(OI)(CI)(RX)' /T | Select-Object -Last 1

$total = [math]::Round((Get-ChildItem $TUJUAN -File | Measure-Object Length -Sum).Sum / 1MB, 1)
Write-Host "`nSelesai, $total MB. Lanjut: python -X utf8 -I tools\terbitkan-geoserver.py"
