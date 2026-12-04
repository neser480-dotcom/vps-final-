"use strict";

document.addEventListener("DOMContentLoaded", function () {
    const button = document.getElementById("exportCustomersBtn");
    if (!button) return;

    button.addEventListener("click", async function () {
        const originalHtml = button.innerHTML;
        button.disabled = true;
        button.innerHTML = '<i class="fa fa-spinner fa-spin"></i>';

        try {
            // The server streams every customer for the logged-in company in
            // batches; this does not depend on the current page or page limit.
            const response = await fetch("/api/customers/csv/export", {
                method: "GET",
                credentials: "same-origin",
                headers: {
                    "X-Requested-With": "XMLHttpRequest"
                }
            });

            if (!response.ok) {
                const message = await response.text();
                throw new Error(message || "Customer report export failed.");
            }

            const blob = await response.blob();
            const disposition = response.headers.get("Content-Disposition") || "";
            const match = disposition.match(/filename="?([^";]+)"?/i);
            const filename = match ? match[1] : "customer-report.csv";
            const url = URL.createObjectURL(blob);
            const link = document.createElement("a");

            link.href = url;
            link.download = filename;
            document.body.appendChild(link);
            link.click();
            link.remove();
            window.setTimeout(function () {
                URL.revokeObjectURL(url);
            }, 1000);
        } catch (error) {
            console.error("CUSTOMER REPORT EXPORT ERROR:", error);
            alert(error.message || "Customer report export failed.");
        } finally {
            button.disabled = false;
            button.innerHTML = originalHtml;
        }
    });
});
