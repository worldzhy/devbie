# Shared Node toolchain image for local development across the workspace.
#
# The host installs no Node, so every project runs its Node commands inside a
# container based on this image. Dependencies stay in each project's own
# node_modules volume and are never baked into this image.

FROM node:24-bookworm-slim

ENV DEBIAN_FRONTEND=noninteractive \
    COREPACK_ENABLE_DOWNLOAD_PROMPT=0

# git and curl are required by repository hooks and release steps; jq and
# ripgrep are used by gate scripts. Debian slim ships none of them.
RUN apt-get update \
    && apt-get install -y --no-install-recommends \
        ca-certificates \
        curl \
        git \
        jq \
        ripgrep \
    && rm -rf /var/lib/apt/lists/*

# package managers resolve through corepack using each repository's
# packageManager field, so pnpm versions are not pinned in the image.
RUN corepack enable

WORKDIR /workspace