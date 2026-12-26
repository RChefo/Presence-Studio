; The engine and the bridge run without a window, so the installer's own check does not find them.
; `--quit` ends the engine cleanly and saves. Whatever is left after that is ended by the same
; routine that the installer uses for the main program.

!macro END_BACKGROUND_PROGRAMS
  !insertmacro CheckIfAppIsRunning "$INSTDIR\presence-engine.exe" "${PRODUCTNAME}"
  !insertmacro CheckIfAppIsRunning "$INSTDIR\presence-bridge.exe" "${PRODUCTNAME}"
!macroend

; Installed or removed by hand: an update that still works, or was interrupted before, must not replace
; that later.
!macro FORGET_UPDATE
  ${If} $UpdateMode <> 1
    nsExec::Exec '"$SYSDIR\taskkill.exe" /F /T /IM presence-updater.exe /IM presence-updater-2.exe'
    Pop $0
    Delete "$LOCALAPPDATA\${BUNDLEID}\update\plan.json"
    DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\RunOnce" "${PRODUCTNAME} update"
  ${EndIf}
!macroend

!macro NSIS_HOOK_PREINSTALL
  !insertmacro FORGET_UPDATE
  ${If} ${FileExists} "$INSTDIR\presence-engine.exe"
    nsExec::Exec '"$INSTDIR\presence-engine.exe" --quit'
    Pop $0
  ${EndIf}
  !insertmacro END_BACKGROUND_PROGRAMS
!macroend

!macro NSIS_HOOK_PREUNINSTALL
  !insertmacro FORGET_UPDATE
  ${If} $UpdateMode <> 1
    ; Also removes the startup entry and what browsers were told, if the user had switched them on.
    nsExec::Exec '"$INSTDIR\presence-engine.exe" --remove'
  ${Else}
    nsExec::Exec '"$INSTDIR\presence-engine.exe" --quit'
  ${EndIf}
  Pop $0
  !insertmacro END_BACKGROUND_PROGRAMS
!macroend
