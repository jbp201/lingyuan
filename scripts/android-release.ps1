[CmdletBinding()]
param(
    [string]$SigningFile = $env:LINGYUAN_ANDROID_SIGNING,
    [switch]$Bundle
)

$ErrorActionPreference = 'Stop'
$project = Split-Path -Parent $PSScriptRoot
if (-not $SigningFile -or -not (Test-Path -LiteralPath $SigningFile -PathType Leaf)) {
    throw 'Set LINGYUAN_ANDROID_SIGNING to an external signing.properties file. See docs/android.md.'
}
$signing = (Resolve-Path -LiteralPath $SigningFile).Path
if ($signing.StartsWith($project + [IO.Path]::DirectorySeparatorChar, [StringComparison]::OrdinalIgnoreCase)) {
    throw 'Keep the signing directory outside the source tree.'
}
$sdk = if ($env:ANDROID_HOME) { $env:ANDROID_HOME } else { $env:ANDROID_SDK_ROOT }
if (-not $sdk) { throw 'Set ANDROID_HOME to the Android SDK directory.' }
$verifier = Get-ChildItem -LiteralPath (Join-Path $sdk 'build-tools') -Directory |
    Where-Object { $_.Name -match '^\d+\.\d+\.\d+$' } |
    Sort-Object { [version]$_.Name } -Descending |
    ForEach-Object { Join-Path $_.FullName 'apksigner.bat' } |
    Where-Object { Test-Path -LiteralPath $_ -PathType Leaf } |
    Select-Object -First 1
if (-not $verifier) { throw 'Install stable Android SDK build tools with apksigner.' }
$previous = $env:LINGYUAN_ANDROID_SIGNING
Push-Location -LiteralPath $project
try {
    & npm.cmd run android:sync
    if ($LASTEXITCODE) { throw 'Android web bundle synchronization failed.' }
    $env:LINGYUAN_ANDROID_SIGNING = $signing
    $targets = @(':app:assembleRelease')
    if ($Bundle) { $targets += ':app:bundleRelease' }
    & .\android\gradlew.bat -p android --console=plain @targets
    if ($LASTEXITCODE) { throw 'Android release build failed.' }
    $apk = Join-Path $project 'android\app\build\outputs\apk\release\app-release.apk'
    & $verifier verify --verbose $apk
    if ($LASTEXITCODE) { throw 'APK signature verification failed.' }
    $dexdump = Join-Path (Split-Path -Parent $verifier) 'dexdump.exe'
    & node scripts/check-android-ocr.mjs $apk $dexdump
    if ($LASTEXITCODE) { throw 'Android OCR component discovery check failed.' }
    Get-FileHash -Algorithm SHA256 -LiteralPath $apk
    if ($Bundle) {
        $aab = Join-Path $project 'android\app\build\outputs\bundle\release\app-release.aab'
        & jarsigner.exe -verify $aab
        if ($LASTEXITCODE) { throw 'App Bundle verification failed.' }
        Get-FileHash -Algorithm SHA256 -LiteralPath $aab
    }
} finally {
    $env:LINGYUAN_ANDROID_SIGNING = $previous
    Pop-Location
}
