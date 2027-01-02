//! The remote-access settings the tray edits: `host` and `accessToken` in the config file the
//! server reads. Only those two keys change; every other key of the file is kept as it is.

use std::path::PathBuf;

use serde_json::{Map, Value};

/// The server's default port (`config.port` in `@pane-ade/core`).
pub const DEFAULT_PORT: u16 = 4780;
const LOOPBACK: &str = "127.0.0.1";
pub const ALL_INTERFACES: &str = "0.0.0.0";

/// Where the server reads its config: `PANE_ADE_CONFIG`, else `~/.config/pane-ade/config.json`.
pub fn config_path() -> Result<PathBuf, String> {
    if let Some(path) = std::env::var_os("PANE_ADE_CONFIG") {
        return Ok(PathBuf::from(path));
    }
    let home = std::env::var_os(if cfg!(windows) { "USERPROFILE" } else { "HOME" })
        .ok_or("no home folder to find the config in")?;
    Ok(PathBuf::from(home).join(".config").join("pane-ade").join("config.json"))
}

/// The config as a JSON object; a missing file is an empty object.
fn read_object(path: &PathBuf) -> Result<Map<String, Value>, String> {
    match std::fs::read_to_string(path) {
        Ok(text) => match serde_json::from_str::<Value>(&text) {
            Ok(Value::Object(map)) => Ok(map),
            Ok(_) => Err(format!("{} is not a JSON object", path.display())),
            Err(error) => Err(format!("{} is not valid JSON: {error}", path.display())),
        },
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(Map::new()),
        Err(error) => Err(format!("cannot read {}: {error}", path.display())),
    }
}

/// The remote-access state the config file holds.
#[derive(Clone, Debug, PartialEq)]
pub struct Remote {
    pub enabled: bool,
    pub port: u16,
    pub token: String,
}

/// Reads the remote state: enabled when `host` is not loopback.
pub fn read_remote() -> Result<Remote, String> {
    let object = read_object(&config_path()?)?;
    let host = object.get("host").and_then(Value::as_str).unwrap_or(LOOPBACK);
    let port = object
        .get("port")
        .and_then(Value::as_u64)
        .and_then(|port| u16::try_from(port).ok())
        .unwrap_or(DEFAULT_PORT);
    let token = object.get("accessToken").and_then(Value::as_str).unwrap_or("").to_owned();
    Ok(Remote { enabled: host != LOOPBACK && host != "localhost", port, token })
}

/// A random 32-character hex token, for a remote client to present once.
fn new_token() -> Result<String, String> {
    let mut bytes = [0u8; 16];
    getrandom::getrandom(&mut bytes).map_err(|error| format!("no random source: {error}"))?;
    Ok(bytes.iter().map(|byte| format!("{byte:02x}")).collect())
}

/// Saves the remote state: `host` becomes all interfaces or loopback. Turning it on keeps the
/// token already set, or makes one. Returns the state as saved.
pub fn write_remote(enabled: bool) -> Result<Remote, String> {
    let path = config_path()?;
    let mut object = read_object(&path)?;
    object.insert(
        "host".to_owned(),
        Value::String(if enabled { ALL_INTERFACES } else { LOOPBACK }.to_owned()),
    );
    let existing = object.get("accessToken").and_then(Value::as_str).unwrap_or("").to_owned();
    let token = if enabled && existing.is_empty() { new_token()? } else { existing };
    object.insert("accessToken".to_owned(), Value::String(token.clone()));
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent).map_err(|error| format!("cannot create {}: {error}", parent.display()))?;
    }
    let text = serde_json::to_string_pretty(&Value::Object(object)).map_err(|error| error.to_string())?;
    std::fs::write(&path, format!("{text}\n")).map_err(|error| format!("cannot write {}: {error}", path.display()))?;
    let port = read_remote()?.port;
    Ok(Remote { enabled, port, token })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn remote_round_trip_keeps_other_keys_and_token() {
        let dir = std::env::temp_dir().join(format!("pane-ade-settings-{}", std::process::id()));
        std::fs::create_dir_all(&dir).expect("a temp folder");
        let path = dir.join("config.json");
        std::fs::write(&path, r#"{"terminal":{"gpuAcceleration":true},"port":4790}"#).expect("a config");
        std::env::set_var("PANE_ADE_CONFIG", &path);

        let on = write_remote(true).expect("saved on");
        assert!(on.enabled);
        assert_eq!(on.token.len(), 32);
        assert_eq!(on.port, 4790);
        let text = std::fs::read_to_string(&path).expect("the file");
        assert!(text.contains("gpuAcceleration"), "other keys are kept");

        assert_eq!(write_remote(true).expect("saved again").token, on.token, "token is kept");
        let off = write_remote(false).expect("saved off");
        assert!(!off.enabled);
        assert_eq!(off.token, on.token, "disabling keeps the token");
        assert!(!read_remote().expect("read").enabled);

        std::env::remove_var("PANE_ADE_CONFIG");
        std::fs::remove_dir_all(&dir).ok();
    }
}
