/**
 * Layout slots. Each slot is a stable mount point that one later ticket fills,
 * so parallel PRs edit different files instead of colliding in the layout.
 *
 * To fill a slot, replace the body of the matching component in its own file
 * (keep the export name). Do not move the slots in `src/app/layout.tsx`.
 */
export { HeaderAccountSlot } from "./header-account-slot";
export { HeaderBalanceSlot } from "./header-balance-slot";
export { InspectorSlot } from "./inspector-slot";
