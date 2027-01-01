; Installer of Wavyn - Moderation (the desktop app in Rust, desktop/, with the server inside). Built by
; scripts/package-desktop.mjs:
;   makensis /DVERSION=x.y.z /DSOURCE=<staging folder> /DOUTFILE=<installer> installer/wavyn.nsi
;
; It installs over any previous version: the same per user folder, registry keys (APP_GUID), exe name and choice of the
; desktop shortcut, and removes the files and the registry data they left (RemoveOldRegistryData). The
; data in %APPDATA%\Wavyn-Moderation are kept, also when uninstalling.
;
; The app updates itself through its updater (desktop/src/updater.rs): /S --updated --log, which writes the steps to
; %TEMP%\Wavyn-Moderation-update\install.log for the page of the installation (UTF-16 LE). No path in the option: GetOptions
; would cut it at its first "-". Until 1.7.12 the app ran it with /S --updated --force-run (keep the folder, open the
; app at the end).
;
; Opened by the user, it doesn't show its own pages but the window of the app (desktop/setup.rs of Wavyn-Core): a copy
; of the exe with --setup asks and runs this same installer with /S --log --language=es|en --shortcut=1|0 /D=<folder>.
; Without WebView2 that window can't be shown, and the pages here are used. The uninstaller does the same with --uninstall.
;
; Keep this file in UTF-8 with BOM: without it NSIS reads it as ANSI and the accents come out wrong.

Unicode true
ManifestDPIAware true
SetCompressor /SOLID lzma

!include "MUI2.nsh"
!include "nsDialogs.nsh"
!include "FileFunc.nsh"
!include "LogicLib.nsh"
!include "Win\COM.nsh"
!include "Win\Propkey.nsh"

!define APP_NAME "Wavyn - Moderation"
; The folder of the app: the path chosen always ends with it.
!define APP_FILENAME "Wavyn - Moderation"
!define APP_EXE "Wavyn - Moderation.exe"
!define PUBLISHER "XtoManuel"
; The GUID of the keys of the app: the existing installations (and their updater) are found by it.
!define APP_GUID "4e9347b4-897d-41ed-9f3b-5123382c451a"
!define INSTALL_REGISTRY_KEY "Software\${APP_GUID}"
!define UNINSTALL_REGISTRY_KEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\${APP_GUID}"
!define UNINSTALLER "Uninstall ${APP_NAME}.exe"
!define RUN_KEY "Software\Microsoft\Windows\CurrentVersion\Run"
!define STARTUP_APPROVED_KEY "Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run"
!define CLSID_KEY "Software\Classes\CLSID"
; The AppUserModelID of the app (desktop/src/winsys.rs).
!define APP_ID "com.xtomanuel.wavyn-moderation"

Name "${APP_NAME}"
OutFile "${OUTFILE}"
; To sign the uninstaller (scripts/package-desktop.mjs): first it is exported, then the installer carries the signed one.
!ifdef EXPORT_UNINSTALLER
  !uninstfinalize 'copy /Y "%1" "${EXPORT_UNINSTALLER}"'
!endif
InstallDir "$LOCALAPPDATA\Programs\${APP_FILENAME}"
InstallDirRegKey HKCU "${INSTALL_REGISTRY_KEY}" "InstallLocation"
RequestExecutionLevel user
ShowInstDetails show
ShowUninstDetails show
BrandingText "${APP_NAME} ${VERSION}"

VIProductVersion "${VERSION}.0"
VIAddVersionKey "ProductName" "${APP_NAME}"
VIAddVersionKey "CompanyName" "${PUBLISHER}"
VIAddVersionKey "FileDescription" "${APP_NAME}"
VIAddVersionKey "FileVersion" "${VERSION}"
VIAddVersionKey "ProductVersion" "${VERSION}"
VIAddVersionKey "LegalCopyright" "${PUBLISHER}"

!define MUI_ICON "${SOURCE}\icons\Wavyn-Moderation.ico"
!define MUI_UNICON "${SOURCE}\icons\Wavyn-Moderation.ico"
!define MUI_ABORTWARNING
; The language is asked at the beginning (.onInit), before knowing which one to ask it in
!define MUI_LANGDLL_WINDOWTITLE "${APP_NAME}"
!define MUI_LANGDLL_INFO "Elige el idioma · Choose your language"

; "1" or "0": the choice of the previous installation (checked by default).
Var DesktopShortcut
; Whether the errors are sent (desktop/errors.rs of Wavyn-Core): "0", no; empty, as by default
Var SendErrors
Var SendErrorsControl
Var Updated
Var ForceRun
Var LogFile
Var InstallDirectoryControl
Var InstallDirectoryBrowseButton
Var InstallDirectoryWasFocused

; ── Pages ───────────────────────────────────────────────────────────────────────────────────────────────────────────

Page custom InstallDirectoryPageShow InstallDirectoryPageLeave
!insertmacro MUI_PAGE_INSTFILES

!define MUI_FINISHPAGE_RUN
!define MUI_FINISHPAGE_RUN_FUNCTION StartApp
; The readme checkbox is reused for the desktop shortcut: its state is applied when leaving the page.
!define MUI_FINISHPAGE_SHOWREADME
!define MUI_FINISHPAGE_SHOWREADME_TEXT "$(DesktopShortcutText)"
!define MUI_FINISHPAGE_SHOWREADME_FUNCTION FinishPageShortcut
!define MUI_PAGE_CUSTOMFUNCTION_SHOW FinishPageShow
!define MUI_PAGE_CUSTOMFUNCTION_LEAVE FinishPageLeave
!insertmacro MUI_PAGE_FINISH

!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES

; The first one is what is shown in the languages that aren't here.
!insertmacro MUI_LANGUAGE "Spanish"
!insertmacro MUI_LANGUAGE "English"
!insertmacro MUI_RESERVEFILE_LANGDLL

; ── Texts ───────────────────────────────────────────────────────────────────────────────────────────────────────────
; The page of the installation (desktop/src/install.html) reads the number of the "Paso n/5" ("Step n/5") lines.

LangString DesktopShortcutText ${LANG_SPANISH} "Crear un acceso directo en el escritorio"
LangString DesktopShortcutText ${LANG_ENGLISH} "Create a desktop shortcut"
LangString SendErrorsText ${LANG_SPANISH} "Enviar los errores de la aplicación a Wavyn a través de Sentry, con los datos que los han causado, para corregirlos. Se puede cambiar en los ajustes."
LangString SendErrorsText ${LANG_ENGLISH} "Send the errors of the application to Wavyn through Sentry, with the data that caused them, to fix them. You can change it in the settings."
LangString Closing ${LANG_SPANISH} "Cerrando Wavyn..."
LangString Closing ${LANG_ENGLISH} "Closing Wavyn..."
LangString NotRunning ${LANG_SPANISH} "Wavyn no está en ejecución."
LangString NotRunning ${LANG_ENGLISH} "Wavyn is not running."
LangString Step1 ${LANG_SPANISH} "Paso 1/5: Cerrando Wavyn..."
LangString Step1 ${LANG_ENGLISH} "Step 1/5: Closing Wavyn..."
LangString Step2 ${LANG_SPANISH} "Paso 2/5: Preparando la instalación..."
LangString Step2 ${LANG_ENGLISH} "Step 2/5: Preparing the installation..."
LangString Step3 ${LANG_SPANISH} "Paso 3/5: Borrando archivos antiguos..."
LangString Step3 ${LANG_ENGLISH} "Step 3/5: Deleting old files..."
LangString Step4 ${LANG_SPANISH} "Paso 4/5: Copiando archivos de Wavyn..."
LangString Step4 ${LANG_ENGLISH} "Step 4/5: Copying Wavyn files..."
LangString Step5 ${LANG_SPANISH} "Paso 5/5: Actualizando configuración y accesos directos..."
LangString Step5 ${LANG_ENGLISH} "Step 5/5: Updating settings and shortcuts..."
LangString InstallFolder ${LANG_SPANISH} "Carpeta de instalación: $INSTDIR"
LangString InstallFolder ${LANG_ENGLISH} "Installation folder: $INSTDIR"
LangString RemoveResources ${LANG_SPANISH} "Eliminando los recursos de versiones anteriores..."
LangString RemoveResources ${LANG_ENGLISH} "Deleting the resources of previous versions..."
LangString RemoveLocales ${LANG_SPANISH} "Eliminando los idiomas de versiones anteriores..."
LangString RemoveLocales ${LANG_ENGLISH} "Deleting the languages of previous versions..."
LangString RemoveOldPage ${LANG_SPANISH} "Eliminando la página de la versión anterior..."
LangString RemoveOldPage ${LANG_ENGLISH} "Deleting the page of the previous version..."
LangString RemoveOldIcons ${LANG_SPANISH} "Eliminando los iconos de la versión anterior..."
LangString RemoveOldIcons ${LANG_ENGLISH} "Deleting the icons of the previous version..."
LangString RemoveOldServer ${LANG_SPANISH} "Eliminando el servidor de Node.js de la versión anterior..."
LangString RemoveOldServer ${LANG_ENGLISH} "Deleting the Node.js server of the previous version..."
LangString Copying ${LANG_SPANISH} "Copiando la aplicación, la página y los iconos..."
LangString Copying ${LANG_ENGLISH} "Copying the application, the page and the icons..."
LangString Copied ${LANG_SPANISH} "Archivos copiados."
LangString Copied ${LANG_ENGLISH} "Files copied."
LangString ShortcutNotCreated ${LANG_SPANISH} "Acceso directo del escritorio no creado."
LangString ShortcutNotCreated ${LANG_ENGLISH} "Desktop shortcut not created."
LangString ShortcutUpdated ${LANG_SPANISH} "Acceso directo del escritorio actualizado."
LangString ShortcutUpdated ${LANG_ENGLISH} "Desktop shortcut updated."
LangString Installed ${LANG_SPANISH} "Instalación de la v${VERSION} completada."
LangString Installed ${LANG_ENGLISH} "Installation of v${VERSION} completed."
LangString SelectFolder ${LANG_SPANISH} "Selecciona la carpeta donde se instalará ${APP_NAME}"
LangString SelectFolder ${LANG_ENGLISH} "Select the folder where ${APP_NAME} will be installed"
LangString BaseFolder ${LANG_SPANISH} "Elige una carpeta base. La ruta final incluirá ${APP_FILENAME} al final:"
LangString BaseFolder ${LANG_ENGLISH} "Choose a base folder. The final path will end with ${APP_FILENAME}:"
LangString Browse ${LANG_SPANISH} "Examinar..."
LangString Browse ${LANG_ENGLISH} "Browse..."
LangString PathCompleted ${LANG_SPANISH} "La ruta final se completará automáticamente al salir del campo."
LangString PathCompleted ${LANG_ENGLISH} "The final path is completed automatically when you leave the field."
LangString FolderRequired ${LANG_SPANISH} "Selecciona una carpeta para instalar ${APP_NAME}."
LangString FolderRequired ${LANG_ENGLISH} "Select a folder to install ${APP_NAME}."
LangString UnStep1 ${LANG_SPANISH} "Paso 1/3: Cerrando Wavyn..."
LangString UnStep1 ${LANG_ENGLISH} "Step 1/3: Closing Wavyn..."
LangString UnStep2 ${LANG_SPANISH} "Paso 2/3: Eliminando archivos..."
LangString UnStep2 ${LANG_ENGLISH} "Step 2/3: Deleting files..."
LangString UnStep3 ${LANG_SPANISH} "Paso 3/3: Eliminando accesos directos y registro..."
LangString UnStep3 ${LANG_ENGLISH} "Step 3/3: Deleting shortcuts and registry data..."
LangString RemoveApp ${LANG_SPANISH} "Eliminando los archivos de la aplicación..."
LangString RemoveApp ${LANG_ENGLISH} "Deleting the application files..."
LangString RemovePage ${LANG_SPANISH} "Eliminando la página..."
LangString RemovePage ${LANG_ENGLISH} "Deleting the page..."
LangString RemoveIcons ${LANG_SPANISH} "Eliminando los iconos..."
LangString RemoveIcons ${LANG_ENGLISH} "Deleting the icons..."
LangString RemoveServer ${LANG_SPANISH} "Eliminando el servidor..."
LangString RemoveServer ${LANG_ENGLISH} "Deleting the server..."
LangString FolderRemoved ${LANG_SPANISH} "Carpeta eliminada: $INSTDIR"
LangString FolderRemoved ${LANG_ENGLISH} "Folder deleted: $INSTDIR"


; A line of the details list.
; A line of the details list, also in the log of --log.
!macro Log TEXT
  DetailPrint "${TEXT}"
  ${If} $LogFile != ""
    FileOpen $R6 "$LogFile" a
    FileSeek $R6 0 END
    FileWriteUTF16LE $R6 "${TEXT}$\r$\n"
    FileClose $R6
  ${EndIf}
!macroend

; Step above the progress bar (and in the log); the details list below it gets the actions done within the step.
!macro SetStatus TEXT
  SetDetailsPrint textonly
  DetailPrint "${TEXT}"
  SetDetailsPrint listonly
  ${If} $LogFile != ""
    FileOpen $R6 "$LogFile" a
    FileSeek $R6 0 END
    FileWriteUTF16LE $R6 "${TEXT}$\r$\n"
    FileClose $R6
  ${EndIf}
!macroend

; Closes the app: it closes by itself after starting an update, which takes up to 8 seconds (App::shutdown), so it is given
; time before being killed. Only the app is killed, not its tree (/T): the links it has opened go on, and so
; does the window of an update, which waits for this installer. The versions with the Node.js server do need it.
!macro CloseApp
  StrCpy $R9 0
  StrCpy $R5 6
  ${If} $Updated == "1"
    StrCpy $R5 24
  ${EndIf}
  ${Do}
    ; cmd /c removes the first and the last quote of the command: the whole command goes in another pair. CSV: the
    ; table of tasklist cuts the names to 25 characters, and find wouldn't see a longer one.
    nsExec::ExecToStack `"$SYSDIR\cmd.exe" /c ""$SYSDIR\tasklist.exe" /FI "IMAGENAME eq ${APP_EXE}" /NH /FO CSV | "$SYSDIR\find.exe" /I "${APP_EXE}""`
    Pop $R8
    Pop $R7
    ${If} $R8 != 0
      ${ExitDo}
    ${EndIf}
    ${If} $R9 >= $R5
      !insertmacro Log "$(Closing)"
      StrCpy $R4 ""
      ${If} ${FileExists} "$INSTDIR\runtime\*.*"
        StrCpy $R4 "/T "
      ${EndIf}
      nsExec::ExecToStack `"$SYSDIR\taskkill.exe" /F $R4/IM "${APP_EXE}"`
      Pop $R8
      Pop $R7
      Sleep 1000
      ${ExitDo}
    ${EndIf}
    IntOp $R9 $R9 + 1
    Sleep 500
  ${Loop}
!macroend

; Deletes a folder listing only the action: RMDir /r would print every deleted file.
!macro RemoveDirectory DIR TEXT
  ${If} ${FileExists} "${DIR}\*.*"
    !insertmacro Log "${TEXT}"
    SetDetailsPrint none
    RMDir /r "${DIR}"
    SetDetailsPrint listonly
  ${EndIf}
!macroend

; Pushes "1" when $INSTDIR is a folder of the app (named as it), "0" when not.
!macro IsAppFolderFunction PREFIX
  Function ${PREFIX}IsAppFolder
    Push $1
    Push $2
    ${GetFileName} "$INSTDIR" $1
    System::Call 'KERNEL32::lstrcmpiW(w "$1", w "${APP_FILENAME}")i.r2'
    ${If} $2 == 0
      StrCpy $1 "1"
    ${Else}
      StrCpy $1 "0"
    ${EndIf}
    Pop $2
    Exch $1
  FunctionEnd
!macroend
!insertmacro IsAppFolderFunction ""
!insertmacro IsAppFolderFunction "un."

; The registry data of previous versions, found by the exe they open (in any folder): the values to start with Windows,
; except the one of the app (the app keeps it as its setting says), and the COM classes of their notifications.
!macro RemoveOldRegistryDataFunction PREFIX
  ; Pushes "1" when the command on the stack opens the exe of the app, "0" when not.
  Function ${PREFIX}OpensApp
    Exch $0
    Push $1
    Push $2
    Push $3
    StrCpy $1 $0 1
    ${If} $1 == '"'
      StrCpy $0 $0 "" 1
    ${EndIf}
    ; The program: up to its .exe, without the arguments
    StrLen $2 $0
    StrCpy $3 0
    ${Do}
      ${If} $3 >= $2
        StrCpy $0 ""
        ${ExitDo}
      ${EndIf}
      StrCpy $1 $0 4 $3
      ${If} $1 == ".exe"
        IntOp $3 $3 + 4
        StrCpy $0 $0 $3
        ${ExitDo}
      ${EndIf}
      IntOp $3 $3 + 1
    ${Loop}
    StrLen $2 "\${APP_EXE}"
    StrCpy $1 $0 "" -$2
    ${If} $1 == "\${APP_EXE}"
      StrCpy $0 "1"
    ${Else}
      StrCpy $0 "0"
    ${EndIf}
    Pop $3
    Pop $2
    Pop $1
    Exch $0
  FunctionEnd

  Function ${PREFIX}RemoveOldRegistryData
    Push $0
    Push $1
    Push $2
    DeleteRegValue HKCU "${RUN_KEY}" "${APP_ID}"
    DeleteRegValue HKCU "${STARTUP_APPROVED_KEY}" "${APP_ID}"
    StrCpy $0 0
    ${Do}
      ClearErrors
      EnumRegValue $1 HKCU "${RUN_KEY}" $0
      ${If} ${Errors}
        ${ExitDo}
      ${EndIf}
      ReadRegStr $2 HKCU "${RUN_KEY}" "$1"
      Push $2
      Call ${PREFIX}OpensApp
      Pop $2
      ${If} $2 == "1"
      ${AndIf} $1 != "${APP_NAME}"
        ClearErrors
        DeleteRegValue HKCU "${RUN_KEY}" "$1"
        ${If} ${Errors}
          StrCpy $2 "0"
        ${EndIf}
        DeleteRegValue HKCU "${STARTUP_APPROVED_KEY}" "$1"
      ${Else}
        StrCpy $2 "0"
      ${EndIf}
      ; Once deleted, the next one takes its index
      ${If} $2 == "0"
        IntOp $0 $0 + 1
      ${EndIf}
    ${Loop}

    ; This installer is a 32-bit process: without this it would see the classes of the 32-bit apps
    SetRegView 64
    StrCpy $0 0
    ${Do}
      ClearErrors
      EnumRegKey $1 HKCU "${CLSID_KEY}" $0
      ${If} ${Errors}
      ${OrIf} $1 == ""
        ${ExitDo}
      ${EndIf}
      ReadRegStr $2 HKCU "${CLSID_KEY}\$1\LocalServer32" ""
      Push $2
      Call ${PREFIX}OpensApp
      Pop $2
      ${If} $2 == "1"
        ClearErrors
        DeleteRegKey HKCU "${CLSID_KEY}\$1"
        ${If} ${Errors}
          StrCpy $2 "0"
        ${EndIf}
      ${EndIf}
      ${If} $2 == "0"
        IntOp $0 $0 + 1
      ${EndIf}
    ${Loop}
    SetRegView default
    ClearErrors
    Pop $2
    Pop $1
    Pop $0
  FunctionEnd
!macroend
!insertmacro RemoveOldRegistryDataFunction ""
!insertmacro RemoveOldRegistryDataFunction "un."

; The language chosen in the last installation or in the settings of the app (desktop/src/i18n.rs), in $LANGUAGE.
; Pushes "1" if there was one, "0" when not.
!macro ReadLanguageFunction PREFIX
  Function ${PREFIX}ReadLanguage
    Push $0
    ReadRegStr $0 HKCU "${INSTALL_REGISTRY_KEY}" "Language"
    ${If} $0 == "en"
      StrCpy $LANGUAGE ${LANG_ENGLISH}
      StrCpy $0 "1"
    ${ElseIf} $0 == "es"
      StrCpy $LANGUAGE ${LANG_SPANISH}
      StrCpy $0 "1"
    ${Else}
      StrCpy $0 "0"
    ${EndIf}
    Exch $0
  FunctionEnd
!macroend
!insertmacro ReadLanguageFunction ""
!insertmacro ReadLanguageFunction "un."

Function .onInit
  ${GetParameters} $R0
  ClearErrors
  ${GetOptions} $R0 "--updated" $R1
  ${IfNot} ${Errors}
    StrCpy $Updated "1"
  ${EndIf}
  ClearErrors
  ${GetOptions} $R0 "--force-run" $R1
  ${IfNot} ${Errors}
    StrCpy $ForceRun "1"
  ${EndIf}
  ClearErrors
  ${GetOptions} $R0 "--log" $R1
  ${If} ${Errors}
    StrCpy $LogFile ""
  ${Else}
    ; A new log, with its BOM
    StrCpy $LogFile "$TEMP\Wavyn-Moderation-update\install.log"
    CreateDirectory "$TEMP\Wavyn-Moderation-update"
    FileOpen $R6 "$LogFile" w
    FileWriteUTF16LE /BOM $R6 ""
    FileClose $R6
  ${EndIf}
  ReadRegStr $DesktopShortcut HKCU "${INSTALL_REGISTRY_KEY}" "WavynDesktopShortcut"
  ClearErrors
  ${GetOptions} $R0 "--shortcut=" $R1
  ${IfNot} ${Errors}
    StrCpy $DesktopShortcut $R1
  ${EndIf}
  ReadRegStr $SendErrors HKCU "${INSTALL_REGISTRY_KEY}" "WavynSendErrors"
  ClearErrors
  ${GetOptions} $R0 "--errors=" $R1
  ${IfNot} ${Errors}
    StrCpy $SendErrors $R1
  ${EndIf}

  Call ReadLanguage
  Pop $R1
  ClearErrors
  ${GetOptions} $R0 "--language=" $R2
  ${IfNot} ${Errors}
    StrCpy $R1 "1"
    ${If} $R2 == "en"
      StrCpy $LANGUAGE ${LANG_ENGLISH}
    ${Else}
      StrCpy $LANGUAGE ${LANG_SPANISH}
    ${EndIf}
  ${EndIf}
  ${If} ${Silent}
  ${OrIf} $Updated == "1"
    ; An update never asks: the installations from before there were languages stay in Spanish
    ${If} $R1 == "0"
      StrCpy $LANGUAGE ${LANG_SPANISH}
    ${EndIf}
  ${Else}
    InitPluginsDir
    File "/oname=$PLUGINSDIR\wavyn-setup.exe" "${SOURCE}\${APP_EXE}"
    ClearErrors
    ExecWait '"$PLUGINSDIR\wavyn-setup.exe" --setup "$EXEPATH"' $R2
    ${IfNot} ${Errors}
    ${AndIf} $R2 == 0
      SetErrorLevel 0
      Quit
    ${EndIf}
    !insertmacro MUI_LANGDLL_DISPLAY
  ${EndIf}
FunctionEnd

Function un.onInit
  Call un.ReadLanguage
  Pop $R1
  ${GetParameters} $R0
  ClearErrors
  ${GetOptions} $R0 "--log" $R1
  ${If} ${Errors}
    StrCpy $LogFile ""
  ${Else}
    StrCpy $LogFile "$TEMP\Wavyn-Moderation-update\install.log"
    CreateDirectory "$TEMP\Wavyn-Moderation-update"
    FileOpen $R6 "$LogFile" w
    FileWriteUTF16LE /BOM $R6 ""
    FileClose $R6
  ${EndIf}

  ; Opened by the user: the window of the app asks and uninstalls (desktop/setup.rs of Wavyn-Core), with this same
  ; uninstaller, which is already a copy in the temporary folder. Without that window, the pages here
  ${IfNot} ${Silent}
  ${AndIf} ${FileExists} "$INSTDIR\${APP_EXE}"
    InitPluginsDir
    CopyFiles /SILENT "$INSTDIR\${APP_EXE}" "$PLUGINSDIR\uninstall.exe"
    ClearErrors
    ExecWait '"$PLUGINSDIR\uninstall.exe" --uninstall "$EXEPATH" "$INSTDIR"' $R2
    ${IfNot} ${Errors}
    ${AndIf} $R2 == 0
      SetErrorLevel 0
      Quit
    ${EndIf}
  ${EndIf}
FunctionEnd

; Creates a shortcut to the app with its AppUserModelID. With it in the Start menu, Windows takes the icon next to the
; title of the notifications from there: only with the registry, sometimes it stops showing it and never recovers it.
Function CreateAppShortcut
  Exch $R0
  CreateShortCut "$R0" "$INSTDIR\${APP_EXE}" "" "$INSTDIR\${APP_EXE}" 0
  Push $0
  Push $1
  Push $2
  Push $3
  Push $4
  Push $5
  !insertmacro ComHlpr_CreateInProcInstance ${CLSID_ShellLink} ${IID_IShellLink} r0 ""
  ${If} $0 P<> 0
    ${IUnknown::QueryInterface} $0 '("${IID_IPersistFile}",.r1)'
    ${If} $1 P<> 0
      ${IPersistFile::Load} $1 '(R0,2).r5' ; STGM_READWRITE
      ${IUnknown::QueryInterface} $0 '("${IID_IPropertyStore}",.r2)'
      ${If} $5 = 0
      ${AndIf} $2 P<> 0
        System::Call '*(&w128 "${APP_ID}")p.r5'
        System::Call '*${SYSSTRUCT_PROPERTYKEY}(${PKEY_AppUserModel_ID})p.r3'
        System::Call '*(&i2 ${VT_LPWSTR},&i6 0,p r5,p 0)p.r4'
        ${IPropertyStore::SetValue} $2 '(r3,r4)'
        ${IPropertyStore::Commit} $2 ""
        ${IPersistFile::Save} $1 '(R0,1)'
        System::Free $3
        System::Free $4
        System::Free $5
      ${EndIf}
      ${If} $2 P<> 0
        ${IUnknown::Release} $2 ""
      ${EndIf}
      ${IUnknown::Release} $1 ""
    ${EndIf}
    ${IUnknown::Release} $0 ""
  ${EndIf}
  Pop $5
  Pop $4
  Pop $3
  Pop $2
  Pop $1
  Pop $0
  Pop $R0
FunctionEnd

Section "Install"
  !insertmacro SetStatus "$(Step1)"
  !insertmacro CloseApp
  !insertmacro Log "$(NotRunning)"

  !insertmacro SetStatus "$(Step2)"
  DetailPrint "$(InstallFolder)"
  ; Out of $INSTDIR, so its files can be deleted
  SetOutPath $TEMP

  !insertmacro SetStatus "$(Step3)"
  ; What the previous versions installed
  !insertmacro RemoveDirectory "$INSTDIR\resources" "$(RemoveResources)"
  !insertmacro RemoveDirectory "$INSTDIR\locales" "$(RemoveLocales)"
  !insertmacro RemoveDirectory "$INSTDIR\web" "$(RemoveOldPage)"
  !insertmacro RemoveDirectory "$INSTDIR\icons" "$(RemoveOldIcons)"
  ; The Node.js server until 1.8: the server is now in the exe
  !insertmacro RemoveDirectory "$INSTDIR\runtime" "$(RemoveOldServer)"
  ; The loose files (DLLs, the exe...), only in the folder of the app: never in another one
  Call IsAppFolder
  Pop $0
  ${If} $0 == "1"
    SetDetailsPrint none
    Delete "$INSTDIR\*.*"
    SetDetailsPrint listonly
  ${Else}
    Delete "$INSTDIR\${APP_EXE}"
    Delete "$INSTDIR\${UNINSTALLER}"
  ${EndIf}

  !insertmacro SetStatus "$(Step4)"
  !insertmacro Log "$(Copying)"
  SetOverwrite on
  SetOutPath "$INSTDIR"
  File "${SOURCE}\${APP_EXE}"
  SetOutPath "$INSTDIR\web"
  File /r "${SOURCE}\web\*.*"
  SetOutPath "$INSTDIR\icons"
  File /r "${SOURCE}\icons\*.*"
  SetOutPath "$INSTDIR"
  !ifdef SIGNED_UNINSTALLER
    File "/oname=${UNINSTALLER}" "${SIGNED_UNINSTALLER}"
  !else
    WriteUninstaller "$INSTDIR\${UNINSTALLER}"
  !endif
  !insertmacro Log "$(Copied)"

  !insertmacro SetStatus "$(Step5)"
  ; The keys are written again from scratch, without the values of previous versions ($DesktopShortcut is already read)
  DeleteRegKey HKCU "${INSTALL_REGISTRY_KEY}"
  DeleteRegKey HKCU "${UNINSTALL_REGISTRY_KEY}"
  DeleteRegValue HKCU "Software\Classes\AppUserModelId\${APP_ID}" "CustomActivator"
  Call RemoveOldRegistryData
  WriteRegStr HKCU "${INSTALL_REGISTRY_KEY}" "InstallLocation" "$INSTDIR"
  ${If} $SendErrors != ""
    WriteRegStr HKCU "${INSTALL_REGISTRY_KEY}" "WavynSendErrors" "$SendErrors"
  ${EndIf}
  ${If} $LANGUAGE == ${LANG_ENGLISH}
    WriteRegStr HKCU "${INSTALL_REGISTRY_KEY}" "Language" "en"
  ${Else}
    WriteRegStr HKCU "${INSTALL_REGISTRY_KEY}" "Language" "es"
  ${EndIf}
  WriteRegStr HKCU "${UNINSTALL_REGISTRY_KEY}" "DisplayName" "${APP_NAME} ${VERSION}"
  WriteRegStr HKCU "${UNINSTALL_REGISTRY_KEY}" "DisplayVersion" "${VERSION}"
  WriteRegStr HKCU "${UNINSTALL_REGISTRY_KEY}" "Publisher" "${PUBLISHER}"
  WriteRegStr HKCU "${UNINSTALL_REGISTRY_KEY}" "DisplayIcon" "$INSTDIR\${APP_EXE},0"
  WriteRegStr HKCU "${UNINSTALL_REGISTRY_KEY}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "${UNINSTALL_REGISTRY_KEY}" "UninstallString" '"$INSTDIR\${UNINSTALLER}"'
  WriteRegStr HKCU "${UNINSTALL_REGISTRY_KEY}" "QuietUninstallString" '"$INSTDIR\${UNINSTALLER}" /S'
  WriteRegDWORD HKCU "${UNINSTALL_REGISTRY_KEY}" "NoModify" 1
  WriteRegDWORD HKCU "${UNINSTALL_REGISTRY_KEY}" "NoRepair" 1
  ${GetSize} "$INSTDIR" "/S=0K" $0 $1 $2
  IntFmt $0 "0x%08X" $0
  WriteRegDWORD HKCU "${UNINSTALL_REGISTRY_KEY}" "EstimatedSize" "$0"

  Push "$SMPROGRAMS\${APP_NAME}.lnk"
  Call CreateAppShortcut
  ; The finish page can change it; the silent installations keep the previous choice
  ${If} $DesktopShortcut == "0"
    Delete "$DESKTOP\${APP_NAME}.lnk"
    !insertmacro Log "$(ShortcutNotCreated)"
  ${Else}
    StrCpy $DesktopShortcut "1"
    Push "$DESKTOP\${APP_NAME}.lnk"
    Call CreateAppShortcut
    !insertmacro Log "$(ShortcutUpdated)"
  ${EndIf}
  WriteRegStr HKCU "${INSTALL_REGISTRY_KEY}" "WavynDesktopShortcut" "$DesktopShortcut"
  System::Call 'Shell32::SHChangeNotify(i 0x8000000, i 0, i 0, i 0)'

  !insertmacro Log "$(Installed)"

  ; Updated from an app until 1.7.12: it opens again by itself (the updater opens it since then)
  ${If} ${Silent}
  ${AndIf} $ForceRun == "1"
    Exec '"$INSTDIR\${APP_EXE}"'
  ${EndIf}
SectionEnd

; ── Finish page ─────────────────────────────────────────────────────────────────────────────────────────────────────

Function StartApp
  ; With this it opens its window, and not only its icon in the tray
  Exec '"$INSTDIR\${APP_EXE}" wavyn-moderation://notification/open'
FunctionEnd

Function FinishPageShow
  ${If} $DesktopShortcut == "0"
    ${NSD_Uncheck} $mui.FinishPage.ShowReadme
  ${Else}
    ${NSD_Check} $mui.FinishPage.ShowReadme
  ${EndIf}
FunctionEnd

; Applied in FinishPageLeave, also when the checkbox is unchecked.
Function FinishPageShortcut
FunctionEnd

Function FinishPageLeave
  ${NSD_GetState} $mui.FinishPage.ShowReadme $0
  ${If} $0 == ${BST_CHECKED}
    StrCpy $DesktopShortcut "1"
    ${IfNot} ${FileExists} "$DESKTOP\${APP_NAME}.lnk"
      Push "$DESKTOP\${APP_NAME}.lnk"
      Call CreateAppShortcut
    ${EndIf}
  ${Else}
    StrCpy $DesktopShortcut "0"
    Delete "$DESKTOP\${APP_NAME}.lnk"
  ${EndIf}
  System::Call 'Shell32::SHChangeNotify(i 0x8000000, i 0, i 0, i 0)'
  WriteRegStr HKCU "${INSTALL_REGISTRY_KEY}" "WavynDesktopShortcut" "$DesktopShortcut"
FunctionEnd

; ── Installation folder ─────────────────────────────────────────────────────────────────────────────────────────────

Function NormalizeInstallDirectory
  Exch $0
  Push $1
  Push $2

  ; GetFullPathName of NSIS empties the path when the folder doesn't exist yet; the Win32 API doesn't need it.
  System::Call 'KERNEL32::GetFullPathNameW(w r0, i ${NSIS_MAX_STRLEN}, w .r1, p 0) i.r2'
  ${If} $2 > 0
  ${AndIf} $2 < ${NSIS_MAX_STRLEN}
    StrCpy $0 $1
  ${EndIf}

  ; Trailing backslashes ("C:\") would duplicate the separator when appending the app folder.
  ${Do}
    StrCpy $1 $0 1 -1
    ${If} $1 != "\"
      ${ExitDo}
    ${EndIf}
    StrCpy $0 $0 -1
  ${Loop}

  ${GetFileName} "$0" $1
  System::Call 'KERNEL32::lstrcmpiW(w "$1", w "${APP_FILENAME}")i.r2'
  ${If} $2 <> 0
    StrCpy $0 "$0\${APP_FILENAME}"
  ${EndIf}

  Pop $2
  Pop $1
  Exch $0
FunctionEnd

Function InstallDirectoryBrowse
  ${NSD_GetText} $InstallDirectoryControl $0
  ${GetFileName} "$0" $1
  System::Call 'KERNEL32::lstrcmpiW(w "$1", w "${APP_FILENAME}")i.r2'
  ${If} $2 == 0
    ${GetParent} "$0" $0
  ${EndIf}

  nsDialogs::SelectFolderDialog "$(SelectFolder)" "$0"
  Pop $0
  ${If} $0 == "error"
  ${OrIf} $0 == ""
    Return
  ${EndIf}

  Push $0
  Call NormalizeInstallDirectory
  Pop $0
  ${NSD_SetText} $InstallDirectoryControl "$0"
FunctionEnd

Function CompleteInstallDirectory
  ${NSD_GetText} $InstallDirectoryControl $0
  ${If} $0 == ""
    Return
  ${EndIf}
  Push $0
  Call NormalizeInstallDirectory
  Pop $0
  ${NSD_SetText} $InstallDirectoryControl "$0"
FunctionEnd

Function InstallDirectoryFocusTimer
  Push $0
  System::Call 'user32::GetFocus() i.r0'
  ${If} $0 == $InstallDirectoryControl
    StrCpy $InstallDirectoryWasFocused "true"
  ${ElseIf} $InstallDirectoryWasFocused == "true"
    StrCpy $InstallDirectoryWasFocused "false"
    Call CompleteInstallDirectory
  ${EndIf}
  Pop $0
FunctionEnd

Function InstallDirectoryPageShow
  ; Updating keeps the folder of the installation
  ${If} $Updated == "1"
    Abort
  ${EndIf}

  nsDialogs::Create 1018
  Pop $0
  ${If} $0 == error
    Abort
  ${EndIf}

  ${NSD_CreateLabel} 0 0 100% 18u "$(BaseFolder)"
  Pop $0
  ${NSD_CreateText} 0 24u 78% 14u "$INSTDIR"
  Pop $InstallDirectoryControl
  ${NSD_CreateButton} 80% 24u 20% 14u "$(Browse)"
  Pop $InstallDirectoryBrowseButton
  ${NSD_OnClick} $InstallDirectoryBrowseButton InstallDirectoryBrowse
  ${NSD_CreateLabel} 0 48u 100% 18u "$(PathCompleted)"
  Pop $0
  ${NSD_CreateCheckbox} 0 76u 100% 24u "$(SendErrorsText)"
  Pop $SendErrorsControl
  ${NSD_AddStyle} $SendErrorsControl ${BS_MULTILINE}
  ${If} $SendErrors != "0"
    ${NSD_Check} $SendErrorsControl
  ${EndIf}

  StrCpy $InstallDirectoryWasFocused "true"
  ${NSD_SetFocus} $InstallDirectoryControl
  ${NSD_CreateTimer} InstallDirectoryFocusTimer 100
  nsDialogs::Show
FunctionEnd

Function InstallDirectoryPageLeave
  ${NSD_KillTimer} InstallDirectoryFocusTimer
  Call CompleteInstallDirectory
  ${NSD_GetText} $InstallDirectoryControl $0
  ${If} $0 == ""
    MessageBox MB_ICONEXCLAMATION "$(FolderRequired)"
    Abort
  ${EndIf}
  Push $0
  Call NormalizeInstallDirectory
  Pop $0
  StrCpy $INSTDIR "$0"
  ${NSD_GetState} $SendErrorsControl $0
  ${If} $0 == ${BST_CHECKED}
    StrCpy $SendErrors "1"
  ${Else}
    StrCpy $SendErrors "0"
  ${EndIf}
FunctionEnd

; ── Uninstaller ─────────────────────────────────────────────────────────────────────────────────────────────────────

Section "Uninstall"
  !insertmacro SetStatus "$(UnStep1)"
  !insertmacro CloseApp

  !insertmacro SetStatus "$(UnStep2)"
  SetOutPath $TEMP
  Call un.IsAppFolder
  Pop $0
  ${If} $0 == "1"
    !insertmacro RemoveDirectory "$INSTDIR" "$(RemoveApp)"
  ${Else}
    ; Not a folder of its own: only what the installer copied
    !insertmacro RemoveDirectory "$INSTDIR\web" "$(RemovePage)"
    !insertmacro RemoveDirectory "$INSTDIR\icons" "$(RemoveIcons)"
    !insertmacro RemoveDirectory "$INSTDIR\runtime" "$(RemoveServer)"
    Delete "$INSTDIR\${APP_EXE}"
    Delete "$INSTDIR\${UNINSTALLER}"
    RMDir "$INSTDIR"
  ${EndIf}
  DetailPrint "$(FolderRemoved)"

  !insertmacro SetStatus "$(UnStep3)"
  Delete "$SMPROGRAMS\${APP_NAME}.lnk"
  Delete "$DESKTOP\${APP_NAME}.lnk"
  System::Call 'Shell32::SHChangeNotify(i 0x8000000, i 0, i 0, i 0)'
  DeleteRegKey HKCU "${UNINSTALL_REGISTRY_KEY}"
  DeleteRegKey HKCU "${INSTALL_REGISTRY_KEY}"
  DeleteRegValue HKCU "${RUN_KEY}" "${APP_NAME}"
  DeleteRegValue HKCU "${STARTUP_APPROVED_KEY}" "${APP_NAME}"
  Call un.RemoveOldRegistryData
  DeleteRegKey HKCU "Software\Classes\wavyn-moderation"
  DeleteRegKey HKCU "Software\Classes\AppUserModelId\${APP_ID}"
SectionEnd
