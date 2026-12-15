const slugSegment = (value = "") =>
  String(value)
    .trim()
    .toLowerCase()
    .replace(/&/g, "and")
    .replace(/[\s_/]+/g, "-")
    .replace(/[^a-z0-9-]/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");

/** Build search URLs in the standard country/type/product/HS/country-in/port order. */
export function buildSearchUrl(filters = []) {
  const priority = {
    country: 0,
    type: 1,
    product: 2,
    hscode: 3,
    countryin: 4,
    port: 5,
  };
  const ordered = filters
    .map((filter, index) => ({ filter, index }))
    .sort((a, b) => {
      const aLabel = String(a.filter.label || "").toLowerCase();
      const bLabel = String(b.filter.label || "").toLowerCase();
      const aPriority = priority[aLabel] ?? Number.MAX_SAFE_INTEGER;
      const bPriority = priority[bLabel] ?? Number.MAX_SAFE_INTEGER;
      return aPriority - bPriority || a.index - b.index;
    })
    .map(({ filter }) => {
      const label = slugSegment(filter.label);
      return `${label}-${slugSegment(filter.value)}`;
    });

  return `/search/${ordered.join("/")}`;
}
