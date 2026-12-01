import { writable } from 'svelte/store';

/** Number of open modal dialogs. Notifications wait until it returns to zero. */
export const openModalCount = writable(0);

const supportsClosedBy =
  typeof HTMLDialogElement !== 'undefined' && 'closedBy' in HTMLDialogElement.prototype;

// Test the pointer position, not event.target: the dialog is also the target for its own padding.
function isOutside(event, dialog) {
  const rect = dialog.getBoundingClientRect();
  return (
    event.clientX < rect.left ||
    event.clientX > rect.right ||
    event.clientY < rect.top ||
    event.clientY > rect.bottom
  );
}

/**
 * Opens a <dialog> with showModal() when it mounts. The browser supplies the inert page,
 * focus containment, Esc and back-gesture dismissal, and focus return on close.
 * `onClose(returnValue)` runs after any native close so component state can follow.
 * `lightDismiss` (default true) enables click-outside dismissal.
 * `onDismiss` handles user dismissal requests for forms that can have unsaved changes.
 */
export function modalDialog(dialog, options = {}) {
  let { onClose, onDismiss, lightDismiss = true } = options;
  const opener = document.activeElement;
  let pressedOutside = false;

  const handleClose = () => onClose?.(dialog.returnValue);
  const handleCancel = (event) => {
    if (!onDismiss) return;
    event.preventDefault();
    onDismiss();
  };
  const updateClosedBy = () => {
    dialog.setAttribute('closedby', lightDismiss && !onDismiss ? 'any' : 'closerequest');
  };

  // Guarded dialogs and browsers without closedby handle backdrop clicks here.
  // Require both ends of the gesture outside to preserve text selection and drags.
  const handlePointerDown = (event) => {
    pressedOutside = (!supportsClosedBy || !!onDismiss) && lightDismiss
      && event.isPrimary && event.button === 0 && isOutside(event, dialog);
  };
  const handlePointerUp = (event) => {
    if (!event.isPrimary) return;
    const dismiss = pressedOutside && isOutside(event, dialog);
    pressedOutside = false;
    if (dismiss) {
      if (onDismiss) onDismiss();
      else dialog.close();
    }
  };

  updateClosedBy();
  dialog.addEventListener('close', handleClose);
  dialog.addEventListener('cancel', handleCancel);
  dialog.addEventListener('pointerdown', handlePointerDown);
  dialog.addEventListener('pointerup', handlePointerUp);
  dialog.showModal();
  openModalCount.update((count) => count + 1);

  return {
    update(next = {}) {
      onClose = next.onClose;
      lightDismiss = next.lightDismiss ?? true;
      onDismiss = next.onDismiss;
      updateClosedBy();
    },
    destroy() {
      dialog.removeEventListener('close', handleClose);
      dialog.removeEventListener('cancel', handleCancel);
      dialog.removeEventListener('pointerdown', handlePointerDown);
      dialog.removeEventListener('pointerup', handlePointerUp);
      openModalCount.update((count) => Math.max(0, count - 1));
      // Closing through component state removes the dialog without close(), which skips
      // the browser's focus return, so restore focus when it would otherwise be lost.
      queueMicrotask(() => {
        const active = document.activeElement;
        if ((!active || active === document.body) && opener instanceof HTMLElement && opener.isConnected) {
          opener.focus();
        }
      });
    },
  };
}
