fn main() {
    println!("cargo:rerun-if-env-changed=ATLAS_NATIVE_SOURCE");
    // macOS links an extension module differently; elsewhere this adds nothing.
    pyo3_build_config::add_extension_module_link_args();
}
