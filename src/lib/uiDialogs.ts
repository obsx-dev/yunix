export type ConfirmVariant = "danger" | "primary";

export function showConfirmCard({
  title = "Confirm action",
  message = "Are you sure you want to continue?",
  confirmText = "Confirm",
  cancelText = "Cancel",
  variant = "danger" as ConfirmVariant,
} = {}): Promise<boolean> {
  if (typeof document === "undefined") return Promise.resolve(false);

  let backdrop = document.getElementById("ynxConfirmBackdrop") as HTMLDivElement | null;
  if (!backdrop) {
    backdrop = document.createElement("div");
    backdrop.id = "ynxConfirmBackdrop";
    backdrop.className = "ynx-dialog-backdrop";
    backdrop.setAttribute("aria-hidden", "true");
    backdrop.innerHTML = `
      <div class="ynx-dialog-card" id="ynxConfirmCard" role="dialog" aria-modal="true" aria-labelledby="ynxConfirmTitle">
        <div class="ynx-dialog-head">
          <h3 id="ynxConfirmTitle" class="ynx-dialog-title">Confirm action</h3>
        </div>
        <p id="ynxConfirmMessage" class="ynx-dialog-body">Are you sure?</p>
        <div class="ynx-dialog-actions">
          <button type="button" id="ynxConfirmCancelBtn" class="ynx-dialog-btn is-secondary">Cancel</button>
          <button type="button" id="ynxConfirmOkBtn" class="ynx-dialog-btn is-danger">Delete</button>
        </div>
      </div>`;
    document.body.appendChild(backdrop);
  } else if (backdrop.parentElement !== document.body) {
    document.body.appendChild(backdrop);
  }

  let stack = document.getElementById("ynxToastStack");
  if (!stack) {
    stack = document.createElement("div");
    stack.id = "ynxToastStack";
    stack.className = "ynx-toast-stack";
    stack.setAttribute("aria-live", "polite");
    document.body.appendChild(stack);
  } else if (stack.parentElement !== document.body) {
    document.body.appendChild(stack);
  }

  const titleEl = backdrop.querySelector("#ynxConfirmTitle") as HTMLElement | null;
  const bodyEl = backdrop.querySelector("#ynxConfirmMessage") as HTMLElement | null;
  const okBtn = backdrop.querySelector("#ynxConfirmOkBtn") as HTMLButtonElement | null;
  const cancelBtn = backdrop.querySelector("#ynxConfirmCancelBtn") as HTMLButtonElement | null;
  if (!titleEl || !bodyEl || !okBtn || !cancelBtn) return Promise.resolve(false);

  titleEl.textContent = title;
  bodyEl.textContent = message;
  okBtn.textContent = confirmText;
  cancelBtn.textContent = cancelText;
  okBtn.className = `ynx-dialog-btn ${variant === "primary" ? "is-primary" : "is-danger"}`;
  backdrop.classList.add("is-open");
  backdrop.removeAttribute("hidden");
  backdrop.setAttribute("aria-hidden", "false");

  return new Promise<boolean>((resolve) => {
    const cleanup = (result: boolean) => {
      backdrop!.classList.remove("is-open");
      backdrop!.setAttribute("hidden", "");
      backdrop!.setAttribute("aria-hidden", "true");
      okBtn.removeEventListener("click", onOk);
      cancelBtn.removeEventListener("click", onCancel);
      backdrop!.removeEventListener("click", onBackdrop);
      document.removeEventListener("keydown", onKey);
      resolve(result);
    };
    const onOk = () => cleanup(true);
    const onCancel = () => cleanup(false);
    const onBackdrop = (e: MouseEvent) => { if (e.target === backdrop) cleanup(false); };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") { e.preventDefault(); cleanup(false); }
      if (e.key === "Enter" && document.activeElement === okBtn) { e.preventDefault(); cleanup(true); }
    };
    okBtn.addEventListener("click", onOk);
    cancelBtn.addEventListener("click", onCancel);
    backdrop.addEventListener("click", onBackdrop);
    document.addEventListener("keydown", onKey);
    window.setTimeout(() => okBtn.focus(), 0);
  });
}

export function showMessageCard(message: string, { duration = 3200 }: { duration?: number } = {}) {
  if (typeof document === "undefined") return;
  let stack = document.getElementById("ynxToastStack");
  if (!stack) {
    stack = document.createElement("div");
    stack.id = "ynxToastStack";
    stack.className = "ynx-toast-stack";
    stack.setAttribute("aria-live", "polite");
    document.body.appendChild(stack);
  }
  const card = document.createElement("div");
  card.className = "ynx-toast-card";
  card.textContent = message;
  stack.appendChild(card);
  window.setTimeout(() => { card.remove(); }, duration);
}
