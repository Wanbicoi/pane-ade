#!/bin/sh
# Installs the latest pane-ade release binary for Linux or macOS into ~/.local/bin.
# It downloads the binary and SHA256SUMS of the release, checks the digest, and installs nothing else.
#
#   curl -fsSL https://raw.githubusercontent.com/Wanbicoi/pane-ade/main/scripts/release/install.sh | sh
#
# Override with PANE_ADE_REPO (owner/name), PANE_ADE_VERSION (a tag, default latest), PANE_ADE_PREFIX (default ~/.local).
set -eu

repo="${PANE_ADE_REPO:-Wanbicoi/pane-ade}"
version="${PANE_ADE_VERSION:-latest}"
prefix="${PANE_ADE_PREFIX:-$HOME/.local}"

fail() {
  echo "pane-ade install: $*" >&2
  exit 1
}

os=$(uname -s | tr '[:upper:]' '[:lower:]')
case "$os" in
  linux) os=linux ;;
  darwin) os=darwin ;;
  *) fail "unsupported OS '$os'; on Windows download pane-ade-windows-x64.exe from the release" ;;
esac

case "$(uname -m)" in
  x86_64 | amd64) arch=x64 ;;
  arm64 | aarch64) arch=arm64 ;;
  *) fail "unsupported CPU '$(uname -m)'" ;;
esac

name="pane-ade-$os-$arch"
if [ "$version" = "latest" ]; then
  base="https://github.com/$repo/releases/latest/download"
else
  base="https://github.com/$repo/releases/download/$version"
fi

if command -v sha256sum >/dev/null 2>&1; then
  sha256() { sha256sum "$1" | cut -d' ' -f1; }
elif command -v shasum >/dev/null 2>&1; then
  sha256() { shasum -a 256 "$1" | cut -d' ' -f1; }
else
  fail "need sha256sum or shasum to check the download"
fi

tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT

echo "downloading $name ($version) from $repo"
curl -fsSL -o "$tmp/$name" "$base/$name" || fail "could not download $base/$name"
curl -fsSL -o "$tmp/SHA256SUMS" "$base/SHA256SUMS" || fail "could not download SHA256SUMS"

expected=$(grep " $name\$" "$tmp/SHA256SUMS" | cut -d' ' -f1)
[ -n "$expected" ] || fail "SHA256SUMS has no entry for $name"
actual=$(sha256 "$tmp/$name")
[ "$expected" = "$actual" ] || fail "checksum mismatch for $name; nothing installed"

mkdir -p "$prefix/bin"
chmod +x "$tmp/$name"
mv "$tmp/$name" "$prefix/bin/pane-ade"
echo "installed $prefix/bin/pane-ade"

case ":$PATH:" in
  *":$prefix/bin:"*) ;;
  *) echo "add $prefix/bin to PATH to run pane-ade" ;;
esac
echo "next: pane-ade --version"
