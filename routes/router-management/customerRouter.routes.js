'use strict';

const express = require('express');
const controller = require('../../controllers/router-management/customerRouter.controller');
const { requireAuth } = require('../../middleware/auth');
const { requirePermission } = require('../../middleware/permission');

const router = express.Router();
router.use(requireAuth);

router.get('/devices', requirePermission('customer_list'), controller.list);
router.get('/customers', requirePermission('customer_list'), controller.searchCustomers);
router.get('/discover', controller.discover);
router.post('/enroll', controller.enroll);
router.post('/devices/:id/pppoe', requirePermission('customer_router_manage'), controller.setPppoe);
router.post('/devices/:id/wifi', requirePermission('customer_router_manage'), controller.setWifi);
router.post('/devices/:id/refresh', requirePermission('customer_router_manage'), controller.refresh);
router.get('/devices/:id/history', requirePermission('customer_list'), controller.history);

module.exports = router;
