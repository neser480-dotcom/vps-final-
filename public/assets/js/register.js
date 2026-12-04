"use strict";


/* =========================================================
   PASSWORD SHOW / HIDE
========================================================= */

function showRegPassword() {

    const pass =
        document.getElementById(
            "reg_password"
        );

    if (!pass) {
        return;
    }

    if (pass.type === "password") {

        pass.type = "text";

    } else {

        pass.type = "password";
    }
}


/* =========================================================
   REGISTER
========================================================= */

document.addEventListener(
    "DOMContentLoaded",
    function () {

        const form =
            document.getElementById(
                "registerForm"
            );

        if (!form) {
            return;
        }


        const csrfInput =
            document.getElementById(
                "csrf_token"
            );

        const messageBox =
            document.getElementById(
                "registerMessage"
            );

        const packageSelect =
            document.getElementById(
                "package_id"
            );

        const packageInfo =
            document.getElementById(
                "packageInfo"
            );

        const registerButton =
            document.getElementById(
                "registerButton"
            );


        let packages = [];

        /* =================================================
           MESSAGE
        ================================================= */

        function showMessage(
            message,
            success = false
        ) {

            if (!messageBox) {
                return;
            }

            messageBox.textContent =
                message || "";

            messageBox.style.color =
                success
                    ? "#86efac"
                    : "#fca5a5";
        }


        /* =================================================
           MONEY
        ================================================= */

        function money(value) {

            const number =
                Number(value || 0);

            return number.toLocaleString(
                "en-US",
                {
                    minimumFractionDigits: 2,
                    maximumFractionDigits: 2
                }
            );
        }


        /* =================================================
           CSRF
        ================================================= */

        async function loadRegistrationData() {

            try {

                const response =
                    await fetch(
                        "/api/register/data",
                        {
                            method: "GET",
                            credentials: "same-origin"
                        }
                    );


                const data =
                    await response.json();


                if (!data.success) {

                    showMessage(
                        data.message ||
                        "Unable to load registration data."
                    );

                    return;
                }


                if (csrfInput) {

                    csrfInput.value =
                        data.csrf_token || "";
                }


                packages =
                    Array.isArray(data.packages)
                        ? data.packages
                        : [];


                loadPackages();


                if (
                    data.company_message
                ) {

                    showMessage(
                        data.company_message
                    );
                }


            } catch (error) {

                console.error(
                    "REGISTER DATA ERROR:",
                    error
                );

                showMessage(
                    "Unable to load registration data."
                );
            }
        }


        /* =================================================
           LOAD PACKAGES
        ================================================= */

        function loadPackages() {
            if (!packageSelect) return;

            packageSelect.innerHTML = "";

            const placeholder = document.createElement("option");
            placeholder.value = "";
            placeholder.textContent = "প্যাকেজ নির্বাচন করুন";
            packageSelect.appendChild(placeholder);

            packages.forEach(function (pkg) {
                const option = document.createElement("option");
                const customers = Number(pkg.customer_limit || 0);
                const monthly = Number(pkg.monthly_fee || 0);

                option.value = pkg.id;
                option.dataset.customers = String(customers);
                option.dataset.monthly = String(monthly);
                option.textContent =
                    `${customers.toLocaleString("en-US")} Users | ৳${money(monthly)} / মাস`;

                packageSelect.appendChild(option);
            });

            updatePackage();
        }


        /* =================================================
           UPDATE PACKAGE
        ================================================= */

        function updatePackage() {
            if (!packageSelect || !packageInfo) return;

            const option = packageSelect.options[packageSelect.selectedIndex];

            if (!option || !option.value) {
                packageInfo.textContent =
                    "প্যাকেজ নির্বাচন করলে মাসিক ফি এখানে দেখাবে।";
                return;
            }

            const customers = Number(option.dataset.customers || 0);
            const monthly = Number(option.dataset.monthly || 0);

            packageInfo.innerHTML =
                "<strong>" + customers.toLocaleString("en-US") +
                " Users</strong> | " +
                '<span class="month-price">মাসিক ফি: ৳' +
                money(monthly) +
                "</span><br><small>রেজিস্ট্রেশনের সময় প্রথম মাসের ফি দিতে হবে। কোনো Registration বা অতিরিক্ত ফি নেই।</small>";
        }


        /* =================================================
           EVENTS
        ================================================= */

        if (packageSelect) {

            packageSelect.addEventListener(
                "change",
                updatePackage
            );
        }


        /* =================================================
           SUBMIT
        ================================================= */

        form.addEventListener(
            "submit",
            async function (event) {

                event.preventDefault();


                if (!csrfInput.value) {

                    showMessage(
                        "Invalid request. Please refresh the page and try again."
                    );

                    await loadRegistrationData();

                    return;
                }


                if (registerButton) {

                    registerButton.disabled =
                        true;

                    registerButton.textContent =
                        "রেজিস্ট্রেশন";
                }


                showMessage("");


                try {

                    const formData =
                        new FormData(form);


                    formData.set(
                        "register",
                        "1"
                    );


                    const response =
                        await fetch(
                            "/api/register",
                            {
                                method: "POST",

                                body:
                                    new URLSearchParams(
                                        formData
                                    ),

                                credentials:
                                    "same-origin",

                                headers: {
                                    "Content-Type":
                                        "application/x-www-form-urlencoded;charset=UTF-8"
                                }
                            }
                        );


                    const data =
                        await response.json();


                    if (
                        data.csrf_token &&
                        csrfInput
                    ) {

                        csrfInput.value =
                            data.csrf_token;
                    }


                    if (data.success) {

                        showMessage(
                            data.message ||
                            "Registration successful.",
                            true
                        );


                        /*
                        |--------------------------------------------------------------------------
                        | Same behavior as successful PHP registration:
                        | clear sensitive password and form.
                        |--------------------------------------------------------------------------
                        */

                        const password =
                            document.getElementById(
                                "reg_password"
                            );

                        if (password) {
                            password.value = "";
                        }


                        /*
                        |--------------------------------------------------------------------------
                        | After successful registration, keep the
                        | generated customer ID visible.
                        |--------------------------------------------------------------------------
                        */

                        if (data.customer_id) {
                            showMessage(
                                data.message,
                                true
                            );
                        }

                        if (data.redirect_url) {
                            showMessage(
                                data.redirect_url === "/"
                                    ? "Registration complete. Please log in to continue."
                                    : "Registration complete. Opening your payment page...",
                                true
                            );

                            window.setTimeout(() => {
                                window.location.assign(data.redirect_url);
                            }, 500);

                            return;
                        }


                    } else {

                        showMessage(
                            data.message ||
                            "Registration failed."
                        );
                    }


                } catch (error) {

                    console.error(
                        "REGISTER SUBMIT ERROR:",
                        error
                    );

                    showMessage(
                        "Registration failed. Please try again."
                    );

                } finally {

                    if (registerButton) {

                        registerButton.disabled =
                            false;

                        registerButton.textContent =
                            "রেজিস্ট্রেশন";
                    }
                }

            }
        );


        /* =================================================
           INITIAL LOAD
        ================================================= */

        loadRegistrationData();

    }
);