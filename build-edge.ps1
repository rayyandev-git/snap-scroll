# Package SnapScroll cleanly for Microsoft Edge Add-ons Store (Manifest V3)
$ErrorActionPreference = 'Stop'
$root = $PSScriptRoot
$manifest = Get-Content (Join-Path $root 'manifest.json') -Raw | ConvertFrom-Json
$ver = $manifest.version
$outZip = Join-Path ([Environment]::GetFolderPath('Desktop')) "SnapScroll-Edge-v$ver.zip"

if (Test-Path $outZip) { Remove-Item $outZip -Force }

$stage = Join-Path $env:TEMP "snapscroll_edge_stage_$ver"
if (Test-Path $stage) { Remove-Item $stage -Recurse -Force }
New-Item -ItemType Directory -Path $stage | Out-Null

# Copy strictly extension runtime files (zero git/docs/scripts bloat)
Copy-Item (Join-Path $root 'manifest.json') $stage
Copy-Item (Join-Path $root 'icons') (Join-Path $stage 'icons') -Recurse
Copy-Item (Join-Path $root 'lib') (Join-Path $stage 'lib') -Recurse
Copy-Item (Join-Path $root 'src') (Join-Path $stage 'src') -Recurse

Compress-Archive -Path "$stage\*" -DestinationPath $outZip -CompressionLevel Optimal
Remove-Item $stage -Recurse -Force

$sizeKB = [Math]::Round((Get-Item $outZip).Length / 1KB, 1)
Write-Host "Built Edge package: $outZip ($sizeKB KB)"
