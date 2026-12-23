FROM flyway/flyway:13.14.0@sha256:28aa7627cfdef45afd8a49d69db01f119a70b88feed109bf0a43ce44f3cbb213
# Use the Ubuntu cloud mirror for signed packages, including the fixes for glibc (USN-9730-1) and shadow (CVE-2026-150246).
RUN sed -e 's/^Components:.*/Components: main/' \
       -e 's@^URIs: http://\(archive\|security\)\.ubuntu\.com/ubuntu/@URIs: https://azure.archive.ubuntu.com/ubuntu/@' \
       /etc/apt/sources.list.d/ubuntu.sources > /tmp/main.sources \
    && apt-get -o Dir::Etc::sourcelist=/tmp/main.sources -o Dir::Etc::sourceparts=- \
       -o Acquire::http::Timeout=25 -o Acquire::Retries=1 -o APT::Update::Error-Mode=any update \
    && apt-get -o Dir::Etc::sourcelist=/tmp/main.sources -o Dir::Etc::sourceparts=- \
       install -y --only-upgrade --no-install-recommends \
       apt libapt-pkg6.0t64 libbrotli1 libssl3t64 openssl libc-bin libc6 locales login passwd \
    && rm -rf /var/lib/apt/lists/* /tmp/main.sources
# Keep the PostgreSQL driver and module used by the local and release jobs. Flyway registers
# database modules at startup, so remove the unused modules together with their drivers.
RUN set -eu; \
    set -- /flyway/drivers/postgresql-*.jar; \
    test "$#" -eq 1; \
    test -f "$1"; \
    find /flyway/drivers -type f -name '*.jar' ! -path "$1" -delete; \
    find /flyway/lib/flyway -maxdepth 1 -type f -name 'flyway-database-*.jar' \
        ! -name 'flyway-database-postgresql-*.jar' -delete
COPY apps/api/src/main/resources/db/migration /flyway/schema
COPY apps/api/src/main/resources/db/demo /flyway/demo
