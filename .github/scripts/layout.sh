#!/bin/sh
# Turns the packaged app into what people unpack on Linux and macOS: Zero or
# Zero.app, and zero_files.
# Usage: layout.sh <folder of the build> <new folder>
set -e
mkdir -p "$2"
if [ "$(uname)" = Darwin ]; then
  # Finder runs a .command file with a double-click
  mkdir "$2/zero_files"
  cp import-from-heroic_linux_macos.sh "$2/zero_files/import-from-heroic_macos.command"
  mv "$1"/mac*/*.app "$2/Zero.app"
  codesign --verify --deep --strict "$2/Zero.app"
  exit
fi
mv "$1"/linux*unpacked "$2/zero_files"
cp import-from-heroic_linux_macos.sh "$2/zero_files"
xz -9 "$2/zero_files/LICENSES.chromium.html"
install -m 755 meta/starter.sh "$2/Zero"
