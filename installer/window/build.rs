// The icon, the name in Task Manager and the manifest (sharp text on any screen, no administrator question).
fn main() {
    println!("cargo:rerun-if-changed=../icon.ico");
    println!("cargo:rerun-if-changed=ui");
    if std::env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("windows") {
        let mut r = winresource::WindowsResource::new();
        r.set_icon("../icon.ico").set("ProductName", "Скайнет").set("FileDescription", "Скайнет").set_manifest(include_str!("../setup.manifest"));
        r.compile().expect("ресурси Windows (потрібен windres з mingw-w64)");
    }
}
