//! Zero-dependency systemd sd_notify helper for Linux ARM64 reliability.
//! Sends READY=1 / WATCHDOG=1 / STOPPING=1 over $NOTIFY_SOCKET when running under systemd;
//! cleanly no-ops on macOS or interactive dev shells.

#[cfg(unix)]
pub fn notify(state: &str) {
    use std::os::unix::net::UnixDatagram;
    let Ok(socket_path) = std::env::var("NOTIFY_SOCKET") else {
        return;
    };
    if socket_path.is_empty() {
        return;
    }
    if let Ok(sock) = UnixDatagram::unbound() {
        let _ = sock.send_to(state.as_bytes(), &socket_path);
    }
}

#[cfg(not(unix))]
pub fn notify(_state: &str) {}
