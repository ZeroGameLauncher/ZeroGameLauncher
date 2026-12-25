#!/bin/sh
# The program people start on Linux. It opens the launcher in zero_files, so
# that an update only replaces two things and never touches the data folder.
root=$(dirname "$(readlink -f "$0")")
cd "$root" || exit 1
next=zero_update/ready
old=zero_update/old

# Zero needs links there, and ends without a word when it cannot make them
if ! { mkdir -p data/heroic && ln -sfn . data/heroic/test && rm data/heroic/test; } 2>/dev/null; then
  text="Zero cannot use this folder:
$root

It has to be writable and on a Linux file system such as ext4."
  echo "$text" >&2
  if command -v zenity >/dev/null; then
    zenity --error --no-markup --text "$text"
  elif command -v kdialog >/dev/null; then
    kdialog --error "$text"
  elif command -v xmessage >/dev/null; then
    xmessage "$text"
  fi
  exit 1
fi

# While it runs there is a link to the names of its computer and process. One
# from another computer was left behind, and would keep Zero from starting.
lock=$(readlink data/heroic/SingletonLock)
[ "${lock%-*}" = "$(uname -n)" ] || rm -f data/heroic/Singleton*
is_running() {
  lock=$(readlink data/heroic/SingletonLock) && kill -0 "${lock##*-}" 2>/dev/null
}

# Puts one item of the new version in place, or keeps the one that is there
swap() {
  [ -e "$next/$1" ] || return 0
  mv "$1" "$old/$1" || return 1
  mv "$next/$1" "$1" || { mv "$old/$1" "$1"; return 1; }
}

# The computer was turned off in between
[ -d zero_files ] || mv "$old/zero_files" zero_files

if [ "$1" = --update ]; then
  shift
  # Zero may need a moment to end
  tries=60
  while is_running && [ $((tries -= 1)) -gt 0 ]; do sleep 0.25; done
fi
if [ -d "$next" ] && ! is_running; then
  rm -rf "$old" && mkdir -p "$old" && swap zero_files && swap Zero && rm -rf "$next"
fi

# Some systems don't allow Chromium's sandbox without an installed helper
unshare -Ur true 2>/dev/null || set -- --no-sandbox "$@"
exec "$root/zero_files/zero" "$@"
