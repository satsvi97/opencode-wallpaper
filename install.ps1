# Installs the wallpaper plugin into the OpenCode config folder.
# Re-running replaces the previous copy and leaves nothing behind.
$ErrorActionPreference = "Stop"

$userHome = $env:HOME
if (-not $userHome) { $userHome = [Environment]::GetFolderPath("UserProfile") }
if (-not $userHome) { throw "Cannot find home directory." }

# package.json is required by the server role. test/ is not shipped.
$files = @("gui-experimental.cjs", "index.js", "package.json")
$dirs = @("lib", "vendor")
foreach ($item in $files + $dirs) {
  if (-not (Test-Path (Join-Path $PSScriptRoot $item))) { throw "Missing $item next to this script." }
}

$target = Join-Path $userHome ".config\opencode\plugins\wallpaper"
if (Test-Path $target) { Remove-Item $target -Recurse -Force }
New-Item -ItemType Directory -Force $target | Out-Null
foreach ($item in $files) { Copy-Item (Join-Path $PSScriptRoot $item) $target -Force }
foreach ($item in $dirs) { Copy-Item (Join-Path $PSScriptRoot $item) $target -Recurse -Force }

Write-Host "Plugin: $target"
Write-Host ""
Write-Host "Done. Restart OpenCode."
Write-Host "Check that ./plugins/wallpaper is listed in the plugins array of opencode.jsonc."
