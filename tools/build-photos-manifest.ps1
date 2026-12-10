# tools/build-photos-manifest.ps1
#
# Scans assets/promo/ for image files and writes assets/promo/manifest.json,
# which photos.html reads to know what to display. GitHub Pages can't list
# a folder's contents on its own, so this manifest stands in for that.
#
# Each entry is either a plain filename string, or an object like
# { "file": "name.jpg", "credit": "@photographer" } for photos that
# should show a photographer credit tag. This script preserves any
# existing "credit" values when it rewrites the manifest, so re-running
# it after adding/removing photos won't wipe out credits you've set.
#
# Run this any time you add, remove, or rename files in assets/promo/.

$ErrorActionPreference = "Stop"

$root = Split-Path -Parent $PSScriptRoot
$promoDir = Join-Path $root "assets/promo"
$manifestPath = Join-Path $promoDir "manifest.json"

if (-not (Test-Path $promoDir)) {
    Write-Error "assets/promo folder not found at $promoDir"
}

$imageExtensions = @(".jpg", ".jpeg", ".png", ".webp", ".avif")

$files = Get-ChildItem -Path $promoDir -File |
    Where-Object { $imageExtensions -contains $_.Extension.ToLowerInvariant() } |
    Sort-Object Name

if ($files.Count -eq 0) {
    Write-Warning "No image files found in $promoDir"
}

# Load existing manifest (if any) so we can carry credits forward.
$existingCredits = @{}
if (Test-Path $manifestPath) {
    try {
        $existingEntries = Get-Content -Path $manifestPath -Raw | ConvertFrom-Json
        foreach ($entry in $existingEntries) {
            if ($entry -is [string]) {
                continue
            }
            if ($entry.file -and $entry.credit) {
                $existingCredits[$entry.file] = $entry.credit
            }
        }
    } catch {
        Write-Warning "Could not parse existing manifest.json, starting fresh: $_"
    }
}

function ConvertTo-JsonString($value) {
    return '"' + ($value -replace '\\', '\\\\' -replace '"', '\"') + '"'
}

$entryStrings = $files | ForEach-Object {
    $name = $_.Name
    if ($existingCredits.ContainsKey($name)) {
        $credit = $existingCredits[$name]
        '{ "file": ' + (ConvertTo-JsonString $name) + ', "credit": ' + (ConvertTo-JsonString $credit) + ' }'
    } else {
        ConvertTo-JsonString $name
    }
}

if ($entryStrings.Count -eq 0) {
    $json = "[]"
} else {
    $indented = $entryStrings | ForEach-Object { "  " + $_ }
    $json = "[`n" + ($indented -join ",`n") + "`n]"
}

Set-Content -Path $manifestPath -Value $json -Encoding UTF8

$creditedCount = ($files | Where-Object { $existingCredits.ContainsKey($_.Name) }).Count
Write-Host "Wrote $($files.Count) photo(s) to $manifestPath ($creditedCount with credit tags preserved)"
