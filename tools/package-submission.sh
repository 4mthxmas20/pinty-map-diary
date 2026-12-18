#!/usr/bin/env bash
# Builds the three files for the Final Project assignment on Canvas, in dist/canvas/:
#   LiuYiyuan_<ID>.pdf          the report, with the contribution declaration as its last page
#   LiuYiyuan_<ID>_source.pdf   Option A: link to the public GitHub repository
#                               (docs/repository-link.html)
#   LiuYiyuan_<ID>.mp4          the video, if built (tools/video/README.md)
# The student ID is not kept in the repository; pass it in STUDENT_ID. The PDFs
# with the ID are built into dist/ only, never over the committed PDFs.
# Usage, from the repository root:
#   STUDENT_ID=... bash tools/package-submission.sh [path/to/video.mp4]
# Optionally set AI_MODEL to name the AI model in the report's AI-use appendix, and
# SIGNATURE_IMAGE to a PNG/JPEG of the signature for the contribution declaration.
# Add --zip after the video path to also write LiuYiyuan_<ID>_source.zip
# (every file tracked by Git) for Option B.
set -euo pipefail
cd "$(dirname "$0")/.."

: "${STUDENT_ID:?set STUDENT_ID to the student ID used in the Canvas file names}"
PREFIX="LiuYiyuan_${STUDENT_ID}"
DIR=dist/canvas
VIDEO="${1:-dist/video.mp4}"
BUILT=dist/docs-with-id

rm -rf "$DIR" "$BUILT"; mkdir -p "$DIR"
STUDENT_ID="$STUDENT_ID" AI_MODEL="${AI_MODEL:-}" SIGNATURE_IMAGE="${SIGNATURE_IMAGE:-}" node tools/build-docs.js --out "$BUILT"

# The contribution declaration goes in the submission as the last page of the report
pdfunite "$BUILT/report.pdf" "$BUILT/contribution-declaration.pdf" "$DIR/$PREFIX.pdf"
cp "$BUILT/repository-link.pdf" "$DIR/${PREFIX}_source.pdf"

if [ "${2:-}" = "--zip" ]; then
  STAGE="$(mktemp -d)"
  trap 'rm -rf "$STAGE"' EXIT
  NAME="${PREFIX}_source"
  git ls-files -z | while IFS= read -r -d '' f; do
    mkdir -p "$STAGE/$NAME/$(dirname "$f")"
    cp "$f" "$STAGE/$NAME/$f"
  done
  cp "$BUILT/report.pdf" "$BUILT/contribution-declaration.pdf" "$STAGE/$NAME/"
  cp "$BUILT/slides.pdf" "$STAGE/$NAME/demo/"
  if find "$STAGE" -name '.env' -o -name '*.pem' | grep -q .; then
    echo "error: a secret file would be packaged" >&2; exit 1
  fi
  (cd "$STAGE" && zip -qr -X "$OLDPWD/$DIR/$NAME.zip" "$NAME")
fi

if [ -f "$VIDEO" ]; then
  cp "$VIDEO" "$DIR/$PREFIX.mp4"
else
  echo "note: $VIDEO not found; build the video first (tools/video/README.md)" >&2
fi
ls -la "$DIR"
