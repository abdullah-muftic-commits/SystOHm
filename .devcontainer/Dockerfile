# One container for the whole demo: Node 22 plus the PostgreSQL 16 programs from the official image
# (same Debian release). With a separate database container the app had to share that container's network,
# and GitHub's port forwards then answered HTTP 502.
FROM postgres:16-bookworm AS pg
FROM mcr.microsoft.com/devcontainers/javascript-node:1-22-bookworm
COPY --from=pg /usr/lib/postgresql/16 /usr/lib/postgresql/16
COPY --from=pg /usr/share/postgresql /usr/share/postgresql
# The optional JIT needs LLVM, which this image does not have; db.sh turns it off.
RUN rm -rf /usr/lib/postgresql/16/lib/llvmjit* /usr/lib/postgresql/16/lib/bitcode \
  && for f in /usr/lib/postgresql/16/bin/*; do ln -s "$f" /usr/local/bin/; done
