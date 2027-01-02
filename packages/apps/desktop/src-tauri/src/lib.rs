//! The desktop shell. It runs the pane-ade server as a sidecar (or attaches to one that already
//! runs on the default port), opens a window on its loopback URL, and stops the sidecar it
//! started when the app exits. The UI talks to the server over its own tRPC/WebSocket, as it
//! does in a browser; the window gets no Tauri commands.

use std::io::{Read, Write};
use std::net::{SocketAddr, TcpListener, TcpStream};
use std::sync::Mutex;
use std::thread;
use std::time::{Duration, Instant};

use tauri::{Manager, RunEvent, WebviewUrl, WebviewWindowBuilder};
use tauri_plugin_shell::process::{CommandChild, CommandEvent};
use tauri_plugin_shell::ShellExt;

/// The server's default port (`config.port` in `@pane-ade/core`).
const DEFAULT_PORT: u16 = 4780;
/// How long the sidecar has to start answering before the app gives up.
const START_TIMEOUT: Duration = Duration::from_secs(20);
/// How long the sidecar has to stop after SIGTERM before it is killed (Unix only: Windows kills it).
#[cfg(unix)]
const STOP_TIMEOUT: Duration = Duration::from_secs(5);

/// The sidecar this shell started. `None` when it attached to a server that was already running.
#[derive(Default)]
struct Sidecar(Mutex<Option<CommandChild>>);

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

/// Starts the server on a free port and returns the URL of its window, or an error message.
fn start_server(app: &tauri::AppHandle) -> Result<String, String> {
    if is_pane_ade(DEFAULT_PORT) {
        return Ok(format!("http://127.0.0.1:{DEFAULT_PORT}"));
    }
    let port = free_port().map_err(|error| format!("no free loopback port: {error}"))?;
    // The host and port are passed explicitly: the environment may carry PANE_ADE_HOST or
    // PANE_ADE_PORT (a pane-ade pane does), which must not widen the bind to the network.
    let (mut events, child) = app
        .shell()
        .sidecar("pane-ade")
        .map_err(|error| format!("the pane-ade sidecar is missing: {error}"))?
        .args(["--host", "127.0.0.1", "--port", &port.to_string()])
        .spawn()
        .map_err(|error| format!("the pane-ade sidecar did not start: {error}"))?;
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
    *app.state::<Sidecar>().0.lock().map_err(|error| error.to_string())? = Some(child);
    if !wait_until_ready(port) {
        return Err(format!("the pane-ade server did not answer on port {port}"));
    }
    Ok(format!("http://127.0.0.1:{port}"))
}

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_shell::init())
        .manage(Sidecar::default())
        .setup(|app| {
            let handle = app.handle().clone();
            // Starting waits on the server, so it runs off the main thread; the window opens
            // when the server answers, or shows the error.
            thread::spawn(move || match start_server(&handle) {
                Ok(url) => {
                    let url = url.parse().expect("a loopback URL is valid");
                    if let Err(error) = WebviewWindowBuilder::new(&handle, "main", WebviewUrl::External(url))
                        .title("pane-ade")
                        .inner_size(1280.0, 800.0)
                        .build()
                    {
                        eprintln!("pane-ade: could not open the window: {error}");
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
