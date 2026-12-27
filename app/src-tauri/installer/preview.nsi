; A build to try out beside an installed release: its own folder, shortcuts and entry in the list of
; apps. `preview.txt` keeps its data in that folder and away from the startup and browser entries.
; Built by `node dev/preview.mjs`. It is not a release and never updates itself.
Unicode true
ManifestDPIAware true
RequestExecutionLevel user
SetCompressor /SOLID lzma
!include MUI2.nsh
!include LogicLib.nsh

!define TITLE "Presence Studio Preview"
!define KEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\${TITLE}"

Name "${TITLE}"
OutFile "${OUT}"
InstallDir "$LOCALAPPDATA\${TITLE}"
BrandingText "${LABEL}"
!define MUI_ICON "${ROOT}\app\src-tauri\icons\icon.ico"
!define MUI_UNICON "${ROOT}\app\src-tauri\icons\icon.ico"
!define MUI_WELCOMEPAGE_TITLE "${TITLE}"
!define MUI_WELCOMEPAGE_TEXT "This installs an unreleased build (${LABEL}) beside your Presence Studio.$\r$\n$\r$\nIt has its own folder and starts with no profiles. Your installed copy, its profiles and its settings stay as they are."
!define MUI_FINISHPAGE_RUN "$INSTDIR\presence-studio.exe"
!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "English"

; Ends only the copy in this folder.
!macro QUIT
  ${If} ${FileExists} "$INSTDIR\presence-engine.exe"
    nsExec::Exec '"$INSTDIR\presence-engine.exe" --quit'
    Pop $0
    Sleep 700
  ${EndIf}
!macroend

Section
  !insertmacro QUIT
  SetOutPath "$INSTDIR"
  ; The marker comes first, so no program here ever runs without it.
  File "/oname=preview.txt" "${MARKER}"
  File "${BIN}\presence-studio.exe"
  File "${BIN}\presence-engine.exe"
  File "${BIN}\presence-bridge.exe"
  File "${ROOT}\THIRD_PARTY_LICENSES.txt"
  File "${ROOT}\LICENSE-MIT"
  File "${ROOT}\LICENSE-APACHE"
  CreateShortcut "$SMPROGRAMS\${TITLE}.lnk" "$INSTDIR\presence-studio.exe"
  WriteUninstaller "$INSTDIR\uninstall.exe"
  WriteRegStr HKCU "${KEY}" "DisplayName" "${TITLE}"
  WriteRegStr HKCU "${KEY}" "DisplayVersion" "${LABEL}"
  WriteRegStr HKCU "${KEY}" "DisplayIcon" "$INSTDIR\presence-studio.exe"
  WriteRegStr HKCU "${KEY}" "UninstallString" '"$INSTDIR\uninstall.exe"'
  WriteRegStr HKCU "${KEY}" "QuietUninstallString" '"$INSTDIR\uninstall.exe" /S'
  WriteRegDWORD HKCU "${KEY}" "NoModify" 1
  WriteRegDWORD HKCU "${KEY}" "NoRepair" 1
SectionEnd

Section "Uninstall"
  !insertmacro QUIT
  Delete "$INSTDIR\presence-studio.exe"
  Delete "$INSTDIR\presence-engine.exe"
  Delete "$INSTDIR\presence-bridge.exe"
  Delete "$INSTDIR\THIRD_PARTY_LICENSES.txt"
  Delete "$INSTDIR\LICENSE-MIT"
  Delete "$INSTDIR\LICENSE-APACHE"
  Delete "$INSTDIR\preview.txt"
  Delete "$INSTDIR\uninstall.exe"
  Delete "$SMPROGRAMS\${TITLE}.lnk"
  DeleteRegKey HKCU "${KEY}"
  MessageBox MB_YESNO|MB_DEFBUTTON2 "Also delete the profiles and settings you made in this preview?" /SD IDNO IDNO keep
  RMDir /r "$INSTDIR\data"
keep:
  RMDir "$INSTDIR"
SectionEnd
