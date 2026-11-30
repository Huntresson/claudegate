FROM node:22-bookworm-slim

ENV DEBIAN_FRONTEND=noninteractive
RUN apt-get update && apt-get install -y --no-install-recommends \
    bash ca-certificates curl git python3 python3-pip make g++ ripgrep openssh-client less nano vim-tiny \
    && rm -rf /var/lib/apt/lists/*

RUN groupadd --gid 10001 dev \
    && useradd --uid 10001 --gid 10001 --create-home --shell /bin/bash dev \
    && mkdir -p /workspace \
    && chown -R 10001:10001 /workspace /home/dev

USER 10001:10001
WORKDIR /workspace
ENV HOME=/home/dev
ENV TERM=xterm-256color
ENV PATH=/home/dev/.local/bin:/home/dev/.claude/bin:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin

# Official native installer. The named home volume is initialized from this
# directory on first container start, so the CLI remains available afterwards.
RUN curl -fsSL https://claude.ai/install.sh | bash

CMD ["bash", "-l"]
