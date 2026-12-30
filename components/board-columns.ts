/** The Command Center board in plain CSS columns, for when the window's width is not known yet: the loading skeleton,
 *  and the server's HTML before MasonryColumns packs it. Tracks getColCount()'s ~312px-per-column rule closely enough
 *  that all three show the same number of columns. */
export const BOARD_COLUMNS =
  "columns-1 sm:columns-2 lg:columns-3 xl:columns-4 min-[1572px]:columns-5 min-[1884px]:columns-6 gap-3";
