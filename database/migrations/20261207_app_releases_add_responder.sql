-- Add the standalone SMS Responder APK as a supported release type.
-- Run once against the AmaderBill database before deploying the updated app-download route.
ALTER TABLE app_releases
    MODIFY COLUMN app_type ENUM('admin', 'customer', 'responder') NOT NULL;
