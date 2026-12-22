fn main() {
    // Лише дві команди, і кожна дозволена окремим правилом у capabilities/.
    tauri_build::try_build(
        tauri_build::Attributes::new()
            .app_manifest(tauri_build::AppManifest::new().commands(&["backend_info", "desk_window"])),
    )
    .expect("помилка tauri-build");
}
