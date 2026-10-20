import test from "node:test";
import assert from "node:assert/strict";
import { shouldRunOnThisWorker } from "./cron.js";

test("shouldRunOnThisWorker is true when NODE_APP_INSTANCE is 0", () => {
  const original = process.env.NODE_APP_INSTANCE;
  process.env.NODE_APP_INSTANCE = "0";
  try {
    assert.equal(shouldRunOnThisWorker(), true);
  } finally {
    if (original === undefined) {
      delete process.env.NODE_APP_INSTANCE;
    } else {
      process.env.NODE_APP_INSTANCE = original;
    }
  }
});

test("shouldRunOnThisWorker is false when NODE_APP_INSTANCE is 1", () => {
  const original = process.env.NODE_APP_INSTANCE;
  process.env.NODE_APP_INSTANCE = "1";
  try {
    assert.equal(shouldRunOnThisWorker(), false);
  } finally {
    if (original === undefined) {
      delete process.env.NODE_APP_INSTANCE;
    } else {
      process.env.NODE_APP_INSTANCE = original;
    }
  }
});

test("shouldRunOnThisWorker is true when NODE_APP_INSTANCE is unset (local dev)", () => {
  const original = process.env.NODE_APP_INSTANCE;
  delete process.env.NODE_APP_INSTANCE;
  try {
    assert.equal(shouldRunOnThisWorker(), true);
  } finally {
    if (original === undefined) {
      delete process.env.NODE_APP_INSTANCE;
    } else {
      process.env.NODE_APP_INSTANCE = original;
    }
  }
});
