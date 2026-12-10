param(
  [int]$Port = 4174,
  [int]$LoadBudgetMs = 8000
)

# Prints the press pages (cv.html, bio.html) to PDF with headless Chrome/Edge,
# exactly like the "Download pdf" button does in the browser, and writes them
# to assets/. Afterwards every PDF is checked for links that point to the
# local export server (127.0.0.1 / localhost / file:) - the export fails if any
# are found, so nothing local ever ends up in the public files.

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

$repoRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path

$pages = @(
  @{ Page = "cv.html";  Output = "assets\CV_2026.pdf" },
  @{ Page = "bio.html"; Output = "assets\bio.pdf" }
)

function Resolve-BrowserExecutable {
  $knownPaths = @(
    (Join-Path $env:ProgramFiles "Google\Chrome\Application\chrome.exe"),
    (Join-Path ${env:ProgramFiles(x86)} "Google\Chrome\Application\chrome.exe"),
    (Join-Path $env:ProgramFiles "Microsoft\Edge\Application\msedge.exe"),
    (Join-Path ${env:ProgramFiles(x86)} "Microsoft\Edge\Application\msedge.exe")
  )
  foreach ($candidate in $knownPaths) {
    if ($candidate -and (Test-Path $candidate)) {
      return (Resolve-Path $candidate).Path
    }
  }
  foreach ($name in @("msedge", "chrome", "chromium")) {
    $cmd = Get-Command $name -ErrorAction SilentlyContinue
    if ($cmd -and $cmd.Source) {
      return $cmd.Source
    }
  }
  throw "No supported Chromium browser found. Install Microsoft Edge or Google Chrome."
}

function Resolve-PythonLauncher {
  foreach ($candidate in @(@{ Name = "python"; Args = @() }, @{ Name = "py"; Args = @("-3") })) {
    $cmd = Get-Command $candidate.Name -ErrorAction SilentlyContinue
    if ($cmd -and $cmd.Source) {
      return @{ Command = $cmd.Source; Args = [string[]]$candidate.Args }
    }
  }
  throw "Python is required to run a local static server. Install python or py launcher."
}

# Returns the PDF text plus every Flate-compressed stream, decompressed, so
# link annotations are found wherever the browser put them.
function Get-PdfSearchText([string]$Path) {
  $bytes = [System.IO.File]::ReadAllBytes($Path)
  $latin1 = [System.Text.Encoding]::GetEncoding(28591)
  $raw = $latin1.GetString($bytes)
  $builder = New-Object System.Text.StringBuilder
  [void]$builder.Append($raw)

  $streamMatches = [regex]::Matches($raw, "stream\r?\n")
  foreach ($match in $streamMatches) {
    $start = $match.Index + $match.Length
    $end = $raw.IndexOf("endstream", $start)
    if ($end -le $start + 2) {
      continue
    }
    try {
      # Skip the 2-byte zlib header; DeflateStream wants raw deflate data.
      $inStream = New-Object System.IO.MemoryStream($bytes, ($start + 2), ($end - $start - 2))
      $deflate = New-Object System.IO.Compression.DeflateStream($inStream, [System.IO.Compression.CompressionMode]::Decompress)
      $output = New-Object System.IO.MemoryStream
      $deflate.CopyTo($output)
      [void]$builder.Append($latin1.GetString($output.ToArray()))
    } catch {
      # Not a Flate stream (fonts, images...) - ignore.
    }
  }
  return $builder.ToString()
}

function Assert-NoLocalLinks([string]$Path) {
  $text = Get-PdfSearchText $Path
  $uris = [regex]::Matches($text, "/URI\s*\(([^)]*)\)") | ForEach-Object { $_.Groups[1].Value } | Sort-Object -Unique
  $localUris = @($uris | Where-Object { $_ -match "127\.0\.0\.1|localhost|^file:" })
  if ($text -match "127\.0\.0\.1:\d+") {
    $localUris += "(text mentions the local export server)"
  }
  if ($localUris.Count -gt 0) {
    throw "Local links found in ${Path}:`n  $($localUris -join "`n  ")"
  }
  Write-Output "  links ok ($(@($uris).Count)): $(@($uris) -join ', ')"
}

# The CV works list is generated from releases.json - refuse to print a CV
# with an empty list because the JSON is mid-edit or broken.
$releasesPath = Join-Path $repoRoot "assets\releases.json"
try {
  $releases = Get-Content -LiteralPath $releasesPath -Raw -Encoding UTF8 | ConvertFrom-Json
} catch {
  throw "assets/releases.json is not valid JSON - fix it before exporting the CV.`n$($_.Exception.Message)"
}
$cvCount = @($releases | Where-Object { $_.PSObject.Properties['cv'] -and $_.cv -eq $true }).Count
if ($cvCount -eq 0) {
  throw "assets/releases.json has no items with `"cv`": true - the CV would have no works."
}
Write-Output "releases.json ok: $cvCount CV-selected item(s)."

$browserExe = Resolve-BrowserExecutable
$pythonLauncher = Resolve-PythonLauncher
$serverProcess = $null
$browserProfileDir = Join-Path $repoRoot ".tmp/press-pdf-profile-$([System.Guid]::NewGuid().ToString('N'))"

try {
  New-Item -ItemType Directory -Path $browserProfileDir -Force | Out-Null

  $serverArgs = @() + $pythonLauncher.Args + @("-m", "http.server", $Port, "--bind", "127.0.0.1")
  $serverProcess = Start-Process -FilePath $pythonLauncher.Command -ArgumentList $serverArgs `
    -WorkingDirectory $repoRoot -WindowStyle Hidden -PassThru

  $serverReady = $false
  for ($attempt = 0; $attempt -lt 40; $attempt += 1) {
    Start-Sleep -Milliseconds 200
    try {
      $response = Invoke-WebRequest -Uri "http://127.0.0.1:$Port/" -UseBasicParsing -TimeoutSec 2
      if ($response.StatusCode -ge 200 -and $response.StatusCode -lt 500) {
        $serverReady = $true
        break
      }
    } catch {
      # keep probing
    }
  }
  if (-not $serverReady) {
    throw "Local server did not start on port $Port."
  }

  foreach ($entry in $pages) {
    $outputPath = Join-Path $repoRoot $entry.Output
    $tempPath = "$outputPath.tmp.pdf"
    if (Test-Path $tempPath) {
      Remove-Item -Path $tempPath -Force
    }

    $commonArgs = @(
      "--disable-gpu",
      "--no-first-run",
      "--no-default-browser-check",
      "--run-all-compositor-stages-before-draw",
      "--virtual-time-budget=$LoadBudgetMs",
      "--user-data-dir=$browserProfileDir",
      "--print-to-pdf=$tempPath",
      "http://127.0.0.1:$Port/$($entry.Page)"
    )
    $variants = @(
      @("--headless=new", "--no-pdf-header-footer"),
      @("--headless=new", "--print-to-pdf-no-header"),
      @("--headless", "--print-to-pdf-no-header")
    )

    $created = $false
    foreach ($variant in $variants) {
      # First launch with a fresh profile sometimes exits before printing; retry.
      for ($try = 0; $try -lt 2 -and -not $created; $try += 1) {
        $proc = Start-Process -FilePath $browserExe -ArgumentList (@() + $variant + $commonArgs) `
          -WindowStyle Hidden -PassThru -Wait
        $created = ($proc.ExitCode -eq 0 -and (Test-Path $tempPath) -and (Get-Item $tempPath).Length -gt 0)
      }
      if ($created) {
        break
      }
    }
    if (-not $created) {
      throw "Browser export failed for $($entry.Page)."
    }

    Write-Output "Exported $($entry.Page) -> $($entry.Output) ($((Get-Item $tempPath).Length) bytes)"
    Assert-NoLocalLinks $tempPath
    Move-Item -Path $tempPath -Destination $outputPath -Force
  }
} finally {
  if ($serverProcess -and -not $serverProcess.HasExited) {
    Stop-Process -Id $serverProcess.Id -Force
  }
  if (Test-Path $browserProfileDir) {
    Remove-Item -Path $browserProfileDir -Recurse -Force -ErrorAction SilentlyContinue
  }
  Get-ChildItem -Path (Join-Path $repoRoot "assets") -Filter "*.tmp.pdf" -ErrorAction SilentlyContinue |
    Remove-Item -Force -ErrorAction SilentlyContinue
}
