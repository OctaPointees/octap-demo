import { Settings2 } from "lucide-react";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";

/** Shown instead of live data when required server env variables are missing. */
export function ConfigNotice({ missing }: { missing: string[] }) {
  return (
    <Alert>
      <Settings2 />
      <AlertTitle>Configure .env to load the store</AlertTitle>
      <AlertDescription>
        <p>
          Copy <code className="font-mono">.env.example</code> to <code className="font-mono">.env.local</code>, fill
          in the values, and restart <code className="font-mono">npm run dev</code>. Missing:
        </p>
        <ul className="mt-1 list-inside list-disc font-mono text-xs">
          {missing.map((name) => (
            <li key={name}>{name}</li>
          ))}
        </ul>
      </AlertDescription>
    </Alert>
  );
}
