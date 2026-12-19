# Wrapper fuer den Windows Task Scheduler: laedt .env, refresht die MFP-Session
# via Puppeteer (mfp-sync/refresh-cookies.js) und ruft dann mfp-sync/sync.py auf.
# Loggt nach scripts/logs/mfp-sync.log.
#
# Session-Handling: Das persistente Chrome-Profil (mfp-sync/.chrome-profile) bleibt
# dauerhaft eingeloggt und exportiert vor jedem Lauf frische Cookies. Ein manueller
# Cookie-Export ist nur noch noetig, wenn das Profil selbst ausloggt -> dann steht
# im Log "npm run login" (einmalig interaktiv ausfuehren, siehe CLAUDE.md).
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
$logFile = Join-Path $logDir "mfp-sync.log"

Get-Content $envFile | ForEach-Object {
    if ($_ -match '^\s*#') { return }
    if ($_ -match '^\s*$') { return }
    if ($_ -match '^([^=]+)="?(.*?)"?$') {
        [Environment]::SetEnvironmentVariable($Matches[1], $Matches[2], "Process")
    }
}

# Nachtpause 0-6 Uhr (User-Wunsch 2026-12-19): auch der feste 2-h-Takt der Windows-Aufgabe
# synct dann nicht (Trigger laesst sich ohne Admin nicht aendern, daher hier).
if ((Get-Date).Hour -lt 6) { exit 0 }

Set-Location (Join-Path $root "mfp-sync")
$timestamp = Get-Date -Format "yyyy-MM-dd HH:mm:ss"
Add-Content -Path $logFile -Value "`n=== $timestamp ===" -Encoding utf8
$env:PYTHONIOENCODING = "utf-8"
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

# Schritt 1: Session-Refresh via seed-cookies.js (Puppeteer, headless).
# Robuster als refresh-cookies.js: setzt die Cookies bei JEDEM Lauf frisch aus
# cookies.txt in den Browser (unabhaengig von der Profil-Persistenz), passiert
# Cloudflare und schreibt frische Cookies (inkl. rotiertem cf_clearance +
# Session-Token) zurueck. Solange der Task oefter laeuft als die Session
# ablaeuft, haelt sich MFP damit selbst am Leben.
# NIE abbrechen: schlaegt der Refresh fehl, laeuft sync.py trotzdem mit der
# letzten gueltigen cookies.txt (und loggt den Login-Fehler falls sie abgelaufen ist).
# Seit 2026-12-19 laeuft der Sync tagsueber alle 15 Min: den (schwereren) Browser-Refresh
# nur noch, wenn cookies.txt aelter als 60 Min ist - das haelt die Session frisch, ohne
# MFP/Cloudflare mit einem Headless-Browser alle 15 Min zu belasten.
$cookieFile = Join-Path (Get-Location) "cookies.txt"
$cookieAgeMin = if (Test-Path $cookieFile) { ((Get-Date) - (Get-Item $cookieFile).LastWriteTime).TotalMinutes } else { 9999 }
$doSeed = $cookieAgeMin -ge 60
$refreshExit = 0
if ($doSeed) {
    try {
        $refreshOutput = node seed-cookies.js 2>&1 | Out-String
        $refreshExit = $LASTEXITCODE
    } catch {
        $refreshOutput = "Wrapper-Fehler (seed): $_"
        $refreshExit = 1
    }
    Add-Content -Path $logFile -Value $refreshOutput -Encoding utf8
} else {
    Add-Content -Path $logFile -Value ("[seed] uebersprungen (cookies.txt {0:N0} Min alt)" -f $cookieAgeMin) -Encoding utf8
}

if ($refreshExit -ne 0) {
    Add-Content -Path $logFile -Value "WARNUNG: Cookie-Seed/Refresh fehlgeschlagen (Exit $refreshExit) - Sync laeuft mit bestehender cookies.txt. Falls die Session endgueltig abgelaufen ist: cookies.txt neu aus dem Browser exportieren (nur myfitnesspal.com noetig)." -Encoding utf8
}

# Schritt 2: eigentlicher Sync (Python, schreibt NutritionLog/MfpSyncRun).
try {
    # Haeufige Laeufe: nur heute+gestern; beim stuendlichen Seed-Lauf 3 Tage (spaete Nachtraege)
    $syncDays = if ($doSeed) { 3 } else { 2 }
    $output = python sync.py --days $syncDays 2>&1 | Out-String
} catch {
    $output = "Wrapper-Fehler: $_"
}
Add-Content -Path $logFile -Value $output -Encoding utf8
