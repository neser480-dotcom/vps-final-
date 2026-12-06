"use strict";
const express = require("express");
const crypto = require("crypto");
const db = require("../../config/database");
const { requireAuth } = require("../../middleware/auth");
const { isAdmin } = require("../../middleware/permission");
const security = require("../../middleware/security");
const claimLimiter = security.authLimiter({ windowMs: 15 * 60 * 1000, max: 12, message: { success: false, message: "Too many pairing attempts." } });
const router = express.Router();

function hash(value) {
  return crypto.createHash("sha256").update(String(value)).digest("hex");
}
function companyId(req) {
  return Number(req.session?.company_id || req.session?.companyId || 0);
}
function jsonError(res, status, message) {
  return res.status(status).json({ success: false, message });
}

router.use("/pairing-code", requireAuth);
router.post("/pairing-code", async (req, res) => {
  const company = companyId(req);
  const user = Number(req.session?.user_id || 0);
  if (!company || !user || !isAdmin(req)) return jsonError(res, 403, "Company admin access required.");
  try {
    const code = String(crypto.randomInt(100000, 1000000));
    await db.query(
      "INSERT INTO payment_sms_pairing_codes (company_id, code_hash, created_by, expires_at) VALUES (?, ?, ?, DATE_ADD(NOW(), INTERVAL 10 MINUTE))",
      [company, hash(code), user]
    );
    return res.json({ success: true, code, expires_in_seconds: 600 });
  } catch (error) {
    console.error("[SMS Responder] Pairing code error:", error);
    return jsonError(res, 500, "Unable to create pairing code.");
  }
});

router.post("/claim", claimLimiter, async (req, res) => {
  const code = String(req.body?.code || "").trim();
  const deviceId = String(req.body?.device_id || "").trim().slice(0, 100);
  const deviceName = String(req.body?.device_name || "Android device").trim().slice(0, 120);
  if (!/^\d{6}$/.test(code) || !/^[A-Za-z0-9._:-]{6,100}$/.test(deviceId)) {
    return jsonError(res, 400, "A valid 6-digit code and device_id are required.");
  }
  const connection = await db.getConnection();
  try {
    await connection.beginTransaction();
    const [codes] = await connection.query(
      "SELECT id, company_id FROM payment_sms_pairing_codes WHERE code_hash = ? AND used_at IS NULL AND expires_at > NOW() ORDER BY id DESC LIMIT 1 FOR UPDATE",
      [hash(code)]
    );
    if (!codes.length) {
      await connection.rollback();
      return jsonError(res, 400, "Pairing code is invalid or expired.");
    }
    const company = Number(codes[0].company_id);
    const apiToken = crypto.randomBytes(32).toString("hex");
    await connection.query(
      "INSERT INTO payment_sms_devices (device_id, company_id, enabled, note, api_token_hash, device_name, created_by) VALUES (?, ?, 1, ?, ?, ?, (SELECT created_by FROM payment_sms_pairing_codes WHERE id = ?)) ON DUPLICATE KEY UPDATE company_id = VALUES(company_id), enabled = 1, note = VALUES(note), api_token_hash = VALUES(api_token_hash), device_name = VALUES(device_name), created_by = VALUES(created_by)",
      [deviceId, company, "Paired from AmaderBill SMS Responder", hash(apiToken), deviceName, codes[0].id]
    );
    await connection.query("UPDATE payment_sms_pairing_codes SET used_at = NOW() WHERE id = ?", [codes[0].id]);
    await connection.commit();
    return res.json({ success: true, company_id: company, device_id: deviceId, api_token: apiToken });
  } catch (error) {
    await connection.rollback();
    console.error("[SMS Responder] Claim error:", error);
    return jsonError(res, 500, "Unable to pair this device.");
  } finally {
    connection.release();
  }
});

router.get("/devices", requireAuth, async (req, res) => {
  const company = companyId(req);
  if (!company) return jsonError(res, 403, "Company account required.");
  try {
    const [rows] = await db.query(
      "SELECT device_id, device_name, enabled, last_seen_at, created_at FROM payment_sms_devices WHERE company_id = ? ORDER BY created_at DESC",
      [company]
    );
    return res.json({ success: true, devices: rows });
  } catch (error) {
    console.error("[SMS Responder] Device list error:", error);
    return jsonError(res, 500, "Unable to load devices.");
  }
});
module.exports = router;
