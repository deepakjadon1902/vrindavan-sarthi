$ErrorActionPreference = 'Stop'

$dockerCommand = Get-Command docker -ErrorAction SilentlyContinue
if (-not $dockerCommand) {
    throw 'Docker CLI is unavailable. Install and start Docker Desktop yourself, then rerun this script. No software or Windows services were changed.'
}

& docker info *> $null
if ($LASTEXITCODE -ne 0) {
    throw 'Docker Engine is not running. Start Docker Desktop yourself, then rerun this script.'
}

foreach ($name in @('MONGO_URI', 'MONGODB_URI', 'PHASE_2_1_MONGO_URI')) {
    if (Get-Item -Path "Env:$name" -ErrorAction SilentlyContinue) {
        throw "Refusing to run while generic/existing database variable $name is present. Open a clean PowerShell session; no values were displayed."
    }
}

$runId = [Guid]::NewGuid().ToString('N').ToLowerInvariant()
$projectName = "vvs-account-deletion-$runId"
$databaseName = "account_deletion_test_$runId"
$adminUsername = "vvsroot_$runId"
$appUsername = "vvstest_$runId"

function New-RandomHex([int] $byteCount) {
    $bytes = New-Object byte[] $byteCount
    $rng = [Security.Cryptography.RandomNumberGenerator]::Create()
    try { $rng.GetBytes($bytes) }
    finally { $rng.Dispose() }
    return [BitConverter]::ToString($bytes).Replace('-', '').ToLowerInvariant()
}

$adminPassword = New-RandomHex 32
$appPassword = New-RandomHex 32
$appUri = "mongodb://$appUsername`:$appPassword@mongo:27017/$databaseName`?authSource=$databaseName&replicaSet=rs0&tls=false"

$managedEnvironmentNames = @(
    'ACCOUNT_DELETION_DOCKER_ADMIN_USERNAME',
    'ACCOUNT_DELETION_DOCKER_ADMIN_PASSWORD',
    'ACCOUNT_DELETION_DOCKER_APP_USERNAME',
    'ACCOUNT_DELETION_DOCKER_APP_PASSWORD',
    'ACCOUNT_DELETION_DOCKER_RUN_ID',
    'ACCOUNT_DELETION_STAGING_MONGO_URI'
)
$previousEnvironment = @{}
foreach ($name in $managedEnvironmentNames) {
    $oldValue = Get-Item -Path "Env:$name" -ErrorAction SilentlyContinue
    $previousEnvironment[$name] = if ($oldValue) { @{ Exists = $true; Value = $oldValue.Value } } else { @{ Exists = $false; Value = $null } }
}

$temporaryComposeEnv = New-TemporaryFile
$composeFile = Join-Path $PSScriptRoot 'account-deletion-docker-compose.yml'
$composeArgs = @('--project-name', $projectName, '--project-directory', $PSScriptRoot, '--env-file', $temporaryComposeEnv.FullName, '-f', $composeFile)
$composeExitCode = 1
$cleanupExitCode = 0

try {
    $env:ACCOUNT_DELETION_DOCKER_ADMIN_USERNAME = $adminUsername
    $env:ACCOUNT_DELETION_DOCKER_ADMIN_PASSWORD = $adminPassword
    $env:ACCOUNT_DELETION_DOCKER_APP_USERNAME = $appUsername
    $env:ACCOUNT_DELETION_DOCKER_APP_PASSWORD = $appPassword
    $env:ACCOUNT_DELETION_DOCKER_RUN_ID = $runId
    $env:ACCOUNT_DELETION_STAGING_MONGO_URI = $appUri

    & docker compose @composeArgs up --build --abort-on-container-exit --exit-code-from runner
    $composeExitCode = $LASTEXITCODE
}
finally {
    & docker compose @composeArgs down --volumes --remove-orphans *> $null
    $cleanupExitCode = $LASTEXITCODE
    foreach ($name in $managedEnvironmentNames) {
        $previous = $previousEnvironment[$name]
        if ($previous.Exists) { Set-Item -Path "Env:$name" -Value $previous.Value }
        else { Remove-Item -Path "Env:$name" -ErrorAction SilentlyContinue }
    }
    Remove-Item -LiteralPath $temporaryComposeEnv.FullName -Force -ErrorAction SilentlyContinue
    $adminPassword = $null
    $appPassword = $null
    $appUri = $null
}

if ($cleanupExitCode -ne 0) {
    throw "Disposable Compose project cleanup did not complete. The unique project name is $projectName; remove only that project after reviewing `docker compose --project-name $projectName down --volumes`. No database URI or password was printed."
}
if ($composeExitCode -ne 0) { exit $composeExitCode }
Write-Output 'Disposable MongoDB identity/index preflight completed. The 20 account-deletion database scenarios were not run by this preflight.'
