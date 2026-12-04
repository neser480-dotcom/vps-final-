"use strict";
const express = require("express");
const router = express.Router();


router.get("/firebase-config.js", (req, res) => {
    const config = {
        apiKey: process.env.FIREBASE_WEB_API_KEY || "",
        authDomain: process.env.FIREBASE_WEB_AUTH_DOMAIN || "",
        projectId: process.env.FIREBASE_WEB_PROJECT_ID || "",
        storageBucket: process.env.FIREBASE_WEB_STORAGE_BUCKET || "",
        messagingSenderId: process.env.FIREBASE_WEB_MESSAGING_SENDER_ID || "",
        appId: process.env.FIREBASE_WEB_APP_ID || "",
        vapidKey: process.env.FIREBASE_WEB_VAPID_KEY || ""
    };
    const result = {
        configured: Boolean(config.apiKey && config.projectId && config.messagingSenderId && config.appId && config.vapidKey),
        config
    };
    res.set("Cache-Control", "no-store");
    res.type("application/javascript").send(
        "self.__AMADERBILL_FIREBASE_CONFIG__ = " + JSON.stringify(result) + ";"
    );
});

router.get("/firebase-config", (req, res) => {
    const config = {
        apiKey: process.env.FIREBASE_WEB_API_KEY || "",
        authDomain: process.env.FIREBASE_WEB_AUTH_DOMAIN || "",
        projectId: process.env.FIREBASE_WEB_PROJECT_ID || "",
        storageBucket: process.env.FIREBASE_WEB_STORAGE_BUCKET || "",
        messagingSenderId: process.env.FIREBASE_WEB_MESSAGING_SENDER_ID || "",
        appId: process.env.FIREBASE_WEB_APP_ID || "",
        vapidKey: process.env.FIREBASE_WEB_VAPID_KEY || ""
    };
    res.set("Cache-Control", "no-store");
    res.json({
        configured: Boolean(config.apiKey && config.projectId && config.messagingSenderId && config.appId && config.vapidKey),
        config
    });
});

module.exports = router;
