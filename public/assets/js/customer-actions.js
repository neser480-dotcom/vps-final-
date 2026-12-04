
/*
|--------------------------------------------------------------------------
| CUSTOMER ACTIONS
|--------------------------------------------------------------------------
| Handles:
| - Profile popup
| - Edit popup
| - Update customer
| - Delete customer
| - Single recharge popup
| - CSV template
| - CSV import
|--------------------------------------------------------------------------
|
| Bulk actions are NOT handled here.
|--------------------------------------------------------------------------
*/

(function () {

    "use strict";


    /*
    |--------------------------------------------------------------------------
    | HELPERS
    |--------------------------------------------------------------------------
    */

    function notify(type, message) {

        if (window.Swal) {

            window.Swal.fire({
                toast: true,
                position: "top-end",
                icon: type,
                title: message,
                showConfirmButton: false,
                timer: 3500
            });

        } else {

            alert(message);
        }
    }


    function escapeHtml(value) {

        return String(value ?? "").replace(
            /[&<>"']/g,
            function (char) {

                return {
                    "&": "&amp;",
                    "<": "&lt;",
                    ">": "&gt;",
                    '"': "&quot;",
                    "'": "&#39;"
                }[char];
            }
        );
    }


    function getCsrfToken() {

        const meta =
            document.querySelector(
                'meta[name="csrf-token"]'
            );

        if (meta && meta.content) {
            return meta.content;
        }


        const input =
            document.getElementById(
                "csrfTokenInput"
            );

        if (input && input.value) {
            return input.value;
        }


        return "";
    }


    function getActionModal() {

        const modalEl =
            document.getElementById(
                "customerActionModal"
            );

        if (
            !modalEl ||
            !window.bootstrap
        ) {
            return null;
        }


        return {
            element: modalEl,

            modal:
                window.bootstrap.Modal
                    .getOrCreateInstance(
                        modalEl
                    ),

            title:
                document.getElementById(
                    "customerActionModalLabel"
                ),

            body:
                document.getElementById(
                    "customerActionModalBody"
                )
        };
    }


    function showActionLoading(title) {

        const modal =
            getActionModal();

        if (!modal) {
            return null;
        }


        if (modal.title) {
            modal.title.textContent =
                title || "Customer Action";
        }


        if (modal.body) {

            modal.body.innerHTML = `
                <div class="text-center py-5">
                    <div
                        class="spinner-border text-primary"
                        role="status"
                    ></div>

                    <div class="mt-3 text-muted">
                        Loading...
                    </div>
                </div>
            `;
        }


        modal.modal.show();

        return modal;
    }


    async function loadActionFragment(
        url,
        title
    ) {

        const modal =
            showActionLoading(title);

        if (!modal) {
            return;
        }


        try {

            const response =
                await fetch(
                    url,
                    {
                        method: "GET",

                        credentials:
                            "same-origin",

                        headers: {
                            "X-Requested-With":
                                "XMLHttpRequest",

                            "Accept":
                                "text/html"
                        }
                    }
                );


            const html =
                await response.text();


            if (!response.ok) {

                throw new Error(
                    stripHtml(html) ||
                    "Failed to load customer action."
                );
            }


            if (modal.body) {
                modal.body.innerHTML =
                    html;
            }


        } catch (error) {

            if (modal.body) {

                modal.body.innerHTML = `
                    <div class="alert alert-danger">
                        ${escapeHtml(
                            error.message ||
                            "Failed to load."
                        )}
                    </div>
                `;
            }
        }
    }


    function stripHtml(html) {

        const div =
            document.createElement(
                "div"
            );

        div.innerHTML =
            String(html || "");

        return (
            div.textContent ||
            div.innerText ||
            ""
        ).trim();
    }


    /*
    |--------------------------------------------------------------------------
    | URL FLASH
    |--------------------------------------------------------------------------
    */

    (function flashFromUrl() {

        const params =
            new URLSearchParams(
                window.location.search
            );


        const msg =
            params.get("msg");

        const err =
            params.get("error");


        if (!msg && !err) {
            return;
        }


        window.addEventListener(
            "load",
            function () {

                notify(
                    err
                        ? "error"
                        : "success",

                    err || msg
                );
            }
        );


        params.delete("msg");
        params.delete("error");


        const qs =
            params.toString();


        window.history.replaceState(
            {},
            "",
            window.location.pathname +
            (
                qs
                    ? "?" + qs
                    : ""
            )
        );

    })();


    /*
    |--------------------------------------------------------------------------
    | PROFILE
    |--------------------------------------------------------------------------
    */

    document.addEventListener(
        "click",
        function (event) {

            const button =
                event.target.closest(
                    ".customer-profile-btn"
                );


            if (!button) {
                return;
            }


            event.preventDefault();


            const id =
                Number(button.dataset.id);


            if (!id) {

                notify(
                    "error",
                    "Invalid customer ID."
                );

                return;
            }


            loadActionFragment(
                "/api/customers/profile?id=" +
                encodeURIComponent(id),

                "Customer Profile"
            );
        }
    );


    /*
    |--------------------------------------------------------------------------
    | EDIT
    |--------------------------------------------------------------------------
    */

    document.addEventListener(
        "click",
        function (event) {

            const button =
                event.target.closest(
                    ".customer-edit-btn"
                );


            if (!button) {
                return;
            }


            event.preventDefault();


            const id =
                Number(button.dataset.id);


            if (!id) {

                notify(
                    "error",
                    "Invalid customer ID."
                );

                return;
            }


            loadActionFragment(
                "/api/customers/edit?id=" +
                encodeURIComponent(id),

                "Edit Customer"
            );
        }
    );


    


    /*
    |--------------------------------------------------------------------------
    | DELETE CUSTOMER
    |--------------------------------------------------------------------------
    */

    document.addEventListener(
        "click",
        async function (event) {

            const button =
                event.target.closest(
                    ".delete-customer-btn"
                );


            if (!button) {
                return;
            }


            event.preventDefault();


            const id =
                Number(button.dataset.id);


            const name =
                button.dataset.name ||
                "this customer";


            if (!id) {

                notify(
                    "error",
                    "Invalid customer ID."
                );

                return;
            }


            let confirmed = false;
            let deleteMikrotik = false;

            if (window.Swal) {

                const result =
                    await window.Swal.fire({
                        title:
                            escapeHtml(name) +
                            " Customer Delete",
                        html:
                            `
                                <label class="cl-del-check">
                                    <input type="checkbox" id="clDeleteMikrotik">
                                    <span>Do you want to delete Mikrotik ?</span>
                                </label>
                            `,
                        showCloseButton: true,
                        showCancelButton: true,
                        confirmButtonText:
                            "Delete",
                        cancelButtonText:
                            "Cancel",
                        reverseButtons: true,
                        buttonsStyling: false,
                        width: 600,
                        customClass: {
                            popup: "cl-swal",
                            title: "cl-swal-title",
                            htmlContainer: "cl-swal-body",
                            actions: "cl-swal-actions",
                            confirmButton: "cl-swal-ok",
                            cancelButton: "cl-swal-cancel",
                            closeButton: "cl-swal-close"
                        },
                        preConfirm: function () {
                            const box =
                                document.getElementById(
                                    "clDeleteMikrotik"
                                );
                            deleteMikrotik =
                                !!(box && box.checked);
                            return true;
                        }
                    });

                confirmed =
                    result.isConfirmed;

            } else {

                confirmed =
                    window.confirm(
                        "Delete " +
                        name +
                        "?"
                    );
            }

            if (!confirmed) {
                return;
            }


            button.disabled = true;


            try {

                const formData =
                    new FormData();


                formData.append(
                    "id",
                    String(id)
                );

                formData.append(
                    "delete_mikrotik",
                    deleteMikrotik ? "1" : "0"
                );


                const csrfResponse = await fetch("/api/csrf-token", {
                    method: "GET",
                    credentials: "same-origin",
                    headers: { "Accept": "application/json" }
                });

                const csrfData = await csrfResponse.json();
                const csrf = String(csrfData?.csrf_token || "").trim();

                if (!csrfResponse.ok || !csrf) {
                    throw new Error("CSRF token পাওয়া যায়নি। পেজ রিফ্রেশ করুন।");
                }

                formData.set("csrf_token", csrf);


                const response =
                    await fetch(
                        "/api/customers/delete",
                        {
                            method: "POST",

                            body: formData,

                            credentials:
                                "same-origin",

                            headers: {
                                "X-Requested-With":
                                    "XMLHttpRequest",

                                "Accept":
                                    "application/json"
                            }
                        }
                    );


                const result =
                    await response.json();


                if (
                    !response.ok ||
                    !result.success
                ) {

                    throw new Error(
                        result.message ||
                        "Failed to delete customer."
                    );
                }


                notify(
                    "success",
                    result.message ||
                    "Customer deleted successfully."
                );


                if (
                    window.CustomerList &&
                    typeof window.CustomerList.refresh ===
                        "function"
                ) {

                    setTimeout(
                        function () {
                            window.CustomerList.refresh();
                        },
                        500
                    );

                } else {

                    setTimeout(
                        function () {
                            window.location.reload();
                        },
                        700
                    );
                }


            } catch (error) {

                notify(
                    "error",
                    error.message ||
                    "Failed to delete customer."
                );


                button.disabled = false;
            }
        }
    );


    /*
    |--------------------------------------------------------------------------
    | PROFILE POPUP - SIDE MENU
    | Update Profile / Recharge swap inside the same right-hand panel.
    |--------------------------------------------------------------------------
    */
    function profileSetActive(item) {
        document
            .querySelectorAll(".customer-profile-view .cp-setting")
            .forEach(function (el) {
                el.classList.toggle("active", el === item);
            });
    }

    function profileShowPane(name) {
        const update = document.getElementById("cpUpdatePane");
        const recharge = document.getElementById("cpRechargePane");
        const title = document.getElementById("cpPanelTitle");

        if (update) update.hidden = name !== "update";
        if (recharge) recharge.hidden = name !== "recharge";
        if (title) {
            title.textContent =
                name === "recharge" ? "Recharge" : "Update Profile";
        }
    }

    document.addEventListener(
        "click",
        async function (event) {

            const item =
                event.target.closest("[data-profile-action]");

            if (!item) {
                return;
            }

            const action = item.dataset.profileAction;
            const id = item.dataset.id || "";

            if (action === "update") {
                event.preventDefault();
                profileSetActive(item);
                profileShowPane("update");
                return;
            }

            if (action === "recharge") {

                event.preventDefault();

                const pane = document.getElementById("cpRechargePane");

                if (!pane) {
                    return;
                }

                profileSetActive(item);
                profileShowPane("recharge");

                pane.innerHTML =
                    '<div class="text-center py-4 text-muted">' +
                    '<div class="spinner-border spinner-border-sm"></div>' +
                    '<div class="mt-2">Loading...</div></div>';

                try {
                    const response = await fetch(
                        "/api/customers/recharge?id=" +
                        encodeURIComponent(id),
                        {
                            credentials: "same-origin",
                            headers: { "X-Requested-With": "XMLHttpRequest" }
                        }
                    );

                    const html = await response.text();

                    if (!response.ok) {
                        throw new Error(
                            stripHtml(html) || "Failed to load recharge form."
                        );
                    }

                    pane.innerHTML = html;

                } catch (error) {
                    pane.innerHTML =
                        '<div class="alert alert-danger mb-0">' +
                        escapeHtml(error.message || "Failed to load recharge form.") +
                        "</div>";
                }

                return;
            }

            if (action === "report") {

                event.preventDefault();

                // Reuse the existing Bill Report popup.
                const proxy = document.createElement("a");

                proxy.href = "#";
                proxy.dataset.id = id;
                proxy.className = "customer-bill-report-btn";
                proxy.style.display = "none";

                document.body.appendChild(proxy);
                proxy.click();
                proxy.remove();
            }
        }
    );

    /*
    |--------------------------------------------------------------------------
    | RECHARGE FORM - live total (popup and profile panel)
    |--------------------------------------------------------------------------
    */
    function rechargeRecalculate(form) {

        const monthly = Number(form.dataset.monthlyBill || 0);
        const previousDue = Number(form.dataset.previousDue || 0);

        /* Due the cashier chooses to collect now (0..previousDue) */
        const dueInput = form.querySelector("[data-recharge-due]");

        if (dueInput && Number(dueInput.value) > previousDue) {
            dueInput.value = String(previousDue);
        }

        const duePay = dueInput
            ? Math.min(previousDue, Math.max(0, Number(dueInput.value || 0)))
            : previousDue;

        const typeSelect = form.querySelector("[data-recharge-billing-type]");
        const monthSelect = form.querySelector("[data-recharge-month]");
        const chipsWrap = form.querySelector("[data-nf-chips]");
        const selectedMonthsInput = form.querySelector("[data-selected-months]");
        const runningMonthInput = form.querySelector("[data-selected-running-month]");
        const runningMonthLabel = form.querySelector("[data-running-month-label]");

        let selectedMonthKeys = [];

        if (chipsWrap) {
            selectedMonthKeys = Array.from(
                chipsWrap.querySelectorAll(".nf-chip[data-month-key]")
            ).map(chip => chip.dataset.monthKey).sort();

            if (selectedMonthsInput) {
                selectedMonthsInput.value = JSON.stringify(selectedMonthKeys);
            }

            if (selectedMonthKeys.length) {
                const latestKey = selectedMonthKeys[selectedMonthKeys.length - 1];

                if (runningMonthInput) {
                    runningMonthInput.value = latestKey;
                }

                const latestChip = Array.from(
                    chipsWrap.querySelectorAll(".nf-chip[data-month-key]")
                ).find(chip => chip.dataset.monthKey === latestKey);

                if (runningMonthLabel && latestChip) {
                    runningMonthLabel.textContent = "Running Month: " +
                        latestChip.dataset.name;
                }
            }

            if (monthSelect && selectedMonthKeys.length) {
                monthSelect.value = String(selectedMonthKeys.length);
            }

            chipsWrap.querySelectorAll(".nf-chips-item").forEach(item => {
                item.classList.toggle(
                    "picked",
                    selectedMonthKeys.includes(item.dataset.monthKey)
                );
            });
        }

        const selectedMonthCount = selectedMonthKeys.length || 1;
        const daySelect = form.querySelector("[data-recharge-days]");
        const discountInput = form.querySelector("[data-recharge-discount]");

        const daily = !!(typeSelect && typeSelect.value === "Daily");
        const noMonthsSelected =
            !!(chipsWrap && !daily && selectedMonthKeys.length === 0);

        const monthWrap = form.querySelector("[data-recharge-month-wrap]");
        const dayWrap = form.querySelector("[data-recharge-day-wrap]");

        if (monthWrap) monthWrap.classList.toggle("d-none", daily);
        if (dayWrap) dayWrap.classList.toggle("d-none", !daily);
        if (monthSelect) monthSelect.disabled = daily;
        if (daySelect) daySelect.disabled = !daily;

        const now = new Date();
        const daysThisMonth =
            new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();

        const calculatedSubtotal = daily
            ? (monthly / daysThisMonth) * Number((daySelect && daySelect.value) || 1)
            : monthly * selectedMonthKeys.length;

        const billInput =
            form.querySelector("[data-recharge-subtotal-input]");

        const subtotal = noMonthsSelected
            ? 0
            : (billInput && billInput.dataset.userEdited === "1"
                ? Math.max(0, Number(billInput.value || 0))
                : calculatedSubtotal);

        const discount =
            Math.max(0, Number((discountInput && discountInput.value) || 0));

        const credit = Number(form.dataset.credit || 0);
        const advanceInput = form.querySelector("[data-recharge-advance]");
        const advance = Math.max(0, Number((advanceInput && advanceInput.value) || 0));
        const net = Math.max(0, subtotal - discount);
        const paidAlready = form.dataset.paid === "1";
        const chargeNow = paidAlready ? 0 : (daily ? net : Math.min(net, monthly));
        const extra = net - chargeNow;
        const billTypeSelect = form.querySelector('[name="bill_type"]');
        const deposit = !!billTypeSelect && billTypeSelect.value === "Advance";
        const total = noMonthsSelected
            ? 0
            : (deposit
                ? duePay + advance
                : (paidAlready
                    ? duePay
                    : Math.max(0, chargeNow - credit) + extra + duePay + advance));

        const fmt = function (n) { return "৳" + Math.round(n).toLocaleString("en-IN"); };

        const set = function (selector, text) {
            const el = form.querySelector(selector);
            if (el) el.textContent = text;
        };

        set("[data-recharge-subtotal]", fmt(subtotal));
        set("[data-recharge-discount-label]", fmt(discount));
        set("[data-recharge-total]", fmt(total));

        if (billInput && noMonthsSelected) {
            billInput.value = "0";
            billInput.dataset.userEdited = "0";
        } else if (billInput && billInput.dataset.userEdited !== "1") {
            billInput.value = String(Math.round(subtotal * 100) / 100);
        } // SINGLE_RECHARGE_PRESERVE_BILL
    }

    ["change", "input"].forEach(function (type) {
        document.addEventListener(type, function (event) {
            const form =
                event.target.closest &&
                event.target.closest(".netfee-recharge-form");

            if (form) {
                if (
                    event.type === "input" &&
                    event.target.matches("[data-recharge-subtotal-input]")
                ) {
                    event.target.dataset.userEdited = "1";
                }

                rechargeRecalculate(form);
            }
        });
    });

    /*
    |--------------------------------------------------------------------------
    // Single Recharge month-chip selection.
    */
    document.addEventListener("click", function (event) {
        const chipWrap = event.target.closest("[data-nf-chips]");
        const form = event.target.closest(".netfee-recharge-form");

        if (!chipWrap || !form) {
            document.querySelectorAll("[data-nf-chips] .nf-chips-menu.open")
                .forEach(menu => menu.classList.remove("open"));
            return;
        }

        const menu = chipWrap.querySelector(".nf-chips-menu");
        const chipX = event.target.closest(".nf-chip-x");

        const item = event.target.closest(".nf-chips-item");
        const box = event.target.closest(".nf-chips-box");

        const list = chipWrap.querySelector(".nf-chips-list");

        function addChip(key, name) {
            if (list.querySelector(`.nf-chip[data-month-key="${key}"]`)) return;

            const chip = document.createElement("span");
            chip.className = "nf-chip";
            chip.dataset.monthKey = key;
            chip.dataset.name = name;

            chip.appendChild(document.createTextNode(name));

            const remove = document.createElement("b");
            remove.className = "nf-chip-x";
            remove.innerHTML = "&times;";
            chip.appendChild(remove);

            list.appendChild(chip);
        }

        function sortChips() {
            Array.from(list.querySelectorAll(".nf-chip"))
                .sort((a, b) => a.dataset.monthKey.localeCompare(b.dataset.monthKey))
                .forEach(chip => list.appendChild(chip));
        }

        if (chipX) {
            event.preventDefault();
            event.stopPropagation();

            chipX.closest(".nf-chip").remove(); // SINGLE_RECHARGE_REMOVE_LAST

        } else if (item) {
            event.preventDefault();

            const existing = list.querySelector(
                `.nf-chip[data-month-key="${item.dataset.monthKey}"]`
            );

            if (existing) {
                existing.remove();
            } else {
                addChip(item.dataset.monthKey, item.dataset.name);
            } // SINGLE_RECHARGE_DESELECT_LAST
        } else if (box) {
            event.preventDefault();
            menu.classList.toggle("open");
        } else {
            return;
        }

        sortChips();
        rechargeRecalculate(form);
    });

    document.addEventListener("shown.bs.modal", function (event) {
        const form = event.target.querySelector(".netfee-recharge-form");
        if (form) rechargeRecalculate(form);
    });

    /*
    |--------------------------------------------------------------------------
    | SINGLE RECHARGE
    |--------------------------------------------------------------------------
    */

    document.addEventListener(
        "click",
        async function (event) {

            const button =
                event.target.closest(
                    ".recharge-single-btn"
                );


            if (!button) {
                return;
            }


            event.preventDefault();


            const modalEl =
                document.getElementById(
                    "rechargeModal"
                );


            const body =
                document.getElementById(
                    "rechargeModalBody"
                );


            if (
                !modalEl ||
                !body ||
                !window.bootstrap
            ) {
                return;
            }


            const modal =
                window.bootstrap.Modal
                    .getOrCreateInstance(
                        modalEl
                    );


            body.innerHTML =
                `
                    <div class="text-center py-4">
                        <div
                            class="spinner-border spinner-border-sm"
                        ></div>

                        <div class="mt-2 text-muted">
                            Loading...
                        </div>
                    </div>
                `;


            modal.show();


            try {

                const response =
                    await fetch(
                        "/api/customers/recharge?id=" +
                        encodeURIComponent(
                            button.dataset.id
                        ),
                        {
                            credentials:
                                "same-origin",

                            headers: {
                                "X-Requested-With":
                                    "XMLHttpRequest"
                            }
                        }
                    );


                const html =
                    await response.text();


                if (!response.ok) {

                    throw new Error(
                        stripHtml(html) ||
                        "Failed to load recharge form."
                    );
                }


                body.innerHTML =
                    html;


            } catch (error) {

                body.innerHTML =
                    `
                        <div class="alert alert-danger">
                            ${escapeHtml(
                                error.message ||
                                "Failed to load recharge form."
                            )}
                        </div>
                    `;
            }
        }
    );


    /*
    |--------------------------------------------------------------------------
    | RECHARGE SUBMIT
    |--------------------------------------------------------------------------
    */

    document.addEventListener(
        "submit",
        async function (event) {

            const form =
                event.target.closest(
                    "#rechargeModalBody form, #cpRechargePane form"
                );


            if (!form) {
                return;
            }


        if (form.classList.contains("netfee-recharge-form")) {
            const billingTypeInput =
                form.querySelector('[name="billing_type"]');

            const selectedMonthsInput =
                form.querySelector("[data-selected-months]");

            const billingType = billingTypeInput
                ? String(billingTypeInput.value || "").trim().toLowerCase()
                : "";

            if (billingType === "monthly" && selectedMonthsInput) {
                let selectedMonths = [];

                try {
                    selectedMonths = JSON.parse(
                        selectedMonthsInput.value || "[]"
                    );
                } catch {
                    selectedMonths = [];
                }

                if (
                    !Array.isArray(selectedMonths) ||
                    selectedMonths.length < 1
                ) {
                    event.preventDefault();
                    window.alert("Single Recharge requires at least one selected month.");
                    return;
                }
            }
        }

            event.preventDefault();


            const submit =
                form.querySelector(
                    '[type="submit"]'
                );


            if (submit) {
                submit.disabled = true;
            }


            try {

                const formData =
                    new FormData(form);


                const csrf =
                    getCsrfToken();


                if (
                    csrf &&
                    !formData.has("csrf_token")
                ) {

                    formData.append(
                        "csrf_token",
                        csrf
                    );
                }


                const response =
                    await fetch(
                        form.action,
                        {
                            method: "POST",

                            body: formData,

                            credentials:
                                "same-origin",

                            headers: {
                                "X-Requested-With":
                                    "XMLHttpRequest",

                                "Accept":
                                    "application/json"
                            }
                        }
                    );


                const result =
                    await response.json();


                if (
                    !response.ok ||
                    !result.success
                ) {

                    throw new Error(
                        result.message ||
                        "Recharge failed."
                    );
                }


                notify(
                    result.mikrotik_ok === false
                        ? "warning"
                        : "success",

                    result.message ||
                    "Recharge successful."
                );


                const inProfile =
                    !!form.closest("#cpRechargePane");

                if (inProfile) {

                    // Stay in the Profile popup and show fresh data.
                    const idField =
                        form.querySelector('[name="customer_id"]');

                    if (idField) {
                        try {
                            const profileResponse =
                                await fetch(
                                    "/api/customers/profile?id=" +
                                    encodeURIComponent(idField.value),
                                    {
                                        credentials: "same-origin",
                                        headers: {
                                            "X-Requested-With": "XMLHttpRequest",
                                            "Accept": "text/html"
                                        }
                                    }
                                );

                            const profileHtml =
                                await profileResponse.text();

                            const body =
                                document.getElementById(
                                    "customerActionModalBody"
                                );

                            if (profileResponse.ok && body) {
                                body.innerHTML = profileHtml;
                            }
                        } catch (_) {}
                    }

                } else {

                    const modalEl =
                        document.getElementById("rechargeModal");

                    if (modalEl && window.bootstrap) {
                        window.bootstrap.Modal
                            .getOrCreateInstance(modalEl)
                            .hide();
                    }
                }


                if (
                    window.CustomerList &&
                    typeof window.CustomerList.refresh ===
                        "function"
                ) {

                    setTimeout(
                        function () {
                            window.CustomerList.refresh();
                        },
                        900
                    );

                } else {

                    setTimeout(
                        function () {
                            window.location.reload();
                        },
                        900
                    );
                }


            } catch (error) {

                notify(
                    "error",
                    error.message ||
                    "Recharge failed."
                );


                if (submit) {
                    submit.disabled = false;
                }
            }
        }
    );


    /*
    |--------------------------------------------------------------------------
    | CSV TEMPLATE
    |--------------------------------------------------------------------------
    */

    document.addEventListener(
        "click",
        function (event) {

            if (
                event.target.closest(
                    "#csvTemplateBtn, #csvTemplateModalBtn"
                )
            ) {

                window.location.href =
                    "/api/customers/csv/template";
            }
        }
    );


    /*
    |--------------------------------------------------------------------------
    | CSV IMPORT
    |--------------------------------------------------------------------------
    */

    document.addEventListener(
        "submit",
        async function (event) {

            const form =
                event.target.closest(
                    "#csvImportForm"
                );


            if (!form) {
                return;
            }


            event.preventDefault();


            const box =
                document.getElementById(
                    "csvImportMessage"
                );


            const submit =
                document.getElementById(
                    "csvImportSubmit"
                );


            if (submit) {
                submit.disabled = true;
            }


            if (box) {

                box.innerHTML =
                    `
                        <div class="text-muted">
                            Importing...
                        </div>
                    `;
            }


            try {

                const formData =
                    new FormData(form);


                const csrf =
                    getCsrfToken();


                if (
                    csrf &&
                    !formData.has("csrf_token")
                ) {

                    formData.append(
                        "csrf_token",
                        csrf
                    );
                }


                const response =
                    await fetch(
                        "/api/customers/csv/import",
                        {
                            method: "POST",

                            body: formData,

                            credentials:
                                "same-origin",

                            headers: {
                                "X-Requested-With":
                                    "XMLHttpRequest",

                                "Accept":
                                    "application/json"
                            }
                        }
                    );


                const result =
                    await response.json();


                if (
                    !response.ok &&
                    !result.report
                ) {

                    throw new Error(
                        result.message ||
                        "Import failed."
                    );
                }


                const lines =
                    (
                        result.report &&
                        result.report.messages
                            ? result.report.messages
                            : []
                    )
                    .filter(
                        message =>
                            !/imported successfully/i
                                .test(message)
                    )
                    .slice(0, 20);


                if (box) {

                    box.innerHTML =
                        `
                            <div class="alert alert-${
                                result.success
                                    ? "success"
                                    : "danger"
                            } py-2 mb-2">
                                ${escapeHtml(
                                    result.message ||
                                    "Import completed."
                                )}
                            </div>
                        ` +

                        (
                            lines.length
                                ? `
                                    <ul class="small mb-0">
                                        ${
                                            lines
                                                .map(
                                                    line =>
                                                        `<li>${escapeHtml(line)}</li>`
                                                )
                                                .join("")
                                        }
                                    </ul>
                                  `
                                : ""
                        );
                }


                if (
                    result.report &&
                    result.report.inserted > 0
                ) {

                    setTimeout(
                        function () {

                            if (
                                window.CustomerList &&
                                typeof window.CustomerList.refresh ===
                                    "function"
                            ) {

                                window.CustomerList.refresh();

                            } else {

                                window.location.reload();
                            }

                        },
                        1200
                    );
                }


            } catch (error) {

                if (box) {

                    box.innerHTML =
                        `
                            <div class="alert alert-danger py-2">
                                ${escapeHtml(
                                    error.message ||
                                    "Import failed."
                                )}
                            </div>
                        `;
                }

            } finally {

                if (submit) {
                    submit.disabled = false;
                }
            }
        }
    );


    /*
    |--------------------------------------------------------------------------
    | MODAL CLEANUP
    |--------------------------------------------------------------------------
    */

    document.addEventListener(
        "hidden.bs.modal",
        function (event) {

            if (
                event.target.id !==
                "customerActionModal"
            ) {
                return;
            }


            const title =
                document.getElementById(
                    "customerActionModalLabel"
                );


            const body =
                document.getElementById(
                    "customerActionModalBody"
                );


            if (title) {
                title.textContent =
                    "Customer Action";
            }


            if (body) {
                body.innerHTML = "";
            }
        }
    );

/*
|--------------------------------------------------------------------------
| CUSTOMER BILL HISTORY POPUP
|--------------------------------------------------------------------------
*/

document.addEventListener("click", function (event) {

    const link = event.target.closest(
        ".customer-bill-report-btn"
    );

    if (!link) {
        return;
    }

    event.preventDefault();

    const customerId = Number(link.dataset.id);

    if (!customerId) {
        notify("error", "Invalid customer ID.");
        return;
    }

    // Use the API exposed by customer-bill-history.js
    if (
        window.CustomerBillHistory &&
        typeof window.CustomerBillHistory.open === "function"
    ) {
        window.CustomerBillHistory.open(customerId);
        return;
    }

    console.error(
        "CustomerBillHistory.open is unavailable.",
        window.CustomerBillHistory
    );

    notify(
        "error",
        "Bill History popup function পাওয়া যাচ্ছে না।"
    );

});
})();