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

FROM eclipse-temurin:25-jre@sha256:daac5882d913911e9e6a8636545b89fa774963a97a2f18f57825d288246ff15a
# Apply USN-9730-1 while the pinned Temurin base still ships the affected glibc.
RUN sed -i 's@^URIs: http://\(archive\|security\)\.ubuntu\.com/ubuntu/@URIs: https://azure.archive.ubuntu.com/ubuntu/@' \
      /etc/apt/sources.list.d/ubuntu.sources \
    && apt-get -o Acquire::http::Timeout=25 -o Acquire::Retries=1 -o APT::Update::Error-Mode=any update \
    && apt-get install -y --only-upgrade --no-install-recommends libc-bin libc6 libc-gconv-modules-extra locales \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY --from=build /src/target/etaye-api-0.0.1-SNAPSHOT.jar etaye.jar
USER 10001
ENTRYPOINT ["java", "-jar", "/app/etaye.jar"]
