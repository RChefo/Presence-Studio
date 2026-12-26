//! Name, icon and manifest for Windows.
//!
//! The manifest is not only cosmetic. Built together with the interface, the menu library needs
//! version 6 of the common controls, and without the manifest the program would not start. It also
//! keeps the tray menu sharp on screens with scaling.

fn main() {
    #[cfg(windows)]
    {
        println!("cargo:rerun-if-changed=build.rs");
        println!("cargo:rerun-if-changed=windows.manifest");
        println!("cargo:rerun-if-changed=../../app/src-tauri/icons/icon.ico");
        tauri_winres::WindowsResource::new()
            .set("ProductName", "Presence Studio")
            .set("FileDescription", "Presence Studio")
            .set_icon("../../app/src-tauri/icons/icon.ico")
            .set_manifest_file("windows.manifest")
            .compile_for_everything()
            .expect("the Windows resources");
    }
}
