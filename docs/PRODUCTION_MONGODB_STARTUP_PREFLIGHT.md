# Vrindavan Sarthi production MongoDB startup preflight

**Current production readiness is BLOCKED.** The Atlas identity, database contents, and effective Render startup settings require confirmation. The offline inventory contains 39 application collections and 327 declared indexes, plus MongoDB's implicit `_id_` indexes. The explicit startup hook builds schemas from 25 models and OAuthTransaction, and separately requests `users.google_subject_unique`.

## Offline run

Run this from PowerShell in the repository with the backend's locked Node dependencies available.

~~~powershell
Set-Location -LiteralPath 'F:\vrindavan-sarthi'
node .\backend\scripts\production-startup-preflight.cjs --offline
$LASTEXITCODE
node --test .\backend\tests\production-startup-preflight.test.js
~~~

Offline output deliberately exits `2` with `liveConnectionAttempted: false`. The scanner reads the current checkout's schema definitions through a capture-only model facade. It constructs schema metadata and never registers or initializes an application model. It reads startup files as text and emits a source fingerprint for the inventoried files. The tests use an in-memory driver fixture.

## Confirm the production target

1. **Wait for explicit authorization to perform the production read.** Verify the correct Atlas organization/project and **Cluster0**. Obtain its SRV hostname from Atlas **Connect → Drivers**. Copy just the hostname, for example `cluster0.example.mongodb.net`.
2. In the production Render service, verify both the active and intended next deploy configuration against the Atlas project. The backend selects `MONGO_URI || MONGODB_URI`. A service-level value takes precedence over linked environment groups. The default startup also loads `backend/.env` for missing process variables when that file is present. Verify the effective URI's hostname and selected application database privately. The name `test` is a candidate. If the URI has no database path, verify the driver's default and any custom programmatic override before entering a name. Use the exact confirmed name, with case preserved. If the effective service uses a different endpoint format or host that cannot be matched independently to this procedure, keep the check blocked. [Render environment precedence](https://render.com/docs/configure-environment-variables) · [MongoDB Node.js connection options](https://www.mongodb.com/docs/drivers/node/current/connect/mongoclient/)
3. Confirm the chosen account in **Atlas → Database Access** has exactly the MongoDB built-in `read` role scoped to the confirmed database on the approved cluster. Use its credentials through the masked prompts. The scanner checks the authenticated role immediately after connecting, before reading collections. Use existing approved network access. [MongoDB role check](https://www.mongodb.com/docs/manual/reference/command/connectionstatus/) · [Atlas driver connectivity](https://www.mongodb.com/docs/atlas/driver-connection/)
4. In Render **Deploys**, confirm that the intended SHA matches the audited source. In **Settings** and the workspace's service list, verify the backend root and API start command (`node server.js` or its package-script equivalent), pre-deploy command, linked worker/cron deploy scope, and the health check (`/api/readiness`). Inspect service settings, attached groups, the deployed `.env` if present, and custom startup commands for effective admin flags. Enter only yes/no/unknown facts in the launcher. [Render deployments](https://render.com/docs/deploys)

## Authorized live run

Enter only hostnames, database names, and yes/no/unknown flags. Enter the read-only username and password at the masked prompts. The launcher passes them by a UTF-8 stdin pipe, and the report suppresses connection strings, credentials, raw error text, and customer fields.

~~~powershell
Set-Location -LiteralPath 'F:\vrindavan-sarthi'

& {
    if ((Read-Host 'Type AUTHORIZED only after explicit approval for the production read') -cne 'AUTHORIZED') {
        throw 'Production authorization was not confirmed.'
    }

    function Read-VrsFact([string] $Prompt) {
        switch ((Read-Host "$Prompt [y/n/?]").Trim().ToLowerInvariant()) {
            'y' { return $true }
            'n' { return $false }
            '?' { return $null }
            default { throw 'Enter y, n, or ? for each Render fact.' }
        }
    }

    $vrsReadOnly = Read-VrsFact 'Atlas confirms the dedicated account has only read on this database'
    if ($vrsReadOnly -ne $true) {
        throw 'A verified read-only account is required.'
    }

    $vrsInput = @{
        authorized               = $true
        readOnlyAccountConfirmed = $true
        cluster                  = 'Cluster0'
        atlasHost                = (Read-Host 'Cluster0 Atlas SRV hostname only').Trim()
        atlasDatabase            = (Read-Host 'Atlas database independently confirmed as production').Trim()
        renderHost               = (Read-Host 'Effective Render MongoDB SRV hostname only').Trim()
        renderDatabase           = (Read-Host 'Effective Render MongoDB database').Trim()
        render                   = @{
            sourceAndApiStartVerified   = (Read-VrsFact 'Intended deploy source and API start command verified')
            noDatabaseChangingPredeploy = (Read-VrsFact 'No database-changing pre-deploy or custom startup command')
            workerAndCronExcluded       = (Read-VrsFact 'Workers and cron jobs are outside this rollout')
            readinessHealthCheckVerified = (Read-VrsFact 'Render health check is /api/readiness')
            seedAdminEnabled             = (Read-VrsFact 'Effective SEED_ADMIN trimmed value equals lowercase true')
            adminEmailPresent            = (Read-VrsFact 'Effective ADMIN_EMAIL is nonblank')
            adminPasswordPresent         = (Read-VrsFact 'Effective ADMIN_PASSWORD is nonblank')
            adminLegacyEmailPresent      = (Read-VrsFact 'Effective ADMIN_LEGACY_EMAIL is nonblank')
            adminForcePassword           = (Read-VrsFact 'Effective ADMIN_FORCE_PASSWORD trimmed value equals lowercase true')
            adminMigrateAnyAdmin         = (Read-VrsFact 'Effective ADMIN_MIGRATE_ANY_ADMIN trimmed value is true, 1, or yes ignoring case')
        }
    }

    $vrsPreviousEncoding = $OutputEncoding
    $vrsUser = $null
    $vrsPassword = $null
    try {
        $vrsUser = Read-Host 'Atlas read-only username' -AsSecureString
        $vrsPassword = Read-Host 'Atlas read-only password' -AsSecureString
        $vrsInput.username = [System.Net.NetworkCredential]::new('', $vrsUser).Password
        $vrsInput.password = [System.Net.NetworkCredential]::new('', $vrsPassword).Password
        $OutputEncoding = [System.Text.UTF8Encoding]::new($false)
        $vrsInput | ConvertTo-Json -Depth 4 -Compress | node .\backend\scripts\production-startup-preflight.cjs --live
    } finally {
        $vrsInput.Remove('username')
        $vrsInput.Remove('password')
        if ($null -ne $vrsUser) { $vrsUser.Dispose() }
        if ($null -ne $vrsPassword) { $vrsPassword.Dispose() }
        $OutputEncoding = $vrsPreviousEncoding
    }
}
$LASTEXITCODE
~~~

Use `?` when a flag cannot be verified. The seed credential presence flags are optional evidence when `SEED_ADMIN` is confirmed off. Atlas cannot verify the Render-only facts. The script rejects mismatched hostnames or databases before opening a client.

## What the report verifies

| Check | Evidence and startup consequence |
| --- | --- |
| Collection and index metadata | Compares declared collections, options, default `_id_`, index names, ordered keys, uniqueness, sparse, hidden, partial filter, collation, and TTL. Extra application collections and indexes are counted without printing unknown names or filter literals. System namespaces are counted separately because they are outside the application schema and database-scoped role. Missing collections can be created by Mongoose. Missing indexes or conflicting definitions can cause index creation attempts or startup index errors. Equivalent indexes under another name can cause a create-index conflict. [Collection metadata](https://www.mongodb.com/docs/manual/reference/command/listcollections/) · [Index metadata](https://www.mongodb.com/docs/manual/reference/command/listindexes/) · [Index name conflicts](https://www.mongodb.com/docs/manual/reference/command/createindexes/#index-names) |
| OAuth security indexes | Checks the named `users.google_subject_unique` index on `{googleId: 1}`, unique and sparse. Checks all seven OAuthTransaction indexes, including `stateHash` unique, `handoffCodeHash` unique sparse, the ordered `{client: 1, clientTransactionId: 1}` unique index with the exact `{clientTransactionId: {$type: 'string'}}` filter, and `cleanupAt` TTL `0`. It also checks the transaction expiry, status, and processing-lease lookup indexes. |
| Google identity duplicates | Returns counts of duplicate nonblank scalar-string subjects, affected and excess records, and present malformed values. Subject grouping uses binary collation and happens entirely in MongoDB. Neither identifiers nor individual records are returned in the cursor. The check flags present null, blank, array, or other non-string values that can affect the sparse unique index. |
| Default tours | Checks Govardhan Darshan, Mathura - Vrindavan Darshan, Gokul - Mahavan Tour, Barsana - Nandgaon Tour, and Braj 84 Kos Yatra by exact name with `partnerSubmitted: false`. The report distinguishes missing, single, and duplicate matches, and counts active/approved records. A matching inactive record still suppresses the seed. The code can insert each missing tour, even when admin seeding is disabled, and concurrent starts can race. |
| Settings | Checks for exactly one Settings document using a count capped at two. An empty collection can trigger a default insert on public `GET /api/settings`. An enabled admin seed with credentials can also create Settings and update site title, UPI display name, and contact fields. Use `/api/readiness` for the health check. |
| Admin seed | Reports only flags, credential presence and whether any admin-role record exists. Effective `SEED_ADMIN` must be confirmed off for PASS. When enabled with a nonblank email and password, the seed can create an admin, promote or change an existing user matched by configured email, migrate an existing admin, reset its password if forced, and create or update Settings. Exact account matching would require personal values and remains outside the count-only audit. |
| Other startup operations | The normal API validates production config, opens MongoDB, initializes declared models with automatic collection/index behavior, runs the explicit index hook, and then runs the seed routines when connected. It has no startup migration, index drop, or direct delete step. MongoDB TTL cleanup is independent of the application process. Newly created TTL indexes can make existing expired documents eligible for cleanup. A worker deploy can also bring up consumers and recurring jobs that modify booking, payment, channel, or notification state. Render-specific pre-deploy programs, commands and health checks require separate owner verification. [Mongoose 8 automatic index behavior](https://mongoosejs.com/docs/8.x/docs/guide.html) |

The script uses collection/index metadata, role inspection, bounded counts, and aggregations without output stages. Aggregations have time limits and disk spilling disabled. The checks are point-in-time reads. Concurrent application activity and server-side TTL maintenance can change the results after the run.

## Status and exit codes

| Verdict | Exit | Meaning |
| --- | --- | --- |
| PASS | 0 | Identity and read role verified, all declared requirements and counted data match, and owner-confirmed Render conditions rule out the identified startup write triggers for the API-only rollout. |
| FAIL | 1 | A confirmed discrepancy or write risk requires review. The report preserves any additional blocked checks. |
| BLOCKED | 2 | Authorization, target identity, connection, permissions, a read result, or owner evidence is incomplete. |

The JSON includes `startupEffects` for collection creation, index creation or conflicts, record inserts, record modifications, existing TTLs and external hooks. The current API loads 38 models at startup. The financial ledger model loads when request or job code first needs it. Its schema is checked with the other 38, and any creation risk appears under deferred effects. `NO_TRIGGER_FOUND` describes the observed snapshot and reviewed API startup. If required data or index definitions are missing, leave production unchanged and review the smallest startup correction in the stabilization report before scheduling a restart.

