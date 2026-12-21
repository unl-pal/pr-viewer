#!/bin/sh
set -eu

export PR_VIEWER_DATA_DIR="${PR_VIEWER_DATA_DIR:-/input}"
export PR_VIEWER_DATA_OUTPUT_DIR="${PR_VIEWER_DATA_OUTPUT_DIR:-/app/dist/data}"

echo "Indexing pull-request dataset from ${PR_VIEWER_DATA_DIR}"
node /app/scripts/build-data.mjs

exec node /app/scripts/serve-static.mjs
