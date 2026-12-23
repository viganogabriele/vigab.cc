import { useMutation, useQueryClient } from "@tanstack/react-query"
import { failure } from "@/hooks/use-action"
import type { BioPageSummary } from "@/lib/bio-contract"

export const pagesKey = ["bio-pages"]
export const foldersKey = ["bio-folders"]
const mutationKey = ["page-order"]

/**
 * Changes the order and the folders of the pages at once, and saves it after.
 * The requests go one at a time, and the list is read again after the last.
 * Answers whether it was saved; a failure has already been shown.
 */
export function usePageOrder() {
  const client = useQueryClient()
  const { mutateAsync } = useMutation({
    mutationKey,
    scope: { id: "page-order" },
    mutationFn: (send: () => Promise<unknown>) => send(),
    onError: failure,
    onSettled: () => {
      if (client.isMutating({ mutationKey }) > 1) return
      for (const key of ["projects", "bio-settings", "overview", "urls"])
        void client.invalidateQueries({ queryKey: [key] })
      void client.invalidateQueries({ queryKey: pagesKey })
      void client.invalidateQueries({ queryKey: foldersKey })
    },
  })
  return async (
    show: {
      pages?: (pages: BioPageSummary[]) => BioPageSummary[]
      folders?: string[]
    },
    send: () => Promise<unknown>
  ) => {
    // An answer already on its way would put the old order back.
    await Promise.all([
      client.cancelQueries({ queryKey: pagesKey }),
      client.cancelQueries({ queryKey: foldersKey }),
    ])
    const { pages } = show
    if (pages)
      client.setQueryData<BioPageSummary[]>(
        pagesKey,
        (before) => before && pages(before)
      )
    if (show.folders) client.setQueryData(foldersKey, show.folders)
    return mutateAsync(send).then(
      () => true,
      () => false
    )
  }
}
