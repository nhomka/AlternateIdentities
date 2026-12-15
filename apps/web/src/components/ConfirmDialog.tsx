import { create } from "zustand";
import { Button } from "./Button";
import styles from "./ConfirmDialog.module.css";
import { Modal } from "./Modal";

/** What to ask. `danger` styles the confirm button for removals and other one-way actions. */
export interface ConfirmOptions {
  title: string;
  message: string;
  confirmLabel: string;
  cancelLabel?: string;
  danger?: boolean;
}

interface Pending extends ConfirmOptions {
  resolve: (ok: boolean) => void;
}

const useConfirmStore = create<{ pending: Pending | null }>(() => ({ pending: null }));

/**
 * Asks in an in-app dialog instead of the browser's `confirm()` (#17).
 * Resolves true on confirm; false on cancel, Esc or a click outside.
 */
export function askConfirm(options: ConfirmOptions): Promise<boolean> {
  return new Promise((resolve) => {
    useConfirmStore.getState().pending?.resolve(false); // only one question at a time
    useConfirmStore.setState({ pending: { ...options, resolve } });
  });
}

function answer(ok: boolean) {
  const pending = useConfirmStore.getState().pending;
  if (!pending) return;
  useConfirmStore.setState({ pending: null });
  pending.resolve(ok);
}

/** Rendered once at the app root. */
export function ConfirmHost() {
  const pending = useConfirmStore((s) => s.pending);
  if (!pending) return null;
  return (
    <Modal title={pending.title} onClose={() => answer(false)}>
      <div data-testid="confirm-dialog">
        <p className={styles.message}>{pending.message}</p>
        <div className={styles.actions}>
          <Button variant="ghost" onClick={() => answer(false)}>
            {pending.cancelLabel ?? "Cancel"}
          </Button>
          <Button variant={pending.danger ? "danger" : "primary"} onClick={() => answer(true)}>
            {pending.confirmLabel}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
