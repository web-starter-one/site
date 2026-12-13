"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import ToggleSwitch from "@/components/toggle-switch";
import type { SplitTestStatus } from "@/lib/split-tests/types";

export default function SplitTestStatusToggle({
  testKey,
  status,
}: {
  testKey: string;
  status: SplitTestStatus;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const enabled = status === "enabled";

  async function handleChange(nextChecked: boolean) {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/admin/split-tests", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          key: testKey,
          status: nextChecked ? "enabled" : "disabled",
        }),
      });
      const data = (await res.json().catch(() => null)) as {
        error?: string;
      } | null;
      if (!res.ok) {
        setError(data?.error ?? "Could not update status.");
        return;
      }
      router.refresh();
    } catch {
      setError("Could not update status.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col items-end gap-1">
      <div className="flex items-center gap-3">
        <span className="text-sm text-muted">
          {enabled ? "Enabled" : "Disabled"}
        </span>
        <ToggleSwitch
          checked={enabled}
          onChange={busy ? undefined : handleChange}
          disabled={busy}
          ariaLabel={`${enabled ? "Disable" : "Enable"} ${testKey}`}
        />
      </div>
      {error && (
        <p className="text-sm text-error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
