"use strict";

// Compatibility facade for the legacy node-routeros/routeros-client call shape.
// The application uses @fibercom/routeros-api underneath.
const { MikrotikAPI } = require("@fibercom/routeros-api");

function normalizeTimeout(value) {
    const timeout = Number(value);
    if (!Number.isFinite(timeout) || timeout <= 0) return 10;

    // Legacy services are inconsistent: most pass seconds, while the traffic
    // collector passes milliseconds. The new client expects seconds.
    return timeout > 1000 ? timeout / 1000 : timeout;
}

class RouterOSAPI extends MikrotikAPI {
    constructor(options = {}) {
        super({
            ...options,
            timeout: normalizeTimeout(options.timeout)
        });

        // The new client emits transport events. Attach listeners centrally so
        // an EventEmitter "error" event cannot become an uncaught process error.
        this.on("error", (error) => {
            console.error("[RouterOS client error]", error?.message || error);
        });
        this.on("timeout", (error) => {
            console.warn("[RouterOS client timeout]", error?.message || error);
        });
    }

    write(command, ...args) {
        // Legacy node-routeros accepted write(path, [sentence, sentence]).
        // The new client accepts one sentence array or variadic sentences.
        if (Array.isArray(command)) {
            return super.write(command);
        }

        if (args.length === 1 && Array.isArray(args[0])) {
            return super.write([command, ...args[0]]);
        }

        return super.write(command, ...args);
    }
}

module.exports = {
    RouterOSAPI,
    normalizeTimeout
};
