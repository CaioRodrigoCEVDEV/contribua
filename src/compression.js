import { gzip as gzipCallback } from "node:zlib";
import { promisify } from "node:util";

const gzip = promisify(gzipCallback);

const COMPRESSIBLE_TYPE_RE = /^(?:text\/|application\/(?:json|javascript|xml|xhtml\+xml|manifest\+json|wasm)|image\/svg\+xml)/i;

/*
 * Compressão gzip sem dependência externa. Respostas pequenas passam direto;
 * respostas comprimíveis são bufferizadas e enviadas com Content-Encoding.
 * Também elimina o Content-Length antigo para não divergir do corpo comprimido.
 */
export function compression({ threshold = 1024 } = {}) {
  return function compressionMiddleware(req, res, next) {
    const acceptEncoding = String(req.headers["accept-encoding"] || "");
    if (req.method === "HEAD" || !/\bgzip\b/i.test(acceptEncoding)) return next();

    const originalWrite = res.write;
    const originalEnd = res.end;
    let mode = "pending";
    let chunks = [];
    let total = 0;

    const restore = () => {
      res.write = originalWrite;
      res.end = originalEnd;
    };

    const decide = () => {
      if (mode !== "pending") return mode;
      const type = String(res.getHeader("Content-Type") || "");
      const cacheControl = String(res.getHeader("Cache-Control") || "");
      const status = res.statusCode;
      const alreadyEncoded = Boolean(res.getHeader("Content-Encoding"));
      const skip = alreadyEncoded
        || /no-transform/i.test(cacheControl)
        || status < 200
        || status === 204
        || status === 206
        || status === 304
        || !COMPRESSIBLE_TYPE_RE.test(type);
      mode = skip ? "passthrough" : "buffer";
      if (mode === "passthrough") {
        restore();
      } else {
        const vary = res.getHeader("Vary");
        if (!vary) res.setHeader("Vary", "Accept-Encoding");
        else if (!String(vary).toLowerCase().includes("accept-encoding")) {
          res.setHeader("Vary", `${vary}, Accept-Encoding`);
        }
      }
      return mode;
    };

    const toBuffer = (chunk, encoding) => {
      if (chunk == null) return null;
      if (Buffer.isBuffer(chunk)) return chunk;
      return Buffer.from(chunk, typeof encoding === "string" ? encoding : "utf8");
    };

    res.write = function write(chunk, encoding, callback) {
      if (typeof encoding === "function") {
        callback = encoding;
        encoding = undefined;
      }
      if (decide() === "passthrough") {
        return originalWrite.call(this, chunk, encoding, callback);
      }
      const buffer = toBuffer(chunk, encoding);
      if (buffer) {
        chunks.push(buffer);
        total += buffer.length;
      }
      if (typeof callback === "function") process.nextTick(callback);
      return true;
    };

    res.end = function end(chunk, encoding, callback) {
      if (typeof chunk === "function") {
        callback = chunk;
        chunk = undefined;
        encoding = undefined;
      } else if (typeof encoding === "function") {
        callback = encoding;
        encoding = undefined;
      }
      if (decide() === "passthrough") {
        return originalEnd.call(this, chunk, encoding, callback);
      }
      const buffer = toBuffer(chunk, encoding);
      if (buffer) {
        chunks.push(buffer);
        total += buffer.length;
      }
      const body = Buffer.concat(chunks, total);
      chunks = [];
      restore();

      if (body.length < threshold) {
        res.removeHeader("Content-Encoding");
        res.setHeader("Content-Length", String(body.length));
        return originalEnd.call(this, body, callback);
      }

      gzip(body)
        .then((zipped) => {
          res.setHeader("Content-Encoding", "gzip");
          res.setHeader("Content-Length", String(zipped.length));
          originalEnd.call(res, zipped, callback);
        })
        .catch(() => {
          res.removeHeader("Content-Encoding");
          res.setHeader("Content-Length", String(body.length));
          originalEnd.call(res, body, callback);
        });
      return res;
    };

    next();
  };
}
