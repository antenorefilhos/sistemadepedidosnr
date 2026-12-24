; Inicio automatico com o Windows (so do usuario atual, nao pede administrador).
; Tambem tira o atalho do instalador antigo (install.bat): os dois juntos
; abririam o Notificador em dobro.
!macro customInstall
  Delete "$SMSTARTUP\AntenorNotifier.vbs"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "NotificadorAntenor" '"$INSTDIR\${APP_EXECUTABLE_FILENAME}"'
!macroend

!macro customUnInstall
  DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "NotificadorAntenor"
!macroend
