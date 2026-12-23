FROM eclipse-temurin:25-jdk@sha256:a3004be8af9de358fb952d3535a3c3475d16d32430b9dff29f91a6fb8f9c8677 AS build
RUN sed -i 's@^URIs: http://\(archive\|security\)\.ubuntu\.com/ubuntu/@URIs: https://azure.archive.ubuntu.com/ubuntu/@' \
      /etc/apt/sources.list.d/ubuntu.sources \
    && apt-get -o Acquire::http::Timeout=25 -o Acquire::Retries=1 -o APT::Update::Error-Mode=any update \
    && apt-get install -y --no-install-recommends unzip \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /src
COPY apps/api/.mvn .mvn
COPY apps/api/mvnw apps/api/pom.xml ./
COPY apps/api/src src
# The package smoke may fall back to this one HTTPS mirror after a confirmed Central transfer failure.
# The wrapper verifies its distribution against the checked-in SHA-256. Maven -C checks repository-supplied
# artifact checksums on both routes; those are integrity checks, not an independent signature.
ARG MAVEN_CENTRAL_SOURCE=central
RUN case "$MAVEN_CENTRAL_SOURCE" in \
      central) mirror= ;; \
      mirror) mirror=https://maven-central.storage-download.googleapis.com/maven2 ;; \
      *) echo "Unsupported Maven Central source" >&2; exit 1 ;; \
    esac \
    && if [ -n "$mirror" ]; then \
      mkdir -p /root/.m2 && printf '<settings><mirrors><mirror><id>central-mirror</id><mirrorOf>central</mirrorOf><url>%s</url></mirror></mirrors></settings>\n' "$mirror" > /root/.m2/settings.xml; \
    fi \
    && MVNW_VERBOSE=true MVNW_REPOURL="$mirror" ./mvnw -B -ntp -C -Dmaven.test.skip=true package

# The noble variant carries no pebble binary, which the default Ubuntu 26.04 variant still ships with a vulnerable Go library.
FROM eclipse-temurin:25-jre-noble@sha256:e1f573688f5faf6da5726c0edc3a52bfd8b160f512532ba3aa5a37a79d5c9ffb
# Apply the Ubuntu fixes for glibc (USN-9730-1) and shadow (CVE-2026-150246) while the pinned base may still ship the affected packages.
RUN sed -i 's@^URIs: http://\(archive\|security\)\.ubuntu\.com/ubuntu/@URIs: https://azure.archive.ubuntu.com/ubuntu/@' \
      /etc/apt/sources.list.d/ubuntu.sources \
    && apt-get -o Acquire::http::Timeout=25 -o Acquire::Retries=1 -o APT::Update::Error-Mode=any update \
    && apt-get install -y --only-upgrade --no-install-recommends libc-bin libc6 locales login passwd \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY --from=build /src/target/etaye-api-0.0.1-SNAPSHOT.jar etaye.jar
USER 10001
ENTRYPOINT ["java", "-jar", "/app/etaye.jar"]
