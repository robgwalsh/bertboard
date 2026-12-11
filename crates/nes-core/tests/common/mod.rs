//! Helpers shared by the conformance tests.

use std::path::PathBuf;

/// Path of a file or directory under the workspace's `tests/roms/`.
pub(crate) fn test_data(name: &str) -> PathBuf {
    [
        env!("CARGO_MANIFEST_DIR"),
        "..",
        "..",
        "tests",
        "roms",
        name,
    ]
    .iter()
    .collect()
}
