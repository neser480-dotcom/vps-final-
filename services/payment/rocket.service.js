"use strict";

/*
 * Rocket / DBBL provider guard.
 *
 * No official merchant API contract, sandbox credentials, or signed
 * verification specification is configured in this repository. Do not
 * invent endpoints or accept an SMS/callback as proof of payment.
 *
 * Keep this adapter present so the provider factory returns a controlled,
 * actionable error instead of crashing with MODULE_NOT_FOUND.
 */
class RocketConfigurationError extends Error {
    constructor() {
        super("Rocket Merchant API is not configured. Use manual review until DBBL issues the official merchant integration kit and credentials.");
        this.name = "RocketConfigurationError";
        this.code = "ROCKET_MERCHANT_NOT_CONFIGURED";
    }
}

async function initiate() {
    throw new RocketConfigurationError();
}

async function verify() {
    throw new RocketConfigurationError();
}

module.exports = { RocketConfigurationError, initiate, verify };
