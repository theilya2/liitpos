const assert = require("node:assert/strict");
const net = require("node:net");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { test } = require("node:test");
const { receiptBytes } = require("../escpos.cjs");
const { sendToNetwork } = require("../network-printer.cjs");
const { choosePrinter } = require("../printer-pick.cjs");
const { Store } = require("../store.cjs");

const printer = (name, extra = {}) => ({ name, driver: name, port: "USB001", offline: false, ...extra });
const office = printer("Brother HL-L5210DN series");
const text = printer("Generic / Text Only");
const pdf = printer("Microsoft Print to PDF", { port: "PORTPROMPT:" });
const thermal = printer("XP-80C");
const beiyang = printer("BTP-S80");

test("office, text and virtual printers are never picked automatically", () => {
  assert.equal(choosePrinter([pdf, text, office], { printerName: "Default" }), null);
  assert.equal(choosePrinter([pdf, text, office, thermal], { printerName: "Default" }), thermal);
  assert.equal(choosePrinter([office, beiyang], {}), beiyang);
});

test("a printer chosen by name wins, and a missing strict name never moves to another", () => {
  assert.equal(choosePrinter([thermal, text], { printerName: "generic / text only", strictName: true }), text);
  assert.equal(choosePrinter([thermal], { printerName: "Kitchen", strictName: true }), null);
  assert.equal(choosePrinter([pdf], { printerName: pdf.name, strictName: true }), null);
});

test("a connected receipt printer is preferred over one that is off", () => {
  const off = printer("EPSON TM-T20III", { offline: true });
  assert.equal(choosePrinter([off, thermal], {}), thermal);
});

test("receipt bytes start with init, kick the drawer only when asked and end with a cut", () => {
  const image = { width: 384, height: 2, bits: new Uint8Array(96) };
  const plain = receiptBytes({ ...image, kick: false });
  const kick = receiptBytes({ ...image, kick: true });
  assert.deepEqual([...plain.subarray(0, 10)], [0x1b, 0x40, 0x1d, 0x76, 0x30, 0, 48, 0, 2, 0]);
  assert.deepEqual([...plain.subarray(-4)], [0x1d, 0x56, 0x42, 0]);
  assert.equal(kick.length - plain.length, 5);
  assert.throws(() => receiptBytes({ ...image, height: 3, kick: false }));
});

test("network jobs arrive whole and one at a time", async () => {
  const got = [];
  let open = 0;
  let most = 0;
  const server = net.createServer((socket) => {
    open += 1;
    most = Math.max(most, open);
    const parts = [];
    socket.on("data", (part) => parts.push(part));
    socket.on("end", () => {
      open -= 1;
      got.push(Buffer.concat(parts).length);
    });
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  const results = await Promise.all([sendToNetwork("127.0.0.1", port, Buffer.alloc(90000)), sendToNetwork("127.0.0.1", port, Buffer.alloc(10))]);
  await new Promise((resolve) => setTimeout(resolve, 100));
  assert.deepEqual(results, ["ok", "ok"]);
  assert.deepEqual(got, [90000, 10]);
  assert.equal(most, 1);
  await new Promise((resolve) => server.close(resolve));
  assert.equal(await sendToNetwork("127.0.0.1", port, Buffer.alloc(1)), "refused");
  assert.equal(await sendToNetwork("bad host", 9100, Buffer.alloc(1)), "error");
});

test("saved values survive a file cut off by a power loss", () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "liitpos-")), "register.json");
  const store = new Store(file);
  store.set("token", "one");
  store.set("cloud", "x");
  fs.writeFileSync(file, '{"tok');
  assert.equal(new Store(file).get("token"), "one");
});
