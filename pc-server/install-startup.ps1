# Puts "SlowVerb PC" in the Windows startup folder (starts minimized at each login), then starts it now.
# To undo: delete "SlowVerb PC.lnk" from shell:startup (Win+R → shell:startup).
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
$cmd = Join-Path $here 'SlowVerb PC.cmd'
$startup = [Environment]::GetFolderPath('Startup')
$lnk = Join-Path $startup 'SlowVerb PC.lnk'

$shell = New-Object -ComObject WScript.Shell
$s = $shell.CreateShortcut($lnk)
$s.TargetPath = $cmd
$s.WorkingDirectory = $here
$s.WindowStyle = 7          # minimized
$s.Description = 'SlowVerb PC - telecharge les liens pour l app SlowVerb'
$s.Save()
Write-Host "Raccourci cree : $lnk"

$running = Get-NetTCPConnection -LocalPort 47800 -State Listen -ErrorAction SilentlyContinue
if ($running) {
  Write-Host 'SlowVerb PC tourne deja.'
} else {
  Start-Process -FilePath $lnk
  Write-Host 'SlowVerb PC demarre (fenetre reduite dans la barre des taches).'
}
