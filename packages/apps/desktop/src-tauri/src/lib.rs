//! The desktop app. It runs the pane-ade server as a sidecar (or attaches to one that already
//! runs on the default port), opens a window on its loopback URL, and keeps running in the tray
//! when the window is closed. The UI talks to the server over its own tRPC/WebSocket, as it does
//! in a browser; the window gets no Tauri commands. Quit in the tray stops the sidecar it started.

use std::io::{Read, Write};
use std::net::{SocketAddr, TcpListener, TcpStream};
use std::sync::Mutex;
use std::thread;
use std::time::{Duration, Instant};

use tauri::menu::{CheckMenuItem, Menu, MenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{App, AppHandle, Manager, RunEvent, WebviewUrl, WebviewWindowBuilder, Wry, WindowEvent};
use tauri_plugin_shell::process::{CommandChild, CommandEvent};
use tauri_plugin_shell::ShellExt;

mod settings;
use settings::{Remote, DEFAULT_PORT};
/// The server binary bundled next to the app (`externalBin` in `tauri.conf.json`).
const SIDECAR: &str = "pane-ade-server";
/// How long the sidecar has to start answering before the app gives up.
const START_TIMEOUT: Duration = Duration::from_secs(20);
/// How long the sidecar has to stop after SIGTERM before it is killed (Unix only: Windows kills it).
#[cfg(unix)]
const STOP_TIMEOUT: Duration = Duration::from_secs(5);

/// The sidecar this shell started. `None` when it attached to a server that was already running.
/// The second slot holds the Windows job the sidecar belongs to (see `job`).
#[derive(Default)]
struct Sidecar(
    Mutex<Option<CommandChild>>,
    // Held only to keep the job alive: nothing reads it, and its drop is what stops the sidecar.
    #[cfg_attr(not(windows), allow(dead_code))] Mutex<Option<JobGuard>>,
);

#[cfg(windows)]
type JobGuard = job::Job;
#[cfg(not(windows))]
type JobGuard = ();

/// Windows has no SIGTERM, so a sidecar that outlives a force-stopped app would be orphaned.
/// A job object that kills its processes when its last handle closes makes the OS stop the
/// sidecar with the app, even when the app is killed or crashes.
#[cfg(windows)]
mod job {
    use std::io;
    use std::mem::{size_of, zeroed};
    use windows_sys::Win32::Foundation::{CloseHandle, HANDLE};
    use windows_sys::Win32::System::JobObjects::{
        AssignProcessToJobObject, CreateJobObjectW, JobObjectExtendedLimitInformation,
        SetInformationJobObject, JOBOBJECT_EXTENDED_LIMIT_INFORMATION,
        JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE,
    };
    use windows_sys::Win32::System::Threading::{OpenProcess, PROCESS_SET_QUOTA, PROCESS_TERMINATE};

    pub struct Job(HANDLE);

    // SAFETY: a job handle is a kernel object; it may be used and closed from any thread.
    unsafe impl Send for Job {}

    impl Job {
        /// A job that kills the process `pid` and anything it starts once the job's handle closes.
        pub fn kill_on_close(pid: u32) -> io::Result<Job> {
            // SAFETY: every call takes handles and sizes this function builds and checks; the
            // handles are closed on every error path.
            unsafe {
                let job = CreateJobObjectW(std::ptr::null(), std::ptr::null());
                if job.is_null() {
                    return Err(io::Error::last_os_error());
                }
                let job = Job(job);
                let mut limits: JOBOBJECT_EXTENDED_LIMIT_INFORMATION = zeroed();
                limits.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
                let set = SetInformationJobObject(
                    job.0,
                    JobObjectExtendedLimitInformation,
                    (&limits as *const JOBOBJECT_EXTENDED_LIMIT_INFORMATION).cast(),
                    size_of::<JOBOBJECT_EXTENDED_LIMIT_INFORMATION>() as u32,
                );
                if set == 0 {
                    return Err(io::Error::last_os_error());
                }
                let process = OpenProcess(PROCESS_SET_QUOTA | PROCESS_TERMINATE, 0, pid);
                if process.is_null() {
                    return Err(io::Error::last_os_error());
                }
                let assigned = AssignProcessToJobObject(job.0, process);
                let error = io::Error::last_os_error();
                CloseHandle(process);
                if assigned == 0 {
                    return Err(error);
                }
                Ok(job)
            }
        }
    }

    impl Drop for Job {
        fn drop(&mut self) {
            // SAFETY: the handle was opened by `CreateJobObjectW` and is closed only here.
            unsafe { CloseHandle(self.0) };
        }
    }
}

/// A free loopback port: bind port 0, read the port the system chose, release it.
fn free_port() -> std::io::Result<u16> {
    Ok(TcpListener::bind("127.0.0.1:0")?.local_addr()?.port())
}

/// True when a pane-ade server answers on `port`. Its page carries the `pane-ade` title.
fn is_pane_ade(port: u16) -> bool {
    let addr = SocketAddr::from(([127, 0, 0, 1], port));
    let Ok(mut stream) = TcpStream::connect_timeout(&addr, Duration::from_millis(300)) else {
        return false;
    };
    let _ = stream.set_read_timeout(Some(Duration::from_millis(800)));
    if stream.write_all(b"GET / HTTP/1.0\r\nHost: 127.0.0.1\r\n\r\n").is_err() {
        return false;
    }
    let mut reply = String::new();
    let _ = stream.read_to_string(&mut reply);
    reply.starts_with("HTTP/1.") && reply.contains(" 200 ") && reply.contains("<title>pane-ade</title>")
}

/// Waits until a pane-ade server answers on `port`, or gives up after `START_TIMEOUT`.
fn wait_until_ready(port: u16) -> bool {
    let started = Instant::now();
    while started.elapsed() < START_TIMEOUT {
        if is_pane_ade(port) {
            return true;
        }
        thread::sleep(Duration::from_millis(100));
    }
    false
}

/// Stops the sidecar: SIGTERM first so the server closes its services, then SIGKILL after
/// `STOP_TIMEOUT`. Windows has no SIGTERM, so it is killed directly.
fn stop_sidecar(child: CommandChild) {
    #[cfg(unix)]
    {
        let pid = child.pid() as libc::pid_t;
        // SAFETY: `kill` takes a pid and a signal; it does not touch memory of this process.
        unsafe { libc::kill(pid, libc::SIGTERM) };
        let started = Instant::now();
        // Signal 0 checks whether the process still exists.
        while started.elapsed() < STOP_TIMEOUT && unsafe { libc::kill(pid, 0) } == 0 {
            thread::sleep(Duration::from_millis(100));
        }
    }
    let _ = child.kill();
}

/// Starts the server and returns the URL of its window, or an error message. Loopback only, on a
/// free port, unless remote access is on: then all interfaces, on the configured port, so a
/// remote client knows where to connect.
fn start_server(app: &AppHandle, remote: &Remote) -> Result<String, String> {
    if !remote.enabled && is_pane_ade(DEFAULT_PORT) {
        return Ok(format!("http://127.0.0.1:{DEFAULT_PORT}"));
    }
    let (host, port) = if remote.enabled {
        (settings::ALL_INTERFACES, remote.port)
    } else {
        (
            "127.0.0.1",
            free_port().map_err(|error| format!("no free loopback port: {error}"))?,
        )
    };
    // The host and port are passed explicitly: the environment may carry PANE_ADE_HOST or
    // PANE_ADE_PORT (a pane-ade pane does), which must not change what this app exposes.
    let (mut events, child) = app
        .shell()
        .sidecar(SIDECAR)
        .map_err(|error| format!("the pane-ade server is missing: {error}"))?
        .args(["--host", host, "--port", &port.to_string()])
        .spawn()
        .map_err(|error| format!("the pane-ade server did not start: {error}"))?;
    // The server's output is the only place a startup error shows, so it goes to this app's stderr.
    thread::spawn(move || {
        while let Some(event) = events.blocking_recv() {
            match event {
                CommandEvent::Stdout(line) | CommandEvent::Stderr(line) => {
                    eprintln!("{}", String::from_utf8_lossy(&line));
                }
                CommandEvent::Terminated(_) => break,
                _ => {}
            }
        }
    });
    let pid = child.pid();
    *app.state::<Sidecar>().0.lock().map_err(|error| error.to_string())? = Some(child);
    #[cfg(windows)]
    {
        let job = job::Job::kill_on_close(pid)
            .map_err(|error| format!("could not tie the server to the app: {error}"))?;
        *app.state::<Sidecar>().1.lock().map_err(|error| error.to_string())? = Some(job);
    }
    #[cfg(not(windows))]
    let _ = pid;
    if !wait_until_ready(port) {
        return Err(format!("the pane-ade server did not answer on port {port}"));
    }
    Ok(format!("http://127.0.0.1:{port}"))
}

/// Brings the main window back from the tray.
fn show_main(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.show();
        let _ = window.unminimize();
        let _ = window.set_focus();
    }
}

/// The remote-access state: what the config file says, what the running server was started with,
/// and the tray item that shows both.
#[derive(Default)]
struct RemoteState {
    saved: bool,
    applied: bool,
    item: Option<CheckMenuItem<Wry>>,
}

/// Shows the saved state in the tray: a checkmark, and a note while a restart is still due.
fn refresh_remote_item(state: &RemoteState) {
    if let Some(item) = &state.item {
        let text = if state.saved == state.applied {
            "Remote access"
        } else {
            "Remote access (restart to apply)"
        };
        let _ = item.set_text(text);
        let _ = item.set_checked(state.saved);
    }
}

/// Flips remote access in the config file. The running server keeps its setting until a restart.
fn toggle_remote(app: &AppHandle) {
    let state = app.state::<Mutex<RemoteState>>();
    let Ok(mut state) = state.lock() else { return };
    match settings::write_remote(!state.saved) {
        Ok(remote) => {
            state.saved = remote.enabled;
            refresh_remote_item(&state);
        }
        Err(error) => eprintln!("pane-ade: could not save remote access: {error}"),
    }
}

/// Stops the server this app started and starts it again with the saved remote settings, then
/// reloads the window. A server the app only attached to is not restarted: it is not the app's.
fn restart_server(app: &AppHandle) {
    let handle = app.clone();
    thread::spawn(move || {
        let sidecar = handle.state::<Sidecar>();
        let child = sidecar.0.lock().ok().and_then(|mut slot| slot.take());
        let Some(child) = child else {
            eprintln!("pane-ade: the server is not this app's, so it is not restarted");
            return;
        };
        stop_sidecar(child);
        // Dropping the job ends the sidecar's job on Windows; the process is already stopped.
        if let Ok(mut slot) = sidecar.1.lock() {
            slot.take();
        }
        let remote = match settings::read_remote() {
            Ok(remote) => remote,
            Err(error) => {
                eprintln!("pane-ade: {error}");
                return;
            }
        };
        match start_server(&handle, &remote) {
            Ok(url) => {
                if let (Some(window), Ok(url)) = (handle.get_webview_window("main"), url.parse()) {
                    let _ = window.navigate(url);
                }
                let state = handle.state::<Mutex<RemoteState>>();
                let snapshot = match state.lock() {
                    Ok(mut state) => {
                        state.applied = remote.enabled;
                        Some(RemoteState {
                            saved: state.saved,
                            applied: state.applied,
                            item: state.item.clone(),
                        })
                    }
                    Err(_) => None,
                };
                if let Some(snapshot) = snapshot {
                    let _ = handle.run_on_main_thread(move || refresh_remote_item(&snapshot));
                }
            }
            Err(message) => eprintln!("pane-ade: {message}"),
        }
    });
}

/// The tray icon: a left click or "Show" brings the window back, "Quit" exits the app.
/// Without a tray (Linux with no appindicator library) the error is logged and the app still runs.
fn install_tray(app: &App) -> tauri::Result<()> {
    let show = MenuItem::with_id(app, "show", "Show pane-ade", true, None::<&str>)?;
    let remote_saved = app.state::<Mutex<RemoteState>>().lock().map(|s| s.saved).unwrap_or(false);
    let remote = CheckMenuItem::with_id(app, "remote", "Remote access", true, remote_saved, None::<&str>)?;
    let restart = MenuItem::with_id(app, "restart", "Restart server", true, None::<&str>)?;
    let quit = MenuItem::with_id(app, "quit", "Quit pane-ade", true, None::<&str>)?;
    let menu = Menu::with_items(app, &[&show, &remote, &restart, &quit])?;
    if let Ok(mut state) = app.state::<Mutex<RemoteState>>().lock() {
        state.item = Some(remote);
    }
    let mut tray = TrayIconBuilder::new()
        .menu(&menu)
        .tooltip("pane-ade")
        .on_menu_event(|app, event| match event.id().as_ref() {
            "show" => show_main(app),
            "remote" => toggle_remote(app),
            "restart" => restart_server(app),
            "quit" => app.exit(0),
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                show_main(tray.app_handle());
            }
        });
    if let Some(icon) = app.default_window_icon() {
        tray = tray.icon(icon.clone());
    }
    tray.build(app)?;
    Ok(())
}

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_shell::init())
        .manage(Sidecar::default())
        .manage(Mutex::new(RemoteState::default()))
        .setup(|app| {
            let remote = settings::read_remote().unwrap_or_else(|error| {
                eprintln!("pane-ade: {error}; starting without remote access");
                Remote { enabled: false, port: DEFAULT_PORT, token: String::new() }
            });
            if let Ok(mut state) = app.state::<Mutex<RemoteState>>().lock() {
                state.saved = remote.enabled;
                state.applied = remote.enabled;
            }
            if let Err(error) = install_tray(app) {
                eprintln!("pane-ade: no tray icon ({error}); close the window to quit");
            }
            let handle = app.handle().clone();
            // Starting waits on the server, so it runs off the main thread; the window opens
            // when the server answers, or shows the error.
            thread::spawn(move || match start_server(&handle, &remote) {
                Ok(url) => {
                    let url = url.parse().expect("a loopback URL is valid");
                    let built = WebviewWindowBuilder::new(&handle, "main", WebviewUrl::External(url))
                        .title("pane-ade")
                        .inner_size(1280.0, 800.0)
                        .build();
                    match built {
                        Ok(window) => {
                            // Closing the window hides it to the tray; the tray's Quit exits.
                            let hide = window.clone();
                            window.on_window_event(move |event| {
                                if let WindowEvent::CloseRequested { api, .. } = event {
                                    api.prevent_close();
                                    let _ = hide.hide();
                                }
                            });
                        }
                        Err(error) => eprintln!("pane-ade: could not open the window: {error}"),
                    }
                }
                Err(message) => eprintln!("pane-ade: {message}"),
            });
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("error while building the pane-ade desktop app")
        .run(|app, event| {
            if let RunEvent::Exit = event {
                if let Ok(mut slot) = app.state::<Sidecar>().0.lock() {
                    if let Some(child) = slot.take() {
                        stop_sidecar(child);
                    }
                }
            }
        });
}
