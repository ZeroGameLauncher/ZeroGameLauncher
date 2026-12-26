#!/bin/sh
# Copies your data from an installed Heroic into this Zero folder, on Linux and
# macOS. Heroic itself is only read. Double-click it on macOS, or run it in a
# terminal:
#   sh import-from-heroic_linux_macos.sh [folder with the Heroic data]
set -u
export LC_ALL=C
backup=

fail() {
  printf '\nTHE IMPORT DID NOT FINISH\n%s\nNothing in Heroic was changed.\n' "$1" >&2
  [ -z "$backup" ] || printf 'The data Zero had before is in %s\n' "$backup" >&2
  exit 1
}

# This file is in zero_files, the data is next to that folder
here=$(cd "$(dirname "$0")" && pwd -P) || exit 1
[ "$(basename "$here")" = zero_files ] ||
  fail "Put this file back in the zero_files folder of Zero and run it again."
data=$(dirname "$here")/data

# In the Applications folder Zero.app keeps its data in the user's folder
if [ "$(uname)" = Darwin ] && [ ! -d "$(dirname "$here")/Zero.app" ]; then
  data=$HOME/Library/Application\ Support/Zero/data
fi
dst=$data/heroic

if [ $# -gt 0 ]; then
  src=${1%/}
elif [ "$(uname)" = Darwin ]; then
  src=$HOME/Library/Application\ Support/heroic
else
  src=${XDG_CONFIG_HOME:-$HOME/.config}/heroic
  flatpak=$HOME/.var/app/com.heroicgameslauncher.hgl/config/heroic
  if [ -d "$src" ] && [ -d "$flatpak" ]; then
    fail "Heroic has data in two places. Run this again with the one to use:
  sh \"$0\" \"$src\"
  sh \"$0\" \"$flatpak\""
  fi
  [ -d "$src" ] || src=$flatpak
fi

printf '\nIMPORT FROM HEROIC\n'
printf 'Copies your logins, settings, library and playtime from Heroic to Zero.\n\n'
printf '  From Heroic:  %s\n  To Zero:      %s\n\n' "$src" "$dst"
printf 'Heroic is only read. It keeps its data and keeps working.\n\n'

[ -d "$src" ] || fail "No Heroic data found in $src."
if pgrep -xi 'heroic|zero' >/dev/null 2>&1; then
  fail "Heroic or Zero is still running. Quit it, then run this again."
fi

mkdir -p "$data" || fail "$data cannot be written."
if [ -e "$dst" ]; then
  name=$data/heroic.backup-$(date +%Y%m%d-%H%M%S)
  mv "$dst" "$name" || fail "$dst could not be renamed."
  backup=$name
fi

echo '[1/2] Copying your Heroic data. This can take a few minutes...'
cp -RPp "$src" "$dst" || fail 'Some files could not be copied.'
# Caches, and the locks of a running Heroic
for folder in "$dst" "$dst"/Partitions/*; do
  for cache in Cache 'Code Cache' GPUCache DawnGraphiteCache DawnWebGPUCache Crashpad; do
    rm -rf "${folder:?}/$cache"
  done
done
rm -f "$dst"/Singleton*

# Paths inside the settings still point at the Heroic folder
echo '[2/2] Pointing the copied settings at the Zero folder...'
old=$(printf '%s/' "$src" | sed 's/[][\.*^$|]/\\&/g')
new=$(printf '%s/' "$dst" | sed 's/[\&|]/\\&/g')
find "$dst" -type f -name '*.json' -exec grep -lF "$src/" {} + |
  while IFS= read -r file; do
    # Written into the same file, which keeps its permissions
    text=$(sed "s|$old|$new|g" "$file" && echo .) &&
      printf '%s' "${text%.}" >"$file" || exit 1
  done || fail 'Some settings could not be changed.'

printf '\nDONE. %s files copied from Heroic to Zero.\n' "$(find "$dst" -type f | wc -l | tr -d ' ')"
echo 'Start Zero. You do not need to run this file again.'
if [ -d "$data/settings" ]; then
  printf '\nZero already had data. Its next start replaces it, and keeps the old data in\na folder named data.backup next to %s\n' "$data"
fi
if [ -n "$backup" ]; then
  printf '\nZero already had data. It was replaced, and the old data was kept in:\n  %s\n' "$backup"
fi
