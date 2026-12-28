# Script que monitorea cambios de version y hace pull automatico
# Se ejecuta en background y verifica cada 30 segundos
#
# Uso: .\scripts\version-monitor.ps1
#
# SEGURIDAD: Solo funciona en repositorios del propietario Wavyn-Software en rama dev

# Configurar la codificacion para caracteres especiales
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$OutputEncoding = [System.Text.Encoding]::UTF8

$lastCheckedCommit = ""

function Get-GitRemoteOwner {
    try {
        $remoteUrl = git remote get-url origin 2>$null
        if ($remoteUrl -match "github\.com[:/]([^/]+)/") {
            return $matches[1]
        }
        return $null
    }
    catch {
        return $null
    }
}

function Get-CurrentBranch {
    try {
        $branch = git branch --show-current 2>$null
        return $branch
    }
    catch {
        return $null
    }
}

function Check-VersionUpdates {
    try {
        # Fetch silencioso
        git fetch origin dev 2>$null
        
        # Obtener commits
        $localCommit = git rev-parse HEAD 2>$null
        $remoteCommit = git rev-parse origin/dev 2>$null
        
        # Solo verificar si hay cambios y no es el mismo commit que ya verificamos
        if ($localCommit -ne $remoteCommit -and $remoteCommit -ne $script:lastCheckedCommit) {
            $script:lastCheckedCommit = $remoteCommit
            
            # Obtener nuevos commits
            $newCommits = git log --pretty=format:"%s" "$localCommit..$remoteCommit" 2>$null
            
            # Verificar si hay commits de versionado
            $versionCommits = $newCommits | Where-Object { $_ -match "(MAJOR:|MINOR:|PATCH:)" }
            
            if ($versionCommits) {
                $newVersionText = "Nueva versi{0}n detectada - Haciendo pull autom{1}tico..." -f [char]0x00F3, [char]0x00E1
                Write-Host $newVersionText -ForegroundColor Green
                
                # Pull automatico
                git pull origin dev 2>$null
                
                if ($LASTEXITCODE -eq 0) {
                    # Mostrar nueva version
                    if (Test-Path "package.json") {
                        try {
                            $packageJson = Get-Content "package.json" | ConvertFrom-Json
                            $newVersion = $packageJson.version
                            $updatedText = "Actualizado a versi{0}n: v{1}" -f [char]0x00F3, $newVersion
                            Write-Host $updatedText -ForegroundColor Green
                            
                            # Notificacion visual en VS Code
                            Write-Host "===========================================" -ForegroundColor Cyan
                            $newVersionInstalled = "  NUEVA VERSI{0}N INSTALADA: v{1}" -f [char]0x00D3, $newVersion
                            Write-Host $newVersionInstalled -ForegroundColor Green
                            Write-Host "===========================================" -ForegroundColor Cyan
                        }
                        catch {
                            Write-Host "Pull completado" -ForegroundColor Green
                        }
                    }
                }
                else {
                    $errorText = "Error en pull autom{0}tico" -f [char]0x00E1
                    Write-Host $errorText -ForegroundColor Red
                }
            }
        }
    }
    catch {
        # Silencioso - no mostrar errores de red o git
    }
}

# Mostrar que el monitor esta activo
$owner = Get-GitRemoteOwner
$currentBranch = Get-CurrentBranch
Write-Host "===========================================" -ForegroundColor Cyan
Write-Host "  MONITOR DE VERSIONES INICIADO" -ForegroundColor Green
Write-Host "===========================================" -ForegroundColor Cyan

if ($owner -and $currentBranch) {
    $ownerDetectedText = "Propietario detectado: {0}" -f $owner
    Write-Host $ownerDetectedText -ForegroundColor Yellow
    $branchText = "Rama actual: {0}" -f $currentBranch
    Write-Host $branchText -ForegroundColor Yellow
    
    if ($owner -ne "Wavyn-Software" -or $currentBranch -ne "dev") {
        $warningText = "ADVERTENCIA: Este monitor solo funciona para repositorios del propietario 'Wavyn-Software' en rama 'dev'"
        Write-Host $warningText -ForegroundColor Red
        Write-Host "Monitor deshabilitado para otras configuraciones" -ForegroundColor Red
        $currentOrgText = "Configuraci{0}n actual: {1}/{2}" -f [char]0x00F3, $owner, $currentBranch
        Write-Host $currentOrgText -ForegroundColor Yellow
        return
    }
    $authorizedText = "Configuraci{0}n autorizada - Monitor activo" -f [char]0x00F3
    Write-Host $authorizedText -ForegroundColor Green
} else {
    $noDetectText = "No se pudo detectar el propietario del repositorio o rama"
    Write-Host $noDetectText -ForegroundColor Red
    Write-Host "Monitor deshabilitado por seguridad" -ForegroundColor Red
    return
}

$verifyingText = "Verificando cada 30 segundos autom{0}ticamente" -f [char]0x00E1
Write-Host $verifyingText -ForegroundColor Gray
Write-Host "Presiona Ctrl+C para detener el monitor" -ForegroundColor Gray
Write-Host ""
$monitorStartedText = "Monitor iniciado correctamente - {0}" -f (Get-Date -Format 'dd/MM/yyyy HH:mm:ss')
Write-Host $monitorStartedText -ForegroundColor Green

# Loop infinito que verifica cada 30 segundos
while ($true) {
    Check-VersionUpdates
    Start-Sleep -Seconds 30
}
