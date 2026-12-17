// The store only sells Instituto Español products. These are the IZEZE lines
// (see "prd/NEW PRODUCTS CATALOG OCT 25.pdf"), which are hidden from the storefront.
export const HIDDEN_CATEGORY_SLUGS = ["black-cumin", "hyper-cica", "exosome-pdrn"];

// Catches IZEZE products filed under another category (e.g. the Hyper CICA
// sunscreen under "solar"). Postgres case-insensitive regex, matched on the name.
export const HIDDEN_PRODUCT_NAME_PATTERN =
  "izeze|black\\s*cumin|hyper\\s*cica|exosome|pdrn";
