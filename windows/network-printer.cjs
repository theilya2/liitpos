const net = require("node:net");

const CONNECT_TIMEOUT_MS = 4000;
const WRITE_TIMEOUT_MS = 10000;
const queues = new Map();

function validTarget(host, port) {
  return typeof host === "string" && host.length > 0 && host.length <= 253 && /^[A-Za-z0-9.-]+$/.test(host) && Number.isInteger(port) && port >= 1 && port <= 65535;
}

function sendNow(host, port, payload) {
  return new Promise((resolve) => {
    let done = false;
    let sent = false;
    const socket = new net.Socket();
    const finish = (reason) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      socket.destroy();
      resolve(reason);
    };
    let timer = setTimeout(() => finish("timeout"), CONNECT_TIMEOUT_MS);
    socket.on("error", (error) => {
      if (sent) return finish("ok");
      if (error.code === "ECONNREFUSED") finish("refused");
      else if (error.code === "ETIMEDOUT") finish("timeout");
      else if (["EHOSTUNREACH", "ENETUNREACH", "ENOTFOUND", "EAI_AGAIN"].includes(error.code)) finish("offline");
      else finish("error");
    });
    socket.on("close", () => finish(sent ? "ok" : "error"));
    socket.connect(port, host, () => {
      clearTimeout(timer);
      timer = setTimeout(() => finish("timeout"), WRITE_TIMEOUT_MS);
      // Some printers answer with status bytes. Read them so the socket can close.
      socket.resume();
      socket.write(payload, () => {
        // Let the printer drain its buffer before the socket closes.
        setTimeout(() => {
          if (done) return;
          sent = true;
          clearTimeout(timer);
          // The next job may connect only after this connection is really gone.
          timer = setTimeout(() => finish("ok"), 1000);
          socket.end();
        }, 150);
      });
    });
  });
}

/** Jobs to one address run one at a time: most printers accept a single connection. */
function sendToNetwork(host, port, payload) {
  if (!validTarget(host, port)) return Promise.resolve("error");
  const key = `${host}:${port}`;
  const job = (queues.get(key) ?? Promise.resolve()).then(() => sendNow(host, port, payload));
  queues.set(key, job);
  void job.then(() => {
    if (queues.get(key) === job) queues.delete(key);
  });
  return job;
}

module.exports = { sendToNetwork, validTarget };
