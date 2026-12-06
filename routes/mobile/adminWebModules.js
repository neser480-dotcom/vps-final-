"use strict";
const express = require("express");
const { requireBearer } = require("../../middleware/mobileAuth");
const { invokeRouter } = require("../../services/mobile/webBridge");

const router = express.Router();
router.use(requireBearer("admin"));

const bandwidthRouter = require("../bandwidth/bandwidth.routes");
const supportRouter = require("../support/support.routes");
const billingRouter = require("../billing/billing");
const reportsRouter = require("../reports/reports");
const customersRouter = require("../customers/customers");
const websiteSupportRouter = require("../public/website-support.routes");

async function bridge(req, res, next, target, method, url, query = {}, body = {}, csrf = false) {
  try {
    const out = await invokeRouter(target, req, { method, url, query, body, csrf });
    return res.status(out.status || 500).json(out.body ?? { success: false });
  } catch (err) {
    return next(err);
  }
}

// Bandwidth management
router.get("/web/bandwidth/items", (req,res,next) => bridge(req,res,next,bandwidthRouter,"GET","/items",req.query));
router.post("/web/bandwidth/items", (req,res,next) => bridge(req,res,next,bandwidthRouter,"POST","/items",{},req.body,true));
router.put("/web/bandwidth/items/:id", (req,res,next) => bridge(req,res,next,bandwidthRouter,"PUT",`/items/${req.params.id}`,{},req.body,true));
router.delete("/web/bandwidth/items/:id", (req,res,next) => bridge(req,res,next,bandwidthRouter,"DELETE",`/items/${req.params.id}`,{}, {},true));

router.get("/web/bandwidth/resellers", (req,res,next) => bridge(req,res,next,bandwidthRouter,"GET","/resellers",req.query));
router.post("/web/bandwidth/resellers", (req,res,next) => bridge(req,res,next,bandwidthRouter,"POST","/resellers",{},req.body,true));
router.delete("/web/bandwidth/resellers/:id", (req,res,next) => bridge(req,res,next,bandwidthRouter,"DELETE",`/resellers/${req.params.id}`,{}, {},true));
router.get("/web/bandwidth/collections", (req,res,next) => bridge(req,res,next,bandwidthRouter,"GET","/collections",req.query));
router.post("/web/bandwidth/collections", (req,res,next) => bridge(req,res,next,bandwidthRouter,"POST","/collections",{},req.body,true));

// ISP support numbers and customer package-change requests
router.get("/web/support/numbers", (req,res,next) => bridge(req,res,next,supportRouter,"GET","/numbers",req.query));
router.post("/web/support/numbers", (req,res,next) => bridge(req,res,next,supportRouter,"POST","/numbers",{},req.body,true));
router.delete("/web/support/numbers/:id", (req,res,next) => bridge(req,res,next,supportRouter,"DELETE",`/numbers/${req.params.id}`,{}, {},true));
router.get("/web/support/package-changes", (req,res,next) => bridge(req,res,next,supportRouter,"GET","/package-changes",req.query));
router.patch("/web/support/package-changes/:id/action", (req,res,next) => bridge(req,res,next,supportRouter,"PATCH",`/package-changes/${req.params.id}/action`,{},req.body,true));

// Billing invoices (read-only, company scoped by the original billing controller)
router.get("/web/invoices", (req,res,next) => bridge(req,res,next,billingRouter,"GET","/data"));
router.get("/web/invoices/:id", (req,res,next) => bridge(req,res,next,billingRouter,"GET",`/data/${req.params.id}`));

// Reseller collection report
router.get("/web/reseller-collection", (req,res,next) => bridge(req,res,next,reportsRouter,"GET","/api/reseller-collection",req.query));
router.get("/web/report-resellers", (req,res,next) => bridge(req,res,next,reportsRouter,"GET","/api/resellers"));
router.get("/web/amaderbill-support/numbers", (req,res,next) => bridge(req,res,next,websiteSupportRouter,"GET","/numbers"));

// Other Customers uses the same permission-checked customer list as Web.
router.get("/web/other-customers", (req,res,next) => bridge(req,res,next,customersRouter,"GET","/",req.query));

module.exports = router;
