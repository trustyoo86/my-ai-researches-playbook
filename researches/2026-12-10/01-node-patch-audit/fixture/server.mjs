// 테스트용 — 실제로 실행하지 않는다
import http2 from "node:http2";
const server = http2.createSecureServer({});
server.addContext("api.example.com", {});
server.on("stream", (stream) => stream.respondWithFD(0));
