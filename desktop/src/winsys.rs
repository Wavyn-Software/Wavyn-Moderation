//! Windows: the registry (the identity of the notifications, the protocol of their buttons, starting with Windows), the
//! notifications, opening the browser and the processes that hold the ports.

use crate::i18n::tr;
use std::os::windows::process::CommandExt;
use std::path::{Path, PathBuf};
use std::process::Command;

use windows::Data::Xml::Dom::XmlDocument;
use windows::UI::Notifications::{ToastNotification, ToastNotificationManager};
use windows::Win32::System::Com::{COINIT_MULTITHREADED, CoInitializeEx};
use windows::Win32::UI::Shell::ShellExecuteW;
use windows::Win32::UI::WindowsAndMessaging::SW_SHOWNORMAL;
use windows::core::{HSTRING, PCWSTR, w};
use winreg::RegKey;
use winreg::enums::HKEY_CURRENT_USER;

pub const APP_NAME: &str = "Wavyn - Moderation";

/// The name in the tray and in the title of the window: in development it says so, not to mistake it for the installed
/// app when both are open.
pub fn shown_name(dev: bool) -> String {
    if dev {
        format!("{APP_NAME} (DEV)")
    } else {
        APP_NAME.to_string()
    }
}
pub const APP_USER_MODEL_ID: &str = "com.xtomanuel.wavyn-moderation";
/// The buttons of the notifications (and clicking them) open wavyn-moderation://notification/<action>.
pub const NOTIFICATION_PROTOCOL: &str = "wavyn-moderation";

pub const CREATE_NO_WINDOW: u32 = 0x0800_0000;
const RUN_KEY: &str = r"Software\Microsoft\Windows\CurrentVersion\Run";
/// The argument Windows starts the app with: a second instance with it doesn't open the window.
pub const STARTUP_ARG: &str = "--startup";

fn system32(name: &str) -> PathBuf {
    let root = std::env::var_os("SystemRoot")
        .map(PathBuf::from)
        .unwrap_or_else(|| PathBuf::from(r"C:\Windows"));
    root.join("System32").join(name)
}

fn exe_path() -> String {
    std::env::current_exe()
        .map(|p| p.display().to_string())
        .unwrap_or_default()
}

/// The name and the icon of the notifications for the AppUserModelID (without them Windows shows the exe name), and the
/// protocol of their buttons, which opens this exe with the URI (a second instance passes it to the running one). In
/// development with --dev, so the URI reaches the development instance.
pub fn register_identity(icons: &Path, dev: bool) -> anyhow::Result<()> {
    let hkcu = RegKey::predef(HKEY_CURRENT_USER);
    let (key, _) = hkcu.create_subkey(format!(
        r"Software\Classes\AppUserModelId\{APP_USER_MODEL_ID}"
    ))?;
    key.set_value("DisplayName", &APP_NAME)?;
    let png = icons.join("Wavyn-Moderation.png");
    let icon = if png.exists() {
        png
    } else {
        icons.join("Wavyn-Moderation.ico")
    };
    key.set_value("IconUri", &icon.display().to_string())?;

    let exe = exe_path();
    let (protocol, _) = hkcu.create_subkey(format!(r"Software\Classes\{NOTIFICATION_PROTOCOL}"))?;
    protocol.set_value("", &format!("URL:{NOTIFICATION_PROTOCOL}"))?;
    protocol.set_value("URL Protocol", &"")?;
    let (command, _) = protocol.create_subkey(r"shell\open\command")?;
    let flag = if dev { " --dev" } else { "" };
    command.set_value("", &format!("\"{exe}\"{flag} \"%1\""))?;
    Ok(())
}

/// Whether a command of the Run key opens an exe with that name, in any folder (with or without quotes and arguments).
fn command_opens(command: &str, exe_name: &str) -> bool {
    let command = command.trim().to_lowercase();
    let program = match command.strip_prefix('"') {
        Some(quoted) => quoted.split('"').next().unwrap_or_default(),
        None => command
            .find(".exe")
            .map_or("", |end| &command[..end + ".exe".len()]),
    };
    program
        .rsplit_once('\\')
        .is_some_and(|(_, name)| name == exe_name.to_lowercase())
}

/// Whether a value of the Run key starts this app: by its name (the previous versions used the AppUserModelID) or its
/// exe.
fn starts_this_app(name: &str, command: &str, exe_name: &str) -> bool {
    name.eq_ignore_ascii_case(APP_NAME)
        || name.eq_ignore_ascii_case(APP_USER_MODEL_ID)
        || command_opens(command, exe_name)
}

/// Starting with Windows (HKCU Run), leaving the registry as the setting says: enabled, only the value of the app (with
/// another one Windows would open it twice, and the second time shows the window); disabled, none.
pub fn set_auto_start(enabled: bool) -> anyhow::Result<()> {
    let exe = exe_path();
    let exe_name = exe.rsplit('\\').next().unwrap_or_default();
    let hkcu = RegKey::predef(HKEY_CURRENT_USER);
    let (run, _) = hkcu.create_subkey(RUN_KEY)?;
    let names: Vec<String> = run
        .enum_values()
        .filter_map(|value| value.ok().map(|(name, _)| name))
        .collect();
    for name in names {
        if enabled && name.eq_ignore_ascii_case(APP_NAME) {
            continue;
        }
        let command: String = run.get_value(&name).unwrap_or_default();
        if starts_this_app(&name, &command, exe_name) {
            run.delete_value(&name)?;
            tracing::info!("Quitado del inicio de Windows: {name}");
        }
    }
    if enabled {
        run.set_value(APP_NAME, &format!("\"{exe}\" {STARTUP_ARG}"))?;
    }
    Ok(())
}

pub fn open_in_browser(url: &str) {
    if let Err(e) = open_url(url) {
        tracing::error!("{e}");
    }
}

/// Opens a URL with the browser of the system.
pub fn open_url(url: &str) -> anyhow::Result<()> {
    let result = unsafe {
        ShellExecuteW(
            None,
            w!("open"),
            &HSTRING::from(url),
            PCWSTR::null(),
            PCWSTR::null(),
            SW_SHOWNORMAL,
        )
    };
    // Values up to 32 are errors
    if result.0 as usize <= 32 {
        anyhow::bail!(tr!(
            "desktop.app.couldntOpenCode",
            url = url,
            code = result.0 as usize
        ));
    }
    Ok(())
}

pub fn escape_xml(value: &str) -> String {
    value
        .replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
        .replace('\'', "&apos;")
}

/// file:/// URI of an icon, for the toast XML.
pub fn icon_uri(icon: &Path) -> String {
    let path = icon.display().to_string().replace('\\', "/");
    escape_xml(&format!(
        "file:///{}",
        percent_encoding::utf8_percent_encode(&path, PATH_SET)
    ))
}

const PATH_SET: &percent_encoding::AsciiSet = &percent_encoding::CONTROLS
    .add(b' ')
    .add(b'"')
    .add(b'#')
    .add(b'%')
    .add(b'<')
    .add(b'>')
    .add(b'?')
    .add(b'`')
    .add(b'{')
    .add(b'}');

/// Shows a notification (toast XML) with the identity of the app. Returns it, to listen to its events.
pub fn show_toast(xml: &str) -> anyhow::Result<ToastNotification> {
    unsafe {
        let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
    }
    let document = XmlDocument::new()?;
    document.LoadXml(&HSTRING::from(xml))?;
    let toast = ToastNotification::CreateToastNotification(&document)?;
    let notifier =
        ToastNotificationManager::CreateToastNotifierWithId(&HSTRING::from(APP_USER_MODEL_ID))?;
    notifier.Show(&toast)?;
    Ok(toast)
}

pub fn notify(xml: &str) {
    if let Err(e) = show_toast(xml) {
        tracing::error!("Error mostrando la notificación: {e}");
    }
}

/// A notification with a title and a text, without buttons.
pub fn notify_text(icon: &Path, title: &str, body: &str) {
    notify(&format!(
        r#"<toast><visual><binding template="ToastGeneric"><image placement="appLogoOverride" src="{}" /><text>{}</text><text>{}</text></binding></visual><audio silent="true" /></toast>"#,
        icon_uri(icon),
        escape_xml(title),
        escape_xml(body)
    ));
}

pub struct PortOwner {
    pub port: u16,
    pub pid: u32,
    pub name: String,
}

/// The processes listening on the ports (sockets without a remote port: on some Windows they have no state).
pub fn port_owners(ports: &[u16]) -> Vec<PortOwner> {
    let list = ports
        .iter()
        .map(u16::to_string)
        .collect::<Vec<_>>()
        .join(",");
    let command = format!(
        "Get-NetTCPConnection -LocalPort {list} -ErrorAction SilentlyContinue | Where-Object {{ $_.RemotePort -eq 0 }} | \
         Select-Object LocalPort, OwningProcess -Unique | \
         ForEach-Object {{ \"$($_.LocalPort) $($_.OwningProcess) $((Get-Process -Id $_.OwningProcess -ErrorAction SilentlyContinue).ProcessName)\" }}"
    );
    let output = Command::new(system32(r"WindowsPowerShell\v1.0\powershell.exe"))
        .args(["-NoProfile", "-NonInteractive", "-Command", &command])
        .creation_flags(CREATE_NO_WINDOW)
        .output();
    let Ok(output) = output else {
        return Vec::new();
    };
    let own = std::process::id();
    String::from_utf8_lossy(&output.stdout)
        .lines()
        .filter_map(|line| {
            let mut parts = line.trim().splitn(3, ' ');
            let port: u16 = parts.next()?.parse().ok()?;
            let pid: u32 = parts.next()?.parse().ok()?;
            let name = parts
                .next()
                .filter(|n| !n.is_empty())
                .unwrap_or(tr!("desktop.ports.unknown"))
                .to_string();
            (pid > 0 && pid != own).then_some(PortOwner { port, pid, name })
        })
        .collect()
}

/// Kills a process and its children.
pub fn kill_tree(pid: u32, name: &str) {
    tracing::info!("Cerrando {name} (PID {pid})...");
    let result = Command::new(system32("taskkill.exe"))
        .args(["/PID", &pid.to_string(), "/T", "/F"])
        .creation_flags(CREATE_NO_WINDOW)
        .output();
    if let Err(e) = result {
        tracing::warn!("taskkill {name}: {e}");
    }
}

/// Starts a program apart from this one (the installer, which closes this app and opens it again).
pub fn spawn_detached(program: &Path, args: &[&str]) -> anyhow::Result<()> {
    const DETACHED_PROCESS: u32 = 0x0000_0008;
    const CREATE_NEW_PROCESS_GROUP: u32 = 0x0000_0200;
    Command::new(program)
        .args(args)
        .creation_flags(DETACHED_PROCESS | CREATE_NEW_PROCESS_GROUP)
        .spawn()?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    const EXE: &str = "My App.exe";

    #[test]
    fn the_values_that_start_the_app_are_recognized() {
        for command in [
            r#""C:\Apps\My App\My App.exe""#,
            r#""c:\apps\my app\my app.exe" --startup"#,
            r"C:\Apps\My App\My App.exe",
            r"D:\Old\My App.exe --startup",
        ] {
            assert!(starts_this_app("other", command, EXE), "{command}");
        }
        for name in [APP_NAME, APP_USER_MODEL_ID] {
            assert!(starts_this_app(name, "", EXE), "{name}");
        }
    }

    #[test]
    fn the_values_of_other_apps_are_kept() {
        for command in [
            "",
            r#""C:\Apps\My App\Other.exe""#,
            r"C:\Apps\Not My App.exe",
            r#""C:\Apps\Other.exe" "C:\Apps\My App\My App.exe""#,
            r"C:\Apps\Other.exe C:\Apps\My App.exe",
        ] {
            assert!(!starts_this_app("other", command, EXE), "{command}");
        }
    }
}
