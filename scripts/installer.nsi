; Встановлювач Скайнета (його викликає scripts/build_release.py). Ставиться для поточного користувача,
; без прав адміністратора. Дані людини (%USERPROFILE%\Skynet) і ключі (core\.env) не чіпає.
Unicode true
!include "MUI2.nsh"

Name "Скайнет"
OutFile "${OUT}"
InstallDir "$LOCALAPPDATA\Programs\Skynet"
RequestExecutionLevel user
SetCompressor /SOLID lzma

!define UNINSTALL "Software\Microsoft\Windows\CurrentVersion\Uninstall\Skynet"
!define MUI_ICON "${STAGE}/Skynet.ico"
!define MUI_UNICON "${STAGE}/Skynet.ico"
!define MUI_FINISHPAGE_RUN "$INSTDIR\Skynet.exe"
!define MUI_FINISHPAGE_RUN_TEXT "Запустити Скайнет"

!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "Ukrainian"

Section
  ; оновлення поверх запущеної програми: вікно закривається, ядро завершується слідом за ним
  nsExec::Exec 'taskkill /im Skynet.exe /f'
  Sleep 1500
  ; старі файли програми прибираються, щоб не лишалися видалені модулі (core\.env лишається)
  RMDir /r "$INSTDIR\python"
  RMDir /r "$INSTDIR\core\skynet"
  RMDir /r "$INSTDIR\core\skynet_core"
  RMDir /r "$INSTDIR\core\desktop"
  SetOutPath "$INSTDIR"
  !ifdef NSIS_WIN32_MAKENSIS
  File /r "${STAGE}\*"
!else
  File /r "${STAGE}/*"
!endif

  ; хто вже користувався Скайнетом з репозиторію: перенести його ключі, щоб не вводити знову
  IfFileExists "$INSTDIR\core\.env" keys_done
  ClearErrors
  FileOpen $0 "$LOCALAPPDATA\Skynet\core-dir.txt" r
  IfErrors keys_done
  FileRead $0 $1
  FileClose $0
  ; прибрати кінець рядка
  trim:
    StrCpy $2 $1 1 -1
    StrCmp $2 "$\r" cut
    StrCmp $2 "$\n" cut
    StrCmp $2 " " cut trimmed
  cut:
    StrCpy $1 $1 -1
    Goto trim
  trimmed:
  IfFileExists "$1\.env" 0 keys_done
  CopyFiles /SILENT "$1\.env" "$INSTDIR\core\.env"
  keys_done:

  SetOutPath "$INSTDIR"
  CreateShortcut "$DESKTOP\Скайнет.lnk" "$INSTDIR\Skynet.exe" "" "$INSTDIR\Skynet.ico"
  CreateShortcut "$SMPROGRAMS\Скайнет.lnk" "$INSTDIR\Skynet.exe" "" "$INSTDIR\Skynet.ico"
  WriteUninstaller "$INSTDIR\Uninstall.exe"
  WriteRegStr HKCU "${UNINSTALL}" "DisplayName" "Скайнет"
  WriteRegStr HKCU "${UNINSTALL}" "DisplayIcon" "$INSTDIR\Skynet.ico"
  WriteRegStr HKCU "${UNINSTALL}" "Publisher" "SkyNet"
  WriteRegStr HKCU "${UNINSTALL}" "DisplayVersion" "${VERSION}"
  WriteRegStr HKCU "${UNINSTALL}" "UninstallString" '"$INSTDIR\Uninstall.exe"'
  ; тихе встановлення — це оновлення з самої програми: запустити її знову
  IfSilent 0 +2
  Exec '"$INSTDIR\Skynet.exe"'
SectionEnd

Section "Uninstall"
  nsExec::Exec 'taskkill /im Skynet.exe /f'
  Sleep 1500
  RMDir /r "$INSTDIR\python"
  RMDir /r "$INSTDIR\core\skynet"
  RMDir /r "$INSTDIR\core\skynet_core"
  RMDir /r "$INSTDIR\core\desktop"
  RMDir /r "$INSTDIR\core\extension"
  RMDir /r "$INSTDIR\core\plugins"
  Delete "$INSTDIR\core\*.json"
  Delete "$INSTDIR\core\*.toml"
  Delete "$INSTDIR\core\*.md"
  Delete "$INSTDIR\core\.env.example"
  RMDir "$INSTDIR\core"
  Delete "$INSTDIR\Skynet.exe"
  Delete "$INSTDIR\WebView2Loader.dll"
  Delete "$INSTDIR\Skynet.ico"
  Delete "$INSTDIR\Uninstall.exe"
  RMDir "$INSTDIR"
  Delete "$DESKTOP\Скайнет.lnk"
  Delete "$SMPROGRAMS\Скайнет.lnk"
  DeleteRegKey HKCU "${UNINSTALL}"
SectionEnd
