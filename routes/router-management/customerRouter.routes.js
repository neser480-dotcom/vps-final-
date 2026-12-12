'use strict';

const express = require('express');
const controller = require('../../controllers/router-management/customerRouter.controller');
const { requireAuth } = require('../../middleware/auth');

const router = express.Router();
router.use(requireAuth);

router.get('/devices', controller.list);
router.get('/customers', controller.searchCustomers);
router.get('/discover', controller.discover);
router.post('/enroll', controller.enroll);
router.post('/devices/:id/pppoe', controller.setPppoe);
router.post('/devices/:id/wifi', controller.setWifi);
router.post('/devices/:id/refresh', controller.refresh);
router.get('/devices/:id/history', controller.history);

module.exports = router;
