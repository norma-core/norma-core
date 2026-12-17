FROM rust:1-bookworm

RUN apt-get update && apt-get install -y --no-install-recommends \
    nftables \
    iproute2 \
    uidmap \
    conntrack \
    nasm \
    libclang-dev \
    clang \
    && rm -rf /var/lib/apt/lists/* \
    && useradd -m -u 1000 netlab \
    && mkdir -p /usr/local/cargo/registry /usr/local/cargo/git \
    && chown -R netlab:netlab /usr/local/cargo

USER netlab
WORKDIR /work
