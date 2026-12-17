# Wrapper fuer den Windows Task Scheduler: baut die Produktionsversion und haelt den
# Next.js-Server dauerhaft am Leben (Supervisor). Faellt der Server aus (Crash) oder
# haengt er (Port 3000 antwortet nicht mehr), wird der ganze Prozessbaum sauber
# gekillt und der Server neu gestartet - ohne Rebuild, ohne manuelles Eingreifen.
# Logs: scripts/logs/dashboard.log (Supervisor) + scripts/logs/server.log (Next-Ausgabe)
$ErrorActionPreference = "Continue"
# Konsolenfenster dieses Task-Prozesses sofort verstecken, damit nichts aufpoppt.
try {
    $__h = Add-Type -Name Win -Namespace HideConsole -PassThru -MemberDefinition '[DllImport("kernel32.dll")] public static extern IntPtr GetConsoleWindow(); [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int c);'
    $null = $__h::ShowWindow($__h::GetConsoleWindow(), 0)
} catch { }
$root = Split-Path -Parent $PSScriptRoot
$logDir = Join-Path $root "scripts\logs"
New-Item -ItemType Directory -Force -Path $logDir | Out-Null
$logFile = Join-Path $logDir "dashboard.log"
$serverLog = Join-Path $logDir "server.log"

Set-Location $root
function Log($msg) { Add-Content -Path $logFile -Value ("{0} {1}" -f (Get-Date -Format 'yyyy-MM-dd HH:mm:ss'), $msg) -Encoding utf8 }
Log "=== Supervisor-Start ==="

# Tailscale-Proxy (Fernzugriff) sicherstellen, falls nach Reboot weg.
try {
    $serve = (& tailscale serve status) 2>&1 | Out-String
    if ($serve -notmatch "3000") { Log "Tailscale-Proxy fehlt - setze neu"; & tailscale serve --bg 3000 2>&1 | Out-Null }
} catch { }

# Build nur wenn noetig: existiert schon ein fertiger .next-Build, starten wir
# SOFORT (spart 2-3 Min beim Anmelden/Aufwachen). Fehlt der Build, wird einmalig
# gebaut. Meine Deploys bauen weiterhin explizit vor dem Task-Start, d.h. dort
# ist immer ein frischer Build vorhanden.
$buildId = Join-Path $root ".next\BUILD_ID"
if (Test-Path $buildId) {
    Log "Vorhandener Build gefunden - ueberspringe Rebuild (Schnellstart)"
} else {
    Log "Kein Build vorhanden - baue einmalig ..."
    try {
        $buildOutput = npm run build 2>&1 | Out-String
        Add-Content -Path $logFile -Value $buildOutput -Encoding utf8
    } catch { Log "Build-Fehler: $_" }
}

function Test-Up {
    try { Invoke-WebRequest -Uri "http://localhost:3000/signin" -UseBasicParsing -TimeoutSec 5 -ErrorAction Stop | Out-Null; return $true }
    catch { if ($_.Exception.Response) { return $true }; return $false }
}

# Supervisor-Schleife: Server starten, ueberwachen, bei Ausfall/Haenger neu.
while ($true) {
    Log "starte npm start ..."
    $proc = Start-Process -FilePath "cmd.exe" -ArgumentList "/c npm start >> $serverLog 2>&1" -PassThru -WindowStyle Hidden

    # Hochlauf abwarten (max ~120s).
    $ready = $false
    for ($i = 0; $i -lt 40; $i++) {
        if ($proc.HasExited) { break }
        if (Test-Up) { $ready = $true; break }
        Start-Sleep -Seconds 3
    }
    if ($ready) { Log "Server oben (localhost:3000)" } else { Log "Server nicht rechtzeitig oben - Neustart" }

    # Ueberwachen: alle 30s Port pruefen; 2 Fehlschlaege in Folge = tot/haenger.
    $misses = 0
    while ($ready -and -not $proc.HasExited) {
        Start-Sleep -Seconds 30
        if (Test-Up) { $misses = 0 }
        else {
            $misses++
            Log "Port 3000 antwortet nicht ($misses/2)"
            if ($misses -ge 2) { Log "Server tot/haenger - Neustart"; break }
        }
    }

    # Prozessbaum sauber beenden (cmd -> npm -> node), damit Port 3000 frei wird.
    try { & taskkill /F /T /PID $proc.Id 2>&1 | Out-Null } catch { }
    Start-Sleep -Seconds 5
}
