; The NitroSense-key watcher (HyperCore.exe --keyagent) keeps running after HYPERSPACE closes, which
; would lock HyperCore.exe during an update. Stop it first; it's started again at the end of the install.
; (The background fan regulator runs as admin from Program Files\HYPERSPACE Core, so it doesn't lock these files
; and taskkill here can't touch it: it keeps the fans managed through an update.)
!macro customInit
  nsExec::Exec 'taskkill /F /IM HyperCore.exe'
!macroend

; switched on (its "start at login" entry exists): bring the watcher straight back after an update.
; It's started through the per-user scheduled task "HYPERSPACE Key" (at logon + every 5 minutes, so it comes back
; by itself if it ever dies). Task Scheduler gives it a clean environment, so it works even when this installer
; was started from a Claude session. Plain Exec is only the fallback if the task can't be made.
!macro customInstall
  Push $1
  Push $2
  Push $3
  Push $4
  Push $5
  ReadRegStr $0 HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "HYPERSPACE Key"
  ${if} $0 != ""
    ; split the Run command into the program ($1) and its arguments ($2)
    StrCpy $1 $0 1
    ${if} $1 == '"'
      StrCpy $2 1
      ${Do}
        StrCpy $1 $0 1 $2
        ${If} $1 == '"'
        ${OrIf} $1 == ""
          ${Break}
        ${EndIf}
        IntOp $2 $2 + 1
      ${Loop}
      IntOp $3 $2 - 1
      StrCpy $1 $0 $3 1
      IntOp $2 $2 + 1
    ${else}
      StrCpy $2 0
      ${Do}
        StrCpy $1 $0 1 $2
        ${If} $1 == " "
        ${OrIf} $1 == ""
          ${Break}
        ${EndIf}
        IntOp $2 $2 + 1
      ${Loop}
      StrCpy $1 $0 $2
    ${endIf}
    ${Do}
      StrCpy $3 $0 1 $2
      ${If} $3 != " "
        ${Break}
      ${EndIf}
      IntOp $2 $2 + 1
    ${Loop}
    StrCpy $2 $0 "" $2

    ReadEnvStr $4 USERDOMAIN
    ReadEnvStr $5 USERNAME
    StrCpy $4 "$4\$5"

    ; the task XML, same as src/main.js keyTaskXml (schtasks wants UTF-16 with a BOM)
    FileOpen $3 "$TEMP\hs-keytask.xml" w
    FileWriteWord $3 0xFEFF
    FileWriteUTF16LE $3 '<?xml version="1.0" encoding="UTF-16"?>$\r$\n'
    FileWriteUTF16LE $3 '<Task version="1.2" xmlns="http://schemas.microsoft.com/windows/2004/02/mit/task">$\r$\n'
    FileWriteUTF16LE $3 '<RegistrationInfo><Description>HYPERSPACE: keeps the NitroSense-key helper running (opens HYPERSPACE on the key).</Description></RegistrationInfo>$\r$\n'
    FileWriteUTF16LE $3 '<Triggers>$\r$\n'
    FileWriteUTF16LE $3 '<LogonTrigger><Enabled>true</Enabled><UserId><![CDATA[$4]]></UserId><Repetition><Interval>PT5M</Interval><StopAtDurationEnd>false</StopAtDurationEnd></Repetition></LogonTrigger>$\r$\n'
    FileWriteUTF16LE $3 '<TimeTrigger><Enabled>true</Enabled><StartBoundary>2020-01-01T00:00:00</StartBoundary><Repetition><Interval>PT5M</Interval><StopAtDurationEnd>false</StopAtDurationEnd></Repetition></TimeTrigger>$\r$\n'
    FileWriteUTF16LE $3 '</Triggers>$\r$\n'
    FileWriteUTF16LE $3 '<Principals><Principal id="Author"><UserId><![CDATA[$4]]></UserId><LogonType>InteractiveToken</LogonType><RunLevel>LeastPrivilege</RunLevel></Principal></Principals>$\r$\n'
    FileWriteUTF16LE $3 '<Settings><MultipleInstancesPolicy>IgnoreNew</MultipleInstancesPolicy><DisallowStartIfOnBatteries>false</DisallowStartIfOnBatteries><StopIfGoingOnBatteries>false</StopIfGoingOnBatteries><AllowHardTerminate>true</AllowHardTerminate><StartWhenAvailable>true</StartWhenAvailable><RunOnlyIfNetworkAvailable>false</RunOnlyIfNetworkAvailable><IdleSettings><StopOnIdleEnd>false</StopOnIdleEnd><RestartOnIdle>false</RestartOnIdle></IdleSettings><AllowStartOnDemand>true</AllowStartOnDemand><Enabled>true</Enabled><Hidden>true</Hidden><RunOnlyIfIdle>false</RunOnlyIfIdle><WakeToRun>false</WakeToRun><ExecutionTimeLimit>PT0S</ExecutionTimeLimit><Priority>7</Priority></Settings>$\r$\n'
    FileWriteUTF16LE $3 '<Actions Context="Author"><Exec><Command><![CDATA[$1]]></Command><Arguments><![CDATA[$2]]></Arguments></Exec></Actions>$\r$\n'
    FileWriteUTF16LE $3 '</Task>$\r$\n'
    FileClose $3

    nsExec::Exec 'schtasks /Create /F /TN "HYPERSPACE Key" /XML "$TEMP\hs-keytask.xml"'
    Pop $3
    Delete "$TEMP\hs-keytask.xml"
    ${if} $3 == 0
      nsExec::Exec 'schtasks /Run /TN "HYPERSPACE Key"'
      Pop $3
    ${endIf}
    ${if} $3 != 0
      Exec '$0'
    ${endIf}

    ; Start menu "NitroSense (open)": opens NitroSense on purpose while the key helper is on
    CreateShortCut "$SMPROGRAMS\NitroSense (open).lnk" "$INSTDIR\resources\HyperCore.exe" "--open-nitrosense" "$INSTDIR\resources\HyperCore.exe" 0
  ${endIf}
  Pop $5
  Pop $4
  Pop $3
  Pop $2
  Pop $1
!macroend

; a real uninstall (not an update): ask the background regulator to hand the fans back to the laptop and remove
; its own scheduled task (it runs as admin, this uninstaller doesn't: so it does the admin part itself, no prompt).
; If it isn't running, it cleans up by itself the next time its task starts and finds HYPERSPACE gone.
!macro customUnInit
  ${ifNot} ${isUpdated}
    nsExec::Exec '"$INSTDIR\resources\HyperCore.exe" --regulator-stop --uninstall'
  ${endIf}
  nsExec::Exec 'taskkill /F /IM HyperCore.exe'
!macroend

; an update runs the old uninstaller first: only a real uninstall forgets the watcher, its task and the shortcut
!macro customUnInstall
  ${ifNot} ${isUpdated}
    DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "HYPERSPACE Key"
    nsExec::Exec 'schtasks /Delete /TN "HYPERSPACE Key" /F'
    Pop $0
    Delete "$SMPROGRAMS\NitroSense (open).lnk"
  ${endIf}
!macroend
