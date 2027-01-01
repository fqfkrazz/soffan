#!/bin/sh
# Runs Crowdin's command line tool in a container. It sees a copy of lang/ and crowdin.yml, and nothing else.
# The image is given by its digest, so that it cannot be replaced by another one. This is crowdin/cli 5.6.1.
#
#   sh tools/crowdin.sh upload sources
set -eu
IMAGE=crowdin/cli@sha256:31c1d5173c4553b2cc46bf0e78e9fcf8f9949ebd29859572607361b72b0ddeef

work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
cp -r crowdin.yml lang "$work/"
docker run --rm --user "$(id -u):$(id -g)" --env HOME=/tmp --env CROWDIN_PROJECT_ID --env CROWDIN_PERSONAL_TOKEN \
  --volume "$work:/work" --workdir /work --entrypoint crowdin "$IMAGE" "$@" --no-progress --no-colors
cp "$work"/lang/*.json lang/
