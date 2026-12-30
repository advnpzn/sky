#!/usr/bin/env bash
# Build a local Sky checkout without installing or restarting system services.
set -euo pipefail
cd "$(dirname "$0")"
command -v uv >/dev/null || { echo "Install uv first. See README.md." >&2; exit 1; }
if ! command -v node >/dev/null || ! node -e 'process.exit(Number(process.versions.node.split(".")[0]) < 24 ? 1 : 0)'; then
    echo "Install Node.js 24 or newer. See README.md." >&2
    exit 1
fi
if command -v pnpm >/dev/null; then
    package_manager=(pnpm)
else
    package_manager=(npx --yes pnpm@10.34.10)
fi
(
    cd apps/backend
    uv sync --locked --python 3.13
    .venv/bin/python -m pytest -q
)
cd apps/sky
"${package_manager[@]}" install --frozen-lockfile
"${package_manager[@]}" check
"${package_manager[@]}" test
"${package_manager[@]}" build
echo "Sky is ready. Run ./start.sh from the repository root."
