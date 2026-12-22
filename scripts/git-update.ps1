Clear-Host
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

$RED = "Red"
$YELLOW = "Yellow"
$GREEN = "Green"
$BLUE = "Cyan"

if ((Test-Path ".git/rebase-merge") -or (Test-Path ".git/rebase-apply")) {

    Write-Host "Hay un rebase en progreso." -ForegroundColor $RED
    Write-Host "Ejecuta: git rebase --abort o git rebase --continue" -ForegroundColor $BLUE
    exit
}

$conflicts = git ls-files -u
if ($conflicts) {
    Write-Host "Hay conflictos sin resolver." -ForegroundColor $RED
    git diff --name-only --diff-filter=U
    exit
}

$status = git status --porcelain
if ($status) {
    Write-Host "Hay cambios sin commit." -ForegroundColor $YELLOW
    git status --short
    Write-Host ""
    Write-Host "Haz commit o git stash antes de actualizar." -ForegroundColor $BLUE
    exit
}

Write-Host "Actualizando repositorio..." -ForegroundColor $BLUE

git pull --no-rebase
if ($LASTEXITCODE -eq 0) {
    Write-Host "Repositorio actualizado correctamente." -ForegroundColor $GREEN
}
else {
    Write-Host "Error al hacer git pull." -ForegroundColor $RED
    Read-Host "Pulsa Intro para cerrar"
    exit 1
}
