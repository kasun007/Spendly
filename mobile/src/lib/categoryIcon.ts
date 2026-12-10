import type { IconName } from "../components/ui";

/** A recognisable icon for a category, picked from its name. */
const RULES: [RegExp, IconName][] = [
  [/food|grocer|meal|restaurant|caf|dining/i, "coffee"],
  [/transport|taxi|fuel|petrol|car|travel/i, "navigation"],
  [/util|power|electric|water|gas|internet|phone/i, "zap"],
  [/health|medic|pharm|doctor/i, "heart"],
  [/office|supplies|stationery/i, "briefcase"],
  [/rent|home|house/i, "home"],
  [/software|subscript|cloud|app/i, "monitor"],
  [/entertain|movie|fun|leisure/i, "film"],
  [/shop|cloth/i, "shopping-bag"],
  [/educat|course|book|train/i, "book-open"],
  [/salary|income|client|retainer|freelance|consult/i, "trending-up"],
  [/bank|fee|tax/i, "percent"],
  [/gift|donat/i, "gift"],
];

export function categoryIcon(name: string | undefined): IconName {
  return RULES.find(([re]) => re.test(name ?? ""))?.[1] ?? "tag";
}
