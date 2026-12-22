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

# corepack provides the pnpm / yarn shims; npm is not shimmed and is pinned
# below instead.
RUN corepack enable

# Local builds must agree with release builds about dependency lifecycle
# scripts. The release images (node:24.13.0) bundle npm 11.6.2, while npm
# 11.21+ silently skips dependency install scripts unless they are approved;
# pinning the same version here keeps one semantic across every surface.
RUN npm install -g npm@11.6.2 && npm --version

WORKDIR /workspace