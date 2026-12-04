"use strict";

/*
|--------------------------------------------------------------------------
| SOFTWARE BILLING
|--------------------------------------------------------------------------
| Handles:
| - Current billing
| - CSRF
| - Payment history
| - Manual payment
| - Receipt
|--------------------------------------------------------------------------
*/

document.addEventListener("DOMContentLoaded", () => {

    const loading =
        document.getElementById("billingLoading");

    const content =
        document.getElementById("billingContent");

    const billingId =
        document.getElementById("billingId");

    const csrfInput =
        document.getElementById("csrfToken");

    const amountInput =
        document.getElementById("paymentAmount");

    const packageElement =
        document.getElementById("billingPackage");

    const usersElement =
        document.getElementById("billingUsers");

    const rateElement =
        document.getElementById("billingRate");

    const amountElement =
        document.getElementById("billingAmount");

    const statusElement =
        document.getElementById("billingStatus");

    const noticeElement =
        document.getElementById("billingNotice");

    const historyElement =
        document.getElementById("billingHistory");

    const form =
        document.getElementById("manualPaymentForm");

    const isUpgradePage =
        document.body.dataset.page === "package-upgrade";

    const isAdminUpgradePage =
        document.body.dataset.page === "super-admin-package-upgrades";

    let csrfToken = "";


    /*
    |--------------------------------------------------------------------------
    | HELPERS
    |--------------------------------------------------------------------------
    */

    function escapeHtml(value) {

        return String(value ?? "")
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;")
            .replace(/'/g, "&#039;");
    }


    function money(value) {

        const number =
            Number(value || 0);

        return Math.round(number).toLocaleString("en-IN");
    }


    function showError(message) {

        const target = (isUpgradePage || isAdminUpgradePage)
            ? document.getElementById("upgradePageLoading")
            : loading;

        if (target) {

            target.className =
                "notice error";

            target.textContent =
                message;

            target.style.display =
                "block";
        }
    }


    function showNotice(
        message,
        type = ""
    ) {

        if (!noticeElement) {
            return;
        }

        noticeElement.className =
            "notice" +
            (type ? ` ${type}` : "");

        noticeElement.textContent =
            message;
    }


    /*
    |--------------------------------------------------------------------------
    | CSRF
    |--------------------------------------------------------------------------
    */

    async function loadCsrf() {

        const response =
            await fetch(
                "/api/software-billing/csrf",
                {
                    method: "GET",
                    credentials: "same-origin",
                    headers: {
                        "Accept":
                            "application/json"
                    }
                }
            );

        const data =
            await response.json();

        if (!response.ok || !data.success) {

            throw new Error(
                data.message ||
                "Unable to obtain CSRF token."
            );
        }

        csrfToken = data.csrf_token || "";

        if (csrfInput) {
            csrfInput.value = csrfToken;
        }

        return csrfToken;
    }


    /*
    |--------------------------------------------------------------------------
    | CURRENT BILLING
    |--------------------------------------------------------------------------
    */

    async function loadCurrentBilling() {

        const response =
            await fetch(
                "/api/software-billing/current",
                {
                    method: "GET",
                    credentials: "same-origin",
                    headers: {
                        "Accept":
                            "application/json"
                    }
                }
            );

        const data =
            await response.json();

        if (!response.ok || !data.success) {

            throw new Error(
                data.message ||
                "Unable to load billing information."
            );
        }

        return data;
    }


    /*
    |--------------------------------------------------------------------------
    | HISTORY
    |--------------------------------------------------------------------------
    */

    async function loadHistory() {

        if (!historyElement) {
            return;
        }

        historyElement.innerHTML =
            `<div class="billing-loading">
                Loading payment history...
            </div>`;

        try {

            const response =
                await fetch(
                    "/api/software-billing/history",
                    {
                        method: "GET",
                        credentials: "same-origin",
                        headers: {
                            "Accept":
                                "application/json"
                        }
                    }
                );

            const data =
                await response.json();

            if (!response.ok || !data.success) {

                throw new Error(
                    data.message ||
                    "Unable to load payment history."
                );
            }

            const rows =
                Array.isArray(data.rows)
                    ? data.rows
                    : Array.isArray(data.history)
                        ? data.history
                        : [];

            if (!rows.length) {

                historyElement.innerHTML =
                    `<div class="notice">
                        No payment history found.
                    </div>`;

                return;
            }


            let html = `
                <div class="billing-history-wrapper">
                    <table class="billing-history-table">
                        <thead>
                            <tr>
                                <th>ID</th>
                                <th>Amount</th>
                                <th>Method</th>
                                <th>Status</th>
                                <th>Date</th>
                                <th>Action</th>
                            </tr>
                        </thead>
                        <tbody>
            `;


            for (const row of rows) {

                const status =
                    String(
                        row.status || ""
                    ).toLowerCase();

                const statusClass =
                    status === "paid"
                        ? "status-paid"
                        : "status-unpaid";

                const receiptId =
                    Number(
                        row.id ||
                        row.payment_id ||
                        0
                    );

                const date =
                    row.paid_at ||
                    row.payment_date ||
                    row.created_at ||
                    "-";


                html += `
                    <tr>
                        <td>
                            ${escapeHtml(
                                row.id || "-"
                            )}
                        </td>

                        <td>
                            ${money(
                                row.amount
                            )}
                        </td>

                        <td>
                            ${escapeHtml(
                                row.payment_method ||
                                row.method ||
                                "-"
                            )}
                        </td>

                        <td class="${statusClass}">
                            ${escapeHtml(
                                row.status ||
                                "-"
                            )}
                        </td>

                        <td>
                            ${escapeHtml(
                                date
                            )}
                        </td>

                        <td>
                            ${
                                receiptId > 0
                                    ? `
                                    <a
                                        href="/api/software-billing/receipt?id=${encodeURIComponent(receiptId)}"
                                        target="_blank"
                                        class="receipt-btn"
                                    >
                                        Receipt
                                    </a>
                                    `
                                    : "-"
                            }
                        </td>
                    </tr>
                `;
            }


            html += `
                        </tbody>
                    </table>
                </div>
            `;

            historyElement.innerHTML =
                html;

        } catch (error) {

            console.error(
                "Billing history error:",
                error
            );

            historyElement.innerHTML =
                `<div class="notice error">
                    ${escapeHtml(
                        error.message ||
                        "Unable to load payment history."
                    )}
                </div>`;
        }
    }


    /*
    |--------------------------------------------------------------------------
    | DISPLAY CURRENT BILLING
    |--------------------------------------------------------------------------
    */

    function displayBilling(data) {

        const billing =
            data.billing ||
            data.data ||
            data.notification ||
            null;


        if (!billing) {

            showNotice(
                "No unpaid software billing found.",
                "success"
            );

            if (statusElement) {

                statusElement.textContent =
                    "PAID";

                statusElement.className =
                    "badge-paid";
            }

            if (form) {
                form.style.display =
                    "none";
            }

            return;
        }


        const id =
            Number(
                billing.id || 0
            );

        const amount =
            Number(
                billing.amount || 0
            );

        const users =
            Number(
                billing.user_count || 0
            );

        const rate =
            Number(
                billing.rate_per_user || 0
            );


        if (billingId) {

            billingId.value =
                id;
        }


        if (amountInput) {

            amountInput.value =
                (n=>Number.isInteger(n)?String(n):n.toFixed(2))(amount);
        }


        if (packageElement) {

            packageElement.textContent =
                billing.package_code ||
                billing.package_name ||
                "-";
        }


        if (usersElement) {

            usersElement.textContent =
                users > 0
                    ? String(users)
                    : "-";
        }


        if (rateElement) {

            rateElement.textContent =
                rate > 0
                    ? money(rate)
                    : "-";
        }


        if (amountElement) {

            amountElement.textContent =
                money(amount);
        }


        if (statusElement) {

            statusElement.textContent =
                String(
                    billing.status ||
                    "UNPAID"
                ).toUpperCase();

            statusElement.className =
                String(
                    billing.status ||
                    "unpaid"
                ).toLowerCase() === "paid"
                    ? "badge-paid"
                    : "badge-unpaid";
        }


        showNotice(
            `Software billing payment of ${money(amount)} is required.`,
            ""
        );
    }


    /*
    |--------------------------------------------------------------------------
    | MANUAL PAYMENT
    |--------------------------------------------------------------------------
    */

    async function submitManualPayment(event) {

        event.preventDefault();

        if (!form) {
            return;
        }


        const formData =
            new FormData(form);

        const payload = {

            billing_id:
                formData.get("billing_id"),

            amount:
                formData.get("amount"),

            payment_method:
                formData.get("payment_method"),

            reference:
                formData.get("reference"),

            note:
                formData.get("note"),

            csrf_token:
                formData.get("csrf_token")
        };


        if (
            !payload.billing_id ||
            !payload.amount ||
            !payload.payment_method
        ) {

            showNotice(
                "Please complete the required payment fields.",
                "error"
            );

            return;
        }


        const submitButton =
            form.querySelector(
                'button[type="submit"]'
            );

        if (submitButton) {

            submitButton.disabled =
                true;

            submitButton.textContent =
                "Submitting...";
        }


        try {

            const response =
                await fetch(
                    "/api/software-billing/admin/manual-pay",
                    {
                        method: "POST",
                        credentials: "same-origin",
                        headers: {
                            "Content-Type":
                                "application/json",

                            "Accept":
                                "application/json"
                        },

                        body:
                            JSON.stringify(
                                payload
                            )
                    }
                );


            const data =
                await response.json();


            if (!response.ok || !data.success) {

                throw new Error(
                    data.message ||
                    "Payment could not be submitted."
                );
            }


            showNotice(
                data.message ||
                "Payment submitted successfully.",
                "success"
            );


            if (form) {
                form.reset();
            }


            await loadCurrentBilling();

            await loadHistory();





        } catch (error) {

            console.error(
                "Manual payment error:",
                error
            );

            showNotice(
                error.message ||
                "Unable to submit payment.",
                "error"
            );

        } finally {

            if (submitButton) {

                submitButton.disabled =
                    false;

                submitButton.textContent =
                    "Submit Payment";
            }
        }
    }



    async function loadUpgradeOptions(isAdmin) {
        const response = await fetch("/api/software-billing/upgrade-options", {
            credentials: "same-origin",
            headers: { "Accept": "application/json" }
        });
        const data = await response.json();
        if (!response.ok || !data.success) throw new Error(data.message || "Package options load failed.");
        if (typeof isAdmin !== "boolean") isAdmin = data.super_admin === true;

        const csrf = document.getElementById("upgradeCsrfToken");
        if (csrf) csrf.value = csrfToken;

        const packages = Array.isArray(data.packages) ? data.packages : [];
        const options = packages.map(pkg =>
            `<option value="${Number(pkg.id)}">${escapeHtml(pkg.package_name)} — ${Number(pkg.customer_limit).toLocaleString("en-US")} Users — ৳${money(pkg.monthly_fee)}/মাস</option>`
        ).join("");

        if (isAdmin) {
            const section = document.getElementById("superAdminUpgradeSection");
            const select = document.getElementById("adminUpgradePackageSelect");
            if (section) section.style.display = "block";
            if (select) select.innerHTML = '<option value="">প্যাকেজ নির্বাচন করুন</option>' + options;
            await loadAdminUpgradeRequests();
            return;
        }

        const section = document.getElementById("packageUpgradeSection");
        const select = document.getElementById("upgradePackageSelect");
        if (section) section.style.display = "block";
        if (select) {
            const currentLimit = Number(data.current?.customer_limit || 0);
            const customerCount = Number(data.customer_count || 0);
            const maxNewLimit = Math.max(0, ...packages.map(pkg => Number(pkg.customer_limit) || 0));
            const legacyPackage = currentLimit > maxNewLimit;
            select.innerHTML = '<option value="">নতুন প্যাকেজ নির্বাচন করুন</option>' +
                packages.filter(pkg => {
                    const limit = Number(pkg.customer_limit) || 0;
                    return legacyPackage
                        ? limit >= customerCount
                        : limit > currentLimit;
                }).map(pkg =>
                    `<option value="${Number(pkg.id)}">${escapeHtml(pkg.package_name)} — ${Number(pkg.customer_limit).toLocaleString("en-US")} Users — ৳${money(pkg.monthly_fee)}/মাস</option>`
                ).join("");
        }
        const current = document.getElementById("upgradeCurrentPackage");
        if (current) current.textContent = data.current
            ? `বর্তমান প্যাকেজ: ${data.current.package_name || data.current.package_code} | User Limit: ${Number(data.current.customer_limit).toLocaleString("en-US")} | ব্যবহার: ${Number(data.customer_count).toLocaleString("en-US")}`
            : "বর্তমান প্যাকেজের তথ্য পাওয়া যায়নি।";
        const message = document.getElementById("upgradeRequestMessage");
        const submit = document.getElementById("upgradeRequestSubmit");
        if (data.pending_request) {
            if (message) message.textContent = "আপনার একটি Upgrade Request ইতিমধ্যে Pending আছে।";
            if (submit) submit.disabled = true;
        }
    }

    async function loadAdminUpgradeRequests() {
        const target = document.getElementById("adminUpgradeRequests");
        if (!target) return;
        const response = await fetch("/api/software-billing/admin/upgrade-requests", {
            credentials: "same-origin",
            headers: { "Accept": "application/json" }
        });
        const data = await response.json();
        if (!response.ok || !data.success) throw new Error(data.message || "Requests load failed.");
        const rows = Array.isArray(data.requests) ? data.requests : [];
        if (!rows.length) {
            target.innerHTML = '<div class="notice">কোনো Upgrade Request নেই।</div>';
            return;
        }
        target.innerHTML = '<div style="overflow-x:auto"><table style="width:100%;border-collapse:collapse"><thead><tr><th>ISP</th><th>Current</th><th>Requested</th><th>Monthly Fee</th><th>Status</th><th>Action</th></tr></thead><tbody>' +
            rows.map(row => `<tr>
                <td>${escapeHtml(row.fullname || row.name || row.username || row.company_id)}<br><small>Company: ${Number(row.company_id)}</small></td>
                <td>${escapeHtml(row.current_package_name || "-")}</td>
                <td>${escapeHtml(row.requested_package_name || "-")}<br><small>${Number(row.requested_customer_limit).toLocaleString("en-US")} Users</small></td>
                <td>৳${money(row.requested_monthly_fee)}</td>
                <td>${escapeHtml(row.status)}</td>
                <td>${row.status === "pending" ? `<button type="button" data-upgrade-review="approve" data-id="${Number(row.id)}">Approve</button> <button type="button" data-upgrade-review="reject" data-id="${Number(row.id)}">Reject</button>` : "-"}</td>
            </tr>`).join("") +
            '</tbody></table></div>';
    }

    async function submitPackageUpgrade(event) {
        event.preventDefault();
        const message = document.getElementById("upgradeRequestMessage");
        const packageId = Number(document.getElementById("upgradePackageSelect")?.value || 0);
        const note = document.getElementById("upgradeRequestNote")?.value || "";
        try {
            const response = await fetch("/api/software-billing/upgrade-request", {
                method: "POST",
                credentials: "same-origin",
                headers: { "Content-Type": "application/json", "Accept": "application/json" },
                body: JSON.stringify({ package_id: packageId, note, csrf_token: csrfToken })
            });
            const data = await response.json();
            if (!response.ok || !data.success) throw new Error(data.message || "Request failed.");
            if (message) message.textContent = data.message;
            const button = document.getElementById("upgradeRequestSubmit");
            if (button) button.disabled = true;
        } catch (error) {
            if (message) message.textContent = error.message;
        }
    }

    async function submitAdminDirectUpgrade(event) {
        event.preventDefault();
        const message = document.getElementById("adminUpgradeMessage");
        const company = Number(document.getElementById("adminUpgradeCompanyId")?.value || 0);
        const packageId = Number(document.getElementById("adminUpgradePackageSelect")?.value || 0);
        try {
            const response = await fetch(`/api/software-billing/admin/upgrade/${company}`, {
                method: "POST",
                credentials: "same-origin",
                headers: { "Content-Type": "application/json", "Accept": "application/json" },
                body: JSON.stringify({ package_id: packageId, csrf_token: csrfToken })
            });
            const data = await response.json();
            if (!response.ok || !data.success) throw new Error(data.message || "Upgrade failed.");
            if (message) message.textContent = data.message;
            await loadAdminUpgradeRequests();
        } catch (error) {
            if (message) message.textContent = error.message;
        }
    }

    async function handleAdminUpgradeReview(event) {
        const button = event.target.closest("[data-upgrade-review]");
        if (!button) return;
        button.disabled = true;
        try {
            const response = await fetch(`/api/software-billing/admin/upgrade-requests/${Number(button.dataset.id)}/review`, {
                method: "POST",
                credentials: "same-origin",
                headers: { "Content-Type": "application/json", "Accept": "application/json" },
                body: JSON.stringify({ action: button.dataset.upgradeReview, csrf_token: csrfToken })
            });
            const data = await response.json();
            if (!response.ok || !data.success) throw new Error(data.message || "Review failed.");
            await loadAdminUpgradeRequests();
        } catch (error) {
            button.disabled = false;
            const message = document.getElementById("adminUpgradeMessage");
            if (message) message.textContent = error.message;
        }
    }

    /*
    |--------------------------------------------------------------------------
    | INITIALIZE
    |--------------------------------------------------------------------------
    */

    async function init() {

        try {

            /*
            | Get CSRF first.
            */
            await loadCsrf();

            if (isAdminUpgradePage) {
                const section = document.getElementById("superAdminUpgradeSection");
                if (section) section.style.display = "block";
                await loadAdminUpgradeRequests();
                const upgradeLoading = document.getElementById("upgradePageLoading");
                if (upgradeLoading) upgradeLoading.style.display = "none";
                return;
            }

            if (isUpgradePage) {
                await loadUpgradeOptions();
                const upgradeLoading = document.getElementById("upgradePageLoading");
                if (upgradeLoading) upgradeLoading.style.display = "none";
                return;
            }

            /*
            | Load current billing.
            */
            const current =
                await loadCurrentBilling();


            displayBilling(
                current
            );

            await loadUpgradeOptions(current.super_admin === true);

            /*
            | Load history.
            */
            await loadHistory();


            /*
            | Show content.
            */
            if (loading) {

                loading.style.display =
                    "none";
            }

            if (content) {

                content.style.display =
                    "block";
            }


        } catch (error) {

            console.error(
                "Software billing initialization error:",
                error
            );

            showError(
                error.message ||
                "Unable to load software billing."
            );
        }
    }


    /*
    |--------------------------------------------------------------------------
    | FORM EVENT
    |--------------------------------------------------------------------------
    */

    if (form) {
        form.addEventListener("submit", submitManualPayment);
    }

    document.getElementById("packageUpgradeForm")?.addEventListener("submit", submitPackageUpgrade);
    document.getElementById("adminUpgradeRequests")?.addEventListener("click", handleAdminUpgradeReview);
    document.getElementById("refreshUpgradeRequests")?.addEventListener("click", async () => {
        const button = document.getElementById("refreshUpgradeRequests");
        if (button) button.disabled = true;
        try {
            await loadAdminUpgradeRequests();
        } catch (error) {
            const message = document.getElementById("adminUpgradeMessage");
            if (message) message.textContent = error.message || "Request লোড করা যায়নি।";
        } finally {
            if (button) button.disabled = false;
        }
    });


    /*
    |--------------------------------------------------------------------------
    | START
    |--------------------------------------------------------------------------
    */

    init();

});
