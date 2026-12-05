// Dry run of the month-start job. Changes NOTHING in the database.
const svc = require("./customer-month-start.service");

svc.run({ dryRun: true, companyId: 33 })
    .then(r => { console.log(r); process.exit(0); })
    .catch(e => { console.error(e); process.exit(1); });
