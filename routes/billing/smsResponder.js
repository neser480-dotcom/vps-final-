"use strict";
const express = require("express");
const crypto = require("crypto");
const db = require("../../config/database");
const { requireAuth } = require("../../middleware/auth");
const { isAdmin } = require("../../middleware/permission");
const security = require("../../middleware/security");
const { authorizeDevice } = require("../../services/payment/smsResponderAuth");
const router = express.Router();

const pairingCodeLimiter = security.authLimiter({
  windowMs: 15 * 60 * 1000,
  max: 5,
  message: { success: false, message: "অনেকবার Pairing Code চাওয়া হয়েছে। ১৫ মিনিট পরে চেষ্টা করুন।" }
});
const claimLimiter = security.authLimiter({
  windowMs: 15 * 60 * 1000,
  max: 10,
  message: { success: false, message: "অনেকবার Pairing চেষ্টা হয়েছে। ১৫ মিনিট পরে চেষ্টা করুন।" }
});

function hash(value) {
  return crypto.createHash("sha256").update(String(value)).digest("hex");
}
function companyId(req) {
  return Number(req.session?.company_id || req.session?.companyId || 0);
}
function userId(req) {
  return Number(req.session?.user_id || 0);
}
function requireCompanyAdmin(req, res, next) {
  if (!isAdmin(req)) return res.status(403).json({ success: false, message: "শুধু ISP Admin এই কাজ করতে পারবেন।" });
  if (!companyId(req) || !userId(req)) return res.status(403).json({ success: false, message: "Company admin account required." });
  next();
}
function jsonError(res, status, message) {
  return res.status(status).json({ success: false, message });
}

router.post("/pairing-code", requireAuth, pairingCodeLimiter, requireCompanyAdmin, async (req, res) => {
  const company = companyId(req);
  const user = userId(req);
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
      "SELECT id, company_id, created_by FROM payment_sms_pairing_codes WHERE code_hash = ? AND used_at IS NULL AND expires_at > NOW() ORDER BY id DESC LIMIT 1 FOR UPDATE",
      [hash(code)]
    );
    if (!codes.length) {
      await connection.rollback();
      return jsonError(res, 400, "Pairing code is invalid or expired.");
    }

    const company = Number(codes[0].company_id);
    const [existing] = await connection.query(
      "SELECT company_id FROM payment_sms_devices WHERE device_id = ? LIMIT 1 FOR UPDATE",
      [deviceId]
    );
    if (existing.length && Number(existing[0].company_id) !== company) {
      await connection.rollback();
      return jsonError(res, 409, "এই Device ID অন্য ISP অ্যাকাউন্টে যুক্ত আছে। আগে সেটি বিচ্ছিন্ন করুন।");
    }

    const apiToken = crypto.randomBytes(32).toString("hex");
    if (existing.length) {
      await connection.query(
        "UPDATE payment_sms_devices SET enabled = 1, note = ?, api_token_hash = ?, device_name = ?, created_by = ?, last_seen_at = NULL WHERE device_id = ? AND company_id = ?",
        ["Paired from AmaderBill SMS Responder", hash(apiToken), deviceName, codes[0].created_by, deviceId, company]
      );
    } else {
      await connection.query(
        "INSERT INTO payment_sms_devices (device_id, company_id, enabled, note, api_token_hash, device_name, created_by) VALUES (?, ?, 1, ?, ?, ?, ?)",
        [deviceId, company, "Paired from AmaderBill SMS Responder", hash(apiToken), deviceName, codes[0].created_by]
      );
    }

    await connection.query("UPDATE payment_sms_pairing_codes SET used_at = NOW() WHERE id = ?", [codes[0].id]);
    await connection.commit();
    return res.json({ success: true, company_id: company, device_id: deviceId, api_token: apiToken });
  } catch (error) {
    await connection.rollback();
    if (error.code === "ER_DUP_ENTRY") return jsonError(res, 409, "এই ডিভাইসটি ইতিমধ্যে যুক্ত হয়েছে।");
    console.error("[SMS Responder] Claim error:", error);
    return jsonError(res, 500, "Unable to pair this device.");
  } finally {
    connection.release();
  }
});

router.get("/devices", requireAuth, requireCompanyAdmin, async (req, res) => {
  try {
    const [rows] = await db.query(
      "SELECT device_id, device_name, enabled, last_seen_at, created_at FROM payment_sms_devices WHERE company_id = ? ORDER BY created_at DESC",
      [companyId(req)]
    );
    return res.json({ success: true, devices: rows });
  } catch (error) {
    console.error("[SMS Responder] Device list error:", error);
    return jsonError(res, 500, "Unable to load devices.");
  }
});

router.post("/devices/:deviceId/revoke", async (req, res) => {
  const deviceId = String(req.params.deviceId || "").trim().slice(0, 100);
  if (!deviceId) return jsonError(res, 400, "Device ID is required.");
  try {
    if (req.session?.user_id) {
      if (!isAdmin(req) || !companyId(req)) return jsonError(res, 403, "শুধু ISP Admin এই কাজ করতে পারবেন।");
      const [result] = await db.query(
        "UPDATE payment_sms_devices SET enabled = 0 WHERE device_id = ? AND company_id = ?",
        [deviceId, companyId(req)]
      );
      if (!result.affectedRows) return jsonError(res, 404, "ডিভাইসটি পাওয়া যায়নি।");
    } else {
      if (!await authorizeDevice(req, deviceId)) return jsonError(res, 401, "Unauthorized device.");
      const [result] = await db.query(
        "UPDATE payment_sms_devices SET enabled = 0 WHERE device_id = ?",
        [deviceId]
      );
      if (!result.affectedRows) return jsonError(res, 404, "ডিভাইসটি পাওয়া যায়নি।");
    }
    return res.json({ success: true, message: "ডিভাইস বিচ্ছিন্ন করা হয়েছে।" });
  } catch (error) {
    console.error("[SMS Responder] Revoke error:", error);
    return jsonError(res, 500, "Unable to revoke device.");
  }
});

module.exports = router;
