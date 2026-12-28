#!/bin/sh
# Starts Floum on a Mac or on Linux. See "Scan on your own computer" in README.md.
cd "$(dirname "$0")" || exit 1

if [ "$(uname)" = Darwin ] && [ "$(sysctl -n hw.optional.arm64 2>/dev/null)" != 1 ]; then
  echo "The scanner needs a Mac with an Apple chip. On an Intel Mac, use Docker instead: see README.md."
  exit 1
fi

PATH="$HOME/.local/bin:$PATH"
if ! command -v uv >/dev/null; then
  echo "Floum needs uv, a free tool from Astral that fetches the scanner's parts (https://docs.astral.sh/uv/)."
  printf "Install it now? [y/n] "
  read -r answer
  case $answer in [yY]*) ;; *) exit 1 ;; esac
  curl -LsSf https://astral.sh/uv/install.sh | sh || exit 1
fi

exec uv run --project server --locked --no-dev --group app python start.py "$@"
