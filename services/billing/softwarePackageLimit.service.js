"use strict";

async function getSoftwarePackageLimit(connection, companyId) {
    // Serialize customer additions for this ISP so concurrent requests cannot
    // both pass the same remaining-capacity check.
    await connection.execute(
        "SELECT id FROM users WHERE id = ? LIMIT 1 FOR UPDATE",
        [Number(companyId)]
    );

    const [rows] = await connection.execute(
        `
        SELECT
            COALESCE(bs.package_id, s.package_id) AS package_id,
            COALESCE(p.package_code, s.package_code) AS package_code,
            p.package_name,
            p.customer_limit
        FROM software_billing_notifications s
        LEFT JOIN software_billing_settings bs
            ON bs.company_id = s.company_id
           AND bs.user_id = s.user_id
        INNER JOIN software_packages p
            ON p.id = COALESCE(bs.package_id, s.package_id)
        WHERE s.company_id = ?
          AND s.billing_type = 'monthly'
          AND s.status IN ('paid', 'unpaid')
        ORDER BY s.id DESC
        LIMIT 1
        `,
        [Number(companyId)]
    );

    if (!rows.length) {
        throw new Error("আপনার Software Subscription Package পাওয়া যায়নি। Super Admin-এর সাথে যোগাযোগ করুন।");
    }

    const limit = Number(rows[0].customer_limit || 0);
    if (!Number.isInteger(limit) || limit <= 0) {
        throw new Error("আপনার Software Package-এর User Limit সঠিক নয়।");
    }

    return {
        packageId: Number(rows[0].package_id),
        packageCode: rows[0].package_code,
        packageName: rows[0].package_name,
        customerLimit: limit
    };
}

async function assertCustomerCapacity(connection, companyId, incoming = 1) {
    const pkg = await getSoftwarePackageLimit(connection, companyId);
    const [rows] = await connection.execute(
        "SELECT COUNT(*) AS total FROM customers WHERE company_id = ?",
        [Number(companyId)]
    );
    const current = Number(rows[0]?.total || 0);
    const requested = Math.max(1, Number(incoming) || 1);

    if (current + requested > pkg.customerLimit) {
        const remaining = Math.max(0, pkg.customerLimit - current);
        throw new Error(
            `আপনার ${pkg.packageName || pkg.packageCode} প্যাকেজের সীমা ${pkg.customerLimit} জন। বর্তমানে ${current} জন Customer আছে; আরও ${remaining} জন যোগ করা যাবে। Package Upgrade Request পাঠান।`
        );
    }

    return { ...pkg, current, remaining: pkg.customerLimit - current };
}

module.exports = {
    getSoftwarePackageLimit,
    assertCustomerCapacity
};
