import type { IconName } from "../components/ui";

/** A recognisable icon for a category, picked from its name (first match wins). */
const RULES: [RegExp, IconName][] = [
  [/health|medic|pharm|doctor|hospital/i, "heart"],
  [/food|grocer|meal|restaurant|caf|dining/i, "coffee"],
  [/fuel|petrol|diesel|gas station/i, "droplet"],
  [/transport|taxi|\bcar\b|bus|train|ride/i, "navigation"],
  [/travel|trip|flight|hotel/i, "map"],
  [/util|power|electric|water|internet|phone/i, "zap"],
  [/office|supplies|stationery/i, "briefcase"],
  [/rent|home|house|housing/i, "home"],
  [/software|subscript|cloud|\bapp/i, "monitor"],
  [/entertain|movie|fun|leisure/i, "film"],
  [/shop|cloth/i, "shopping-bag"],
  [/educat|course|book|school|tuition/i, "book-open"],
  [/salary|income|client|retainer|freelance|consult/i, "trending-up"],
  [/bank|fee|tax/i, "percent"],
  [/gift|donat/i, "gift"],
];

export function categoryIcon(name: string | undefined): IconName {
  return RULES.find(([re]) => re.test(name ?? ""))?.[1] ?? "tag";
}
