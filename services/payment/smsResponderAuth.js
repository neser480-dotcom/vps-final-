"use strict";
const crypto = require("crypto");
const db = require("../../config/database");
async function authorizeDevice(req, deviceId) {
  const header = String(req.get("authorization") || "");
  const match = header.match(/^Bearer\s+(.+)$/i);
  if (!match || !deviceId) return false;
  const tokenHash = crypto.createHash("sha256").update(match[1].trim()).digest("hex");
  const [rows] = await db.query(
    "SELECT device_id FROM payment_sms_devices WHERE device_id = ? AND api_token_hash = ? AND enabled = 1 LIMIT 1",
    [deviceId, tokenHash]
  );
  return rows.length === 1;
}
module.exports = { authorizeDevice };
