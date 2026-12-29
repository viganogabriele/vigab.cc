import { Fragment } from "react"
import type { PaginatedUrlsResponse } from "@/lib/schemas"
import { withPages } from "@/lib/utils"
import {
  Pagination,
  PaginationContent,
  PaginationItem,
  PaginationLink,
  PaginationNext,
  PaginationPrevious,
} from "./ui/pagination"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "./ui/select"

export function PaginationControls(
  props: {
    onPageChange: (page: number) => void
    onLimitChange?: (limit: number) => void
  } & PaginatedUrlsResponse["pagination"]
) {
  return (
    <div className="flex items-center justify-between max-md:flex-col gap-2">
      <div className="flex flex-[1_0_auto] items-center gap-4 max-md:order-2">
        <p className="text-sm text-muted-foreground">
          Showing {(props.page - 1) * props.limit + 1} to{" "}
          {Math.min(props.page * props.limit, props.total)} of {props.total}{" "}
          links
        </p>
      </div>
      <Pagination className="max-md:order-1">
        <PaginationContent>
          <PaginationItem>
            <PaginationPrevious
              disabled={props.page <= 1}
              onClick={() =>
                props.page > 1 && props.onPageChange(props.page - 1)
              }
            />
          </PaginationItem>

          {withPages(props.page, props.totalPages).map(({ page, ellipses }) => (
            <Fragment key={page}>
              {ellipses && (
                <PaginationItem>
                  <span className="px-4" aria-hidden="true">
                    ...
                  </span>
                </PaginationItem>
              )}
              <PaginationItem>
                <PaginationLink
                  onClick={() => props.onPageChange(page)}
                  isActive={page === props.page}
                >
                  {page}
                </PaginationLink>
              </PaginationItem>
            </Fragment>
          ))}

          <PaginationItem>
            <PaginationNext
              disabled={props.page >= props.totalPages}
              onClick={() => {
                if (props.page < props.totalPages) {
                  props.onPageChange(props.page + 1)
                }
              }}
            />
          </PaginationItem>
        </PaginationContent>
      </Pagination>
      <div className="flex flex-[1_0_auto] items-center gap-2 max-md:order-3">
        <span className="text-sm text-muted-foreground">Links per page:</span>
        <Select
          value={props.limit.toString()}
          onValueChange={(value) => props.onLimitChange?.(Number(value))}
        >
          <SelectTrigger className="w-[70px] h-8" aria-label="Links per page">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="5">5</SelectItem>
            <SelectItem value="10">10</SelectItem>
            <SelectItem value="20">20</SelectItem>
            <SelectItem value="50">50</SelectItem>
            <SelectItem value="100">100</SelectItem>
          </SelectContent>
        </Select>
      </div>
    </div>
  )
}
