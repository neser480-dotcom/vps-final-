'use strict';

const express = require('express');
const { requireBearer, requireMobilePermission } = require('../../middleware/mobileAuth');
const { requireMobileSoftwareBilling } = require('../../middleware/mobileSoftwareBilling');
const controller = require('../../controllers/router-management/customerRouter.controller');

const router = express.Router();
router.use(requireBearer('admin'));
router.use(requireMobileSoftwareBilling());

router.get('/routers/devices', requireMobilePermission('customer_list'), controller.list);
router.get('/routers/customers', requireMobilePermission('customer_list'), controller.searchCustomers);
router.get('/routers/discover', requireMobilePermission('customer_list'), controller.discover);
router.post('/routers/enroll', requireMobilePermission('customer_router_manage'), controller.enroll);
router.post('/routers/devices/:id/pppoe', requireMobilePermission('customer_router_manage'), controller.setPppoe);
router.post('/routers/devices/:id/wifi', requireMobilePermission('customer_router_manage'), controller.setWifi);
router.post('/routers/devices/:id/refresh', requireMobilePermission('customer_list'), controller.refresh);
router.get('/routers/devices/:id/history', requireMobilePermission('customer_list'), controller.history);

module.exports = router;
