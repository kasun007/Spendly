/**
 * Sample data: generated demo expenses, income, budgets, vendors and receipts that show what
 * Spendly looks like. The user's own records are stored separately (the ledger), so turning
 * samples off never touches them.
 */
const KEY = "spendly.sampleData";

export function sampleDataOn(): boolean {
  if (typeof localStorage === "undefined") return true;
  return localStorage.getItem(KEY) !== "off" && localStorage.getItem("spendly.mock.empty") !== "1";
}

/** Switch and reload, because the data layer reads this once at start-up. */
export function setSampleData(on: boolean) {
  localStorage.setItem(KEY, on ? "on" : "off");
  localStorage.removeItem("spendly.mock.empty");
  window.location.reload();
}
