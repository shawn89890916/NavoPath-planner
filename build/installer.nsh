!ifndef BUILD_UNINSTALLER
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
