//! The version of the app is the one of ../package.json (the release scripts bump it there), and the executable gets the
//! icon and the details of the app (its file properties in Windows).

use std::fs;

fn main() {
    println!("cargo:rerun-if-changed=../package.json");
    println!("cargo:rerun-if-changed=../icons/Wavyn-Moderation.ico");

    let package: serde_json::Value =
        serde_json::from_str(&fs::read_to_string("../package.json").expect("../package.json"))
            .expect("package.json");
    let version = package["version"]
        .as_str()
        .expect("version of package.json")
        .to_string();
    println!("cargo:rustc-env=WAVYN_VERSION={version}");

    if std::env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("windows") {
        let mut resource = winresource::WindowsResource::new();
        resource
            .set_icon("../icons/Wavyn-Moderation.ico")
            .set("ProductName", "Wavyn - Moderation")
            .set("FileDescription", "Wavyn - Moderation")
            .set("CompanyName", "XtoManuel")
            .set("LegalCopyright", "XtoManuel")
            .set("OriginalFilename", "Wavyn - Moderation.exe")
            .set("ProductVersion", &version)
            .set("FileVersion", &version);
        resource.compile().expect("Windows resources");
    }
}
