#!/bin/sh
set -eu
VENV="${PDF2MD_VENV:-$HOME/.cache/pdf2md-venv}"
if [ ! -x "$VENV/bin/python" ]; then
    python3 -m venv "$VENV"
fi
if ! "$VENV/bin/python" -c 'import pymupdf, pymupdf4llm' >/dev/null 2>&1; then
    "$VENV/bin/python" -m pip install --disable-pip-version-check -r "$(dirname "$0")/../requirements.txt" >&2
fi
echo "$VENV/bin/python"
