FROM debian:bookworm-slim AS build
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates curl cmake g++ make libopenblas-dev pkg-config patch && rm -rf /var/lib/apt/lists/*
WORKDIR /src
RUN curl -fsSL https://github.com/ggml-org/whisper.cpp/archive/refs/tags/v1.8.2.tar.gz | tar xz --strip-components=1
COPY short-clip.patch /tmp/short-clip.patch
RUN patch -p1 < /tmp/short-clip.patch
RUN cmake -S . -B build -DCMAKE_BUILD_TYPE=Release -DBUILD_SHARED_LIBS=OFF -DGGML_NATIVE=OFF -DGGML_BLAS=ON -DGGML_BLAS_VENDOR=OpenBLAS -DGGML_OPENMP=OFF && cmake --build build --target whisper-server -j4
FROM debian:bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates curl ffmpeg libopenblas0-pthread libstdc++6 && rm -rf /var/lib/apt/lists/*
COPY --from=build /src/build/bin/whisper-server /usr/local/bin/whisper-server
USER 10001:10001
WORKDIR /tmp
ENTRYPOINT ["whisper-server"]
