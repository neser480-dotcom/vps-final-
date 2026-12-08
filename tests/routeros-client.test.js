"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { normalizeTimeout } = require("../services/mikrotik/routeros-client");

test("RouterOS timeout accepts legacy seconds", () => {
    assert.equal(normalizeTimeout(10), 10);
    assert.equal(normalizeTimeout(8), 8);
});

test("RouterOS timeout converts legacy milliseconds to seconds", () => {
    assert.equal(normalizeTimeout(10000), 10);
    assert.equal(normalizeTimeout(8000), 8);
});

test("RouterOS timeout falls back for invalid values", () => {
    assert.equal(normalizeTimeout(undefined), 10);
    assert.equal(normalizeTimeout(0), 10);
    assert.equal(normalizeTimeout("invalid"), 10);
});
