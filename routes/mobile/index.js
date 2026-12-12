"use strict";
/* routes/mobile/index.js — mount: app.use("/api/mobile", require("./routes/mobile")) */
const express = require("express");
const router = express.Router();

router.use((req, res, next) => { res.set("Cache-Control", "no-store"); next(); });
router.use("/auth", require("./auth"));
router.use("/customer", require("./customer"));
router.use("/admin", require("./admin"));\nrouter.use("/admin", require("./adminRouterManagement"));               // Billing-গেট এখানেই প্রযোজ্য (সব /admin/* এর আগে)
router.use("/admin", require("./adminStaffReports"));
router.use("/admin", require("./adminWebModules"));
router.use("/admin", require("./adminRecharge"));
router.use("/admin", require("./adminEmployeeSalary"));
router.use("/admin", require("./adminMonitoring"));
router.use("/admin", require("./adminOltActivity"));

module.exports = router;
