<#
.SYNOPSIS
  Saves or restores a snapshot of a Docker AMOS environment (database + uploaded files) – e.g. before / after a UAT run.

.DESCRIPTION
  save    : SQL Server BACKUP of the AMOS database (COPY_ONLY, CHECKSUM) + archive of the file volume (/data: logos,
            avatars, evidence, hero images). Kept inside the containers and copied to .local\uat-backups\<Name>\ on this
            machine (outside Git) so it survives `docker compose down -v`.
  restore : puts the files back, stops the backend, restores the database (WITH REPLACE), starts the backend and waits
            until /health is Healthy. Everything done after the snapshot is gone (matches, drafts, audit entries, sessions:
            everybody must log in again).
  list    : snapshots available on this machine.

  The SA password is never passed on the command line: sqlcmd runs inside the SQL Server container with its own
  MSSQL_SA_PASSWORD environment variable.

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File deploy\uat\uat-snapshot.ps1 save -Name before-aic-test
  powershell -ExecutionPolicy Bypass -File deploy\uat\uat-snapshot.ps1 restore -Name before-aic-test
#>
param(
    [Parameter(Mandatory = $true, Position = 0)][ValidateSet('save', 'restore', 'list')][string]$Action,
    [string]$Name = 'baseline',
    [string]$Project = 'amos-uat',
    [string]$EnvFile = 'deploy/.env.uat',
    [string]$Database = 'AMOS'
)

$ErrorActionPreference = 'Stop'
$root = Resolve-Path (Join-Path $PSScriptRoot '..\..')
Set-Location $root
if ($Name -notmatch '^[A-Za-z0-9_-]{1,64}$') { throw "Name may contain only letters, digits, '-' and '_'" }

$compose = @('compose', '-p', $Project, '-f', 'deploy/docker-compose.local.yml', '--env-file', $EnvFile)
$hostDir = Join-Path $root ".local\uat-backups\$Name"
$bak = "/var/opt/mssql/backup/$Name.bak"

function Invoke-Docker([string[]]$arguments) {
    & docker @arguments
    if ($LASTEXITCODE -ne 0) { throw "docker $($arguments -join ' ') failed ($LASTEXITCODE)" }
}

function Invoke-Sql([string]$sql) {
    # The script is sent through stdin (no quoting issues with Windows PowerShell) and sqlcmd runs inside the SQL Server
    # container, reading the password from its own MSSQL_SA_PASSWORD (via SQLCMDPASSWORD) – never on this command line.
    $sql | & docker @($compose + @('exec', '-T', 'sqlserver', 'sh', '-c', 'cat > /tmp/amos-snapshot.sql'))
    if ($LASTEXITCODE -ne 0) { throw 'Could not send the SQL script to the sqlserver container' }
    Invoke-Docker ($compose + @('exec', '-T', 'sqlserver', 'sh', '-c',
        'SQLCMDPASSWORD=$MSSQL_SA_PASSWORD /opt/mssql-tools18/bin/sqlcmd -S localhost -U sa -C -b -i /tmp/amos-snapshot.sql; rc=$?; rm -f /tmp/amos-snapshot.sql; exit $rc'))
}

function Get-HttpPort {
    $line = Get-Content $EnvFile | Where-Object { $_ -match '^HTTP_PORT=' } | Select-Object -First 1
    if ($line) { return ($line -split '=', 2)[1].Trim() } else { return '80' }
}

switch ($Action) {
    'list' {
        $dir = Join-Path $root '.local\uat-backups'
        if (-not (Test-Path $dir)) { Write-Host 'No snapshot yet.'; break }
        Get-ChildItem $dir -Directory | Sort-Object LastWriteTime | ForEach-Object {
            $size = (Get-ChildItem $_.FullName -File | Measure-Object Length -Sum).Sum / 1MB
            '{0,-30} {1:yyyy-MM-dd HH:mm}  {2,8:N1} MB' -f $_.Name, $_.LastWriteTime, $size
        }
    }

    'save' {
        New-Item -ItemType Directory -Force $hostDir | Out-Null
        Write-Host "Backing up database $Database ..."
        Invoke-Docker ($compose + @('exec', '-T', 'sqlserver', 'mkdir', '-p', '/var/opt/mssql/backup'))
        Invoke-Sql "BACKUP DATABASE [$Database] TO DISK = N'$bak' WITH INIT, COPY_ONLY, CHECKSUM"
        Invoke-Docker ($compose + @('cp', "sqlserver:$bak", (Join-Path $hostDir 'amos.bak')))

        Write-Host 'Archiving uploaded files (/data) ...'
        Invoke-Docker ($compose + @('exec', '-T', 'backend', 'tar', '-czf', '/tmp/amos-data.tgz', '-C', '/data', '.'))
        Invoke-Docker ($compose + @('cp', 'backend:/tmp/amos-data.tgz', (Join-Path $hostDir 'data.tgz')))
        Invoke-Docker ($compose + @('exec', '-T', 'backend', 'rm', '-f', '/tmp/amos-data.tgz'))
        Write-Host "Snapshot '$Name' saved: $hostDir"
    }

    'restore' {
        foreach ($f in 'amos.bak', 'data.tgz') {
            if (-not (Test-Path (Join-Path $hostDir $f))) { throw "Snapshot '$Name' not found ($hostDir\$f). Use: list" }
        }
        Write-Host 'Restoring uploaded files (/data) ...'
        Invoke-Docker ($compose + @('cp', (Join-Path $hostDir 'data.tgz'), 'backend:/tmp/amos-data.tgz'))
        # Extract as the application user (files keep its ownership); the copied archive is root-owned, removed as root.
        Invoke-Docker ($compose + @('exec', '-T', 'backend', 'sh', '-c', 'find /data -mindepth 1 -delete && tar -xzf /tmp/amos-data.tgz -C /data'))
        Invoke-Docker ($compose + @('exec', '-T', '-u', 'root', 'backend', 'rm', '-f', '/tmp/amos-data.tgz'))

        Write-Host 'Stopping the backend ...'
        Invoke-Docker ($compose + @('stop', 'backend'))
        try {
            Write-Host "Restoring database $Database ..."
            Invoke-Docker ($compose + @('exec', '-T', 'sqlserver', 'mkdir', '-p', '/var/opt/mssql/backup'))
            Invoke-Docker ($compose + @('cp', (Join-Path $hostDir 'amos.bak'), "sqlserver:$bak"))
            Invoke-Docker ($compose + @('exec', '-T', '-u', 'root', 'sqlserver', 'chown', 'mssql', $bak))
            Invoke-Sql "ALTER DATABASE [$Database] SET SINGLE_USER WITH ROLLBACK IMMEDIATE; RESTORE DATABASE [$Database] FROM DISK = N'$bak' WITH REPLACE, CHECKSUM; ALTER DATABASE [$Database] SET MULTI_USER"
        }
        finally {
            Write-Host 'Starting the backend ...'
            Invoke-Docker ($compose + @('start', 'backend'))
        }

        $url = "http://localhost:$(Get-HttpPort)/health"
        for ($i = 0; $i -lt 60; $i++) {
            try { if ((Invoke-WebRequest $url -UseBasicParsing -TimeoutSec 5).Content -match 'Healthy') { break } } catch { }
            Start-Sleep -Seconds 3
        }
        Write-Host "Snapshot '$Name' restored. Everybody has to log in again."
    }
}
