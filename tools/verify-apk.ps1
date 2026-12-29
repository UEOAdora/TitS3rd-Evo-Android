#requires -Version 7.4
param([string]$Apk="$PSScriptRoot\..\build\Brook.apk")
$ErrorActionPreference='Stop'
$zip=[IO.Compression.ZipFile]::OpenRead((Resolve-Path -LiteralPath $Apk).Path)
try {
 $actual=foreach($e in $zip.Entries){
  if($e.FullName.StartsWith('META-INF/')){continue}
  $s=$e.Open()
  try{[Convert]::ToHexString([Security.Cryptography.SHA256]::HashData($s))+'  '+$e.FullName}
  finally{$s.Dispose()}
 }
} finally {$zip.Dispose()}
$diff=Compare-Object -CaseSensitive (Get-Content "$PSScriptRoot/brook.sha256") $actual
if($diff){$diff | Format-Table -AutoSize; throw 'Brook 0.7 demo payload mismatch'}
Write-Output "Brook 0.7 verified ($($actual.Count) entries, excluding META-INF)"
