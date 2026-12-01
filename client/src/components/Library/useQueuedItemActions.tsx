import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { useRemoveFromQueue } from '@/hooks/useApi';
import { useToast } from '@/components/common/Toast';
import { DeleteNowModal } from '@/components/Queue/DeleteNowModal';
import type { MediaItem } from '@/types';

/**
 * "Remove from queue" and "Delete now" for a queued Library item, so it can
 * be handled where it was found instead of hunting for it in the Queue.
 *
 * Render `modal` outside any menu: menus unmount when they close, and the
 * delete-now progress must outlive that.
 */
export function useQueuedItemActions(
  item: Pick<MediaItem, 'id' | 'title' | 'size' | 'deletionAction' | 'resetOverseerr'>,
  { onDone, onMenuClose }: { onDone?: () => void; onMenuClose?: () => void } = {}
): {
  removeFromQueue: () => void;
  deleteNow: () => void;
  isRemoving: boolean;
  modal: ReactNode;
} {
  const { t } = useTranslation('library');
  const { addToast } = useToast();
  const removeMutation = useRemoveFromQueue();
  const [confirming, setConfirming] = useState(false);

  const removeFromQueue = () => {
    removeMutation.mutate(item.id, {
      onSuccess: () => {
        onMenuClose?.();
        addToast({
          type: 'success',
          title: t('toasts.removedFromQueueTitle', 'Removed from queue'),
          message: t('toasts.removedFromQueueMsg', '"{{title}}" will no longer be deleted', { title: item.title }),
        });
        onDone?.();
      },
      onError: (error) => {
        addToast({
          type: 'error',
          title: t('toasts.removeFromQueueFailed', 'Could not remove from queue'),
          message: error instanceof Error ? error.message : undefined,
        });
      },
    });
  };

  const deleteNow = () => {
    onMenuClose?.();
    setConfirming(true);
  };

  const modal = (
    <DeleteNowModal
      item={confirming ? {
        id: item.id,
        title: item.title,
        size: item.size,
        deletionAction: item.deletionAction,
        resetOverseerr: item.resetOverseerr,
      } : null}
      onClose={() => setConfirming(false)}
      onDeleted={onDone}
    />
  );

  return { removeFromQueue, deleteNow, isRemoving: removeMutation.isPending, modal };
}
