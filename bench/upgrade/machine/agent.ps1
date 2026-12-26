# Runs scripts that appear in the shared folder. Only for the throwaway test machine.
param([string]$Kind)
$box = "\\host.lan\Data\$Kind"
# The host writes behind the back of the file server, so nothing may be remembered.
if ($Kind -eq 'admin') { Set-SmbClientConfiguration -DirectoryCacheLifetime 0 -FileInfoCacheLifetime 0 -FileNotFoundCacheLifetime 0 -EnableLeasing $false -Force -ErrorAction SilentlyContinue }
while ($true) {
  Get-ChildItem "$box\*.ps1" -ErrorAction SilentlyContinue | Sort-Object Name | ForEach-Object {
    $name = $_.BaseName
    $local = "C:\OEM\$Kind-$name.ps1"
    Move-Item $_.FullName $local -Force
    # Into files and not through a pipe, which programs that go on in the background would keep open.
    $p = Start-Process powershell.exe -ArgumentList "-NoProfile -ExecutionPolicy Bypass -File $local" -PassThru -WindowStyle Hidden -RedirectStandardOutput "C:\OEM\$Kind-$name.txt" -RedirectStandardError "C:\OEM\$Kind-$name.err"
    $null = $p.Handle
    $p.WaitForExit()
    $code = $p.ExitCode
    Get-Content "C:\OEM\$Kind-$name.err" | Add-Content "C:\OEM\$Kind-$name.txt"
    Copy-Item "C:\OEM\$Kind-$name.txt" "$box\$name.txt" -Force
    Set-Content "$box\$name.done" $code
  }
  Start-Sleep -Milliseconds 700
}
