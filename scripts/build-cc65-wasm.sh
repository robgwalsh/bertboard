#!/bin/sh
# Builds cc65's assembler (ca65) and linker (ld65) as WebAssembly modules for
# WASI, into web/cc65/ (gitignored), so the web app can assemble programs.
#
#   scripts/build-cc65-wasm.sh
#
# Downloads, into target/cc65-wasm/:
#   - cc65's source at the commit pinned below (zlib licence), the same
#     commit as the native tools build-book-roms.sh uses, so both assemble
#     the book's chapters to identical bytes;
#   - wasi-sdk, the WebAssembly C toolchain (Apache-2.0 WITH LLVM-exception),
#     for this machine: about 200 MB, or 620 MB on Windows;
#   - the licence notices of wasi-libc, the C library linked into the
#     modules, which go into web/cc65/NOTICES.txt beside them.
# Everything is checked against pinned SHA-256 sums before anything runs.
set -eu

CC65_COMMIT=02647328e9d19ca765c3b209f619b0320335f2f0
CC65_SHA256=c93c5bf835c61a9ecc6a93e9ce08a2618824861df0e8d2ca247d1b1c9d140f96
# What `ca65 --version` reports, as cc65's own build would.
CC65_BUILD_ID="Git 0264732"
WASI_SDK_RELEASE=34
# The wasi-libc that wasi-sdk 34 was built from, for its licence notices.
WASI_LIBC_COMMIT=2e6fb9d8ee0cdf9e431fbcabe8af3115de000a13

case "$(uname -s)-$(uname -m)" in
    Linux-x86_64)
        sdk_platform=x86_64-linux
        sdk_sha256=b761e3a0721dbae9c09a0059e5fdb2bf917d1b4a8a7b430fb3b5aafb0984b2c4 ;;
    Darwin-arm64)
        sdk_platform=arm64-macos
        sdk_sha256=9c59398106b417f8f14913380fdf0097a8cc0ff4af9eb3ce0065a859e88d49e9 ;;
    Darwin-x86_64)
        sdk_platform=x86_64-macos
        sdk_sha256=87d27fa8adc68dee59bfbf2e22a6d34ef717c34d6bf1d8af2a56fc929d9ce0eb ;;
    MINGW*-x86_64 | MSYS*-x86_64)
        sdk_platform=x86_64-windows
        sdk_sha256=cccb5c323a9b34f0349a9b09e8804a0a7632c68c3310f4b5f437ed57d7e71d8f ;;
    *)
        echo "build-cc65-wasm: no pinned wasi-sdk for $(uname -s) $(uname -m)" >&2
        exit 1 ;;
esac

root=$(cd "$(dirname "$0")/.." && pwd)
work="$root/target/cc65-wasm"
out="$root/web/cc65"
sdk_name="wasi-sdk-$WASI_SDK_RELEASE.0-$sdk_platform"

# sha256 FILE: the file's SHA-256, with whichever tool this system has.
sha256() {
    if command -v sha256sum >/dev/null; then
        sha256sum "$1" | cut -d ' ' -f 1
    else
        shasum -a 256 "$1" | cut -d ' ' -f 1
    fi
}

# fetch URL FILE SHA256: download FILE unless present, then check its sum.
fetch() {
    if [ ! -f "$2" ]; then
        mkdir -p "$(dirname "$2")"
        curl --fail --silent --show-error --location --retry 3 --output "$2.part" "$1"
        mv "$2.part" "$2"
    fi
    actual=$(sha256 "$2")
    if [ "$actual" != "$3" ]; then
        echo "build-cc65-wasm: $2 has SHA-256 $actual, expected $3" >&2
        exit 1
    fi
}

fetch "https://github.com/cc65/cc65/archive/$CC65_COMMIT.tar.gz" \
    "$work/cc65-$CC65_COMMIT.tar.gz" "$CC65_SHA256"
fetch "https://github.com/WebAssembly/wasi-sdk/releases/download/wasi-sdk-$WASI_SDK_RELEASE/$sdk_name.tar.gz" \
    "$work/$sdk_name.tar.gz" "$sdk_sha256"

if [ ! -d "$work/cc65-$CC65_COMMIT" ]; then
    tar -xzf "$work/cc65-$CC65_COMMIT.tar.gz" -C "$work"
fi
if [ ! -d "$work/$sdk_name" ]; then
    tar -xzf "$work/$sdk_name.tar.gz" -C "$work"
fi

src="$work/cc65-$CC65_COMMIT/src"
sdk="$work/$sdk_name"
mkdir -p "$out"
for program in ca65 ld65; do
    # The search-path defaults name install directories, which the browser
    # does not have: programs bring every file they use. WASI has no process
    # IDs; only cl65's temporary file names use one, so a placeholder does.
    # Newer clang warns about a few variables cc65 sets but never reads.
    "$sdk/bin/clang" --target=wasm32-wasip1 --sysroot="$sdk/share/wasi-sysroot" \
        -O2 -Wall -Wextra -Wno-char-subscripts -Wno-unused-but-set-global \
        -D_WASI_EMULATED_GETPID -lwasi-emulated-getpid \
        -I "$src/common" \
        -DBUILD_ID="\"$CC65_BUILD_ID\"" \
        -DCA65_INC='""' -DLD65_LIB='""' -DLD65_OBJ='""' -DLD65_CFG='""' \
        "$src"/common/*.c "$src/$program"/*.c \
        -o "$out/$program.wasm"
done

# The modules contain cc65 and wasi-sdk's C library, wasi-libc, parts of
# which (musl and cloudlibc) ask for their notices to go with any binary.
# The web app links to the notices from the editor.
libc="https://raw.githubusercontent.com/WebAssembly/wasi-libc/$WASI_LIBC_COMMIT"
fetch "$libc/LICENSE" "$work/wasi-libc/LICENSE" \
    2711a8b5a5cdfef0e639f96c1aca12ae23d7d64a02d0507f1bdf14d2b27bbc3a
fetch "$libc/LICENSE-MIT" "$work/wasi-libc/LICENSE-MIT" \
    23f18e03dc49df91622fe2a76176497404e46ced8a715d9d2b67a7446571cca3
fetch "$libc/libc-top-half/musl/COPYRIGHT" "$work/wasi-libc/musl-COPYRIGHT" \
    b870108ec5e7790e9f9919064f1b9421d62d5f9b0e6c230c6adf7ea2da62e97b
fetch "$libc/libc-bottom-half/cloudlibc/LICENSE" "$work/wasi-libc/cloudlibc-LICENSE" \
    c8b789cf5a746611e6300a0cc7750dbf92b61912a709d04e639245f7290656d0
{
    echo "ca65.wasm and ld65.wasm are cc65's assembler and linker, compiled to"
    echo "WebAssembly with wasi-sdk $WASI_SDK_RELEASE. They contain the following software."
    echo
    echo "== cc65 ($CC65_COMMIT), zlib licence =="
    echo
    cat "$work/cc65-$CC65_COMMIT/LICENSE"
    echo
    echo "== wasi-libc ($WASI_LIBC_COMMIT), used under the MIT licence =="
    echo
    cat "$work/wasi-libc/LICENSE" "$work/wasi-libc/LICENSE-MIT"
    echo
    echo "== musl, part of wasi-libc =="
    echo
    cat "$work/wasi-libc/musl-COPYRIGHT"
    echo
    echo "== cloudlibc, part of wasi-libc =="
    echo
    cat "$work/wasi-libc/cloudlibc-LICENSE"
} > "$out/NOTICES.txt"
rm -f "$out/LICENSE"
echo "cc65: built $out/ca65.wasm and $out/ld65.wasm"
