/** Same bytes as ReceiptBitmap.java: init, raster image, feed, optional drawer, cut. */
const PULSE = Buffer.from([0x1b, 0x40, 0x1b, 0x70, 0x00, 0x19, 0xfa]);
const WIDTHS = new Set([384, 576]);
const MAX_HEIGHT = 8000;

function receiptBytes({ width, height, bits, kick }) {
  if (!WIDTHS.has(width) || !Number.isInteger(height) || height < 1 || height > MAX_HEIGHT) throw new Error("bad raster size");
  const widthBytes = width / 8;
  const data = Buffer.from(bits);
  if (data.length !== widthBytes * height) throw new Error("bad raster length");
  return Buffer.concat([
    Buffer.from([0x1b, 0x40, 0x1d, 0x76, 0x30, 0x00, widthBytes, 0x00, height & 0xff, (height >> 8) & 0xff]),
    data,
    Buffer.from([0x1b, 0x64, 0x03]),
    kick ? Buffer.from([0x1b, 0x70, 0x00, 0x19, 0xfa]) : Buffer.alloc(0),
    Buffer.from([0x1d, 0x56, 0x42, 0x00]),
  ]);
}

module.exports = { PULSE, receiptBytes };
