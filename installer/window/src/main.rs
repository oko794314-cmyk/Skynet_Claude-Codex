//! The window of the installer. The same program is Uninstall.exe in the folder of Skynet.
//!
//!   window --setup Skynet-Setup.exe [/S] [/D=folder]   install or update; /S: no window, then start Skynet (an update from the app)
//!   window --setup Skynet-Setup.exe /U                   an update from the app: the window shows the progress by itself, then opens Skynet
//!   Uninstall.exe [/S]                                 copies itself aside and continues there as `--bye folder`
//!
//! The page (ui/) draws and asks through window.ipc; everything is done here, and answered with on({...}) in the page.
#![cfg_attr(windows, windows_subsystem = "windows")]

#[cfg(windows)]
mod win;
#[cfg(windows)]
mod app;

#[cfg(windows)]
fn main() {
    std::process::exit(app::main());
}

#[cfg(not(windows))]
fn main() {
    eprintln!("Лише для Windows");
}
