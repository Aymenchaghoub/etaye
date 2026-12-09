FROM postgres:18@sha256:64c8b0d31e4ab6ea665e8426ea406a94bf52de3c05b3a4a8bf713704eefa9328
# Apply the Debian fixes for zstd (CVE-2026-124851), OpenSSL (DSA-6682-1), and glibc (DSA-6693-1).
RUN apt-get -o Acquire::http::Timeout=25 -o Acquire::Retries=1 -o APT::Update::Error-Mode=any update \
    && apt-get install -y --only-upgrade --no-install-recommends \
       libzstd1 zstd libssl3t64 openssl openssl-provider-legacy libc-bin libc6 libc-l10n locales \
    && rm -rf /var/lib/apt/lists/*
COPY --chmod=755 infra/local/init-roles.sh /docker-entrypoint-initdb.d/10-roles.sh
COPY --chmod=755 infra/demo/mark-demo-database.sh /docker-entrypoint-initdb.d/20-demo-only.sh
