# Wrapper fuer den Windows Task Scheduler: laedt .env, ruft garmin-sync/sync.py auf, loggt nach scripts/logs/.
$ErrorActionPreference = "Continue"
# Konsolenfenster dieses Task-Prozesses sofort verstecken, damit nichts aufpoppt.
try {
    $__h = Add-Type -Name Win -Namespace HideConsole -PassThru -MemberDefinition '[DllImport("kernel32.dll")] public static extern IntPtr GetConsoleWindow(); [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int c);'
    $null = $__h::ShowWindow($__h::GetConsoleWindow(), 0)
} catch { }
$root = Split-Path -Parent $PSScriptRoot
$envFile = Join-Path $root ".env"
$logDir = Join-Path $root "scripts\logs"
New-Item -ItemType Directory -Force -Path $logDir | Out-Null
$logFile = Join-Path $logDir "garmin-sync.log"

Get-Content $envFile | ForEach-Object {
    if ($_ -match '^\s*#') { return }
    if ($_ -match '^\s*$') { return }
    if ($_ -match '^([^=]+)="?(.*?)"?$') {
        [Environment]::SetEnvironmentVariable($Matches[1], $Matches[2], "Process")
    }
}

Set-Location (Join-Path $root "garmin-sync")
$timestamp = Get-Date -Format "yyyy-MM-dd HH:mm:ss"
Add-Content -Path $logFile -Value "`n=== $timestamp ===" -Encoding utf8
$env:PYTHONIOENCODING = "utf-8"
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
try {
    $output = python sync.py --days 2 2>&1 | Out-String
} catch {
    $output = "Wrapper-Fehler: $_"
}
Add-Content -Path $logFile -Value $output -Encoding utf8

# FH-Stundenplan -> Google-Kalender abgleichen (laeuft auf dem Server; der PC stoesst nur stuendlich an).
# Braucht DASHBOARD_URL (z. B. die Vercel-Adresse) und MCP_API_TOKEN in der .env.
if ($env:DASHBOARD_URL -and $env:MCP_API_TOKEN) {
    try {
        $r = Invoke-RestMethod -Method Post -Uri ($env:DASHBOARD_URL.TrimEnd('/') + "/api/mcp/fh-calendar-sync") `
            -Headers @{ Authorization = "Bearer $($env:MCP_API_TOKEN)" } -TimeoutSec 90
        Add-Content -Path $logFile -Value ("[fh-kalender] " + ($r | ConvertTo-Json -Compress -Depth 4)) -Encoding utf8
    } catch {
        Add-Content -Path $logFile -Value "[fh-kalender] Fehler: $_" -Encoding utf8
    }
}
