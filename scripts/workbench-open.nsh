; Advertise application-owned extensions in Open With. Leave the user's chosen defaults in place.
!macro LingyuanType EXT LABEL
  WriteRegStr HKCU "Software\Classes\Lingyuan.Workbench.${EXT}" "" "${LABEL}"
  WriteRegStr HKCU "Software\Classes\Lingyuan.Workbench.${EXT}\DefaultIcon" "" '"$INSTDIR\${APP_EXECUTABLE_FILENAME}",0'
  WriteRegStr HKCU "Software\Classes\Lingyuan.Workbench.${EXT}\shell\open\command" "" '"$INSTDIR\${APP_EXECUTABLE_FILENAME}" -- "%1"'
  WriteRegStr HKCU "Software\Classes\.${EXT}\OpenWithProgids" "Lingyuan.Workbench.${EXT}" ""
!macroend

!macro LingyuanRemoveType EXT
  ReadRegStr $R1 HKCU "Software\Classes\Lingyuan.Workbench.${EXT}\shell\open\command" ""
  ${If} $R1 == '"$INSTDIR\${APP_EXECUTABLE_FILENAME}" -- "%1"'
    DeleteRegValue HKCU "Software\Classes\.${EXT}\OpenWithProgids" "Lingyuan.Workbench.${EXT}"
    DeleteRegKey /ifempty HKCU "Software\Classes\.${EXT}\OpenWithProgids"
    DeleteRegKey /ifempty HKCU "Software\Classes\.${EXT}"
    DeleteRegKey HKCU "Software\Classes\Lingyuan.Workbench.${EXT}"
  ${EndIf}
!macroend

!macro customInstall
  !insertmacro LingyuanType "lywork" "灵元办公作品"
  !insertmacro LingyuanType "lyboard" "灵元图解"
  !insertmacro LingyuanType "ly3d" "灵元三维场景"
  !insertmacro LingyuanType "lypy" "灵元分析项目"
  !insertmacro LingyuanType "lyvault" "灵元加密备份"
  System::Call 'shell32::SHChangeNotify(i, i, i, i) v (0x08000000, 0, 0, 0)'
!macroend

!macro customUnInstall
  Push $R1
  !insertmacro LingyuanRemoveType "lywork"
  !insertmacro LingyuanRemoveType "lyboard"
  !insertmacro LingyuanRemoveType "ly3d"
  !insertmacro LingyuanRemoveType "lypy"
  !insertmacro LingyuanRemoveType "lyvault"
  Pop $R1
!macroend
