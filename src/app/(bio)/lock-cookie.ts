/** Holds what `lockOf()` makes of the password, until the browser closes. */
export const pageLockCookie = (pageId: number) => `vgb_page_${pageId}`
