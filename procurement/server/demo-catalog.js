// Additional exact variants: no duplicate Dolo entries and no changes to old SKUs.
export const additionalProducts = [
  // Generic identities from RxNorm. These pack sizes, stock and prices are illustrative.
  [
    "rx197805",
    "Ibuprofen",
    "400 mg",
    "tablet",
    "10 tablets",
    "strip",
    2500,
    30,
  ],
  ["rx197361", "Amlodipine", "5 mg", "tablet", "10 tablets", "strip", 3500, 30],
  [
    "rx311372",
    "Loratadine",
    "10 mg",
    "tablet",
    "10 tablets",
    "strip",
    4500,
    30,
  ],
  [
    "amoxyl-250",
    "Amoxyl",
    "250 mg",
    "capsule",
    "10 capsules",
    "strip",
    6500,
    30,
  ],
  ["calpol-500", "Calpol", "500 mg", "tablet", "15 tablets", "strip", 3200, 45],
  [
    "allegra-120",
    "Allegra",
    "120 mg",
    "tablet",
    "10 tablets",
    "strip",
    18000,
    20,
  ],
  [
    "montair-10",
    "Montair",
    "10 mg",
    "tablet",
    "10 tablets",
    "strip",
    15000,
    25,
  ],
  ["crocin-500", "Crocin", "500 mg", "tablet", "15 tablets", "strip", 3000, 35],
  ["omez-20", "Omez", "20 mg", "capsule", "20 capsules", "strip", 8500, 30],
  ["telma-40", "Telma", "40 mg", "tablet", "15 tablets", "strip", 12500, 40],
  [
    "glycomet-500",
    "Glycomet",
    "500 mg",
    "tablet",
    "20 tablets",
    "strip",
    5500,
    30,
  ],
];
export async function seedAdditionalCatalog(db) {
  await db.transaction(async (d) => {
    for (const [
      code,
      name,
      strength,
      form,
      pack,
      unit,
      price,
      stock,
    ] of additionalProducts) {
      const pid = "demo-" + code,
        bid = "demo-batch-" + code;
      if ((await d.all("SELECT id FROM products WHERE id=?", [pid])).length)
        continue;
      await d.run("INSERT INTO products VALUES (?,?,?,?,?,?,?,?)", [
        pid,
        name,
        name,
        strength,
        form,
        pack,
        unit,
        "DP-DEMO-" + code.toUpperCase(),
      ]);
      await d.run("INSERT INTO product_aliases VALUES (?,?,?)", [
        "demo-alias-" + code,
        pid,
        name.toLowerCase(),
      ]);
      await d.run("INSERT INTO batches VALUES (?,?,?,?)", [
        bid,
        pid,
        "ILLUSTRATIVE-" + code.toUpperCase(),
        "2030-12-31",
      ]);
      for (const wid of ["w1", "w2", "w3"])
        await d.run("INSERT INTO inventory VALUES (?,?,?,?,?,?,?,?,?,?)", [
          wid + "-" + pid,
          wid,
          bid,
          stock,
          0,
          0,
          0,
          price,
          0,
          new Date().toISOString(),
        ]);
    }
  });
}
