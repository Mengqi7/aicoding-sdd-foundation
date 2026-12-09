# Installs or upgrades `sdd` into $HOME\.sdd\bin (Windows C:\Users\<user>\.sdd\bin, zero user-project code clutter).
#
# Quick Start (Windows PowerShell):
#   irm https://raw.githubusercontent.com/Mengqi7/aicoding-sdd-foundation/main/scripts/install.ps1 | iex
#
# Local Checkout Mode (developer machine):
#   powershell -ExecutionPolicy Bypass -File .\scripts\install.ps1 -FromLocal .
#
# Optional environment variables:
#   $env:SDD_HOME          Target home directory (default: $env:USERPROFILE\.sdd, or set C:\sdd)
#   $env:SDD_GIT_URL       Git repository URL to clone/pull into $SDD_HOME\runtime
#   $env:SDD_BRANCH        Git branch to track (default: main / remote HEAD)
#   $env:SDD_RELEASES_URL  GitHub/GitLab releases base URL holding SHA256SUMS + sdd-windows-x64.exe
#   $env:SDD_DOWNLOAD_URL  Direct folder URL holding SHA256SUMS + sdd-windows-x64.exe
#   $env:SDD_VERSION       Specific release tag (e.g. v4.0.0; default: latest)
#   $env:SDD_NO_PATH       Set to "1" to skip adding $SDD_HOME\bin to User PATH

param(
  [string]$FromLocal = "",
  [string]$GitUrl = "",
  [string]$Branch = "",
  [string]$HomeDir = "",
  [switch]$NoPath
)

& {
  $ErrorActionPreference = 'Stop'
  [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
  $ProgressPreference = 'SilentlyContinue'

  $sddHome = if ($HomeDir) { $HomeDir } elseif ($env:SDD_HOME) { $env:SDD_HOME } else { Join-Path $HOME '.sdd' }
  $sddHome = $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($sddHome)
  $binDir = Join-Path $sddHome 'bin'
  $runtimeDir = Join-Path $sddHome 'runtime'

  New-Item -ItemType Directory -Force -Path $binDir | Out-Null
  Get-ChildItem -Path $binDir -Filter '*.old-*' -ErrorAction SilentlyContinue | Remove-Item -Force -ErrorAction SilentlyContinue

  $defaultGitUrl = 'https://github.com/Mengqi7/aicoding-sdd-foundation.git'
  $defaultReleasesUrl = 'https://github.com/Mengqi7/aicoding-sdd-foundation/releases'
  $effectiveGitUrl = if ($GitUrl) { $GitUrl } elseif ($env:SDD_GIT_URL) { $env:SDD_GIT_URL } else { '' }
  $effectiveBranch = if ($Branch) { $Branch } elseif ($env:SDD_BRANCH) { $env:SDD_BRANCH } else { '' }

  # When run locally from repo -> default to -FromLocal <repoRoot>.
  # When piped remotely (`irm .../install.ps1 | iex`) -> default to https://github.com/Mengqi7/aicoding-sdd-foundation.git
  # (or fallback to GitHub Releases binary if git/node is absent or SDD_PREFER_BINARY=1).
  if (-not $FromLocal -and -not $effectiveGitUrl -and -not $env:SDD_RELEASES_URL -and -not $env:SDD_DOWNLOAD_URL) {
    if ($PSScriptRoot -and (Test-Path (Join-Path $PSScriptRoot '..\package.json'))) {
      $FromLocal = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
    } elseif ($env:SDD_PREFER_BINARY -ne '1' -and (Get-Command git -ErrorAction SilentlyContinue) -and (Get-Command node -ErrorAction SilentlyContinue)) {
      $effectiveGitUrl = $defaultGitUrl
    } else {
      $env:SDD_RELEASES_URL = $defaultReleasesUrl
    }
  }
  if ($FromLocal) {
    $absSource = (Resolve-Path $FromLocal).Path
    Write-Host "[SDD Installer] Installing from local source: $absSource -> $sddHome ..."
    $nodeCmd = Get-Command node -ErrorAction SilentlyContinue
    if (-not $nodeCmd) {
      throw "sdd install: Node.js (>=18) is required for local-source install, or build dist-bin/sdd-windows-x64.exe first."
    }
    & node (Join-Path $absSource 'scripts\build.mjs') | Out-Null
    $cliArgs = @((Join-Path $absSource 'dist\cli\index.js'), 'install', '--from', $absSource, '--home', $sddHome)
    if ($NoPath -or $env:SDD_NO_PATH -eq '1') { $cliArgs += '--no-path' }
    & node @cliArgs
    if ($LASTEXITCODE -ne 0) { throw "sdd install failed with exit code $LASTEXITCODE" }
  }
  elseif ($effectiveGitUrl) {
    Write-Host "[SDD Installer] Installing from Git repository: $effectiveGitUrl -> $runtimeDir ..."
    if (-not (Get-Command git -ErrorAction SilentlyContinue)) { throw "sdd install: 'git' is required when SDD_GIT_URL is set." }
    if (-not (Get-Command node -ErrorAction SilentlyContinue)) { throw "sdd install: 'node' (>=18) is required when SDD_GIT_URL is set." }

    if (-not (Test-Path (Join-Path $runtimeDir '.git'))) {
      if (Test-Path $runtimeDir) { Remove-Item -Recurse -Force $runtimeDir }
      $cloneArgs = @('clone', '--depth', '1')
      if ($effectiveBranch) { $cloneArgs += @('--branch', $effectiveBranch) }
      $cloneArgs += @($effectiveGitUrl, $runtimeDir)
      & git @cloneArgs
      if ($LASTEXITCODE -ne 0) { throw "sdd install: git clone failed for $effectiveGitUrl" }
    } else {
      & git -C $runtimeDir remote set-url origin $effectiveGitUrl
      $fetchArgs = if ($effectiveBranch) { @('-C', $runtimeDir, 'fetch', '--depth', '1', 'origin', $effectiveBranch) } else { @('-C', $runtimeDir, 'fetch', '--depth', '1', 'origin') }
      & git @fetchArgs
      if ($LASTEXITCODE -ne 0) { throw "sdd install: git fetch failed for $effectiveGitUrl" }
      & git -C $runtimeDir reset --hard FETCH_HEAD
    }

    & node (Join-Path $runtimeDir 'scripts\build.mjs') | Out-Null
    if ($LASTEXITCODE -ne 0) { throw "sdd install: failed to compile dist/ inside $runtimeDir" }

    $cmdShim = Join-Path $binDir 'sdd.cmd'
    Set-Content -Path $cmdShim -Encoding ASCII -Value "@echo off`r`nnode `"%~dp0..\runtime\dist\cli\index.js`" %*`r`n"
    $shShim = Join-Path $binDir 'sdd'
    [IO.File]::WriteAllText($shShim, "#!/bin/sh`nSDD_BIN_DIR=`"`$(CDPATH= cd -- `"`$(dirname -- `"`$0`")`" && pwd)`"`nexec node `"`$SDD_BIN_DIR/../runtime/dist/cli/index.js`" `"`$@`"`n")

    $pkg = Get-Content (Join-Path $runtimeDir 'package.json') -Raw | ConvertFrom-Json
    $sha = (& git -C $runtimeDir rev-parse --short=8 HEAD 2>$null).Trim()
    $curBranch = if ($effectiveBranch) { $effectiveBranch } else { (& git -C $runtimeDir rev-parse --abbrev-ref HEAD 2>$null).Trim() }
    $now = (Get-Date).ToUniversalTime().ToString('o')
    $manifest = @{
      schemaVersion  = '1.0'
      mode           = 'git'
      version        = $pkg.version
      commitSha      = $sha
      source         = $effectiveGitUrl
      branch         = $curBranch
      executablePath = $cmdShim
      runtimeDir     = $runtimeDir
      installedAt    = $now
      updatedAt      = $now
    } | ConvertTo-Json -Depth 4
    [IO.File]::WriteAllText((Join-Path $sddHome 'install-manifest.json'), "$manifest`n")

    & node (Join-Path $runtimeDir 'dist\cli\index.js') install --global-only | Out-Null
    Write-Host "[SDD Installer] Installed sdd v$($pkg.version) ($sha) to $cmdShim"
  }
  else {
    # Standalone Release Binary Mode (zero Node.js required!)
    $osArch = try { [System.Runtime.InteropServices.RuntimeInformation, mscorlib]::OSArchitecture } catch { $null }
    if (-not $osArch) { $osArch = [Environment]::GetEnvironmentVariable('PROCESSOR_ARCHITECTURE', 'Machine') }
    $arch = switch ("$osArch") {
      { $_ -in 'X64', 'AMD64' } { 'x64' }
      'Arm64' { 'arm64' }
      default { throw "sdd install: unsupported CPU architecture $_" }
    }
    $asset = "sdd-windows-$arch.exe"
    $version = if ($env:SDD_VERSION) { $env:SDD_VERSION } else { 'latest' }
    if ($version -ne 'latest' -and -not $version.StartsWith('v')) { $version = "v$version" }

    $base = if ($env:SDD_DOWNLOAD_URL) {
      $env:SDD_DOWNLOAD_URL.TrimEnd('/')
    } elseif ($env:SDD_RELEASES_URL) {
      $rel = $env:SDD_RELEASES_URL.TrimEnd('/')
      if ($version -eq 'latest') { "$rel/latest/download" } else { "$rel/download/$version" }
    } else {
      throw "sdd install: specify SDD_GIT_URL, SDD_RELEASES_URL, SDD_DOWNLOAD_URL, or -FromLocal <path>."
    }

    $tmp = Join-Path $sddHome ('.sdd-install-' + [Guid]::NewGuid().ToString('N'))
    New-Item -ItemType Directory -Force -Path $tmp | Out-Null
    try {
      $sums = Join-Path $tmp 'SHA256SUMS'
      Invoke-WebRequest -UseBasicParsing -Uri "$base/SHA256SUMS" -OutFile $sums
      $line = Get-Content $sums | Where-Object { ($_ -split '\s+')[1] -eq $asset } | Select-Object -First 1
      if (-not $line) { throw "sdd install: $asset not found in SHA256SUMS at $base" }
      $expectedHash = ($line -split '\s+')[0]

      $exeTmp = Join-Path $tmp $asset
      Write-Host "[SDD Installer] Downloading $asset..."
      Invoke-WebRequest -UseBasicParsing -Uri "$base/$asset" -OutFile $exeTmp
      $actualHash = (Get-FileHash -Algorithm SHA256 -Path $exeTmp).Hash
      if ($actualHash -ne $expectedHash) {
        throw "sdd install: SHA256 mismatch for $asset (expected $expectedHash, got $actualHash)"
      }

      $verOut = & $exeTmp --version
      if ($LASTEXITCODE -ne 0 -or -not $verOut) {
        throw "sdd install: downloaded binary failed self-check"
      }

      $targetExe = Join-Path $binDir 'sdd.exe'
      $oldExe = $null
      if (Test-Path $targetExe) {
        $oldExe = "$targetExe.old-" + [Guid]::NewGuid().ToString('N')
        Rename-Item -Path $targetExe -NewName (Split-Path $oldExe -Leaf)
      }
      Move-Item -Path $exeTmp -Destination $targetExe
      if ($oldExe) { Remove-Item -Force -Path $oldExe -ErrorAction SilentlyContinue }
      Unblock-File -Path $targetExe -ErrorAction SilentlyContinue

      $now = (Get-Date).ToUniversalTime().ToString('o')
      $manifest = @{
        schemaVersion  = '1.0'
        mode           = 'binary'
        version        = ($verOut -replace '^.*v([0-9]+\.[0-9]+\.[0-9]+).*$', '$1')
        source         = if ($env:SDD_RELEASES_URL) { $env:SDD_RELEASES_URL } else { $base }
        executablePath = $targetExe
        installedAt    = $now
        updatedAt      = $now
      } | ConvertTo-Json -Depth 4
      [IO.File]::WriteAllText((Join-Path $sddHome 'install-manifest.json'), "$manifest`n")
      Write-Host "[SDD Installer] Installed $verOut -> $targetExe"
    } finally {
      Remove-Item -Recurse -Force -Path $tmp -ErrorAction SilentlyContinue
    }
  }

  # Safely append $binDir to Windows User PATH without expanding existing %SystemRoot% / %USERPROFILE% entries
  if (-not $NoPath -and $env:SDD_NO_PATH -ne '1') {
    $key = [Microsoft.Win32.Registry]::CurrentUser.OpenSubKey('Environment', $true)
    try {
      $raw = [string]$key.GetValue('Path', '', [Microsoft.Win32.RegistryValueOptions]::DoNotExpandEnvironmentNames)
      $entries = @($raw -split ';' | Where-Object { $_ })
      $already = $false
      foreach ($item in $entries) {
        if ($item.TrimEnd('\') -ieq $binDir.TrimEnd('\')) { $already = $true; break }
      }
      if (-not $already) {
        $key.SetValue('Path', (($entries + $binDir) -join ';'), [Microsoft.Win32.RegistryValueKind]::ExpandString)
        [Environment]::SetEnvironmentVariable('SDD_INSTALL_PATH_CHANGED', '1', 'User')
        [Environment]::SetEnvironmentVariable('SDD_INSTALL_PATH_CHANGED', $null, 'User')
        Write-Host "[SDD Installer] Added $binDir to your Windows User PATH."
      }
    } finally {
      if ($key) { $key.Close() }
    }
    if (($env:Path -split ';') -notcontains $binDir) {
      $env:Path = "$binDir;$env:Path"
    }
  }

  Write-Host ""
  Write-Host "Ready! Next steps in any project:"
  Write-Host "  cd <your-project>"
  Write-Host "  sdd init --tools copilot   # (or claude, cursor, omp, codex, codebuddy, trae)"
  Write-Host "When new SDD code is pushed later, upgrade everything with one command:"
  Write-Host "  sdd upgrade"
}
