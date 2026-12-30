FROM node:24-trixie-slim AS web
WORKDIR /app/web
COPY web/package.json web/pnpm-lock.yaml web/pnpm-workspace.yaml ./
# package.json pins the pnpm version.
RUN npm install --global "$(node -p 'require("./package.json").packageManager')" \
  && pnpm install --frozen-lockfile
COPY web/ ./
COPY dev/mopidy/ /app/dev/mopidy/
RUN pnpm run build

FROM debian:trixie-slim AS dev
# Debian's python3-gi saves compiling PyGObject here. Many YouTube songs are AAC
# and need libav to play.
RUN apt-get update \
  && apt-get install --yes --no-install-recommends \
    ca-certificates \
    gir1.2-gst-plugins-base-1.0 \
    gir1.2-gstreamer-1.0 \
    gstreamer1.0-libav \
    gstreamer1.0-plugins-good \
    python3-gi \
    python3-venv \
  && rm -rf /var/lib/apt/lists/*

COPY dev/mopidy/make_tones.py /tmp/make_tones.py
RUN python3 /tmp/make_tones.py /music

RUN python3 -m venv --system-site-packages /opt/mopidy
COPY dev/mopidy/requirements.txt /tmp/requirements.txt
RUN /opt/mopidy/bin/pip install --no-cache-dir --requirement /tmp/requirements.txt

# The build context has no .git to derive a version from.
ENV SETUPTOOLS_SCM_PRETEND_VERSION_FOR_MOPIDY_COFFEE=0.0.0+dev
COPY pyproject.toml README.md LICENSE MANIFEST.in /app/
COPY src/ /app/src/
COPY --from=web /app/src/mopidy_coffee/static/ /app/src/mopidy_coffee/static/
RUN /opt/mopidy/bin/pip install --no-cache-dir --no-deps /app

COPY dev/mopidy/mopidy.conf /etc/mopidy/mopidy.conf
# Readable for the mopidy user, whatever the mode in the checkout.
RUN chmod 644 /etc/mopidy/mopidy.conf && useradd --create-home mopidy
USER mopidy
RUN /opt/mopidy/bin/mopidy --config /etc/mopidy/mopidy.conf local scan
EXPOSE 6680
CMD ["/opt/mopidy/bin/mopidy", "--verbose", "--config", "/etc/mopidy/mopidy.conf"]

# What only `make e2e` runs: with a source that is slow to answer.
FROM dev AS e2e
USER root
COPY tests/slow_source/ /tmp/slow_source/
RUN /opt/mopidy/bin/pip install --no-cache-dir --no-deps /tmp/slow_source
USER mopidy
