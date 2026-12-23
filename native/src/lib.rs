//! Atlas's hot calculations, called from Python through `atlas.native`. Nothing here opens the
//! database: Python reads the rows and passes them in. See `docs/architecture/native.md`.

mod feeds;
mod habits;
mod time;

use pyo3::prelude::*;

/// The fingerprint of the sources this was built from, so Python can tell an old build.
const SOURCE: &str = match option_env!("ATLAS_NATIVE_SOURCE") {
    Some(source) => source,
    None => "",
};

#[pymodule]
fn atlas_native(module: &Bound<'_, PyModule>) -> PyResult<()> {
    module.add("SOURCE", SOURCE)?;
    module.add_class::<feeds::Feeds>()?;
    module.add_class::<habits::Marks>()?;
    module.add_class::<habits::Run>()
}
