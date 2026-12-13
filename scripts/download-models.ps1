param(
  [switch]$VerifyOnly,
  [switch]$SkipOptionalMarian
)

$ErrorActionPreference = "Stop"
$ProgressPreference = "SilentlyContinue"

$catalogPath = "public/packs/catalog.json"
if (-not (Test-Path $catalogPath)) {
  throw "Missing pack catalog at $catalogPath"
}
$catalog = Get-Content $catalogPath -Raw | ConvertFrom-Json

# 1. Copy ONNX Runtime Web WASM assets from node_modules (unless -VerifyOnly)
$ortDir = "public/ort"
New-Item -ItemType Directory -Force -Path $ortDir | Out-Null
if (-not $VerifyOnly) {
  $ortSrcMjs = "node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.asyncify.mjs"
  $ortSrcWasm = "node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.asyncify.wasm"
  if (-not (Test-Path $ortSrcMjs) -or -not (Test-Path $ortSrcWasm)) {
    throw "Missing onnxruntime-web dist assets in node_modules. Run 'npm.cmd install' first."
  }
  Copy-Item $ortSrcMjs "$ortDir/" -Force
  Copy-Item $ortSrcWasm "$ortDir/" -Force
}

function Resolve-HfRevision([string]$versionStr) {
  if (-not $versionStr) { return "main" }
  if ($versionStr -eq "main-int8") { return "main" }
  if ($versionStr.EndsWith("-int8")) {
    return $versionStr.Substring(0, $versionStr.Length - 5)
  }
  return $versionStr
}

$verifiedCount = 0
$failures = @()

foreach ($asset in $catalog.assets) {
  if ($SkipOptionalMarian -and $asset.id -like "opus-mt-*") {
    Write-Output "Skipping optional MarianMT asset: $($asset.id)"
    continue
  }

  $rev = Resolve-HfRevision $asset.version

  foreach ($file in $asset.files) {
    $webPath = $file.path
    if (-not $webPath) { continue }
    $localPath = Join-Path "public" ($webPath.TrimStart("/"))
    $parentDir = Split-Path -Parent $localPath
    if ($parentDir) {
      New-Item -ItemType Directory -Force -Path $parentDir | Out-Null
    }

    if ((-not (Test-Path $localPath) -or (Get-Item $localPath).Length -eq 0) -and -not $VerifyOnly) {
      if ($asset.type -ne "model" -or -not $asset.sourceRepo) {
        $failures += "Missing non-downloadable asset: $localPath"
        continue
      }
      $prefix = "/models/$($asset.id)/"
      $relPath = if ($webPath.StartsWith($prefix)) { $webPath.Substring($prefix.Length) } else { Split-Path -Leaf $webPath }
      $url = "https://huggingface.co/$($asset.sourceRepo)/resolve/$rev/$relPath"
      $part = "$localPath.part"
      Write-Output "Downloading $($asset.id)/$relPath (rev: $rev) ..."
      if (Get-Command curl.exe -ErrorAction SilentlyContinue) {
        & curl.exe -fSL -C - --retry 8 --retry-delay 2 --retry-all-errors -o $part $url
        if ($LASTEXITCODE -ne 0) { throw "curl.exe failed for $url" }
        Move-Item $part $localPath -Force
      } else {
        Invoke-WebRequest -Uri $url -OutFile $localPath -UseBasicParsing
      }
    }

    if (-not (Test-Path $localPath)) {
      $failures += "Missing file: $localPath"
      continue
    }

    $actualSize = (Get-Item $localPath).Length
    $actualHash = (Get-FileHash $localPath -Algorithm SHA256).Hash.ToLower()

    if ($null -ne $file.size -and $actualSize -ne [int64]$file.size) {
      $failures += "Size mismatch for $localPath (expected $($file.size), got $actualSize)"
      continue
    }
    if ($file.sha256 -and $actualHash -ne $file.sha256.ToLower()) {
      $failures += "SHA-256 mismatch for $localPath (expected $($file.sha256), got $actualHash)"
      continue
    }

    $verifiedCount += 1
  }
}

# Preserve Apache-2.0 LICENSE in Xenova MarianMT repos if downloaded
foreach ($local in @("opus-mt-en-hi", "opus-mt-hi-en")) {
  $lic = "public/models/$local/LICENSE"
  $srcLic = "public/models/opus-mt-en-ml/LICENSE"
  if (-not $VerifyOnly -and (Test-Path "public/models/$local") -and (Test-Path $srcLic) -and -not (Test-Path $lic)) {
    Copy-Item $srcLic $lic -Force
  }
}

if ($failures.Count -gt 0) {
  $failures | ForEach-Object { Write-Error $_ }
  exit 1
}

Write-Output "Verified $verifiedCount offline runtime and model files against $catalogPath."
