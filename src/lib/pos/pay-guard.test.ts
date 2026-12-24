import assert from "node:assert/strict";
import test from "node:test";
import { leavePay, scanInPay, tenderWarning } from "./pay-guard.ts";

test("an untouched payment closes straight away", () => {
  assert.equal(leavePay({ busy: false, taken: 0 }), "leave");
});

test("a charge in progress can only be cancelled, not left", () => {
  assert.equal(leavePay({ busy: true, taken: 0 }), "stay");
  assert.equal(leavePay({ busy: true, taken: 2 }), "stay");
});

test("partial payments need a confirmation before they are dropped", () => {
  assert.equal(leavePay({ busy: false, taken: 1 }), "ask");
});

test("a terminal approval is called out, cash is not", () => {
  assert.equal(tenderWarning([{ authCode: undefined }]), false);
  assert.equal(tenderWarning([{ authCode: undefined }, { authCode: "123456" }]), true);
});

test("products scanned while paying are refused", () => {
  assert.equal(scanInPay({ paying: true, credit: false, started: false }), "refuse");
  assert.equal(scanInPay({ paying: false, credit: false, started: false }), "allow");
});

test("a voucher scan is accepted only before the payment started", () => {
  assert.equal(scanInPay({ paying: true, credit: true, started: false }), "allow");
  assert.equal(scanInPay({ paying: true, credit: true, started: true }), "refuse");
});
