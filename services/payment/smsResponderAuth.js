"use strict";
const crypto = require("crypto");
const db = require("../../config/database");

async function authorizeDevice(req, deviceId) {
  const header = String(req.get("authorization") || "");
  const match = header.match(/^Bearer\s+(.+)$/i);
  const token = match ? match[1].trim() : "";
  if (!token || !deviceId || token.length > 256) return false;

  const [rows] = await db.query(
    "SELECT api_token_hash FROM payment_sms_devices WHERE device_id = ? AND enabled = 1 LIMIT 1",
    [deviceId]
  );
  if (rows.length !== 1 || !rows[0].api_token_hash) return false;

  const actual = crypto.createHash("sha256").update(token).digest();
  let expected;
  try {
    expected = Buffer.from(String(rows[0].api_token_hash), "hex");
  } catch (_) {
    return false;
  }
  if (expected.length !== actual.length || !crypto.timingSafeEqual(expected, actual)) return false;

  await db.query(
    "UPDATE payment_sms_devices SET last_seen_at = NOW() WHERE device_id = ? AND enabled = 1",
    [deviceId]
  );
  return true;
}

module.exports = { authorizeDevice };
