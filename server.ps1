param(
  [int]$Port = 8080,
  [string]$BindAddress = "127.0.0.1"
)

$ErrorActionPreference = "Stop"

$RootDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$PublicDir = Join-Path $RootDir "public"
$DataDir = Join-Path $RootDir "data"
$DbPath = Join-Path $DataDir "db.json"
$AuthPath = Join-Path $DataDir "auth.json"
$SessionsPath = Join-Path $DataDir "sessions.json"

if (-not (Test-Path $DataDir)) {
  New-Item -ItemType Directory -Force -Path $DataDir | Out-Null
}

#  =========================================================================
#    CRYPTOGRAPHY: PBKDF2-HMAC-SHA256 & SECURE SESSION TOKENS
#    ========================================================================= 
function New-RandomBytes([int]$Length) {
  $bytes = New-Object byte[] $Length
  $rng = [System.Security.Cryptography.RNGCryptoServiceProvider]::Create()
  try { $rng.GetBytes($bytes) } finally { $rng.Dispose() }
  return $bytes
}

function New-PasswordHash([string]$Password, [int]$Iterations = 100000) {
  $saltBytes = New-RandomBytes 16
  $pbkdf2 = New-Object System.Security.Cryptography.Rfc2898DeriveBytes(
    $Password, $saltBytes, $Iterations, [System.Security.Cryptography.HashAlgorithmName]::SHA256
  )
  try {
    $hashBytes = $pbkdf2.GetBytes(32)
  } finally {
    $pbkdf2.Dispose()
  }
  return @{
    salt = [Convert]::ToBase64String($saltBytes)
    hash = [Convert]::ToBase64String($hashBytes)
    iterations = $Iterations
    algo = "PBKDF2-SHA256"
  }
}

function Test-PasswordHash([string]$Password, $StoredRecord) {
  if ([string]::IsNullOrEmpty($Password) -or $null -eq $StoredRecord) { return $false }
  if ([string]::IsNullOrEmpty($StoredRecord.salt) -or [string]::IsNullOrEmpty($StoredRecord.hash)) { return $false }
  try {
    $saltBytes = [Convert]::FromBase64String($StoredRecord.salt)
    $expected = [Convert]::FromBase64String($StoredRecord.hash)
    $iters = if ($StoredRecord.iterations) { [int]$StoredRecord.iterations } else { 100000 }
    $pbkdf2 = New-Object System.Security.Cryptography.Rfc2898DeriveBytes(
      $Password, $saltBytes, $iters, [System.Security.Cryptography.HashAlgorithmName]::SHA256
    )
    try {
      $actual = $pbkdf2.GetBytes($expected.Length)
    } finally {
      $pbkdf2.Dispose()
    }
    if ($actual.Length -ne $expected.Length) { return $false }
    $diff = 0
    for ($i = 0; $i -lt $actual.Length; $i++) {
      $diff = $diff -bor ($actual[$i] -bxor $expected[$i])
    }
    return ($diff -eq 0)
  } catch {
    return $false
  }
}

function New-SessionToken {
  $bytes = New-RandomBytes 32
  return ([BitConverter]::ToString($bytes) -replace "-", "").ToLowerInvariant()
}

function Make-Initials([string]$Name) {
  $clean = ($Name -replace '^(Dr\.|Prof\.|Mr\.|Ms\.|Mrs\.)\s*', '').Trim()
  if ([string]::IsNullOrWhiteSpace($clean)) { return "AD" }
  $parts = $clean -split '\s+'
  $a = if ($parts.Length -ge 1 -and $parts[0].Length -ge 1) { $parts[0].Substring(0, 1) } else { "U" }
  $b = if ($parts.Length -ge 2 -and $parts[1].Length -ge 1) { $parts[1].Substring(0, 1) } elseif ($parts[0].Length -ge 2) { $parts[0].Substring(1, 1) } else { "" }
  return ($a + $b).ToUpperInvariant()
}

#  =========================================================================
#    DATABASE & AUTH PERSISTENCE
#    ========================================================================= 
function Get-DefaultDb {
  return @{
    revision = 1
    updatedAt = (Get-Date).ToUniversalTime().ToString("o")
    emergencyAlert = $null
    settings = @{
      collegeName = "MAHENDRA ENGINEERING COLLEGE"
      shortName = "MAHENDRA ONE"
      collegeCode = ""
      domain = ""
      address = ""
      logoDataUrl = "/assets/mahendra-one-logo.jpg"
      adminProfile = @{
        name = "Naveen Kumar"
        designation = "Administrator"
        email = ""
        initials = "NK"
      }
      autoTranscripts = $true
      scanAndSolveEnabled = $true
      aiEngineVersion = "v4.2"
      lastCloudSync = ""
      departments = @()
      programs = @()
    }
    students = @()
    teachers = @()
    liveClasses = @()
    materials = @()
    assignments = @()
    notices = @()
    events = @()
    timetable = @()
    timetableImage = $null
    chatMessages = @()
    activityLog = @()
  }
}

function Save-JsonFile([string]$FilePath, $Obj) {
  $json = $Obj | ConvertTo-Json -Depth 20
  [System.IO.File]::WriteAllText($FilePath, $json, [System.Text.UTF8Encoding]::new($false))
}

function Load-Db {
  if (-not (Test-Path $DbPath)) {
    $db = Get-DefaultDb
    Save-JsonFile $DbPath $db
    return $db
  }
  $raw = [System.IO.File]::ReadAllText($DbPath, [System.Text.Encoding]::UTF8)
  return ($raw | ConvertFrom-Json)
}

function Load-AuthStore {
  if (-not (Test-Path $AuthPath)) {
    $initialAdminHash = New-PasswordHash "Naveen@2008"
    $auth = @{
      admin = @{
        name = "Naveen Kumar"
        username = "Naveen Kumar"
        designation = "Administrator"
        salt = $initialAdminHash.salt
        hash = $initialAdminHash.hash
        iterations = $initialAdminHash.iterations
        algo = $initialAdminHash.algo
        mustChangePassword = $true
        updatedAt = (Get-Date).ToUniversalTime().ToString("o")
      }
      studentCredentials = @{}
    }
    Save-JsonFile $AuthPath $auth
    return (Load-AuthStore)
  }
  $raw = [System.IO.File]::ReadAllText($AuthPath, [System.Text.Encoding]::UTF8)
  $parsed = $raw | ConvertFrom-Json
  $adminMap = @{
    name = "Naveen Kumar"
    username = "Naveen Kumar"
    designation = "Administrator"
    salt = ""
    hash = ""
    iterations = 100000
    algo = "PBKDF2-SHA256"
    mustChangePassword = $true
    updatedAt = (Get-Date).ToUniversalTime().ToString("o")
  }
  if ($null -ne $parsed.admin) {
    foreach ($p in $parsed.admin.PSObject.Properties) {
      $adminMap[$p.Name] = $p.Value
    }
  }
  # Convert studentCredentials to Hashtable for easy key assignment
  $credMap = @{}
  if ($null -ne $parsed.studentCredentials) {
    foreach ($p in $parsed.studentCredentials.PSObject.Properties) {
      $credMap[$p.Name] = $p.Value
    }
  }
  return @{
    admin = $adminMap
    studentCredentials = $credMap
  }
}

function Load-Sessions {
  $map = @{}
  if (Test-Path $SessionsPath) {
    try {
      $raw = [System.IO.File]::ReadAllText($SessionsPath, [System.Text.Encoding]::UTF8)
      $parsed = $raw | ConvertFrom-Json
      $now = (Get-Date).ToUniversalTime()
      foreach ($p in $parsed.PSObject.Properties) {
        $exp = [DateTime]::Parse($p.Value.expiresAt).ToUniversalTime()
        if ($exp -gt $now) {
          $map[$p.Name] = $p.Value
        }
      }
    } catch {}
  }
  return $map
}

function Save-Sessions {
  Save-JsonFile $SessionsPath $script:Sessions
}

function New-Session([string]$Role, [string]$UserId, [string]$Name) {
  $token = New-SessionToken
  $session = @{
    token = $token
    role = $Role
    userId = $UserId
    name = $Name
    createdAt = (Get-Date).ToUniversalTime().ToString("o")
    expiresAt = (Get-Date).ToUniversalTime().AddHours(24).ToString("o")
  }
  $script:Sessions[$token] = $session
  Save-Sessions
  return $session
}

function Get-RequestSession($Headers) {
  $token = $null
  if ($Headers.ContainsKey("x-auth-token")) {
    $token = $Headers["x-auth-token"]
  } elseif ($Headers.ContainsKey("authorization")) {
    $authHdr = $Headers["authorization"]
    if ($authHdr -match "^Bearer\s+(.+)$") { $token = $Matches[1].Trim() }
  }
  if ([string]::IsNullOrWhiteSpace($token)) { return $null }
  if (-not $script:Sessions.ContainsKey($token)) { return $null }
  $sess = $script:Sessions[$token]
  try {
    $exp = [DateTime]::Parse($sess.expiresAt).ToUniversalTime()
    if ($exp -le (Get-Date).ToUniversalTime()) {
      $script:Sessions.Remove($token)
      Save-Sessions
      return $null
    }
  } catch { return $null }
  return $sess
}

function Sanitize-DbForClient($DbObj, $Session) {
  # Deep clone so in-memory $script:Db is never mutated
  $clone = ($DbObj | ConvertTo-Json -Depth 20 -Compress) | ConvertFrom-Json
  $role = if ($null -ne $Session) { [string]$Session.role } else { "" }
  $uid = if ($null -ne $Session) { [string]$Session.userId } else { "" }

  # Strip private/internal collections
  foreach ($priv in @("pushSubscriptions", "aiChatThreads", "aiConversations", "aiUsageLogs", "aiQuizAttempts", "academicAuditLogs", "academicReports", "academicImportHistory", "notificationLogs", "inAppNotifications", "notificationReads", "sentDeadlineReminders", "personalReminders", "smsLogs")) {
    if ($clone.PSObject.Properties[$priv]) {
      $clone.PSObject.Properties.Remove($priv)
    }
  }

  # Ensure NO password, _newPassword, or _phoneOtp ever leaves the backend
  if ($null -ne $clone.students) {
    $safeStudents = @()
    foreach ($stu in @($clone.students)) {
      if ($null -eq $stu) { continue }
      if ($stu.PSObject.Properties["password"]) { $stu.PSObject.Properties.Remove("password") }
      if ($stu.PSObject.Properties["_newPassword"]) { $stu.PSObject.Properties.Remove("_newPassword") }
      if ($stu.PSObject.Properties["_phoneOtp"]) { $stu.PSObject.Properties.Remove("_phoneOtp") }
      if ($role -eq "student" -and [string]$stu.id -ne $uid) { continue }
      $safeStudents += $stu
    }
    $clone.students = $safeStudents
  }

  if ($role -eq "student") {
    if ($clone.PSObject.Properties["activityLog"]) {
      $clone.PSObject.Properties.Remove("activityLog")
    }
  }

  return $clone
}

$script:EnvCache = $null
function Get-EnvValue([string]$Key) {
  $procVal = [Environment]::GetEnvironmentVariable($Key)
  if (-not [string]::IsNullOrWhiteSpace($procVal)) { return $procVal.Trim() }
  if ($null -eq $script:EnvCache) {
    $script:EnvCache = @{}
    $envFile = Join-Path $RootDir ".env"
    if (Test-Path $envFile) {
      foreach ($line in (Get-Content $envFile -ErrorAction SilentlyContinue)) {
        if ($line -match '^\s*([A-Za-z0-9_]+)\s*=\s*(.*)$') {
          $val = $Matches[2].Trim().Trim('"').Trim("'")
          $script:EnvCache[$Matches[1]] = $val
        }
      }
    }
  }
  if ($script:EnvCache.ContainsKey($Key)) { return [string]$script:EnvCache[$Key] }
  return ""
}

$script:Heartbeats = @{}

function Repair-And-Migrate {
  $dbChanged = $false
  $authChanged = $false

  # 1. Migrate any plaintext student passwords into hashed auth.json
  if ($null -ne $script:Db.students) {
    foreach ($stu in @($script:Db.students)) {
      if ($null -eq $stu) { continue }
      $hasPwdProp = $stu.PSObject.Properties["password"]
      if ($hasPwdProp -and -not [string]::IsNullOrEmpty([string]$stu.password)) {
        if (-not $script:Auth.studentCredentials.ContainsKey($stu.id)) {
          $script:Auth.studentCredentials[$stu.id] = New-PasswordHash ([string]$stu.password)
          $authChanged = $true
        }
        $stu.PSObject.Properties.Remove("password")
        $dbChanged = $true
      }
    }
  }

  # 2. Repair any timetable slots missing an id
  if ($null -ne $script:Db.timetable) {
    $idx = 1
    foreach ($slot in @($script:Db.timetable)) {
      if ($null -eq $slot) { continue }
      $curId = if ($slot.PSObject.Properties["id"]) { [string]$slot.id } else { "" }
      if ([string]::IsNullOrWhiteSpace($curId)) {
        $newId = "tt-migrated-$idx-$([DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds())"
        $slot | Add-Member -NotePropertyName "id" -NotePropertyValue $newId -Force
        $dbChanged = $true
      }
      $idx++
    }
  }

  # 3. Ensure adminProfile displays Naveen Kumar if still generic default
  if ($null -ne $script:Db.settings -and $null -ne $script:Db.settings.adminProfile) {
    if ($script:Db.settings.adminProfile.name -eq "Administrator") {
      $script:Db.settings.adminProfile.name = $script:Auth.admin.name
      $script:Db.settings.adminProfile.initials = Make-Initials $script:Auth.admin.name
      $dbChanged = $true
    }
  }

  if ($authChanged) { Save-JsonFile $AuthPath $script:Auth }
  if ($dbChanged) {
    $script:Db.revision = ([int]$script:Db.revision) + 1
    $script:Db.updatedAt = (Get-Date).ToUniversalTime().ToString("o")
    Save-JsonFile $DbPath $script:Db
  }
}

$script:Db = Load-Db
$script:Auth = Load-AuthStore
$script:Sessions = Load-Sessions
Repair-And-Migrate

#  =========================================================================
#    STUDENT SEARCH & IDENTIFIER MATCHING
#    ========================================================================= 
function Normalize-SearchText([string]$Str) {
  if ([string]::IsNullOrWhiteSpace($Str)) { return "" }
  return ($Str -replace '\s+', ' ').Trim().ToLowerInvariant()
}

function Normalize-Phone([string]$Str) {
  if ([string]::IsNullOrWhiteSpace($Str)) { return "" }
  return ($Str -replace '[^0-9]', '')
}

function Find-StudentByIdentifier([string]$Identifier) {
  if ([string]::IsNullOrWhiteSpace($Identifier)) {
    return @{ Match = $null; Multiple = $false; Matches = @() }
  }
  $identTrim = $Identifier.Trim()
  $cleanIdent = Normalize-SearchText $Identifier
  $digitsIdent = Normalize-Phone $Identifier

  $students = @($script:Db.students | Where-Object { $null -ne $_ })

  # 1. RegNo match (case-insensitive)
  foreach ($s in $students) {
    if (([string]$s.regNo).Trim().Equals($identTrim, [System.StringComparison]::OrdinalIgnoreCase)) {
      return @{ Match = $s; Multiple = $false; Matches = @($s) }
    }
  }

  # 2. Email match (case-insensitive)
  foreach ($s in $students) {
    if (([string]$s.email).Trim().Equals($identTrim, [System.StringComparison]::OrdinalIgnoreCase)) {
      return @{ Match = $s; Multiple = $false; Matches = @($s) }
    }
  }

  # 3. Phone match (min 7 digits)
  if ($digitsIdent.Length -ge 7) {
    $phoneMatches = @()
    foreach ($s in $students) {
      $sPhone = Normalize-Phone ([string]$s.phone)
      if ($sPhone.Length -ge 7 -and ($sPhone -eq $digitsIdent -or $sPhone.EndsWith($digitsIdent) -or $digitsIdent.EndsWith($sPhone))) {
        $phoneMatches += $s
      }
    }
    if ($phoneMatches.Count -eq 1) {
      return @{ Match = $phoneMatches[0]; Multiple = $false; Matches = $phoneMatches }
    }
    if ($phoneMatches.Count -gt 1) {
      return @{ Match = $null; Multiple = $true; Matches = $phoneMatches }
    }
  }

  # 4. Name match (whitespace-normalized)
  $nameMatches = @()
  foreach ($s in $students) {
    $normName = Normalize-SearchText ([string]$s.name)
    if ($normName -eq $cleanIdent) {
      $nameMatches += $s
    }
  }
  if ($nameMatches.Count -eq 1) {
    return @{ Match = $nameMatches[0]; Multiple = $false; Matches = $nameMatches }
  }
  if ($nameMatches.Count -gt 1) {
    return @{ Match = $null; Multiple = $true; Matches = $nameMatches }
  }

  return @{ Match = $null; Multiple = $false; Matches = @() }
}

function Find-DuplicateStudent([string]$RegNo, [string]$Email, [string]$Phone) {
  $targetReg = $RegNo.Trim()
  $targetEmail = $Email.Trim()
  $targetPhone = Normalize-Phone $Phone

  $students = @($script:Db.students | Where-Object { $null -ne $_ })
  foreach ($s in $students) {
    if (-not [string]::IsNullOrWhiteSpace($targetReg) -and ([string]$s.regNo).Trim().Equals($targetReg, [System.StringComparison]::OrdinalIgnoreCase)) {
      return @{ Duplicate = $true; Message = "A student with that register number already exists" }
    }
    if (-not [string]::IsNullOrWhiteSpace($targetEmail) -and ([string]$s.email).Trim().Equals($targetEmail, [System.StringComparison]::OrdinalIgnoreCase)) {
      return @{ Duplicate = $true; Message = "A student with that email already exists" }
    }
    if ($targetPhone.Length -ge 7) {
      $sPhone = Normalize-Phone ([string]$s.phone)
      if ($sPhone.Length -ge 7 -and $sPhone -eq $targetPhone) {
        return @{ Duplicate = $true; Message = "A student with that phone number already exists" }
      }
    }
  }
  return @{ Duplicate = $false; Message = "" }
}

#  =========================================================================
#    HTTP SERVER UTILITIES
#    ========================================================================= 
function Get-MimeType([string]$Path) {
  switch ([System.IO.Path]::GetExtension($Path).ToLowerInvariant()) {
    ".html" { return "text/html; charset=utf-8" }
    ".css"  { return "text/css; charset=utf-8" }
    ".js"   { return "application/javascript; charset=utf-8" }
    ".json" { return "application/json; charset=utf-8" }
    ".svg"  { return "image/svg+xml" }
    ".png"  { return "image/png" }
    ".jpg"  { return "image/jpeg" }
    ".ico"  { return "image/x-icon" }
    default { return "application/octet-stream" }
  }
}

function Write-HttpResponse {
  param(
    [System.IO.Stream]$Stream,
    [int]$StatusCode = 200,
    [string]$StatusText = "OK",
    [string]$ContentType = "application/json; charset=utf-8",
    [byte[]]$BodyBytes = @()
  )
  $headerStr = "HTTP/1.1 $StatusCode $StatusText`r`n" +
               "Content-Type: $ContentType`r`n" +
               "Content-Length: $($BodyBytes.Length)`r`n" +
               "X-Content-Type-Options: nosniff`r`n" +
               "X-Frame-Options: DENY`r`n" +
               "Referrer-Policy: strict-origin-when-cross-origin`r`n" +
               "Access-Control-Allow-Origin: *`r`n" +
               "Access-Control-Allow-Methods: GET, POST, PUT, PATCH, DELETE, OPTIONS`r`n" +
               "Access-Control-Allow-Headers: Content-Type, X-Auth-Token, Authorization`r`n" +
               "Cache-Control: no-store, no-cache, must-revalidate, max-age=0`r`n" +
               "Pragma: no-cache`r`n" +
               "Expires: 0`r`n" +
               "Connection: close`r`n`r`n"
  $headerBytes = [System.Text.Encoding]::ASCII.GetBytes($headerStr)
  $Stream.Write($headerBytes, 0, $headerBytes.Length)
  if ($BodyBytes.Length -gt 0) {
    $Stream.Write($BodyBytes, 0, $BodyBytes.Length)
  }
  $Stream.Flush()
}

function Send-Json($Stream, $Obj, [int]$Status = 200, [string]$Text = "OK") {
  $json = $Obj | ConvertTo-Json -Depth 20 -Compress
  $bytes = [System.Text.Encoding]::UTF8.GetBytes($json)
  Write-HttpResponse -Stream $Stream -StatusCode $Status -StatusText $Text -ContentType "application/json; charset=utf-8" -BodyBytes $bytes
}

function Read-HttpRequest([System.IO.Stream]$Stream) {
  $ms = New-Object System.IO.MemoryStream
  $buf = New-Object byte[] 4096
  $headerEnd = -1
  $rawBytes = [byte[]]@()

  while ($true) {
    $read = $Stream.Read($buf, 0, $buf.Length)
    if ($read -le 0) { break }
    $ms.Write($buf, 0, $read)
    $rawBytes = $ms.ToArray()
    for ($i = [Math]::Max(0, $rawBytes.Length - $read - 3); $i -le $rawBytes.Length - 4; $i++) {
      if ($rawBytes[$i] -eq 13 -and $rawBytes[$i+1] -eq 10 -and $rawBytes[$i+2] -eq 13 -and $rawBytes[$i+3] -eq 10) {
        $headerEnd = $i + 4
        break
      }
    }
    if ($headerEnd -ge 0) { break }
    if ($rawBytes.Length -gt 1048576) { break }
  }

  if ($headerEnd -lt 0) { return $null }

  $headerText = [System.Text.Encoding]::ASCII.GetString($rawBytes, 0, $headerEnd)
  $lines = $headerText -split "`r`n"
  $reqLine = $lines[0] -split " "
  if ($reqLine.Length -lt 2) { return $null }

  $method = $reqLine[0].ToUpperInvariant()
  $rawUrl = $reqLine[1]
  $path = ($rawUrl -split "\?")[0]
  $contentLength = 0
  $headers = @{}
  foreach ($line in $lines[1..($lines.Length - 1)]) {
    if ($line -match "^([^:]+):\s*(.*)$") {
      $k = $Matches[1].Trim().ToLowerInvariant()
      $v = $Matches[2].Trim()
      $headers[$k] = $v
      if ($k -eq "content-length") {
        $contentLength = [int]$v
      }
    }
  }

  $bodyStream = New-Object System.IO.MemoryStream
  $already = $rawBytes.Length - $headerEnd
  if ($already -gt 0 -and $contentLength -gt 0) {
    $bodyStream.Write($rawBytes, $headerEnd, [Math]::Min($already, $contentLength))
  }
  if ($contentLength -gt 0) { $Stream.ReadTimeout = 30000 }
  while ($bodyStream.Length -lt $contentLength) {
    $need = [Math]::Min($buf.Length, $contentLength - $bodyStream.Length)
    $r = $Stream.Read($buf, 0, $need)
    if ($r -le 0) { break }
    $bodyStream.Write($buf, 0, $r)
  }

  $bodyStr = ""
  if ($bodyStream.Length -gt 0) {
    $bodyStr = [System.Text.Encoding]::UTF8.GetString($bodyStream.ToArray())
  }

  return @{
    Method = $method
    Path = $path
    Headers = $headers
    Body = $bodyStr
  }
}

function Add-ActivityLog([string]$Text) {
  if ([string]::IsNullOrWhiteSpace($Text)) { return }
  $entry = [PSCustomObject]@{
    id = "act-$([DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds())"
    time = (Get-Date).ToUniversalTime().ToString("o")
    text = $Text
  }
  $existing = @($script:Db.activityLog)
  $script:Db.activityLog = @($entry) + @($existing | Select-Object -First 29)
}

function Bump-And-SaveDb {
  $script:Db.revision = ([int]$script:Db.revision) + 1
  $script:Db.updatedAt = (Get-Date).ToUniversalTime().ToString("o")
  Save-JsonFile $DbPath $script:Db
}

function Parse-JsonBody([string]$RawBody) {
  if ([string]::IsNullOrWhiteSpace($RawBody)) { return $null }
  try {
    return ($RawBody | ConvertFrom-Json)
  } catch {
    return $null
  }
}

$ip = [System.Net.IPAddress]::Parse($BindAddress)
$listener = New-Object System.Net.Sockets.TcpListener($ip, $Port)
$listener.Start()

$listenerV6 = $null
if ($BindAddress -eq "127.0.0.1") {
  try {
    $listenerV6 = New-Object System.Net.Sockets.TcpListener([System.Net.IPAddress]::IPv6Loopback, $Port)
    $listenerV6.Start()
  } catch {
    $listenerV6 = $null
  }
}

Write-Host ""
Write-Host "==========================================================" -ForegroundColor Magenta
Write-Host "  MAHENDRA ONE - SECURE REAL-TIME SERVER ONLINE" -ForegroundColor Cyan
Write-Host "  URL:  http://localhost:$Port/" -ForegroundColor Green
Write-Host "  DB:   $DbPath" -ForegroundColor Gray
Write-Host "  AUTH: PBKDF2-SHA256 Protected (v2.0-secure)" -ForegroundColor Yellow
Write-Host "  Press Ctrl+C to stop the server." -ForegroundColor DarkGray
Write-Host "==========================================================" -ForegroundColor Magenta
Write-Host ""

try {
  while ($true) {
    $client = $null
    if ($listener.Pending()) {
      $client = $listener.AcceptTcpClient()
    } elseif ($null -ne $listenerV6 -and $listenerV6.Pending()) {
      $client = $listenerV6.AcceptTcpClient()
    } else {
      [System.Threading.Thread]::Sleep(5)
      continue
    }
    $client.ReceiveTimeout = 2000
    $client.SendTimeout = 15000
    try {
      # Drop idle browser speculative preconnect sockets quickly
      if (-not $client.Client.Poll(300000, [System.Net.Sockets.SelectMode]::SelectRead)) {
        continue
      }
      $stream = $client.GetStream()
      try {
        $req = Read-HttpRequest $stream
      } catch {
        $req = $null
      }
      if ($null -eq $req) { continue }

      $method = $req.Method
      $path = $req.Path
      $headers = $req.Headers

      if ($method -eq "OPTIONS") {
        Write-HttpResponse -Stream $stream -StatusCode 204 -StatusText "No Content" -BodyBytes ([byte[]]@())
        continue
      }

      if ($path -eq "/api/health") {
        Send-Json $stream @{
          ok = $true
          authEnabled = $true
          serverVersion = "2.0-secure"
          revision = $script:Db.revision
          serverTime = (Get-Date).ToUniversalTime().ToString("o")
        }
        continue
      }

      if ($path -eq "/api/version" -and $method -eq "GET") {
        Send-Json $stream @{
          revision = $script:Db.revision
          updatedAt = $script:Db.updatedAt
          authEnabled = $true
          serverVersion = "2.0-secure"
        }
        continue
      }

      #  ---------------- AUTHENTICATION ROUTES ---------------- 
      if ($path -eq "/api/config" -and $method -eq "GET") {
        $sbUrl = Get-EnvValue "SUPABASE_URL"
        $sbAnon = Get-EnvValue "SUPABASE_KEY"
        if ([string]::IsNullOrWhiteSpace($sbAnon)) { $sbAnon = Get-EnvValue "SUPABASE_PUBLISHABLE_KEY" }
        $s = $script:Db.settings
        Send-Json $stream @{
          ok = $true
          supabaseUrl = $sbUrl
          supabaseAnonKey = $sbAnon
          realtimeEnabled = (-not [string]::IsNullOrWhiteSpace($sbUrl) -and -not [string]::IsNullOrWhiteSpace($sbAnon))
          vapidPublicKey = ""
          pushEnabled = $false
          collegeName = if ($s -and $s.collegeName) { [string]$s.collegeName } else { "MAHENDRA ENGINEERING COLLEGE" }
          shortName = if ($s -and $s.shortName) { [string]$s.shortName } else { "MAHENDRA ONE" }
          domain = if ($s -and $s.domain) { [string]$s.domain } else { "" }
          departments = if ($s -and $s.departments) { @($s.departments) } else { @() }
          programs = if ($s -and $s.programs) { @($s.programs) } else { @() }
        }
        continue
      }

      if ($path -eq "/api/supabase/status") {
        if ($method -ne "GET") {
          Send-Json $stream @{ ok = $false; error = "Method Not Allowed" } 405 "Method Not Allowed"
          continue
        }
        $sess = Get-RequestSession $headers
        if ($null -eq $sess) {
          Send-Json $stream @{ ok = $false; error = "Authentication required" } 401 "Unauthorized"
          continue
        }
        if ($sess.role -ne "admin") {
          Send-Json $stream @{ ok = $false; error = "Administrator authentication required" } 403 "Forbidden"
          continue
        }
        $sbUrl = Get-EnvValue "SUPABASE_URL"
        $sbAnon = Get-EnvValue "SUPABASE_KEY"
        if ([string]::IsNullOrWhiteSpace($sbAnon)) { $sbAnon = Get-EnvValue "SUPABASE_PUBLISHABLE_KEY" }
        $sbSvc = Get-EnvValue "SUPABASE_SERVICE_KEY"
        if ([string]::IsNullOrWhiteSpace($sbSvc)) { $sbSvc = Get-EnvValue "SUPABASE_SECRET_KEY" }
        $connected = $false
        $sbError = $null
        $storageMode = "local-files"
        $activeKey = if (-not [string]::IsNullOrWhiteSpace($sbSvc)) { $sbSvc } elseif (-not [string]::IsNullOrWhiteSpace($sbAnon)) { $sbAnon } else { "" }
        if (-not [string]::IsNullOrWhiteSpace($sbUrl) -and -not [string]::IsNullOrWhiteSpace($activeKey)) {
          try {
            $pingUrl = $sbUrl.TrimEnd("/") + "/rest/v1/app_state?select=id,revision&id=eq.singleton"
            $null = Invoke-RestMethod -Uri $pingUrl -Method Get -Headers @{ apikey = $activeKey; Authorization = "Bearer $activeKey" } -TimeoutSec 4
            $connected = $true
            $storageMode = "supabase-postgresql"
          } catch {
            $sbError = $_.Exception.Message
          }
        }
        Send-Json $stream @{
          ok = $true
          supabase = @{
            connected = $connected
            error = $sbError
            url = if (-not [string]::IsNullOrWhiteSpace($sbUrl)) { $sbUrl } else { $null }
            serviceKeyConfigured = (-not [string]::IsNullOrWhiteSpace($sbSvc))
            anonKeyConfigured = (-not [string]::IsNullOrWhiteSpace($sbAnon))
            activeKeyType = if (-not [string]::IsNullOrWhiteSpace($sbSvc)) { "service_role" } elseif (-not [string]::IsNullOrWhiteSpace($sbAnon)) { "anon" } else { "none" }
          }
          storageMode = $storageMode
          dbRevision = $script:Db.revision
        }
        continue
      }

      if ($path -eq "/api/auth/forgot-password" -and $method -eq "POST") {
        $body = Parse-JsonBody $req.Body
        $ident = if ($null -ne $body -and $body.PSObject.Properties["identifier"]) { ([string]$body.identifier).Trim() } else { "" }
        $reqRole = if ($null -ne $body -and $body.PSObject.Properties["role"]) { ([string]$body.role).Trim().ToLowerInvariant() } else { "student" }
        if ([string]::IsNullOrWhiteSpace($ident)) {
          Send-Json $stream @{ ok = $false; error = "Please enter your Register Number, Email, or Name." } 400 "Bad Request"
          continue
        }
        if ($reqRole -eq "admin") {
          Send-Json $stream @{
            ok = $true
            emailConfigured = $false
            message = "Administrator password recovery requires server access. Run a password reset via College Settings while signed in, or reset data/auth.json on the host machine."
          }
          continue
        }
        $identLower = $ident.ToLowerInvariant()
        $matched = $null
        foreach ($stu in @($script:Db.students)) {
          if ($null -eq $stu) { continue }
          if (([string]$stu.regNo).Trim().ToLowerInvariant() -eq $identLower -or ([string]$stu.email).Trim().ToLowerInvariant() -eq $identLower -or ([string]$stu.name).Trim().ToLowerInvariant() -eq $identLower) {
            $matched = $stu
            break
          }
        }
        if ($null -ne $matched) {
          $entry = @{
            id = "act-pwd-" + ([DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds())
            text = "Password reset requested for student $($matched.name) ($($matched.regNo))"
            time = (Get-Date).ToString("hh:mm tt")
          }
          $script:Db.activityLog = @($entry) + @($script:Db.activityLog | Select-Object -First 49)
          Bump-And-SaveDb
        }
        Send-Json $stream @{
          ok = $true
          emailConfigured = $false
          requestLogged = ($null -ne $matched)
          message = "If an account matches '$ident', a password reset request has been logged for your Administrator. Please contact your Department/Admin office to issue a temporary password."
        }
        continue
      }

      if ($path -eq "/api/auth/me" -and $method -eq "GET") {
        $sess = Get-RequestSession $headers
        if ($null -eq $sess) {
          Send-Json $stream @{ authenticated = $false } 401 "Unauthorized"
          continue
        }
        $mustChange = ($sess.role -eq "admin" -and [bool]$script:Auth.admin.mustChangePassword)
        Send-Json $stream @{
          authenticated = $true
          role = $sess.role
          userId = $sess.userId
          name = $sess.name
          mustChangePassword = $mustChange
        }
        continue
      }

      if ($path -eq "/api/auth/logout" -and $method -eq "POST") {
        $sess = Get-RequestSession $headers
        if ($null -ne $sess -and $script:Sessions.ContainsKey($sess.token)) {
          $script:Sessions.Remove($sess.token)
          Save-Sessions
        }
        Send-Json $stream @{ ok = $true }
        continue
      }

      if ($path -eq "/api/auth/admin/login" -and $method -eq "POST") {
        $body = Parse-JsonBody $req.Body
        if ($null -eq $body) {
          Send-Json $stream @{ ok = $false; error = "Invalid login request payload" } 400 "Bad Request"
          continue
        }
        $inName = (([string]$body.name) -replace '\s+', ' ').Trim()
        $inPwd = [string]$body.password
        if ([string]::IsNullOrWhiteSpace($inName)) {
          Send-Json $stream @{ ok = $false; error = "Please enter the administrator name" } 400 "Bad Request"
          continue
        }
        if ([string]::IsNullOrEmpty($inPwd)) {
          Send-Json $stream @{ ok = $false; error = "Please enter your password" } 400 "Bad Request"
          continue
        }
        $admin = $script:Auth.admin
        $adminEmail = ""
        if ($null -ne $script:Db.settings -and $null -ne $script:Db.settings.adminProfile -and $null -ne $script:Db.settings.adminProfile.email) {
          $adminEmail = ([string]$script:Db.settings.adminProfile.email).Trim()
        }
        $normAdminName = (([string]$admin.name) -replace '\s+', ' ').Trim()
        $normAdminUser = (([string]$admin.username) -replace '\s+', ' ').Trim()
        $nameMatches = ($inName.Equals($normAdminName, [System.StringComparison]::OrdinalIgnoreCase)) -or
                       ($inName.Equals($normAdminUser, [System.StringComparison]::OrdinalIgnoreCase)) -or
                       (-not [string]::IsNullOrWhiteSpace($adminEmail) -and $inName.Equals($adminEmail, [System.StringComparison]::OrdinalIgnoreCase))
        $pwdValid = Test-PasswordHash $inPwd $admin
        if (-not ($nameMatches -and $pwdValid)) {
          Send-Json $stream @{ ok = $false; error = "Invalid administrator name or password" } 401 "Unauthorized"
          continue
        }
        $sess = New-Session "admin" "admin-primary" $admin.name
        Add-ActivityLog "Administrator $($admin.name) signed in"
        Bump-And-SaveDb
        Send-Json $stream @{
          ok = $true
          token = $sess.token
          role = "admin"
          admin = @{
            name = $admin.name
            designation = $admin.designation
            mustChangePassword = [bool]$admin.mustChangePassword
          }
        }
        continue
      }

      if ($path -eq "/api/auth/admin/change-password" -and $method -eq "POST") {
        $sess = Get-RequestSession $headers
        if ($null -eq $sess -or $sess.role -ne "admin") {
          Send-Json $stream @{ ok = $false; error = "Administrator authentication required" } 403 "Forbidden"
          continue
        }
        $body = $req.Body | ConvertFrom-Json
        $curPwd = [string]$body.currentPassword
        $newPwd = [string]$body.newPassword
        if ([string]::IsNullOrEmpty($curPwd) -or [string]::IsNullOrEmpty($newPwd)) {
          Send-Json $stream @{ ok = $false; error = "Current password and new password are required" } 400 "Bad Request"
          continue
        }
        if ($newPwd.Length -lt 8) {
          Send-Json $stream @{ ok = $false; error = "New admin password must be at least 8 characters" } 400 "Bad Request"
          continue
        }
        if (-not (Test-PasswordHash $curPwd $script:Auth.admin)) {
          Send-Json $stream @{ ok = $false; error = "Current password is incorrect" } 401 "Unauthorized"
          continue
        }
        $newHash = New-PasswordHash $newPwd
        $script:Auth.admin.salt = $newHash.salt
        $script:Auth.admin.hash = $newHash.hash
        $script:Auth.admin.iterations = $newHash.iterations
        $script:Auth.admin.mustChangePassword = $false
        $script:Auth.admin.updatedAt = (Get-Date).ToUniversalTime().ToString("o")
        Save-JsonFile $AuthPath $script:Auth
        Add-ActivityLog "Administrator password changed securely"
        Bump-And-SaveDb
        Send-Json $stream @{ ok = $true; mustChangePassword = $false }
        continue
      }

      if ($path -eq "/api/auth/student/login" -and $method -eq "POST") {
        $body = Parse-JsonBody $req.Body
        if ($null -eq $body) {
          Send-Json $stream @{ ok = $false; error = "Invalid login request payload" } 400 "Bad Request"
          continue
        }
        $ident = (([string]$body.identifier) -replace '\s+', ' ').Trim()
        $pwd = [string]$body.password
        if ([string]::IsNullOrWhiteSpace($ident)) {
          Send-Json $stream @{ ok = $false; error = "Please enter your register number, email, or name" } 400 "Bad Request"
          continue
        }
        if ([string]::IsNullOrEmpty($pwd)) {
          Send-Json $stream @{ ok = $false; error = "Please enter your password" } 400 "Bad Request"
          continue
        }
        $searchRes = Find-StudentByIdentifier $ident
        if ($searchRes.Multiple) {
          Send-Json $stream @{ ok = $false; error = "Multiple students share that name. Please sign in using your register number or email." } 400 "Bad Request"
          continue
        }
        $match = $searchRes.Match
        if ($null -eq $match) {
          Send-Json $stream @{ ok = $false; error = "Student account not found" } 401 "Unauthorized"
          continue
        }
        if ($match.status -eq "Deactivated") {
          Send-Json $stream @{ ok = $false; error = "This student account is deactivated. Contact administration." } 403 "Forbidden"
          continue
        }
        $storedCred = $script:Auth.studentCredentials[$match.id]
        if ($null -eq $storedCred) {
          Send-Json $stream @{ ok = $false; error = "No password is set for this account. Please ask your administrator to set a password." } 401 "Unauthorized"
          continue
        }
        if (-not (Test-PasswordHash $pwd $storedCred)) {
          Send-Json $stream @{ ok = $false; error = "Incorrect Password" } 401 "Unauthorized"
          continue
        }
        $match | Add-Member -NotePropertyName "hasLoggedIn" -NotePropertyValue $true -Force
        $match | Add-Member -NotePropertyName "lastLoginAt" -NotePropertyValue ((Get-Date).ToUniversalTime().ToString("o")) -Force
        $match | Add-Member -NotePropertyName "status" -NotePropertyValue "Active" -Force
        if ($match.PSObject.Properties["password"]) { $match.PSObject.Properties.Remove("password") }
        if ($match.PSObject.Properties["_newPassword"]) { $match.PSObject.Properties.Remove("_newPassword") }
        Add-ActivityLog "Student $($match.name) signed in"
        Bump-And-SaveDb
        $sess = New-Session "student" $match.id $match.name
        Send-Json $stream @{
          ok = $true
          token = $sess.token
          role = "student"
          student = $match
        }
        continue
      }

      if ($path -eq "/api/auth/student/register" -and $method -eq "POST") {
        $body = $req.Body | ConvertFrom-Json
        $name = ([string]$body.name).Trim()
        $email = ([string]$body.email).Trim()
        $phone = if ($body.phone) { ([string]$body.phone).Trim() } else { "" }
        $regNo = ([string]$body.regNo).Trim().ToUpperInvariant()
        $pwd = [string]$body.password
        if ([string]::IsNullOrWhiteSpace($name) -or [string]::IsNullOrWhiteSpace($email) -or [string]::IsNullOrWhiteSpace($regNo)) {
          Send-Json $stream @{ ok = $false; error = "Name, email, and register number are required" } 400 "Bad Request"
          continue
        }
        if ([string]::IsNullOrEmpty($pwd) -or $pwd.Length -lt 6) {
          Send-Json $stream @{ ok = $false; error = "Password must be at least 6 characters" } 400 "Bad Request"
          continue
        }
        $dupCheck = Find-DuplicateStudent $regNo $email $phone
        if ($dupCheck.Duplicate) {
          Send-Json $stream @{ ok = $false; error = $dupCheck.Message } 409 "Conflict"
          continue
        }
        $stuId = "stu-$([DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds())"
        $nowIso = (Get-Date).ToUniversalTime().ToString("o")
        $newStu = [PSCustomObject]@{
          id = $stuId
          name = $name
          initials = Make-Initials $name
          email = $email
          phone = $phone
          regNo = $regNo
          department = ([string]$body.department).Trim()
          program = ([string]$body.program).Trim()
          year = if ($body.year) { [string]$body.year } else { "Year 1" }
          section = if ($body.section) { ([string]$body.section).Trim() } else { "Sec A" }
          semester = "Semester 1"
          cgpa = "-"
          attendance = 0
          aiScore = "-"
          creditsCleared = "-"
          status = "Active"
          hasLoggedIn = $true
          lastLoginAt = $nowIso
          aiProvisioned = $true
          avatarDataUrl = ""
        }
        $script:Auth.studentCredentials[$stuId] = New-PasswordHash $pwd
        Save-JsonFile $AuthPath $script:Auth
        $script:Db.students = @($newStu) + @($script:Db.students)
        Add-ActivityLog "Registered student $name ($regNo)"
        Bump-And-SaveDb
        $sess = New-Session "student" $stuId $name
        Send-Json $stream @{ ok = $true; token = $sess.token; role = "student"; student = $newStu }
        continue
      }

      if ($path -eq "/api/auth/student/change-password" -and $method -eq "POST") {
        $sess = Get-RequestSession $headers
        if ($null -eq $sess) {
          Send-Json $stream @{ ok = $false; error = "Authentication required" } 401 "Unauthorized"
          continue
        }
        $body = $req.Body | ConvertFrom-Json
        $targetId = if ($sess.role -eq "admin" -and $body.studentId) { [string]$body.studentId } else { [string]$sess.userId }
        $newPwd = [string]$body.newPassword
        if ([string]::IsNullOrEmpty($newPwd) -or $newPwd.Length -lt 6) {
          Send-Json $stream @{ ok = $false; error = "New password must be at least 6 characters" } 400 "Bad Request"
          continue
        }
        if ($sess.role -ne "admin") {
          $curPwd = [string]$body.currentPassword
          if ([string]::IsNullOrEmpty($curPwd)) {
            Send-Json $stream @{ ok = $false; error = "Please enter your current password" } 400 "Bad Request"
            continue
          }
          $stored = $script:Auth.studentCredentials[$targetId]
          if ($null -eq $stored -or -not (Test-PasswordHash $curPwd $stored)) {
            Send-Json $stream @{ ok = $false; error = "Current password is incorrect" } 401 "Unauthorized"
            continue
          }
        }
        $script:Auth.studentCredentials[$targetId] = New-PasswordHash $newPwd
        Save-JsonFile $AuthPath $script:Auth
        Send-Json $stream @{ ok = $true }
        continue
      }

      #  ---------------- DATA & PROTECTED ROUTES ---------------- 
      if ($path -eq "/api/state" -and $method -eq "GET") {
        $sess = Get-RequestSession $headers
        if ($null -eq $sess) {
          Send-Json $stream @{ ok = $false; error = "Authentication required" } 401 "Unauthorized"
          continue
        }
        $safe = Sanitize-DbForClient $script:Db $sess
        Send-Json $stream $safe
        continue
      }

      if ($path -eq "/api/heartbeat" -and $method -eq "POST") {
        $sess = Get-RequestSession $headers
        if ($null -eq $sess) {
          Send-Json $stream @{ ok = $false; error = "Authentication required" } 401 "Unauthorized"
          continue
        }
        if ($sess.role -ne "student") {
          Send-Json $stream @{ ok = $false; error = "Heartbeat is for students only" } 400 "Bad Request"
          continue
        }
        $nowMs = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
        foreach ($k in @($script:Heartbeats.Keys)) {
          if (($nowMs - $script:Heartbeats[$k].lastSeenMs) -gt 90000) {
            $script:Heartbeats.Remove($k)
          }
        }
        $script:Heartbeats[[string]$sess.userId] = @{ name = [string]$sess.name; lastSeenMs = $nowMs; lastSeen = (Get-Date).ToUniversalTime().ToString("o") }
        Send-Json $stream @{ ok = $true; studentId = $sess.userId; lastSeen = $script:Heartbeats[[string]$sess.userId].lastSeen }
        continue
      }

      if ($path -eq "/api/online-students" -and $method -eq "GET") {
        $sess = Get-RequestSession $headers
        if ($null -eq $sess) {
          Send-Json $stream @{ ok = $false; error = "Authentication required" } 401 "Unauthorized"
          continue
        }
        $nowMs = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
        $online = @()
        foreach ($k in @($script:Heartbeats.Keys)) {
          $hb = $script:Heartbeats[$k]
          if (($nowMs - $hb.lastSeenMs) -le 90000) {
            $online += @{ studentId = $k; name = $hb.name; lastSeen = $hb.lastSeen }
          } else {
            $script:Heartbeats.Remove($k)
          }
        }
        Send-Json $stream @{ ok = $true; online = $online; count = $online.Count; serverTime = (Get-Date).ToUniversalTime().ToString("o") }
        continue
      }

      if ($path -eq "/api/ai/status" -and $method -eq "GET") {
        $sess = Get-RequestSession $headers
        if ($null -eq $sess) {
          Send-Json $stream @{ ok = $false; error = "Authentication required" } 401 "Unauthorized"
          continue
        }
        $gemKey = Get-EnvValue "GEMINI_API_KEY"
        $gemConfigured = -not [string]::IsNullOrWhiteSpace($gemKey)
        $roleTools = @(
          @{ id = "study-assistant"; name = "AI Study Assistant"; desc = "Ask any academic question"; icon = "school"; category = "student"; roles = @("student", "teacher", "admin") },
          @{ id = "doubt-solver"; name = "Step-by-Step Doubt Solver"; desc = "Solve math, coding & engineering doubts"; icon = "psychology"; category = "student"; roles = @("student", "teacher", "admin") },
          @{ id = "exam-prep"; name = "Exam Prep & Quiz Generator"; desc = "Practice MCQs & 2-mark/16-mark questions"; icon = "quiz"; category = "student"; roles = @("student", "teacher", "admin") },
          @{ id = "lesson-planner"; name = "Lesson & Lecture Planner"; desc = "Generate structured unit plans"; icon = "menu_book"; category = "teacher"; roles = @("teacher", "admin") },
          @{ id = "campus-insights"; name = "Campus Analytics Insights"; desc = "Analyze attendance & exam trends"; icon = "analytics"; category = "admin"; roles = @("admin") }
        ) | Where-Object { $_.roles -contains $sess.role }
        $myThreads = @($script:Db.aiChatThreads | Where-Object { $_ -and [string]$_.userId -eq [string]$sess.userId } | Select-Object -First 30)
        $myConvs = @($script:Db.aiConversations | Where-Object { $_ -and [string]$_.userId -eq [string]$sess.userId } | Select-Object -First 25)
        Send-Json $stream @{
          ok = $true
          geminiConfigured = $gemConfigured
          geminiHealthy = $gemConfigured
          geminiModel = "gemini-2.5-flash"
          geminiStatusReason = if ($gemConfigured) { "Ready" } else { "GEMINI_API_KEY not configured in environment" }
          role = $sess.role
          usedToday = 0
          dailyLimit = if ($sess.role -eq "admin") { 200 } else { 40 }
          tools = @($roleTools)
          conversations = $myConvs
          threads = $myThreads
          quizAttempts = @()
        }
        continue
      }

      if ($path -eq "/api/academic/overview" -and $method -eq "GET") {
        $sess = Get-RequestSession $headers
        if ($null -eq $sess) {
          Send-Json $stream @{ ok = $false; error = "Authentication required" } 401 "Unauthorized"
          continue
        }
        if ($sess.role -ne "admin" -and $sess.role -ne "teacher") {
          Send-Json $stream @{ ok = $false; error = "Administrator or Staff authentication required." } 403 "Forbidden"
          continue
        }
        $studentsList = @($script:Db.students | Where-Object { $_ -ne $null })
        $assignmentsList = @($script:Db.assignments | Where-Object { $_ -ne $null })
        $attRecords = @($script:Db.attendanceRecords | Where-Object { $_ -ne $null })
        $marksList = @($script:Db.examMarks | Where-Object { $_ -ne $null })
        $completedAsg = @($assignmentsList | Where-Object { $_.status -eq "Completed" -or $_.status -eq "Submitted" }).Count
        $totalAsg = $assignmentsList.Count
        $asgRate = if ($totalAsg -gt 0) { [Math]::Round(($completedAsg / $totalAsg) * 100) } else { 0 }

        $stuSummaries = @()
        $attSum = 0
        $perfSum = 0
        $perfCount = 0
        $supportCount = 0
        $buckets = @{ "90-100%" = 0; "75-89%" = 0; "60-74%" = 0; "Below 60%" = 0; "No Marks" = 0 }

        foreach ($stu in $studentsList) {
          $stuAtt = @($attRecords | Where-Object { [string]$_.studentId -eq [string]$stu.id })
          $attPct = if ($stuAtt.Count -gt 0) {
            $pres = @($stuAtt | Where-Object { $_.status -eq "PRESENT" }).Count
            [Math]::Round(($pres / $stuAtt.Count) * 100)
          } elseif ($stu.PSObject.Properties["attendance"] -and $null -ne $stu.attendance) {
            [int]$stu.attendance
          } else { 0 }
          $attSum += $attPct

          $stuMarks = @($marksList | Where-Object { [string]$_.studentId -eq [string]$stu.id })
          $perfPct = $null
          if ($stuMarks.Count -gt 0) {
            $obt = ($stuMarks | Measure-Object -Property marksObtained -Sum).Sum
            $max = ($stuMarks | Measure-Object -Property maxMarks -Sum).Sum
            if ($max -gt 0) { $perfPct = [Math]::Round(($obt / $max) * 100) }
          }
          if ($null -ne $perfPct) {
            $perfSum += $perfPct
            $perfCount++
            if ($perfPct -ge 90) { $buckets["90-100%"]++ }
            elseif ($perfPct -ge 75) { $buckets["75-89%"]++ }
            elseif ($perfPct -ge 60) { $buckets["60-74%"]++ }
            else { $buckets["Below 60%"]++ }
          } else {
            $buckets["No Marks"]++
          }
          if ($attPct -lt 75 -or ($null -ne $perfPct -and $perfPct -lt 60)) { $supportCount++ }
          $stuSummaries += @{
            id = $stu.id
            name = $stu.name
            regNo = $stu.regNo
            department = $stu.department
            section = if ($stu.PSObject.Properties["section"]) { $stu.section } else { "" }
            attendancePercentage = $attPct
            overallPerformance = $perfPct
            internalAvg = $perfPct
          }
        }

        $totalStu = $studentsList.Count
        $avgAtt = if ($totalStu -gt 0) { [Math]::Round($attSum / $totalStu) } else { 0 }
        $avgPerf = if ($perfCount -gt 0) { [Math]::Round($perfSum / $perfCount) } else { 0 }

        $deptStats = @{}
        foreach ($item in $stuSummaries) {
          $dName = if ([string]::IsNullOrWhiteSpace([string]$item.department)) { "General" } else { [string]$item.department }
          if (-not $deptStats.ContainsKey($dName)) {
            $deptStats[$dName] = @{ sum = 0; count = 0 }
          }
          $deptStats[$dName].sum += [int]$item.attendancePercentage
          $deptStats[$dName].count += 1
        }
        $classComp = @()
        foreach ($dKey in $deptStats.Keys) {
          $ds = $deptStats[$dKey]
          $dAvg = if ($ds.count -gt 0) { [Math]::Round($ds.sum / $ds.count) } else { 0 }
          $classComp += @{ className = $dKey; avgAttendance = $dAvg }
        }

        Send-Json $stream @{
          ok = $true
          role = $sess.role
          minAttendanceWarning = 75
          kpis = @{
            totalStudents = $totalStu
            avgAttendance = $avgAtt
            overallPerformance = $avgPerf
            avgInternalMarks = $avgPerf
            assignmentCompletionRate = $asgRate
            studentsRequiringSupport = $supportCount
          }
          charts = @{
            subjectAverages = @()
            classComparison = $classComp
            performanceBuckets = $buckets
            examTrends = @()
            assignmentStats = @{ completed = $completedAsg; total = $totalAsg; pending = ($totalAsg - $completedAsg) }
          }
          students = $stuSummaries
          auditLogs = @()
          classReports = @()
          importHistory = @()
        }
        continue
      }

      if ($path -eq "/api/academic/me" -and $method -eq "GET") {
        $sess = Get-RequestSession $headers
        if ($null -eq $sess) {
          Send-Json $stream @{ ok = $false; error = "Authentication required" } 401 "Unauthorized"
          continue
        }
        if ($sess.role -ne "student") {
          Send-Json $stream @{ ok = $false; error = "Student authentication required." } 403 "Forbidden"
          continue
        }
        $stu = $script:Db.students | Where-Object { $_ -and [string]$_.id -eq [string]$sess.userId } | Select-Object -First 1
        if ($null -eq $stu) {
          Send-Json $stream @{ ok = $false; error = "Authenticated student record not found." } 404 "Not Found"
          continue
        }
        $attRecords = @($script:Db.attendanceRecords | Where-Object { $_ -and [string]$_.studentId -eq [string]$stu.id })
        $presDays = @($attRecords | Where-Object { $_.status -eq "PRESENT" }).Count
        $absDays = @($attRecords | Where-Object { $_.status -eq "ABSENT" }).Count
        $workDays = $attRecords.Count
        $attPct = if ($workDays -gt 0) { [Math]::Round(($presDays / $workDays) * 100) } elseif ($stu.PSObject.Properties["attendance"] -and $null -ne $stu.attendance) { [int]$stu.attendance } else { 0 }
        $asgList = @($script:Db.assignments | Where-Object { $_ -ne $null })
        $asgDone = @($asgList | Where-Object { $_.status -eq "Completed" -or $_.status -eq "Submitted" }).Count
        $todayStr = (Get-Date).ToString("yyyy-MM-dd")
        $todayRec = $attRecords | Where-Object { $_.date -eq $todayStr } | Select-Object -First 1
        Send-Json $stream @{
          ok = $true
          profile = @{
            student = @{ id = $stu.id; name = $stu.name; regNo = $stu.regNo; department = $stu.department; section = if ($stu.PSObject.Properties["section"]) { $stu.section } else { "" } }
            attendancePercentage = $attPct
            presentDays = $presDays
            absentDays = $absDays
            workingDays = $workDays
            lowAttendanceWarning = ($workDays -gt 0 -and $attPct -lt 75)
            minAttendanceWarning = 75
            overallPerformance = $null
            totalMarksObtained = 0
            totalMaxMarks = 0
            assignmentStats = @{ completed = $asgDone; total = $asgList.Count }
            categoryBreakdown = @{}
            todayAttendance = @{ date = $todayStr; status = if ($null -ne $todayRec) { $todayRec.status } else { "NOT_YET_MARKED" } }
            subjectMarks = @()
            examComparison = @()
            attendanceHistory = $attRecords
            marksHistory = @()
          }
        }
        continue
      }

      if ($path -eq "/api/state" -and ($method -eq "PUT" -or $method -eq "POST")) {
        $sess = Get-RequestSession $headers
        if ($null -eq $sess -or $sess.role -ne "admin") {
          Send-Json $stream @{ ok = $false; error = "Administrator authentication required" } 403 "Forbidden"
          continue
        }
        if ([string]::IsNullOrWhiteSpace($req.Body)) {
          Send-Json $stream @{ error = "Empty payload" } 400 "Bad Request"
          continue
        }
        $incoming = $req.Body | ConvertFrom-Json

        # Extract and hash any _newPassword supplied by Admin for students
        $authUpdated = $false
        if ($null -ne $incoming.students) {
          foreach ($stu in @($incoming.students)) {
            if ($null -eq $stu) { continue }
            if ($stu.PSObject.Properties["_newPassword"] -and -not [string]::IsNullOrEmpty([string]$stu._newPassword)) {
              $script:Auth.studentCredentials[$stu.id] = New-PasswordHash ([string]$stu._newPassword)
              $authUpdated = $true
              $stu.PSObject.Properties.Remove("_newPassword")
            }
            if ($stu.PSObject.Properties["password"]) {
              $stu.PSObject.Properties.Remove("password")
            }
          }
        }
        # Sync admin profile display name to auth store if changed
        if ($null -ne $incoming.settings -and $null -ne $incoming.settings.adminProfile -and -not [string]::IsNullOrWhiteSpace([string]$incoming.settings.adminProfile.name)) {
          $newAdminName = ([string]$incoming.settings.adminProfile.name).Trim()
          if ($script:Auth.admin.name -ne $newAdminName) {
            $script:Auth.admin.name = $newAdminName
            $script:Auth.admin.designation = ([string]$incoming.settings.adminProfile.designation).Trim()
            $authUpdated = $true
          }
        }
        if ($authUpdated) { Save-JsonFile $AuthPath $script:Auth }

        # Ensure every timetable entry has a non-empty id
        if ($null -ne $incoming.timetable) {
          $idx = 1
          foreach ($slot in @($incoming.timetable)) {
            if ($null -eq $slot) { continue }
            $curId = if ($slot.PSObject.Properties["id"]) { [string]$slot.id } else { "" }
            if ([string]::IsNullOrWhiteSpace($curId)) {
              $slot | Add-Member -NotePropertyName "id" -NotePropertyValue "tt-$idx-$([DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds())" -Force
            }
            $idx++
          }
        }

        $nextRev = ([int]$script:Db.revision) + 1
        $incoming | Add-Member -NotePropertyName "revision" -NotePropertyValue $nextRev -Force
        $incoming | Add-Member -NotePropertyName "updatedAt" -NotePropertyValue ((Get-Date).ToUniversalTime().ToString("o")) -Force
        $script:Db = $incoming
        Save-JsonFile $DbPath $script:Db
        Send-Json $stream @{ ok = $true; revision = $script:Db.revision; updatedAt = $script:Db.updatedAt }
        continue
      }

      if ($path -eq "/api/student/action" -and $method -eq "POST") {
        $sess = Get-RequestSession $headers
        if ($null -eq $sess) {
          Send-Json $stream @{ ok = $false; error = "Authentication required" } 401 "Unauthorized"
          continue
        }
        $body = $req.Body | ConvertFrom-Json
        $action = [string]$body.action

        if ($action -eq "updateAvatar") {
          $targetId = if ($sess.role -eq "admin" -and $body.studentId) { [string]$body.studentId } else { [string]$sess.userId }
          foreach ($s in @($script:Db.students)) {
            if ($s.id -eq $targetId) {
              $s | Add-Member -NotePropertyName "avatarDataUrl" -NotePropertyValue ([string]$body.avatarDataUrl) -Force
              break
            }
          }
          Bump-And-SaveDb
          Send-Json $stream @{ ok = $true; revision = $script:Db.revision }
          continue
        }

        if ($action -eq "submitAssignment") {
          foreach ($a in @($script:Db.assignments)) {
            if ($a.id -eq [string]$body.assignmentId) {
              $a.status = "Graded"
              $a.dueLabel = "Submitted"
              $a.submissionFile = [string]$body.fileName
              $a.score = [int]$body.score
              $a.feedback = [string]$body.feedback
              Add-ActivityLog "$($sess.name) submitted $($a.title)"
              break
            }
          }
          Bump-And-SaveDb
          Send-Json $stream @{ ok = $true; revision = $script:Db.revision }
          continue
        }

        if ($action -eq "postLiveQA") {
          foreach ($c in @($script:Db.liveClasses)) {
            if ($c.id -eq [string]$body.classId) {
              $qaItem = [PSCustomObject]@{
                id = "qa-$([DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds())"
                author = $sess.name
                regNo = [string]$body.regNo
                text = ([string]$body.text).Trim()
                time = (Get-Date).ToString("hh:mm tt")
              }
              $c.qa = @($c.qa) + @($qaItem)
              break
            }
          }
          Bump-And-SaveDb
          Send-Json $stream @{ ok = $true; revision = $script:Db.revision }
          continue
        }

        if ($action -eq "appendChatMessage") {
          $msg = $body.message
          $script:Db.chatMessages = @($script:Db.chatMessages) + @($msg)
          Bump-And-SaveDb
          Send-Json $stream @{ ok = $true; revision = $script:Db.revision }
          continue
        }

        if ($action -eq "clearChat") {
          $script:Db.chatMessages = @()
          Bump-And-SaveDb
          Send-Json $stream @{ ok = $true; revision = $script:Db.revision }
          continue
        }

        Send-Json $stream @{ ok = $false; error = "Unknown student action" } 400 "Bad Request"
        continue
      }

      #  ---------------- UNKNOWN API GUARD ---------------- 
      if ($path.StartsWith("/api/", [System.StringComparison]::OrdinalIgnoreCase)) {
        Send-Json $stream @{ ok = $false; error = "API endpoint not found: $method $path" } 404 "Not Found"
        continue
      }

      #  ---------------- STATIC FILE SERVING ---------------- 
      $relPath = [System.Uri]::UnescapeDataString($path.TrimStart("/"))
      if ([string]::IsNullOrWhiteSpace($relPath)) { $relPath = "index.html" }
      $relPath = $relPath -replace "/", "\"
      $fullPath = [System.IO.Path]::GetFullPath((Join-Path $PublicDir $relPath))
      $publicFull = [System.IO.Path]::GetFullPath($PublicDir)

      if (-not $fullPath.StartsWith($publicFull, [System.StringComparison]::OrdinalIgnoreCase)) {
        Send-Json $stream @{ error = "Forbidden" } 403 "Forbidden"
        continue
      }

      if (Test-Path $fullPath -PathType Leaf) {
        $bytes = [System.IO.File]::ReadAllBytes($fullPath)
        $mime = Get-MimeType $fullPath
        Write-HttpResponse -Stream $stream -StatusCode 200 -StatusText "OK" -ContentType $mime -BodyBytes $bytes
      } else {
        $indexFile = Join-Path $PublicDir "index.html"
        $bytes = [System.IO.File]::ReadAllBytes($indexFile)
        Write-HttpResponse -Stream $stream -StatusCode 200 -StatusText "OK" -ContentType "text/html; charset=utf-8" -BodyBytes $bytes
      }
    } catch {
      try { Send-Json $stream @{ ok = $false; error = $_.Exception.Message } 500 "Internal Server Error" } catch {}
    } finally {
      try { $client.Close() } catch {}
    }
  }
} finally {
  try { $listener.Stop() } catch {}
  if ($null -ne $listenerV6) { try { $listenerV6.Stop() } catch {} }
}
