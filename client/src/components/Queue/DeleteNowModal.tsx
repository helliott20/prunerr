import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AlertTriangle, Check, CheckCircle, FileVideo, Loader2, X } from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import { Button } from '@/components/common/Button';
import { Modal } from '@/components/common/Modal';
import { useToast } from '@/components/common/Toast';
import { formatBytes } from '@/lib/utils';
import { deletionActionLabel } from '@/lib/deletionActions';
import type { DeletionAction } from '@/types';

// Progress events streamed by POST /api/queue/:id/delete-now/stream
interface DeletionProgress {
  stage: 'starting' | 'unmonitoring' | 'deleting_files' | 'resetting_overseerr' | 'complete' | 'error';
  message: string;
  fileProgress?: {
    current: number;
    total: number;
    fileName: string;
    status: 'deleting' | 'deleted' | 'failed';
  };
  result?: {
    success: boolean;
    fileSizeFreed?: number;
    overseerrReset?: boolean;
    error?: string;
  };
}

/** What the modal needs to know about the queued item it deletes. */
export interface DeleteNowTarget {
  /** Queue id: the media item id, or `ep-<id>` for a queued episode. */
  id: string;
  title: string;
  size: number;
  deletionAction?: DeletionAction;
  resetOverseerr?: boolean;
}

interface DeleteNowModalProps {
  /** The queued item to delete; null keeps the modal closed. */
  item: DeleteNowTarget | null;
  onClose: () => void;
  /** Runs after the deletion finishes and the modal has closed. */
  onDeleted?: () => void;
}

/**
 * Confirm-then-delete for one queued item, skipping its grace period, with
 * live progress from the server. Shared by the Queue page and the Library.
 */
export function DeleteNowModal({ item, onClose, onDeleted }: DeleteNowModalProps) {
  const { t } = useTranslation('queue');
  const { addToast } = useToast();
  const queryClient = useQueryClient();
  const [deletionProgress, setDeletionProgress] = useState<DeletionProgress | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [deletedFiles, setDeletedFiles] = useState<Array<{ name: string; status: 'deleted' | 'deleting' | 'failed' }>>([]);
  const fileListRef = useRef<HTMLDivElement>(null);

  // Auto-scroll the file list as files are deleted
  useEffect(() => {
    if (fileListRef.current) {
      fileListRef.current.scrollTop = fileListRef.current.scrollHeight;
    }
  }, [deletedFiles, deletionProgress?.fileProgress]);

  const handleClose = useCallback(() => {
    setIsDeleting(false);
    setDeletionProgress(null);
    setDeletedFiles([]);
    onClose();
  }, [onClose]);

  const handleConfirm = useCallback(async () => {
    if (!item) return;

    setIsDeleting(true);
    setDeletionProgress(null);
    setDeletedFiles([]);

    try {
      const response = await fetch(`/api/queue/${item.id}/delete-now/stream`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
      });

      if (!response.ok) {
        throw new Error('Failed to start deletion');
      }

      const reader = response.body?.getReader();
      if (!reader) throw new Error('No response body');

      const decoder = new TextDecoder();
      let buffer = '';

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() || '';

        for (const line of lines) {
          if (!line.startsWith('data: ')) continue;
          try {
            const progress: DeletionProgress = JSON.parse(line.slice(6));
            setDeletionProgress(progress);

            if (progress.fileProgress && progress.fileProgress.status !== 'deleting') {
              setDeletedFiles((prev) => [
                ...prev.filter((f) => f.name !== progress.fileProgress!.fileName),
                { name: progress.fileProgress!.fileName, status: progress.fileProgress!.status },
              ]);
            }

            if (progress.stage === 'complete' && progress.result?.success) {
              addToast({
                type: 'success',
                title: t('toasts.deletedSuccessTitle', 'Deleted successfully'),
                message: t('toasts.deletedSuccessMsg', '"{{title}}" has been deleted ({{size}} freed)', { title: item.title, size: formatBytes(progress.result.fileSizeFreed || 0) }),
              });
              // Keep the modal open briefly to show completion. Refresh only
              // once it has closed: in the Library the deleted item drops out
              // of the list, which unmounts the row that owns this modal.
              setTimeout(() => {
                handleClose();
                queryClient.invalidateQueries({ queryKey: ['queue'] });
                queryClient.invalidateQueries({ queryKey: ['library'] });
                queryClient.invalidateQueries({ queryKey: ['stats'] });
                onDeleted?.();
              }, 1500);
            } else if (progress.stage === 'error') {
              addToast({
                type: 'error',
                title: t('toasts.deleteFailedTitle', 'Delete failed'),
                message: progress.result?.error || t('toasts.deleteFailedMsg', 'Failed to delete item'),
              });
            }
          } catch (e) {
            console.error('Failed to parse SSE data:', e);
          }
        }
      }
    } catch (error) {
      addToast({
        type: 'error',
        title: t('toasts.deleteFailedTitle', 'Delete failed'),
        message: error instanceof Error ? error.message : t('toasts.deleteFailedMsg', 'Failed to delete item'),
      });
      setIsDeleting(false);
    }
  }, [item, addToast, t, queryClient, handleClose, onDeleted]);

  return (
    <Modal
      isOpen={!!item}
      onClose={() => !isDeleting && handleClose()}
      title={isDeleting ? t('deleteNowModal.titleDeleting', 'Deleting...') : t('deleteNowModal.title', 'Delete Now')}
      size={isDeleting ? "lg" : "md"}
    >
      <div className="space-y-4">
        {!isDeleting ? (
          // Pre-deletion confirmation view
          <>
            <div className="flex items-center gap-3 p-4 bg-ruby-500/10 rounded-lg border border-ruby-500/20">
              <AlertTriangle className="w-6 h-6 text-ruby-text flex-shrink-0" />
              <div>
                <p className="text-sm text-surface-50">
                  {t('deleteNowModal.warning', 'This will immediately and permanently delete this item, bypassing the grace period.')}
                </p>
                {item && (
                  <p className="text-sm text-ruby-text mt-1">
                    "{item.title}" ({formatBytes(item.size)})
                  </p>
                )}
              </div>
            </div>

            {item && (
              <div className="text-sm text-surface-400 space-y-1">
                {item.deletionAction && (
                  <p><span className="text-surface-300">{t('deleteNowModal.actionLabel', 'Action:')}</span> {deletionActionLabel(item.deletionAction)}</p>
                )}
                {item.resetOverseerr && (
                  <p className="text-violet-text">{t('deleteNowModal.willResetSeerr', 'Will reset in Seerr for re-request')}</p>
                )}
              </div>
            )}

            <div className="flex justify-end gap-3 pt-4">
              <Button variant="secondary" onClick={handleClose}>
                {t('actions.cancel', 'Cancel')}
              </Button>
              <Button variant="danger" onClick={handleConfirm}>
                {t('deleteNowModal.title', 'Delete Now')}
              </Button>
            </div>
          </>
        ) : (
          // Deletion progress view
          <div className="space-y-4">
            {/* Current stage indicator */}
            <div className="flex items-center gap-3">
              {deletionProgress?.stage === 'complete' ? (
                <div className="p-2 rounded-full bg-emerald-500/20">
                  <CheckCircle className="w-6 h-6 text-emerald-text" />
                </div>
              ) : deletionProgress?.stage === 'error' ? (
                <div className="p-2 rounded-full bg-ruby-500/20">
                  <X className="w-6 h-6 text-ruby-text" />
                </div>
              ) : (
                <div className="p-2 rounded-full bg-accent-500/20">
                  <Loader2 className="w-6 h-6 text-accent-text animate-spin" />
                </div>
              )}
              <div className="flex-1">
                <p className="text-surface-50 font-medium">
                  {deletionProgress?.message || t('deleteNowModal.initializing', 'Initializing...')}
                </p>
                {deletionProgress?.fileProgress && (
                  <p className="text-sm text-surface-400">
                    {t('deleteNowModal.fileProgress', 'File {{current}} of {{total}}', { current: deletionProgress.fileProgress.current, total: deletionProgress.fileProgress.total })}
                  </p>
                )}
              </div>
            </div>

            {/* Progress bar */}
            {deletionProgress?.fileProgress && (
              <div className="space-y-2">
                <div className="h-2 bg-surface-800 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-accent-500 transition-all duration-300 ease-out"
                    style={{
                      width: `${(deletionProgress.fileProgress.current / deletionProgress.fileProgress.total) * 100}%`
                    }}
                  />
                </div>
              </div>
            )}

            {/* File list */}
            {(deletedFiles.length > 0 || deletionProgress?.fileProgress?.status === 'deleting') && (
              <div ref={fileListRef} className="max-h-72 overflow-y-auto space-y-1 bg-surface-800/50 rounded-lg p-3">
                {deletedFiles.map((file, idx) => (
                  <div key={idx} className="flex items-center gap-2 text-sm">
                    {file.status === 'deleted' ? (
                      <Check className="w-4 h-4 text-emerald-text flex-shrink-0" />
                    ) : (
                      <X className="w-4 h-4 text-ruby-text flex-shrink-0" />
                    )}
                    <FileVideo className="w-4 h-4 text-surface-500 flex-shrink-0" />
                    <span className="text-surface-300 truncate" title={file.name}>
                      {file.name.split('/').pop()}
                    </span>
                  </div>
                ))}
                {/* Show current file being deleted */}
                {deletionProgress?.fileProgress?.status === 'deleting' && (
                  <div className="flex items-center gap-2 text-sm">
                    <Loader2 className="w-4 h-4 text-accent-text animate-spin flex-shrink-0" />
                    <FileVideo className="w-4 h-4 text-surface-500 flex-shrink-0" />
                    <span className="text-accent-text truncate" title={deletionProgress.fileProgress.fileName}>
                      {deletionProgress.fileProgress.fileName.split('/').pop()}
                    </span>
                  </div>
                )}
              </div>
            )}

            {/* Completion result */}
            {deletionProgress?.stage === 'complete' && deletionProgress.result && (
              <div className="p-4 bg-emerald-500/10 rounded-lg border border-emerald-500/20">
                <p className="text-emerald-text font-medium">{t('deleteNowModal.complete', 'Deletion complete!')}</p>
                <p className="text-sm text-surface-400 mt-1">
                  {t('deleteNowModal.freed', 'Freed {{size}}', { size: formatBytes(deletionProgress.result.fileSizeFreed || 0) })}
                  {deletionProgress.result.overseerrReset && t('deleteNowModal.resetInSeerrSuffix', ' • Reset in Seerr')}
                </p>
              </div>
            )}

            {/* Error state */}
            {deletionProgress?.stage === 'error' && (
              <div className="flex justify-end gap-3 pt-4">
                <Button variant="secondary" onClick={handleClose}>
                  {t('actions.close', 'Close')}
                </Button>
              </div>
            )}
          </div>
        )}
      </div>
    </Modal>
  );
}
