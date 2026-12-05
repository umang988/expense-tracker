// Ids picked in the Transactions list wait here while the bulk-category sheet is open
// (route params are strings and the list can be long).
let picked: number[] = [];
export function setPicked(ids: number[]) {
  picked = ids;
}
export function takePicked(): number[] {
  return picked;
}
