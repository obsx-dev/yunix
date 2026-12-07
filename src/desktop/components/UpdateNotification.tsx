import React from "react";
import type { UpdateCheckResult } from "../lib/updateService";

interface Props {
  result: UpdateCheckResult;
  onUpdateNow: () => void;
  onRemindLater: () => void;
  onDismiss: () => void;
  installing: boolean;
  progressText?: string | null;
}

export default function UpdateNotification({ result, onUpdateNow, onRemindLater, onDismiss, installing, progressText }: Props) {
  if (result.status !== "available") return null;
  const { currentVersion, availableVersion, notes } = result.info;
  return (
    <div className="notice notice-info" role="status" style={{ margin: "12px 16px 0 16px" }}>
      <span>
        <span className="notice-strong">Yunix update available</span>
        <br />
        Installed: v{currentVersion} · New: v{availableVersion ?? "unknown"}
        {notes ? <><br /><span style={{ opacity: 0.9 }}>{notes}</span></> : null}
        {progressText ? <><br />{progressText}</> : null}
      </span>
      <span className="notice-actions">
        <button type="button" className="btn btn-primary btn-sm" onClick={onUpdateNow} disabled={installing}>
          {installing ? "Installing..." : "Update now"}
        </button>
        <button type="button" className="btn btn-sm" onClick={onRemindLater} disabled={installing}>Remind me later</button>
        <button type="button" className="btn btn-sm" onClick={onDismiss} disabled={installing}>Dismiss</button>
      </span>
    </div>
  );
}
