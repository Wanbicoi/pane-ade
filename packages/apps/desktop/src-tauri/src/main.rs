//! `pane-ade`. With no arguments it opens the desktop app. With arguments it runs the server's
//! command line (`pane-ade ctl ...`, `pane-ade daemon ...`), which is the bundled server binary
//! with the same arguments. `--headless` runs the server alone, in the terminal.

use std::process::{Command, ExitCode};

fn main() -> ExitCode {
    let args: Vec<String> = std::env::args().skip(1).collect();
    if args.is_empty() {
        detach_console();
        pane_ade_desktop_lib::run();
        return ExitCode::SUCCESS;
    }
    let forwarded: &[String] = if args.len() == 1 && args[0] == "--headless" {
        &[]
    } else {
        &args
    };
    run_server(forwarded)
}

/// Runs the bundled server with `args`, passing its output and exit code through.
fn run_server(args: &[String]) -> ExitCode {
    let server = match std::env::current_exe() {
        Ok(exe) => exe.with_file_name(format!("pane-ade-server{}", std::env::consts::EXE_SUFFIX)),
        Err(error) => {
            eprintln!("pane-ade: cannot find its own location: {error}");
            return ExitCode::FAILURE;
        }
    };
    match Command::new(&server).args(args).status() {
        Ok(status) => ExitCode::from(status.code().unwrap_or(1) as u8),
        Err(error) => {
            eprintln!("pane-ade: cannot start {}: {error}", server.display());
            ExitCode::FAILURE
        }
    }
}

/// On Windows a double-click opens a console window for this app; the desktop app has no use for
/// it, so the console is released. A terminal run keeps its console.
#[cfg(windows)]
fn detach_console() {
    // SAFETY: `FreeConsole` takes no arguments and only detaches this process from its console.
    unsafe { windows_sys::Win32::System::Console::FreeConsole() };
}

#[cfg(not(windows))]
fn detach_console() {}
