FROM alpine:3.25.1 AS tools

ARG TARGETARCH
ARG ACTIONLINT_VERSION=1.7.12
ARG ACTIONLINT_SHA256_AMD64=8aca8db96f1b94770f1b0d72b6dddcb1ebb8123cb3712530b08cc387b349a3d8
ARG ACTIONLINT_SHA256_ARM64=325e971b6ba9bfa504672e29be93c24981eeb1c07576d730e9f7c8805afff0c6
ARG GITLEAKS_VERSION=8.30.1
ARG GITLEAKS_SHA256_AMD64=551f6fc83ea457d62a0d98237cbad105af8d557003051f41f3e7ca7b3f2470eb
ARG GITLEAKS_SHA256_ARM64=e4a487ee7ccd7d3a7f7ec08657610aa3606637dab924210b3aee62570fb4b080

RUN apk add --no-cache ca-certificates curl

RUN set -eu; \
    case "$TARGETARCH" in \
      amd64) \
        actionlint_asset="actionlint_${ACTIONLINT_VERSION}_linux_amd64.tar.gz"; \
        actionlint_sha="$ACTIONLINT_SHA256_AMD64"; \
        gitleaks_asset="gitleaks_${GITLEAKS_VERSION}_linux_x64.tar.gz"; \
        gitleaks_sha="$GITLEAKS_SHA256_AMD64" \
        ;; \
      arm64) \
        actionlint_asset="actionlint_${ACTIONLINT_VERSION}_linux_arm64.tar.gz"; \
        actionlint_sha="$ACTIONLINT_SHA256_ARM64"; \
        gitleaks_asset="gitleaks_${GITLEAKS_VERSION}_linux_arm64.tar.gz"; \
        gitleaks_sha="$GITLEAKS_SHA256_ARM64" \
        ;; \
      *) \
        echo "error: unsupported TARGETARCH: $TARGETARCH" >&2; \
        exit 1 \
        ;; \
    esac; \
    mkdir -p /tmp/dl /out; \
    curl -fsSL -o "/tmp/dl/$actionlint_asset" \
        "https://github.com/rhysd/actionlint/releases/download/v${ACTIONLINT_VERSION}/$actionlint_asset"; \
    printf '%s  %s\n' "$actionlint_sha" "/tmp/dl/$actionlint_asset" | sha256sum -c -; \
    tar -xzf "/tmp/dl/$actionlint_asset" -C /out actionlint; \
    curl -fsSL -o "/tmp/dl/$gitleaks_asset" \
        "https://github.com/zricethezav/gitleaks/releases/download/v${GITLEAKS_VERSION}/$gitleaks_asset"; \
    printf '%s  %s\n' "$gitleaks_sha" "/tmp/dl/$gitleaks_asset" | sha256sum -c -; \
    tar -xzf "/tmp/dl/$gitleaks_asset" -C /out gitleaks; \
    install -m 0755 /out/actionlint /usr/local/bin/actionlint; \
    install -m 0755 /out/gitleaks /usr/local/bin/gitleaks

FROM node:26-alpine AS cli

COPY --from=ghcr.io/hadolint/hadolint:v2.19.0@sha256:bc75d960fda2b159d4cb351f4c0858bc96b0084ec2620de1dd64a8311f2aa202 /bin/hadolint /usr/local/bin/hadolint
COPY --from=tools /usr/local/bin/actionlint /usr/local/bin/actionlint
COPY --from=tools /usr/local/bin/gitleaks /usr/local/bin/gitleaks

RUN apk add --no-cache bash git jq make \
    && npm install --global --no-fund --no-audit \
        cspell@10.7.0 \
        @cspell/dict-es-es@3.0.10 \
        markdownlint-cli2@0.25.0 \
    && git config --system --add safe.directory /app

WORKDIR /app

COPY package.json package-lock.json .nvmrc ./

RUN want="$(tr -d '[:space:]' < .nvmrc)"; \
    case "$(node -v)" in \
      "v$want."*) \
        ;; \
      *) \
        echo "error: node $(node -v) does not match .nvmrc $want" >&2; \
        exit 1 \
        ;; \
    esac

RUN npm ci --no-audit --no-fund

COPY . .
