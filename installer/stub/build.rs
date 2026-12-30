// The icon and the manifest, see window/build.rs.
fn main() {
    println!("cargo:rerun-if-changed=../icon.ico");
    if std::env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("windows") {
        let mut r = winresource::WindowsResource::new();
        r.set_icon("../icon.ico").set("ProductName", "Скайнет").set("FileDescription", "Встановлення Скайнета").set_manifest(include_str!("../setup.manifest"));
        r.compile().expect("ресурси Windows (потрібен windres з mingw-w64)");
    }
}
