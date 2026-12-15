!ifndef BUILD_UNINSTALLER
; The installer uses Windows' temp volume even when the app lives elsewhere.
; Warn before NSIS checks running processes or removes an existing installation.
; GetDiskFreeSpaceEx returns caller-available bytes, including filesystem quotas.
!define NAVOPATH_TEMP_MIN_BYTES 268435456 ; 256 MiB

!macro preInit
  Push $0
  Push $1
  Push $2
  System::Call 'kernel32::GetDiskFreeSpaceExW(w "$TEMP", *l .r0, p 0, p 0)i.r1'
  ${If} $1 != 0
    System::Int64Op $0 < ${NAVOPATH_TEMP_MIN_BYTES}
    Pop $2
    ${If} $2 != 0
      MessageBox MB_OK|MB_ICONEXCLAMATION "Windows 临时文件所在磁盘空间不足。请在此位置所在磁盘释放至少 256 MB 可用空间，再重新安装。$\r$\n$\r$\nNot enough space on the Windows temporary drive. Leave at least 256 MB free on this drive before trying again.$\r$\n$\r$\n$TEMP" /SD IDOK
      SetErrorLevel 112 ; ERROR_DISK_FULL
      Quit
    ${EndIf}
  ${EndIf}
  Pop $2
  Pop $1
  Pop $0
!macroend

; Keep the previous installed version for the first launch after an upgrade.
; This also works when the old app predates the post-update notice.
Var navoPreviousVersion

!macro customInit
  ReadRegStr $navoPreviousVersion SHELL_CONTEXT "${UNINSTALL_REGISTRY_KEY}" "DisplayVersion"
!macroend

!macro customInstall
  ${If} $navoPreviousVersion != ""
  ${AndIf} $navoPreviousVersion != "${VERSION}"
    ClearErrors
    FileOpen $0 "$INSTDIR\resources\navopath-upgraded-from" w
    ${IfNot} ${Errors}
      FileWrite $0 "$navoPreviousVersion|${VERSION}"
      FileClose $0
    ${EndIf}
    ClearErrors
  ${EndIf}
!macroend
!endif
