#!/bin/sh
# Turns the packaged app into what people unpack: Zero and zero_files on Linux,
# Zero.app on macOS.
# Usage: layout.sh <folder of the build> <new folder>
set -e
mkdir -p "$2"
if [ "$BUILD_PLATFORM" = darwin ]; then
  mv "$1"/mac*/*.app "$2/Zero.app"
  exit
fi
mv "$1"/linux*unpacked "$2/zero_files"
xz -9 "$2/zero_files/LICENSES.chromium.html"
install -m 755 meta/starter.sh "$2/Zero"
