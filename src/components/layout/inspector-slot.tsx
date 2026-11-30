import { InspectorDrawer } from "@/components/inspector/inspector-drawer";

/**
 * SLOT: SDK Inspector drawer (OCT-386), the stakeholder view of every OctaP call
 * and webhook. Mounted once at the end of <body>.
 */
export function InspectorSlot() {
  return <InspectorDrawer />;
}
